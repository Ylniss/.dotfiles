import { readFileSync } from 'node:fs'

const finishStages = JSON.parse(readFileSync(new URL('../../finish/finish.json', import.meta.url))).stages
  .map(stage => stage.skills.join('+'))
const titles = { apply: 'poprawki', verify: 'weryfikacja', review: 'review', tests: 'testy',
  documents: 'dokumenty', repair: 'naprawa', ready: 'do zatwierdzenia' }
const finalStages = [...finishStages, 'review', 'tests']
export const checkSteps = ['phase', 'verify', 'resolve', 'verify-resolution']
const label = key => titles[key] ?? key.replaceAll('+', ' + ')
const clean = value => value.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, ' ')

export function enterFinal(state, step) {
  state.final = step
  if (!state.tracking) return
  const stage = step === 'finish' ? finishStages[0] : step
  state.tracking = { sequence: state.tracking.sequence, stage, step: stage }
}

function activeTracking(state) {
  if (state.pending || !state.final || state.final === 'done' || !state.tracking)
    throw new Error('Brak aktywnego finału')
  return state.tracking
}

export function registerGroups(state, step, ...names) {
  const track = activeTracking(state)
  if (step !== track.step || ['ready', 'documents'].includes(step) || track.groups) throw new Error('Niedostępny podetap ' + step)
  names = names.map(name => name.trim())
  if (!names.length || names.some(name => !name) || new Set(names).size !== names.length)
    throw new Error('Podaj różne niepuste nazwy grup')
  if (step === 'tests' && names.length !== 1) throw new Error('Jeden przebieg testów')
  track.groups = names.map(name => ({ name, status: 'waiting' }))
}

export function begin(state, ...numbers) {
  const track = activeTracking(state)
  const selected = numbers.map(number => track.groups?.[Number(number) - 1])
  if (!numbers.length || new Set(selected).size !== numbers.length ||
      selected.some(g => !g || !['waiting', 'failed', 'blocked'].includes(g.status) ||
        (g.status === 'failed' && ['verify', 'tests'].includes(track.step))))
    throw new Error('Nieprawidłowa lub zajęta grupa')
  for (const group of selected) {
    group.token = String(++track.sequence)
    delete group.agent
    group.status = 'running'
  }
}

export function assign(state, ...pairs) {
  if (!pairs.length || pairs.length % 2) throw new Error('Podaj pary faza lub token i nazwa agenta')
  for (let i = 0; i < pairs.length; i += 2) {
    const key = pairs[i]
    const target = state.final
      ? activeTracking(state).groups?.find(g => g.token === key && g.status === 'running')
      : currentWave(state)?.find(p => 'F' + p.n === key && checkSteps.includes(p.step))
    if (!target || !pairs[i + 1].trim()) throw new Error('Nieaktywne zadanie lub brak agenta ' + key)
    target.agent = pairs[i + 1].trim()
  }
}

function nextStep({ step, stage }) {
  if (step === 'repair') return stage === 'tests' ? 'tests' : 'verify'
  if (step === 'apply' && stage !== 'review') return 'verify'
  if (step === stage && (finishStages.includes(stage) || stage === 'review')) return 'apply'
}

function advance(track) {
  const { step, stage, groups } = track
  const empty = groups.every(g => g.status === 'empty')
  const target = nextStep(track)
  track.last = { stage, step, count: groups.length, groups }
  delete track.groups
  if (step === 'repair') {
    track.step = target
    track.groups = track.retry
    delete track.retry
    return
  }
  if (target && !empty) {
    track.step = target
    return
  }
  const next = finishStages.includes(stage) && finishStages[finishStages.indexOf(stage) + 1]
  if (next) track.stage = track.step = next
  else track.step = 'ready'
}

export function checkRetry(expected, actual) {
  if (!Array.isArray(actual) || actual.length !== expected.length || expected.some(id => !actual.includes(id)))
    throw new Error('Niezgodny zakres ponowienia testów')
}

export function recordFailed(target, ids) {
  if (!ids.length || ids.some(id => !id.trim() || (target.failedTests && !target.failedTests.includes(id))))
    throw new Error('Wymagane ID nieudanych testów z bieżącego zakresu')
  target.failedTests = [...new Set(ids)]
}

export function recordResult(state, token, outcome, ...testIds) {
  const track = activeTracking(state)
  const group = track.groups?.find(g => ['running', 'returned'].includes(g.status) && g.token === token)
  if (!group || !['returned', 'done', 'empty', 'failed', 'blocked', 'build-failed'].includes(outcome))
    throw new Error('Nieaktualna próba lub nieprawidłowy wynik grupy')
  if (outcome === 'build-failed' && track.step !== 'tests') throw new Error('To nie jest build końcowy')
  if (outcome === 'empty' && ![...finishStages, 'review', 'apply'].includes(track.step))
    throw new Error('Ten krok wymaga potwierdzenia')
  if (track.step === 'tests' && outcome === 'done' && track.failedTests) {
    checkRetry(track.failedTests, testIds)
  } else if (outcome === 'failed' && track.step === 'tests') {
    recordFailed(track, testIds)
  } else if (testIds.length) throw new Error('Nieoczekiwane ID testów')
  group.status = outcome === 'build-failed' ? 'failed' : outcome
  if (track.groups.every(g => ['done', 'empty'].includes(g.status))) advance(track)
}

// An agent.mjs launched before the result command absorbed returned can still be running.
export function returned(state, token, outcome) {
  if (!['returned', 'blocked'].includes(outcome)) throw new Error('Nieprawidłowy wynik CLI')
  recordResult(state, token, outcome)
}

export function repair(state) {
  const track = activeTracking(state)
  if (!['verify', 'tests'].includes(track.step) || !track.groups?.some(g => g.status === 'failed') ||
      track.groups.some(g => !['failed', 'done'].includes(g.status)))
    throw new Error('Najpierw odbierz wyniki kontroli')
  track.retry = track.groups.filter(g => g.status === 'failed').map(({ name }) => ({ name, status: 'waiting' }))
  track.step = 'repair'
  delete track.groups
}

export function interrupt(state) {
  for (const phase of currentWave(state) ?? []) delete phase.agent
  for (const group of state.tracking?.groups ?? []) {
    if (group.status !== 'running') continue
    group.status = 'waiting'
    delete group.agent
    delete group.token
  }
}

function finalLine(state) {
  const { step, stage, groups = [], failedTests, last } = state.tracking
  const parts = ['Finał', label(stage)]
  if (stage !== step) parts.push(label(step))
  if (failedTests && step !== 'ready') parts.push('tylko ' + failedTests.join(', '))
  if (groups.length) {
    const names = status => groups.filter(g => g.status === status).map(g => g.name)
    parts.push('grupy ' + (names('done').length + names('empty').length) + '/' + groups.length)
    for (const [status, title] of [['running', 'trwa'], ['returned', 'do oceny'], ['failed', 'błąd'], ['blocked', 'blokada'], ['waiting', 'czeka']]) {
      const list = names(status)
      if (list.length) parts.push(title + ' ' + list.join(', '))
    }
  } else {
    if (last) parts.push(label(last.step) + ' ' + last.count + '/' + last.count)
    if (step !== 'ready' && step !== 'documents') parts.push('czeka na grupy')
  }
  const rest = finalStages.slice(finalStages.indexOf(stage) + 1)
  const target = step !== stage && nextStep(state.tracking)
  if (target) rest.unshift(target)
  if (finishStages.includes(step)) rest.unshift('ew. poprawki i weryfikacja')
  if (stage !== 'documents' && rest.length) parts.push('dalej ' + rest.map(label).join(' → '))
  return parts.join(' · ')
}

export function currentWave(state) {
  return state.waves.find(wave => wave.some(p => p.step !== 'done'))
}

function phaseStep(p) {
  if (!p.failedTests) return p.step
  return (p.repairing ? 'naprawa ' : 'ponowna weryfikacja ') + p.failedTests.join(', ')
}

function describe(state) {
  const phases = state.waves.flat()
  const wave = currentWave(state)
  if (state.pending) return 'Commit ' + (state.pending.n ? 'F' + state.pending.n : 'finału')
  if (state.final === 'done') return 'Plan ukończony'
  if (state.final) return state.tracking ? finalLine(state) : 'Finał · ' + state.final
  if (!wave) return 'Przygotowanie finału'
  const active = wave.filter(p => p.step !== 'done')
  const later = phases.filter(p => p.step !== 'done' && !active.includes(p))
  const done = phases.length - active.length - later.length
  return 'Fazy ' + done + '/' + phases.length + ' · ' +
    active.map(p => 'F' + p.n + ' ' + p.name + ' · ' + phaseStep(p)).join(' | ') +
    ' · dalej ' + [...later.map(p => 'F' + p.n), 'finał'].join(', ')
}

export function summary(state) {
  const line = (state.running ? '' : state.preview ? 'Podgląd · ' : 'Wstrzymano · ') + describe(state)
  return clean(line)
}

export function progress(state) {
  const active = currentWave(state)
  const phases = state.waves.flatMap(wave => wave.map(p => {
    const status = p.step === 'done' ? 'done · ' + p.tip.slice(0, 7) : wave === active ? p.step : 'czeka'
    return 'F' + p.n + ' · ' + p.name + ' · ' + status
  }))
  if (!state.tracking) return state.final ? [...phases, 'Finał · ' + state.final] : phases
  return [...phases, summary(state)]
}

const markers = { done: 'OK', empty: 'OK', running: '>>', waiting: '..', returned: '??', failed: '!!', blocked: '!!' }
const details = { returned: 'do oceny', failed: 'błąd', blocked: 'blokada', empty: 'bez zmian' }

function branches(nodes) {
  return nodes.flatMap(([title, children = []], index) => {
    const last = index === nodes.length - 1
    return [(last ? '`-- ' : '+-- ') + clean(title),
      ...branches(children).map(line => (last ? '    ' : '|   ') + line)]
  })
}

function groupTree({ stage, step, groups }) {
  const count = groups.filter(g => ['done', 'empty'].includes(g.status)).length
  const children = groups.map(g => {
    const owner = g.agent ?? (g.token ? 'próba ' + g.token : '')
    return [[`[${markers[g.status]}]`, owner, g.name, details[g.status]].filter(Boolean).join('  ')]
  })
  const title = step === stage && finishStages.includes(stage) ? 'analiza' : label(step)
  return [`${title} ${count}/${groups.length}`, children]
}

export function progressTree(state) {
  const active = currentWave(state)
  const nodes = state.waves.flatMap(wave => wave.map(p => {
    const done = p.step === 'done'
    const marker = done ? 'OK' : wave === active && state.running && p.agent ? '>>' : '..'
    const detail = done ? p.tip.slice(0, 7) : wave === active ? phaseStep(p) : 'czeka'
    return [[`[${marker}] F${p.n}`, p.name, detail, p.agent].filter(Boolean).join('  ')]
  }))
  const track = state.tracking
  if (state.pending) nodes.push([(state.running ? '[>>] ' : '[..] ') + describe(state)])
  else if (!state.final || !track || state.final === 'done') {
    nodes.push([state.final === 'done' ? '[OK] finał' : state.final ? '[>>] ' + state.final : '[..] finał'])
  } else {
    const stages = track.stage === 'documents' ? ['documents'] : finalStages
    const index = stages.indexOf(track.stage)
    for (const [i, stage] of stages.entries()) {
      const current = i === index
      const children = []
      if (track.last?.stage === stage) children.push(groupTree(track.last))
      if (current && track.groups) children.push(groupTree(track))
      if (current && !track.groups && track.step !== stage) children.push(['[..] ' + label(track.step)])
      const marker = i < index || (current && track.step === 'ready') ? 'OK' :
        current && state.running ? '>>' : '..'
      nodes.push([`[${marker}] ${label(stage)}`, children])
    }
  }
  const heading = state.preview ? 'podgląd' : !state.running ? 'wstrzymano' : state.final ? 'finał' : 'fazy'
  if (track?.failedTests && track.step !== 'ready') nodes.push(['Tylko ID ' + track.failedTests.join(', ')])
  return ['[exec-plan] ' + heading, ...branches(nodes)].join('\n')
}
