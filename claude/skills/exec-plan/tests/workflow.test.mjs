import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { roles } from '../scripts/agent.mjs'
import { enterFinal, registerGroups, begin, recordResult, repair, summary, interrupt } from '../scripts/progress.mjs'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const config = {
  roles: roles('claude', 'fable', 'high', 'opus', 'medium'),
  plan: '/repo/plans/a.md', context: 'Pomiń plik A', mergeBase: 'abc',
  progress: ['F1 · A · done · 1234567', 'F2 · B · phase'],
  finish: JSON.parse(read('../../finish/finish.json')),
}
const tasks = [1, 2].map(n => ({ n, name: 'Faza ' + n, cwd: '/repo/' + n, context: 'zakres ' + n }))
const logged = []

// The Workflow runtime evaluates the body with top-level await and return.
function simulate(args, agent, name = 'exec-plan-run') {
  const script = read('../../../workflows/' + name + '.js').replace('export const meta', 'const meta')
  const AsyncFunction = (async () => {}).constructor
  const body = new AsyncFunction('args', 'agent', 'parallel', 'workflow', 'log', script)
  return body(args, agent, jobs => Promise.all(jobs.map(run => run())),
    (child, input) => simulate(input, agent, child), line => logged.push(line))
}

test('niezależne fazy ruszają równolegle, blokada nie gubi drugiego wyniku', async () => {
  const active = []
  const result = await simulate({ ...config, step: 'phase', tasks }, async (prompt, opts) => {
    assert.equal(opts.model, 'fable')
    assert.equal(opts.effort, 'high')
    active.push(opts.label)
    await Promise.resolve()
    assert.equal(active.length, 2)
    if (prompt.includes('/repo/1')) throw new Error('wybór użytkownika')
    return 'notatka'
  })
  assert.match(result[0].blocked, /wybór użytkownika/)
  assert.deepEqual(result[1], { n: 2, result: 'notatka' })
  assert.equal(logged[0], 'Przebieg: ' + config.progress.join(' | '))
})

test('niepełny raport pass dostaje jedno uzupełnienie brakujących ID', async () => {
  const check = id => ({ id, evidence: 'dowód ' + id })
  const prompts = []
  const [{ result }] = await simulate({
    ...config, step: 'verify',
    tasks: [{ ...tasks[0], packet: '/git/check-1.json', required: ['diff', 'scope', 'tests'] }],
  }, async prompt => {
    prompts.push(prompt)
    const ids = prompts.length === 1 ? ['tests'] : ['diff', 'scope', 'tests']
    return { n: 1, status: 'pass', tree: 'abc', checks: ids.map(check) }
  })
  assert.equal(prompts.length, 2)
  assert.ok(prompts[0].includes('"required":["diff","scope","tests"]'))
  assert.match(prompts[1], /pominął pozycje diff, scope\./)
  assert.equal(result.checks.length, 3)
})

test('kontrola fazy i integracji, brak pakietu i przerwany agent', async () => {
  for (const step of ['verify', 'verify-resolution']) {
    const input = tasks.map(t => ({ ...t, packet: '/git/check-' + t.n + '.json', required: ['diff'] }))
    const checked = await simulate({ ...config, step, tasks: input }, async (prompt, opts) => {
      assert.equal(opts.model, 'sonnet')
      assert.equal(opts.effort, 'medium')
      assert.ok(opts.schema.required.includes('checks'))
      if (prompt.includes('/git/check-1.json')) return { n: 1, status: 'blocked', tree: 'abc', checks: [] }
      return null
    })
    assert.equal(checked[0].result.status, 'blocked')
    assert.ok(checked[1].blocked)
    const missing = await simulate({ ...config, step, tasks }, () => assert.fail())
    assert.ok(missing.every(t => t.blocked))
  }
})

test('dokumenty i pusty przegląd uruchamiają po jednym recenzencie, regresja dwóch', async () => {
  for (const step of ['documents', 'review']) {
    let count = 0
    await simulate({ ...config, step }, async (_, opts) => {
      assert.equal(opts.model, 'opus')
      count++
      return { findings: [], blocked: [], warnings: [] }
    })
    assert.equal(count, 1)
    await assert.rejects(simulate({ ...config, step }, async () => null), /Brak wyniku: Przegląd/)
  }
  const found = { findings: ['usterka'], blocked: [], warnings: ['brak testu okna'] }
  const fixes = await simulate({ ...config, step: 'review' }, async (_, opts) => opts.schema ? found : 'naprawiono')
  assert.equal(fixes.fixes, 'naprawiono')
  assert.equal(fixes.stop, undefined)
  assert.deepEqual(fixes.warnings, found.warnings)
  const incomplete = await simulate({ ...config, step: 'review' }, async () =>
    ({ findings: [], blocked: ['brak diffu'], warnings: [] }))
  assert.deepEqual(incomplete.stop.gaps, ['brak diffu'])
  await assert.rejects(simulate({ ...config, step: 'review' }, async (_, opts) => opts.schema ? found : null),
    /Brak wyniku: Weryfikacja i naprawa/)
})

const empty = { findings: [], decisions: [], skipped: [], blocked: [], warnings: [] }
const finding = { skill: 'polish', text: 'skróć', files: ['app.js'] }
const green = { blocked: [], warnings: [], gaps: [], failedTests: [], retried: [], buildFailedBeforeTests: false }

test('mały finish bez wyników pomija podział, scalanie, zmiany i testy etapu', async () => {
  const calls = []
  const result = await simulate({ ...config, step: 'finish', small: true }, async (_, opts) => {
    calls.push(opts.label)
    return empty
  })
  assert.equal(result.stop, null)
  assert.equal(calls.length, 2)
  assert.equal(result.checklist.length, 2)
  const blocked = await simulate({ ...config, step: 'finish', small: true }, async () =>
    ({ ...empty, blocked: ['brak dostępu'] }))
  assert.deepEqual(blocked.stop.gaps, ['brak dostępu'])
  const warned = await simulate({ ...config, step: 'finish', small: true }, async () =>
    ({ ...empty, warnings: ['Context7 niedostępny'] }))
  assert.equal(warned.stop, null)
  assert.equal(warned.checklist.filter(c => c.warnings.includes('Context7 niedostępny')).length, 2)
})

test('shape łączy kategorie w grupach plików, zachowuje podział dla całego zakresu', async () => {
  for (const count of [1, 10]) {
    const groups = Array.from({ length: count }, (_, i) => [i + '.js', i + '.test.js'])
    const analyses = []
    const result = await simulate({ ...config, step: 'finish' }, async (prompt, opts) => {
      if (opts.schema.properties.tasks) return { tasks: groups.flatMap(files => [
        { focus: 'K1', files }, { focus: 'K2', files: [...files].reverse() },
      ]) }
      if (opts.label.includes('shape')) analyses.push(prompt)
      return empty
    })
    assert.equal(result.stop, null)
    assert.equal(analyses.length, count === 1 ? 2 : count)
    for (const files of groups) {
      for (const category of ['K1', 'K2']) {
        assert.equal(analyses.filter(p => p.includes(category) && files.every(f => p.split('\n').includes(f))).length, 1)
      }
    }
  }
})

test('wspólny podział polish i clarify, scalanie tylko kilku raportów i ponowna kontrola', async () => {
  for (const count of [1, 2]) {
    const calls = []
    const result = await simulate({ ...config, step: 'finish' }, async (prompt, opts) => {
      assert.ok(prompt.includes(config.context) && prompt.includes(config.plan))
      calls.push(opts)
      const keys = opts.schema.properties
      if (keys.tasks) return { tasks: [{ focus: 'A', files: ['app.js'] }, { focus: 'B', files: ['foo.js'] }] }
      if (keys.gaps) return green
      if (keys.applied) return { ...empty, applied: [{ ...finding, file: 'app.js', line: 1 }] }
      if (opts.label.includes('shape') || (count === 1 && opts.label.endsWith(' · B'))) return empty
      return { ...empty, findings: [finding] }
    })
    assert.equal(result.stop, null)
    assert.equal(result.applied.length, 1)
    assert.equal(calls.filter(c => c.schema.properties.tasks).length, 2)
    assert.equal(calls.filter(c => c.schema.properties.findings && !c.schema.properties.blocked).length, count - 1)
    assert.equal(calls.find(c => c.schema.properties.applied).model, 'sonnet')
    assert.equal(calls.filter(c => c.schema.properties.gaps).length, 1)
  }
})

test('pełne testy są osobnym krokiem po przeglądzie', async () => {
  const result = await simulate({ ...config, step: 'tests' }, async (prompt, opts) => {
    assert.ok(prompt.includes(config.context) && prompt.includes(config.plan))
    assert.equal(opts.model, 'sonnet')
    return green
  })
  assert.equal(result.stop, null)
  assert.equal(result.checklist.length, 1)
})

test('grupy Workflow mają tokeny, osobne poprawki i kontrolę bez testów', async () => {
  const state = { running: true, waves: [], tracking: { sequence: 0 } }
  enterFinal(state, 'finish')
  const { tracking } = state
  for (const [step, response, outcome] of [
    ['shape', { ...empty, findings: [finding] }, 'done'],
    ['apply', { applied: [finding] }, 'done'],
    ['verify', green, 'done'],
    ['polish+clarify', empty, 'empty'],
  ]) {
    registerGroups(state, step, 'menu')
    begin(state, '1')
    const token = tracking.groups[0].token
    const args = { ...config, step: 'finish', tracking, token, input: { findings: [finding], applied: [finding] } }
    const reply = await simulate(args, async prompt => {
      assert.match(prompt, /Nie uruchamiaj build ani testów/)
      return response
    })
    assert.equal(reply.outcome, outcome)
    assert.equal(reply.token, token)
    assert.match(logged.at(-1), /menu/)
    recordResult(state, token, outcome)
    await assert.rejects(simulate(args, assert.fail), /Nieaktywna grupa/)
  }
  assert.equal(tracking.step, 'ready')
})

test('exec-plan: po awarii i naprawie ponawia wyłącznie zapisane ID', async () => {
  const state = { running: true, waves: [], tracking: { sequence: 0 } }
  enterFinal(state, 'tests')
  registerGroups(state, 'tests', 'suite')
  const { tracking } = state
  async function runGroup(answer, pattern) {
    begin(state, '1')
    const token = tracking.groups[0].token
    const reply = await simulate({ ...config, tracking, token, step: 'tests' }, async prompt => {
      assert.match(prompt, pattern)
      return answer
    })
    assert.ok(!reply.error, reply.error)
    const ids = reply.result.failedTests ?? reply.result.checklist?.[0].retried ?? []
    if (ids.length && reply.outcome === 'done') assert.throws(() => recordResult(state, token, 'done', 'other'), /zakres/)
    recordResult(state, token, reply.outcome, ...ids)
  }
  await runGroup({ ...green, gaps: ['x'], failedTests: ['test.x'] }, /pełny zestaw/)
  assert.match(summary(state), /test.x.*błąd/)
  repair(state)
  registerGroups(state, 'repair', 'naprawa')
  await runGroup('ok', /Nie uruchamiaj testów/)
  begin(state, '1')
  interrupt(state)
  await runGroup({ ...green, retried: ['test.x'] }, /wyłącznie testy o ID \["test.x"\]/)
  assert.equal(tracking.step, 'ready')
})

test('samodzielny finish: jedna pełna próba po obu etapach, ponowienie maleje', async () => {
  const prompts = []
  const rounds = [
    { failedTests: ['A', 'B'], retried: [] },
    { failedTests: ['B'], retried: ['A', 'B'] },
    { failedTests: [], retried: ['B'] },
  ]
  const run = await simulate({ ...config, small: true, where: 'finish', scope: { desc: 'diff' }, reviewAgent: {} },
    async (prompt, opts) => {
      const schema = opts.schema.properties
      if (schema.failedTests) {
        const round = rounds[prompts.length]
        prompts.push(prompt)
        return { ...green, ...round, gaps: round.failedTests }
      }
      assert.match(prompt, /Nie uruchamiaj build ani testów/)
      if (schema.fixed) return { fixed: ['OK'], falseAlarms: [], unresolved: [] }
      if (schema.findings) return { ...empty, findings: [finding] }
      if (schema.applied) return { ...empty, applied: [finding] }
      return green
    }, 'finish-run')
  assert.equal(run.stop, null)
  assert.equal(run.applied.length, 2)
  assert.equal(prompts.filter(p => p.includes('pełny zestaw')).length, 1)
  assert.match(prompts[1], /\["A","B"\]/)
  assert.match(prompts[2], /\["B"\]/)
})

test('brak filtra lub nadmiarowe ID zatrzymują ponowienie', async () => {
  for (const answer of [{ ...green, blocked: ['brak filtra'] }, { ...green, retried: ['A', 'B'] }]) {
    const run = await simulate({ scope: {}, where: 'test', failedTests: ['B'] }, async () => answer, 'tests-run')
    assert.ok(run.stop)
  }
})

test('Workflow pokazuje drzewo z ostatniego RUN w /workflows', async () => {
  const progressTree = '[exec-plan]\n`-- [>>] F1  agent01'
  const index = logged.length
  await simulate({ ...config, step: 'phase', tasks, progressTree }, async () => 'OK')
  assert.equal(logged[index], progressTree)
})

test('build przerwany przed ponowieniem nie kasuje ID ani nie wznawia pełnego zestawu', async () => {
  const prompts = []
  const result = await simulate({ scope: { desc: 'zakres' }, where: 'test', failedTests: ['case.A'] },
    async (prompt, opts) => {
      prompts.push(prompt)
      if (opts.schema.properties.fixed) return { fixed: ['build'], falseAlarms: [], unresolved: [] }
      if (prompts.length === 1) return { ...green, gaps: ['kompilacja'], buildFailedBeforeTests: true }
      return { ...green, retried: ['case.A'] }
    }, 'tests-run')
  assert.equal(result.stop, null)
  assert.equal(prompts.length, 3)
  for (const prompt of prompts) assert.match(prompt, /case\.A/)
  assert.match(prompts[1], /Nie uruchamiaj build ani testów/)
  assert.match(prompts[2], /wyłącznie testy o ID/)
})

test('naprawa exec-plan dostaje zapisane ID również bez nazw w gaps', async () => {
  const tracking = { stage: 'tests', step: 'repair', groups: [{ name: 'kod', token: '3', status: 'running' }], failedTests: ['case.A'] }
  const reply = await simulate({ ...config, tracking, token: '3', step: 'tests' }, async prompt => {
    assert.match(prompt, /case\.A/)
    return 'ok'
  })
  assert.equal(reply.outcome, 'done', reply.error)
})
