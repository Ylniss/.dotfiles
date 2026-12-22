import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { agent, command, parseAnswer, roles } from '../scripts/agent.mjs'
import { documentsOnly } from '../scripts/documents.mjs'
import { schedule } from '../scripts/waves.mjs'

const runScript = fileURLToPath(new URL('../scripts/run.mjs', import.meta.url))
const plan = 'plans/test.md'
const args = ['codex', 'astra', 'high', 'opus', 'low', 'main']
const source = [
  '_Last updated: 2026-01-01 — commit `1234567`_', '_Reviewed: never_',
  '## Phases', '- [ ] 1. A', '- [ ] 2. B', '- [ ] 3. C',
  '## Order', '- Wave 1: 1, 2', '- Wave 2: 3 ← 1, 2 (router)',
  '## Phase detail', '### [ ] Phase 1: A', '### [ ] Phase 2: B', '### [ ] Phase 3: C', '',
].join('\n')
const readJson = file => JSON.parse(readFileSync(file, 'utf8'))
const done = (text, n) => text.replace('[ ] ' + n + '.', '[x] ' + n + '.')
  .replace('[ ] Phase ' + n + ':', '[x] Phase ' + n + ':')

test('modele pomocnicze zależą od hosta, niezależnie od obu par', () => {
  const codex = roles(...args)
  assert.deepEqual(codex.phase, { provider: 'codex', model: 'gpt-6.3-astra', effort: 'high' })
  assert.equal(codex.review.provider, 'claude')
  assert.equal(codex.apply.effort, 'low')
  const claude = roles('claude', 'opus', 'high', 'astra', 'low')
  assert.equal(claude.review.provider, 'codex')
  for (const role of ['split', 'check', 'apply']) {
    assert.equal(codex[role].provider, 'codex')
    assert.equal(claude[role].provider, 'claude')
  }
  for (const role of Object.values(roles('codex', 'astra', 'high', 'astra', 'low')))
    assert.equal(role.provider, 'codex')
  assert.equal(roles('claude', 'fable', 'high', 'opus', 'high').phase.model, 'fable')
  assert.throws(() => agent('typo', 'high'))
  assert.throws(() => agent('astra', 'typo'))
})

test('CLI przekazuje model, effort i zakres, odrzuca błędy', () => {
  const read = command(agent('opus', 'high'), 'read')
  assert.deepEqual(read.slice(0, 6), ['claude', '-p', '--model', 'opus', '--effort', 'high'])
  assert.ok(!read.join(' ').includes('Edit'))
  const edit = command(agent('astra', 'low'), 'edit')
  assert.ok(edit.includes('gpt-6.3-astra'))
  assert.ok(edit.includes('model_reasoning_effort="low"'))
  assert.ok(edit.includes('workspace-write'))
  assert.ok(command(agent('astra', 'high'), 'read').includes('read-only'))
  assert.equal(parseAnswer('claude', '{"subtype":"success","result":"ok"}'), 'ok')
  assert.throws(() => parseAnswer('claude', '{"subtype":"success","result":"ok","permission_denials":[{}]}'))
  assert.throws(() => parseAnswer('codex', ''))
})

test('Order, dodatkowe zależności, brakujące i zablokowane fazy', () => {
  const ids = (text, edges) => schedule(text, edges).map(w => w.map(p => p.n))
  assert.deepEqual(ids(source.replaceAll('\n', '\r\n')), [[1, 2], [3]])
  const withNotes = source.replace('## Phase detail', 'Wykonanie zaczyna się po scaleniu 6c.\n\n- **O1–O4** Uzasadnienie.\n## Phase detail')
  assert.deepEqual(ids(withNotes), [[1, 2], [3]])
  for (const bad of ['- Wave 3 4', 'Wave 3: 4', '- Wave 3: 3', '- Wave 2: 1', '- Wave 4: 2 ←']) {
    assert.throws(() => ids(source.replace('## Phase detail', bad + '\n## Phase detail')))
  }
  assert.deepEqual(ids(source, ['2:1']), [[1], [2], [3]])
  assert.deepEqual(ids(done(source, 1).replace('1, 2 (router)', '1')), [[2, 3]])
  assert.deepEqual(ids(source.replace('1, 2\n- Wave 2: 3 ← 1, 2', '1\n- Wave 2: 2 ← 1; 3 ← 1')), [[1], [2, 3]])
  assert.throws(() => ids(source, ['1:3']), /Cykl/)
  assert.throws(() => ids(source.replace('## Order', '## Old')), /Order/)
  assert.throws(() => ids(done(source, 1).replaceAll('[x]', '[!]')), /Zablokowany/)
  assert.throws(() => ids(source.replace('[ ]', '[x]')), /Sprzeczne/)
})

const fivePhasePlan = source.replace('## Order', '- [ ] 4. D\n- [ ] 5. E\n## Order')
  .replace('3 ← 1, 2 (router)', '3 ← 1, 2; 4 ← 1, 2\n- Wave 3: 5 ← 3, 4')
  + '### [ ] Phase 4: D\n### [ ] Phase 5: E\n## Decisions log (during implementation)\n\n## Open questions\n'

const passed = ({ n, tree, required }) => ({
  n, tree, status: 'pass', checks: required.map(id => ({ id, evidence: 'Test ' + id })),
})

function repo(t, ignored = false) {
  const parent = resolve(tmpdir())
  const root = mkdtempSync(join(parent, 'exec-plan test-'))
  const session = randomUUID()
  t.after(() => {
    if (dirname(root) === parent && root.startsWith(join(parent, 'exec-plan test-')))
      rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  })
  const env = { ...process.env, EXEC_PLAN_SESSION: session, TEMP: join(root, '.git'), TMPDIR: join(root, '.git'),
    GIT_CONFIG_GLOBAL: join(root, 'absent'), GIT_CONFIG_NOSYSTEM: '1' }
  const exec = (program, argv, input = '') => execFileSync(program, argv, {
    cwd: root, env, input, encoding: 'utf8', stdio: 'pipe',
  }).trim()
  const git = (...argv) => exec('git', argv)
  const reports = new Map()
  function run(action, ...argv) {
    const report = action === 'accept' ? reports.get(argv[0]) : undefined
    const result = JSON.parse(exec(process.execPath, [runScript, action, plan, ...argv], JSON.stringify(report)))
    if (action === 'check') reports.set(argv[0], passed(result))
    return result
  }
  const write = (file, text) => writeFileSync(join(root, file), text)
  git('init', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  mkdirSync(join(root, 'plans'))
  write('.gitignore', '.claude/worktrees/\n' + (ignored ? 'plans/\n' : ''))
  write('shared.txt', 'before\n')
  write(plan, fivePhasePlan)
  git('add', '-A')
  git('commit', '-m', 'base')
  git('switch', '-c', 'feature/test')
  return { root, env, git, run, write, reports, session }
}

test('tylko dokumenty, bez pomijania kodu i plików konfiguracji', () => {
  assert.ok(documentsOnly(['plans/test.md', 'morze.txt']))
  assert.ok(!documentsOnly(['guide.md', 'app.ts']))
  assert.ok(!documentsOnly(['CMakeLists.txt']))
  assert.ok(!documentsOnly(['project/requirements-dev.txt']))
})

test('decyzje przed implementacją i obowiązkowa integracja po czystym merge', t => {
  const { git, run, write } = repo(t)
  write(plan, fivePhasePlan + '\nDecyzja\n')
  write('other.txt', 'other\n')
  assert.throws(() => run('decisions'), /ograniczonych do planu/)
  git('add', 'other.txt')
  git('commit', '-m', 'other', '--', 'other.txt')
  assert.ok(run('decisions').committed)
  assert.equal(git('show', '--name-only', '--format=', 'HEAD'), plan)
  assert.ok(!run('decisions').committed)
  const p = run('start', ...args, 'integrate:1').state.waves[0][0]
  writeFileSync(join(p.dir, 'new.txt'), 'A\n')
  writeFileSync(p.note, 'Notatka')
  const phase = run('check', '1')
  const merge = run('accept', '1')
  assert.deepEqual(merge.next, [[1, 'resolve'], [2, 'phase']])
  assert.deepEqual(merge.conflicts, [])
  const clean = run('check', '1')
  assert.equal(clean.tree, phase.tree)
  assert.deepEqual(readJson(clean.packet).sincePhase, [])
  write('shared.txt', 'generated\n')
  const integration = run('check', '1')
  const { phaseReport, sincePhase } = readJson(integration.packet)
  assert.deepEqual(phaseReport, passed(phase))
  assert.deepEqual(sincePhase, ['shared.txt'])
  assert.ok(integration.required.includes('integration'))
  run('accept', '1')
  assert.equal(git('show', 'HEAD:shared.txt'), 'generated')
})

test('wznowienie przed commitem merge nie przyjmuje cudzych zmian w indeksie', t => {
  const { git, run, write } = repo(t)
  const { dir, state } = run('start', ...args, 'integrate:1')
  const p = state.waves[0][0]
  writeFileSync(join(p.dir, 'new.txt'), 'A\n')
  writeFileSync(p.note, 'Notatka')
  run('check', '1')
  run('accept', '1')
  run('check', '1')
  const checkpoint = run('status').state
  checkpoint.waves[0][0].step = 'merged'
  writeFileSync(join(dir, 'state.json'), JSON.stringify(checkpoint))
  write('foreign.txt', 'inne zmiany\n')
  git('add', 'foreign.txt')
  const resume = run('resume', 'agents-idle')
  assert.equal(git('rev-parse', 'HEAD'), checkpoint.head)
  assert.deepEqual(resume.next[0], [1, 'resolve'])
  assert.match(resume.recovery[0].changes, /foreign.txt/)
  assert.throws(() => run('accept', '1'), /Najpierw check/)
})

test('trzy fale, konflikt, wznowienie i automatyczne sprzątanie', t => {
  const { git, run, write } = repo(t)
  assert.equal(run('preview', ...args).existing, false)
  const { state, dir } = run('start', ...args)
  assert.throws(() => run('start', ...args))
  const [a, b] = state.waves[0]
  assert.deepEqual(run('status').next, [[1, 'phase'], [2, 'phase']])
  assert.deepEqual(run('status').progress.slice(0, -1),
    ['F1 · A · phase', 'F2 · B · phase', 'F3 · C · czeka', 'F4 · D · czeka', 'F5 · E · czeka'])
  assert.throws(() => run('check', '3'))
  for (const p of [b, a]) {
    assert.equal(git('-C', p.dir, 'rev-parse', 'HEAD'), state.start)
    writeFileSync(join(p.dir, 'shared.txt'), p.name + '\n')
    writeFileSync(p.note, 'Notatka ' + p.n + '\n## Decisions log\n- wpis ' + p.n)
    if (p === b) {
      run('stop')
      assert.throws(() => run('check', '2'))
      assert.throws(() => run('resume'), /agents-idle/)
      const recovery = run('resume', 'agents-idle').recovery
      assert.equal(recovery[1].noteExists, true)
      assert.match(recovery[1].changes, /shared.txt/)
    }
    const { packet } = run('check', String(p.n))
    const manifest = readJson(packet)
    assert.equal(manifest.cwd, p.dir)
    assert.deepEqual(manifest.files, ['shared.txt'])
    assert.deepEqual(manifest.textChecks, [{ file: 'shared.txt', utf8: true, bom: false, finalLF: true, lines: 1 }])
    assert.equal(manifest.criteria, p.n + ': ' + p.name)
    const result = run('accept', String(p.n))
    if (p === b) assert.deepEqual(result.next, [[1, 'phase']])
    else assert.deepEqual(result.conflicts, ['shared.txt'])
  }
  assert.ok(!existsSync(a.dir))
  assert.ok(git('ls-files', '-u'))
  run('stop')
  assert.deepEqual(run('resume', 'agents-idle').next, [[2, 'resolve']])
  assert.throws(() => run('accept', '2'), /Najpierw check/)
  write('shared.txt', 'A\nB\n')
  run('check', '2')
  const merged = run('accept', '2')
  assert.deepEqual(merged.next, [[3, 'phase'], [4, 'phase']])
  assert.equal(git('show', 'HEAD:shared.txt'), 'A\nB')
  const [first, [c, d]] = run('status').state.waves
  assert.deepEqual(merged.progress.slice(0, -1), [
    ...first.map(p => 'F' + p.n + ' · ' + p.name + ' · done · ' + p.tip.slice(0, 7)),
    'F3 · C · phase', 'F4 · D · phase', 'F5 · E · czeka',
  ])
  assert.equal(c.start, d.start)
  assert.equal(c.start, git('rev-parse', 'HEAD'))
  for (const p of [c, d]) {
    writeFileSync(join(p.dir, p.name + '.txt'), p.name + '\n')
    writeFileSync(p.note, 'OK')
    run('check', String(p.n))
    run('accept', String(p.n))
  }
  const last = run('status').state.waves[2][0]
  write('summary.txt', 'C D\n')
  writeFileSync(last.note, 'OK')
  run('check', '5')
  assert.deepEqual(run('accept', '5').next, [['final', 'documents']])
  assert.throws(() => run('close'))
  assert.throws(() => run('final', 'finish'))
  run('final', 'documents')
  const updated = git('show', 'HEAD:' + plan)
  const phases = run('status').state.waves.flat()
  for (const p of phases) {
    assert.ok(updated.includes('### [x] Phase ' + p.n + ': ' + p.name + ' — ' + p.tip.slice(0, 7)))
    assert.ok(updated.includes('- [x] ' + p.n + '. ' + p.name))
  }
  assert.match(updated, /_Last updated: \d{4}-\d\d-\d\d — commit `[a-f0-9]+`_/)
  assert.match(updated, /_Reviewed: never_/)
  assert.equal(updated.match(/- wpis /g).length, 2)
  assert.equal(git('rev-list', '--merges', '--count', 'HEAD'), '4')
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1)
  assert.equal(git('branch', '--list', '*-ep-*'), '')
  run('close')
  assert.deepEqual(readdirSync(dir), [])
})

const single = '## Phases\n- [ ] 1. A\n## Phase detail\n### [ ] Phase 1: A\n'

function startSingle({ run, write }, file = 'app.js', options = args) {
  write(plan, single)
  const start = run('start', ...options)
  write(file, 'let x = 1\n')
  writeFileSync(start.state.waves[0][0].note, 'OK')
  return start
}

function finishGroup(run, step, outcome) {
  run('groups', step, 'całość')
  const [group] = run('begin', '1').tracking.groups
  run('result', group.token, outcome)
}

for (const host of ['claude', 'codex']) {
  test(host + ' mieszany: pasek, błąd, równoległość i wznowienie', t => {
    const { run, root, session, write, reports } = repo(t, true)
    const file = join(root, '.git', host === 'codex' ? 'exec-plan-' + session : 'exec-plan-progress')
    const line = () => readFileSync(file, 'utf8').trim()
    startSingle({ run, write }, 'app.js', [host, ...args.slice(1)])
    assert.match(line(), /F1 A/)
    assert.match(run('assign', 'F1', 'agent01').progressTree, /\[>>\] F1 .*agent01/)
    run('check', '1')
    run('failed', '1', 'case.A')
    assert.match(line(), /naprawa case.A/)
    assert.throws(() => run('accept', '1'), /powtórz check/)
    assert.deepEqual(run('check', '1').failedTests, ['case.A'])
    assert.match(line(), /ponowna weryfikacja case.A/)
    assert.throws(() => run('accept', '1'), /zakres ponowienia/)
    reports.get('1').retried = ['case.A']
    run('accept', '1')
    assert.match(line(), /shape.*polish.*review.*testy/)
    run('groups', 'shape', 'A', 'B', 'C')
    const [a, b] = run('begin', '1', '2').tracking.groups
    run('assign', a.token, 'agent02', b.token, 'agent03')
    assert.match(run('returned', b.token, 'returned').progressTree, /\[\?\?\]  agent03  B  do oceny/)
    const tree = run('result', b.token, 'empty').progressTree
    assert.match(tree, /\[>>\] shape\n\|   `-- analiza 1\/3/)
    assert.match(tree, /\+-- \[>>\]  agent02  A/)
    assert.match(tree, /\+-- \[OK\]  agent03  B/)
    assert.match(tree, /`-- \[\.\.\]  C/)
    assert.match(line(), /1\/3.*trwa A.*czeka C/)
    assert.match(run('result', a.token, 'blocked').progressTree, /\[!!\]  agent02  A  blokada/)
    assert.match(line(), /blokada A/)
    const old = run('begin', '1', '3').tracking.groups[0].token
    run('assign', old, 'przerwany')
    const stopped = run('stop').progressTree
    assert.doesNotMatch(stopped, /przerwany|\[>>\]/)
    assert.match(line(), /Wstrzymano.*1\/3/)
    const resumed = run('resume', 'agents-idle')
    assert.deepEqual(resumed.tracking.groups.map(g => g.status), ['waiting', 'empty', 'waiting'])
    const [retry, , c] = run('begin', '1', '3').tracking.groups
    assert.throws(() => run('assign', old, 'stary'), /Nieaktywne/)
    assert.match(run('assign', retry.token, 'nowy').progressTree, /\[>>\]  nowy  A/)
    assert.throws(() => run('result', old, 'done'), /Nieaktualna/)
    assert.match(line(), /Błąd result/)
    run('result', c.token, 'empty')
    run('result', retry.token, 'empty')
    assert.match(line(), /polish \+ clarify.*3\/3/)
    for (const step of ['polish+clarify', 'review', 'tests']) {
      finishGroup(run, step, step === 'tests' ? 'done' : 'empty')
      run('final', step === 'polish+clarify' ? 'finish' : step)
    }
    assert.match(line(), /ukończony/)
    run('close')
    assert.ok(!existsSync(file))
  })
}

test('przebieg sprzed aktualizacji kończy stary protokół bez rejestracji grup', t => {
  const { run, write } = repo(t, true)
  const { state, dir } = startSingle({ run, write })
  delete state.tracking
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state))
  assert.deepEqual(run('status').progress, ['F1 · A · phase'])
  run('check', '1')
  run('accept', '1')
  assert.equal(run('status').progress.at(-1), 'Finał · finish')
  for (const step of ['finish', 'review', 'tests']) run('final', step)
  assert.ok(run('close').completed)
})

test('równoległe CLI zapisują osobno odebrany wynik i błąd bez utraty stanu', async t => {
  const { root, env, run, write } = repo(t, true)
  startSingle({ run, write })
  run('check', '1')
  run('accept', '1')
  run('groups', 'shape', 'A', 'B')
  const agentScript = fileURLToPath(new URL('../scripts/agent.mjs', import.meta.url))
  const mock = `import cp from 'node:child_process'
    import { syncBuiltinESMExports } from 'node:module'
    const spawn = cp.spawnSync
    cp.spawnSync = (name, ...args) => {
      if (name === process.execPath) return spawn(name, ...args)
      if (name !== 'claude') throw Error(name)
      return { status: 0, stdout: process.argv.at(-1) === '1' ? '{"subtype":"success","result":"OK"}' : '{}' }
    }
    syncBuiltinESMExports()`
  function worker(id) {
    const task = promisify(execFile)(process.execPath, [
      '--import', 'data:text/javascript,' + encodeURIComponent(mock), agentScript, 'opus', 'low', 'read', plan, id,
    ], { cwd: root, env })
    task.child.stdin.end('Test')
    return task
  }
  const [a, b] = await Promise.allSettled([worker('1'), worker('2')])
  assert.equal(a.status, 'fulfilled', a.reason?.message)
  assert.match(b.reason.stderr, /Claude nie ukończył/)
  const { tracking } = run('status')
  assert.deepEqual(tracking.groups.map(g => g.status), ['returned', 'blocked'])
  assert.match(tracking.groups[0].agent, /opus PID \d+/)
  const { token, answer } = JSON.parse(a.value.stdout)
  assert.equal(answer, 'OK')
  assert.match(run('result', token, 'empty').execPlan, /1\/2.*blokada B/)
})

test('hook Codexa przekazuje aktualizacje RUN i CLI, pomija obce komendy', () => {
  const hookScript = fileURLToPath(new URL('../scripts/hook.mjs', import.meta.url))
  const message = 'Finał · 1/2 · trwa "menu"'
  function notify(command, progressTree) {
    const input = JSON.stringify({ tool_input: { command }, tool_response: JSON.stringify({ execPlan: message, progressTree }, null, 2) })
    return execFileSync(process.execPath, [hookScript], { input, encoding: 'utf8' })
  }
  for (const file of ['run.mjs', 'agent.mjs']) assert.equal(JSON.parse(notify('node ' + file)).systemMessage, message)
  const tree = '[exec-plan]\n`-- [>>] shape'
  assert.equal(JSON.parse(notify('node run.mjs', tree)).systemMessage, tree)
  assert.equal(notify('git log'), '')
})

test('podgląd i błąd tworzenia worktree po zapisie stanu', t => {
  const { root, run, write, session } = repo(t)
  assert.match(run('preview', ...args).execPlan, /^Podgląd/)
  write('.git/info/exclude', '.claude\n')
  write('.claude', 'zajęte')
  assert.throws(() => run('start', ...args))
  assert.match(readFileSync(join(root, '.git', 'exec-plan-' + session), 'utf8'), /Błąd start/)
})

test('przykłady w Repo context nie zastępują kryteriów ani znaczników fazy', t => {
  const { root, run, write } = repo(t, true)
  const sample = '## Phases\n- [ ] 1. Sample\n## Phase detail\n### [ ] Phase 1: Sample\n' +
    '### [x] Phase 1: Sample\n## Decisions log (during implementation)\n'
  const example = '## Repo context\n~~~md\n' + sample + '~~~\n'
  const fenced = '```md\n' + sample + '```\n'
  const list = '## Phases\n' + fenced
  const details = '## Phase detail\n' + fenced
  const body = 'Scope: dokument\n' + fenced + 'Done when: gotowy\n'
  const log = '## Decisions log (during implementation)\n'
  const rest = '## Open questions\nBrak\n'
  const crlf = text => text.replaceAll('\n', '\r\n')
  write(plan, crlf(example + list + '- [ ] 1. A\n' + details + '### [ ] Phase 1: A\n' + body + log + rest))
  const { state } = run('start', ...args)
  write('readme.md', 'OK\n')
  writeFileSync(state.waves[0][0].note, 'Dokument\n## Decisions log\n- wpis')
  const { packet } = run('check', '1')
  assert.equal(readJson(packet).criteria, crlf('1: A\n' + body.trim()))
  const { head } = run('accept', '1')
  const completed = list + '- [x] 1. A\n' + details + '### [x] Phase 1: A — ' + head.slice(0, 7) + '\n'
  assert.equal(readFileSync(join(root, plan), 'utf8'), crlf(example + completed + body + log + '\n- wpis\n\n' + rest))
})

test('koordynator dla hosta Claude wymaga kompletnej weryfikacji tego samego drzewa przed commitem', t => {
  const { run, write, git, reports } = repo(t, true)
  const { state } = startSingle({ run, write }, 'readme.md', ['claude', 'fable', 'high', 'opus', 'high', 'main'])
  const first = passed(run('check', '1', 'B4'))
  assert.throws(() => run('check', '1', 'B4', 'B4'), /identyfikatory/)
  for (const invalid of [
    undefined, { ...first, status: 'blocked' }, { ...first, n: 2 },
    { ...first, checks: first.checks.filter(c => c.id === 'tests') },
    { ...first, checks: first.checks.slice(0, -1) },
    { ...first, checks: [...first.checks, first.checks[0]] },
    { ...first, checks: [{ id: 'diff', evidence: ' ' }] },
  ]) {
    reports.set('1', invalid)
    assert.throws(() => run('accept', '1'))
    assert.equal(git('rev-parse', 'HEAD'), state.start)
  }
  write('readme.md', 'inny tekst\n')
  const second = run('check', '1')
  assert.ok(second.required.includes('B4'))
  reports.set('1', first)
  assert.throws(() => run('accept', '1'), /innej fazy lub drzewa/)
  reports.set('1', passed(second))
  assert.deepEqual(run('accept', '1').next, [['final', 'documents']])
  run('final', 'documents')
  run('close')
})

test('ignorowany plan, blokada brudnego startu, zmiana po weryfikacji, finał kodu', t => {
  const { git, run, write, root } = repo(t, true)
  write(plan, single)
  write('shared.txt', 'dirty')
  assert.throws(() => run('start', ...args), /Nieczyste/)
  write('shared.txt', 'before\n')
  const { state } = run('start', ...args)
  write('code.js', 'let x = 1\n')
  writeFileSync(state.waves[0][0].note, 'OK')
  run('check', '1')
  write('code.js', 'let x = 2\n')
  assert.throws(() => run('accept', '1'), /Zmiany po weryfikacji/)
  run('check', '1')
  assert.deepEqual(run('accept', '1', 'Add code').next, [['final', 'finish']])
  const tip = git('rev-parse', '--short', 'HEAD')
  assert.ok(readFileSync(join(root, plan), 'utf8').includes(' — ' + tip))
  assert.equal(git('ls-files', '--', plan), '')
  assert.throws(() => run('final', 'finish'), /Nierozliczony/)
  finishGroup(run, 'shape', 'empty')
  finishGroup(run, 'polish+clarify', 'done')
  finishGroup(run, 'apply', 'done')
  finishGroup(run, 'verify', 'done')
  const finished = run('final', 'finish')
  assert.deepEqual(finished.next, [['final', 'review']])
  assert.match(finished.progress.at(-1), /review.*testy/)
  assert.equal(git('rev-parse', '--short', 'HEAD'), tip)
  finishGroup(run, 'review', 'empty')
  run('final', 'review')
  write('code.js', 'const x = 2\n')
  finishGroup(run, 'tests', 'done')
  run('final', 'tests')
  assert.equal(git('show', 'HEAD:code.js'), 'const x = 2')
  run('close')
})

test('plan CRLF bez normalizacji, spacje na końcu wiersza i zmiany w indeksie', t => {
  const { root, git, run, write } = repo(t)
  git('config', 'core.autocrlf', 'false')
  write(plan, single.replaceAll('\n', '\r\n'))
  git('commit', '-am', 'Use CRLF')
  const { state } = run('start', ...args)
  writeFileSync(state.waves[0][0].note, 'OK')
  write('example.txt', 'wrong  \r\n')
  assert.throws(() => run('check', '1'), /--check/)
  write('example.txt', 'right\r\n')
  run('check', '1')
  write('extra.txt', 'foreign change\r\n')
  git('add', 'extra.txt')
  assert.throws(() => run('accept', '1'), /Zmiany po weryfikacji/)
  run('check', '1')
  run('accept', '1')
  run('final', 'documents')
  assert.ok(!readFileSync(join(root, plan), 'utf8').replaceAll('\r\n', '').includes('\n'))
  assert.equal(git('config', '--default', 'unset', '--get', 'core.whitespace'), 'unset')
  run('close')
})

test('wznowienie po commicie uznaje wyłącznie zatwierdzone drzewo i rodzica', t => {
  const { git, run, write } = repo(t, true)
  const { state, dir } = startSingle({ run, write }, 'summary.txt')
  const { tree } = run('check', '1')
  const path = join(dir, 'state.json')
  state.pending = { n: 1, parent: state.head, tree, message: 'A', local: false }
  writeFileSync(path, JSON.stringify(state))
  write(plan, done(single, 1))
  git('commit', '-m', 'A')
  const tip = git('rev-parse', 'HEAD')
  assert.deepEqual(run('resume', 'agents-idle').next, [['final', 'documents']])
  assert.equal(git('rev-parse', 'HEAD'), tip)
  git('commit', '--allow-empty', '-m', 'other')
  writeFileSync(path, JSON.stringify(state))
  assert.throws(() => run('resume', 'agents-idle'), /rodzice/)
})
