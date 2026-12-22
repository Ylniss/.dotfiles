import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'
import {
  assign, begin, checkRetry, checkSteps, currentWave, enterFinal, interrupt, progress, progressTree,
  recordFailed, recordResult, registerGroups, repair, returned, summary,
} from './progress.mjs'
import { roles } from './agent.mjs'
import { schedule } from './waves.mjs'
import { complete, criteria, fillRootShas } from './plan.mjs'
import { documentsOnly, textChecks } from './documents.mjs'
import { assertClean, assertHead, assertSnapshot, beginMerge, cleanup, commit, createWorktree, git, inDir, matchesSnapshot, mergeHead, paths, stage } from './git.mjs'

const [, , action, path, ...args] = process.argv
const root = git('rev-parse', '--show-toplevel')
process.chdir(root)
const branch = git('branch', '--show-current')
if (!branch) throw new Error('Odłączony HEAD')
const plan = relative(root, resolve(path)).replaceAll('\\', '/')
const slug = basename(plan, '.md')
if (!/^plans\/[^/]+\.md$/.test(plan) || !slug || slug === '.' || slug === '..') throw new Error('Podaj plans/<slug>.md')
const common = git('rev-parse', '--path-format=absolute', '--git-common-dir')
const dir = join(common, 'exec-plan-codex', branch, slug)
const stateFile = join(dir, 'state.json')
const lock = join(dir, 'progress.lock')
const existing = existsSync(stateFile)
const head = () => git('rev-parse', 'HEAD')
const readState = () => JSON.parse(readFileSync(stateFile, 'utf8'))
const operations = { groups: registerGroups, begin, assign, result: recordResult, repair, returned }
let state

function prepare(host, phaseModel, phaseEffort, reviewModel, reviewEffort, base, ...options) {
  const agents = roles(host, phaseModel, phaseEffort, reviewModel, reviewEffort)
  if (!base || base === branch || base === 'origin/' + branch) throw new Error('Podaj inną bazę')
  const baseSha = git('rev-parse', '--verify', '--end-of-options', base + '^{commit}')
  const mergeBase = git('merge-base', baseSha, 'HEAD')
  const integrations = new Set(options.filter(arg => /^integrate:\d+$/.test(arg)))
  const waves = schedule(readFileSync(plan, 'utf8'), options.filter(arg => !integrations.has(arg)))
  if (!waves.length) throw new Error('Brak faz do wykonania')
  for (const wave of waves) {
    for (const p of wave) {
      p.note = join(dir, 'phase-' + p.n + '.md')
      p.step = 'phase'
      if (wave.length === 1) continue
      if (integrations.delete('integrate:' + p.n)) p.integrate = true
      p.branch = branch + '-ep-' + slug + '-p' + p.n
      git('check-ref-format', '--branch', p.branch)
      p.dir = join(root, '.claude/worktrees', p.branch)
      if (existsSync(p.dir) || git('branch', '--list', p.branch)) throw new Error('Zajęty branch lub worktree ' + p.branch)
      p.step = 'create'
    }
  }
  if (integrations.size) throw new Error('Integracja wymaga fazy w worktree')
  const start = head()
  return { host, roles: agents, base, mergeBase, head: start, start, waves, running: false, tracking: { sequence: 0 } }
}

function publish(line) {
  const session = process.env.EXEC_PLAN_SESSION
  let file
  if (state.host === 'claude') file = git('rev-parse', '--path-format=absolute', '--git-path', 'exec-plan-progress')
  else if (/^[\da-f-]{36}$/.test(session)) file = join(tmpdir(), 'exec-plan-' + session)
  else return
  try {
    if (!line) {
      rmSync(file, { force: true })
      return
    }
    const temp = file + '.' + process.pid
    writeFileSync(temp, line + '\n', { flag: 'wx', mode: 0o600 })
    renameSync(temp, file)
  } catch (error) {
    console.error('Pasek postępu: ' + error.message)
  }
}

function save() {
  writeFileSync(stateFile + '.tmp', JSON.stringify(state, null, 2))
  renameSync(stateFile + '.tmp', stateFile)
  if (state.tracking) publish(summary(state))
}

function next() {
  if (state.pending) return [['commit', state.pending.message]]
  if (state.final) return state.final === 'done' ? [] : [['final', state.final]]
  return currentWave(state).filter(p => !['done', 'merge', 'cleanup'].includes(p.step))
    .map(p => [p.n, p.step])
}

function describe() {
  return { existing, root, branch, plan, dir, headNow: head(), state, next: next() }
}

function saveCommit(p, message, local = false) {
  const here = local ? inDir(p.dir) : git
  const parent = local ? p.start : state.head
  const second = !local && p?.dir ? p.tip : undefined
  assertHead(here, local ? p.branch : branch, parent)
  let tree
  if (!p) tree = stage(here)
  else if (!local && git('ls-files', '--', plan)) tree = stage(here, plan)
  else tree = here('write-tree')
  if (!second && tree === here('rev-parse', 'HEAD^{tree}')) {
    if (p) throw new Error('Brak zmian fazy ' + p.n)
    save()
    return
  }
  state.pending = { n: p?.n, local, parent, second, tree, message }
  save()
  finishCommit()
}

function finishCommit() {
  const { n, local } = state.pending
  const p = state.waves.flat().find(p => p.n === n)
  const here = local ? inDir(p.dir) : git
  if (here('branch', '--show-current') !== (local ? p.branch : branch)) throw new Error('Inny branch')
  const sha = commit(here, state.pending)
  if (!local) state.head = sha
  if (p) {
    if (!p.dir || local) p.tip = sha
    p.step = local ? 'merge' : p.dir ? 'cleanup' : 'done'
  }
  delete state.pending
  save()
}

function mergePhase(p) {
  if (p.step === 'merge') {
    const conflicts = beginMerge(p.tip)
    if (conflicts.length || p.integrate) {
      p.conflicts = conflicts
      p.step = 'resolve'
      save()
      return
    }
    p.step = 'merged'
    p.tree = git('write-tree')
    save()
  }
  if (p.step === 'merged') {
    if (mergeHead() !== p.tip || git('ls-files', '-u')) throw new Error('Niedokończony lub obcy merge')
    if (!matchesSnapshot(git, p.tree)) {
      p.step = 'resolve'
      p.conflicts ??= []
      delete p.tree
      save()
      return
    }
    delete p.tree
    delete p.phaseReport
    complete(plan, p, state.head)
    saveCommit(p, 'Merge ' + git('show', '-s', '--format=%s', p.tip))
  }
  if (p.step === 'cleanup') {
    cleanup(p)
    p.step = 'done'
    save()
  }
}

// Only the first unfinished phase may move the root branch.
function advance() {
  if (state.pending) finishCommit()
  assertHead(git, branch, state.head)
  while (currentWave(state)) {
    const wave = currentWave(state)
    for (const p of wave.filter(p => p.step === 'create')) {
      createWorktree(p, state.head)
      p.start = state.head
      p.step = 'phase'
      save()
    }
    const p = wave.find(p => p.step !== 'done')
    if (!['merge', 'merged', 'cleanup'].includes(p.step)) return
    mergePhase(p)
  }
  if (state.final) return
  const files = paths(git('diff', '--name-only', '--no-renames', '-z', state.mergeBase, 'HEAD'))
  enterFinal(state, documentsOnly(files) ? 'documents' : 'finish')
  fillRootShas(plan, state.waves, state.head)
  save()
}

function activePhase(id) {
  const p = currentWave(state)?.find(p => p.n === +id)
  if (!p || state.pending) throw new Error('Niedostępna faza ' + id)
  return p
}

function checkedPhase(id) {
  const p = activePhase(id)
  if (!['verify', 'verify-resolution'].includes(p.step)) throw new Error('Najpierw check dla fazy ' + id)
  return p
}

function phaseRepo(p, resolution) {
  const local = Boolean(p.dir) && !resolution
  const cwd = local ? p.dir : root
  const here = local ? inDir(cwd) : git
  const phaseBranch = local ? p.branch : branch
  assertHead(here, phaseBranch, local ? p.start : state.head)
  return { local, cwd, here, phaseBranch }
}

function check(id, ...extra) {
  const p = activePhase(id)
  if (!checkSteps.includes(p.step)) throw new Error('Niedostępny krok ' + p.step)
  const resolution = ['resolve', 'verify-resolution'].includes(p.step)
  const core = ['diff', resolution ? 'integration' : 'scope', 'done', 'tests']
  const required = [...core, ...new Set([...(p.required?.slice(core.length) ?? []), ...extra])]
  if (new Set(extra).size !== extra.length || extra.some(key => core.includes(key) || !/^[\w.-]+$/.test(key)))
    throw new Error('Podaj różne identyfikatory kontroli')
  const { local, cwd, here, phaseBranch } = phaseRepo(p, resolution)
  if (mergeHead(here) !== (resolution ? p.tip : '')) throw new Error('Nieoczekiwany MERGE_HEAD')
  if (local && here('status', '--porcelain', '--', plan)) throw new Error('Zmieniono kopię planu')
  const note = readFileSync(p.note, 'utf8').trim()
  if (!note) throw new Error('Pusta notatka fazy')
  const tree = stage(here)
  const files = paths(here('diff', '--cached', '--name-only', '--no-renames', '-z'))
  const sincePhase = resolution ? paths(here('diff', '--cached', '--name-only', '--no-renames', '-z', p.tip)) : undefined
  if (!files.length && !resolution) throw new Error('Brak zmian fazy')
  p.step = resolution ? 'verify-resolution' : 'verify'
  delete p.repairing
  delete p.agent
  p.tree = tree
  p.required = required
  const packet = join(dir, 'check-' + p.n + '.json')
  const previous = state.waves.flat().filter(other => other.step === 'done').map(other => other.note)
  const data = { n: p.n, cwd, branch: phaseBranch, head: here('rev-parse', 'HEAD'),
    plan: resolve(plan), criteria: criteria(plan, p.n), note, previous, files, textChecks: textChecks(cwd, files),
    tree, required, failedTests: p.failedTests, conflicts: p.conflicts, sincePhase, phaseReport: resolution ? p.phaseReport : undefined }
  writeFileSync(packet, JSON.stringify(data, null, 2))
  save()
  return { n: p.n, cwd, tree, packet, required, failedTests: p.failedTests, next: next() }
}

function verifyReport(p) {
  if (!p.required) throw new Error('Powtórz check, aby ustalić wymagane kontrole')
  const input = process.stdin.isTTY ? '' : readFileSync(0, 'utf8').replace(/^\uFEFF/, '').trim()
  if (!input) throw new Error('Przekaż wynik weryfikatora przez stdin')
  const report = JSON.parse(input)
  if (report.n !== p.n || report.tree !== p.tree) throw new Error('Wynik dotyczy innej fazy lub drzewa')
  if (report.status !== 'pass' || !Array.isArray(report.checks)) throw new Error('Brak pozytywnej weryfikacji')
  if (p.failedTests) checkRetry(p.failedTests, report.retried)
  const missing = new Set(p.required)
  for (const { id, evidence } of report.checks) {
    if (!missing.delete(id) || typeof evidence !== 'string' || !evidence.trim())
      throw new Error('Nieprawidłowy wynik kontroli ' + id)
  }
  if (missing.size) throw new Error('Brak wyników kontroli: ' + [...missing].join(', '))
  return report
}

function accept(id, message) {
  const p = checkedPhase(id)
  if (p.repairing) throw new Error('Po naprawie powtórz check')
  const resolution = p.step === 'verify-resolution'
  const { local, here } = phaseRepo(p, resolution)
  assertSnapshot(here, p.tree)
  const report = verifyReport(p)
  delete p.agent
  delete p.failedTests
  delete p.required
  if (resolution) {
    p.step = 'merged'
    save()
    return
  }
  delete p.tree
  if (local) p.phaseReport = report
  if (!local) complete(plan, p, state.head)
  saveCommit(p, message || p.name, local)
}

function finalStep(step) {
  if (state.pending || step !== state.final || !['finish', 'review', 'tests', 'documents'].includes(step))
    throw new Error('Niedostępny etap końcowy')
  if (state.tracking && step !== 'documents' && state.tracking.step !== 'ready')
    throw new Error('Nierozliczony podetap: ' + state.tracking.step)
  assertHead(git, branch, state.head)
  if (mergeHead()) throw new Error('Otwarty merge')
  if (step === 'review') {
    enterFinal(state, 'tests')
    save()
    return
  }
  enterFinal(state, step === 'finish' ? 'review' : 'done')
  saveCommit(null, step === 'finish' ? 'Apply finish recommendations' :
    step === 'documents' ? 'Finalize plan and documents' : 'Apply review fixes')
}

function recovery() {
  if (state.pending || !currentWave(state)) return []
  return currentWave(state).filter(p => checkSteps.includes(p.step)).map(p => {
    const cwd = p.conflicts ? root : p.dir || root
    return { n: p.n, cwd, step: p.step, noteExists: existsSync(p.note),
      changes: inDir(cwd)('status', '--porcelain'), conflicts: p.conflicts }
  })
}

function run() {
  if (action === 'preview' || action === 'status') return { ...describe(), recovery: existing ? recovery() : [] }
  if (action === 'decisions') {
    if (existing || mergeHead() || git('status', '--porcelain', '--', '.', ':(exclude)' + plan))
      throw new Error('Zapis decyzji wymaga świeżego przebiegu i zmian ograniczonych do planu')
    if (!git('status', '--porcelain', '--', plan)) return { committed: false }
    const parent = head()
    const tree = stage(git, plan)
    return { committed: true, head: commit(git, { parent, tree, message: 'Record decisions before implementation' }) }
  }
  if (action === 'start') {
    if (existing) throw new Error('Istnieje stan, sprawdź status')
    assertClean(git)
    if (state.waves.some(w => w.length > 1)) git('check-ignore', '-q', '.claude/worktrees/x')
    mkdirSync(dir, { recursive: true })
    state.running = true
    writeFileSync(stateFile, JSON.stringify(state, null, 2), { flag: 'wx' })
    publish(summary(state))
    advance()
    return describe()
  }
  if (action === 'stop') {
    state.running = false
    interrupt(state)
    save()
    return { running: false, next: next() }
  }
  if (action === 'resume') {
    if (args[0] !== 'agents-idle') throw new Error('Najpierw potwierdź brak aktywnych agentów i procesów')
    interrupt(state)
    state.running = true
    save()
    advance()
    return { ...describe(), recovery: recovery() }
  }
  if (!state.running) throw new Error('Wstrzymano przebieg')
  if (Object.hasOwn(operations, action)) {
    operations[action](state, ...args)
    save()
    return { next: next() }
  }
  switch (action) {
    case 'failed': {
      const [id, ...tests] = args
      const p = checkedPhase(id)
      recordFailed(p, tests)
      p.repairing = true
      delete p.agent
      save()
      return { next: next(), failedTests: p.failedTests }
    }
    case 'check': return check(...args)
    case 'accept': accept(...args); break
    case 'final': finalStep(...args); break
    case 'close':
      if (next().length || head() !== state.head) throw new Error('Wykonanie nieukończone')
      assertClean(git)
      for (const name of ['journal.md', ...state.waves.flat().flatMap(p => ['phase-' + p.n + '.md', 'check-' + p.n + '.json'])]) {
        rmSync(join(dir, name), { force: true })
      }
      unlinkSync(stateFile)
      if (state.tracking) publish()
      return { completed: true, head: head() }
    default: throw new Error('Nieznana operacja ' + action)
  }
  advance()
  return { head: state.head, next: next(),
    conflicts: currentWave(state)?.find(p => p.step === 'resolve')?.conflicts }
}

// Parallel agent.mjs processes update the same state.
function acquireLock() {
  const wait = new Int32Array(new SharedArrayBuffer(4))
  const deadline = Date.now() + 10000
  for (;;) {
    try {
      writeFileSync(lock, String(process.pid), { flag: 'wx' })
      return
    } catch (error) {
      if (error.code !== 'EEXIST' || Date.now() >= deadline) throw error
      Atomics.wait(wait, 0, 0, 30)
    }
  }
}

function runWithProgress() {
  const response = run()
  if (!state) return response
  if (action === 'preview' && !existing) state.preview = true
  const history = progress(state)
  if (!state.tracking) return { ...response, progress: history }
  const line = summary(state)
  if (action === 'status') publish(line)
  return { execPlan: line, progressTree: progressTree(state), ...response, tracking: state.tracking, progress: history }
}

if (!existing && !['preview', 'start', 'decisions'].includes(action)) throw new Error('Brak stanu wykonania')
if (action === 'watch') {
  let previous
  const tick = () => {
    if (!existsSync(stateFile)) {
      console.log('Przebieg zamknięty')
      clearInterval(timer)
      return
    }
    const line = progressTree(readState())
    if (line === previous) return
    if (process.stdout.isTTY) console.clear()
    console.log(line)
    previous = line
  }
  const timer = setInterval(tick, 1000)
  tick()
} else {
  const needsLock = Object.hasOwn(operations, action) || action === 'stop'
  if (action === 'resume' && args[0] === 'agents-idle') rmSync(lock, { force: true })
  if (needsLock) acquireLock()
  try {
    state = existing ? readState() : action === 'decisions' ? null : prepare(...args)
    console.log(JSON.stringify(runWithProgress(), null, 2))
  } catch (error) {
    if (state?.tracking && action !== 'preview' && (action !== 'start' || !existing) && existsSync(stateFile)) {
      const saved = readState()
      const line = 'Błąd ' + action + ' · ' + summary(saved)
      publish(line)
      console.error(JSON.stringify({ execPlan: line, progressTree: '[!!] Błąd ' + action + '\n' + progressTree(saved) }, null, 2))
    }
    throw error
  } finally {
    if (needsLock) unlinkSync(lock)
  }
}
