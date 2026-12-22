import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { roles } from '../scripts/agent.mjs'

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
const green = { blocked: [], warnings: [], gaps: [] }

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
      if (keys.applied) return { ...empty, applied: [{ ...finding, file: 'app.js', line: 1 }], testCommand: 'npm test' }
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
