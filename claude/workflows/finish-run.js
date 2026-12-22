export const meta = {
  name: 'finish-run',
  description: 'Etapy skilli przeglądu z finish.json po kolei: równoległe analizy skilli etapu, scalenie i równoległe zastosowanie ✓ po rozłącznych plikach z weryfikacją i naprawą',
}

const { finish, scope, reviewAgent, where, fullTests = true } = args
const MAX_REPAIRS = 3
const FINDINGS_PER_APPLIER = 6

const SPLIT_AGENT = { model: 'sonnet', effort: 'medium' }
const LIGHT_AGENT = { model: 'sonnet', effort: 'low' }

const str = { type: 'string' }
const SKIPPED = {
  type: 'array',
  items: {
    type: 'object',
    properties: { skill: str, finding: str, reason: str, worthUserDecision: { type: 'boolean' } },
    required: ['skill', 'finding', 'reason', 'worthUserDecision'],
  },
}
const DECISIONS = {
  type: 'array',
  description: 'Decyzje podjęte bez użytkownika, które mógłby rozstrzygnąć inaczej',
  items: {
    type: 'object',
    properties: { decision: str, why: str, alternative: str },
    required: ['decision', 'why', 'alternative'],
  },
}
const MERGE_RESULT = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: { skill: str, text: str, files: { type: 'array', minItems: 1, items: str } },
        required: ['skill', 'text', 'files'],
      },
    },
    skipped: SKIPPED,
    decisions: DECISIONS,
  },
  required: ['findings', 'skipped', 'decisions'],
}
const ANALYSIS_RESULT = {
  type: 'object',
  properties: {
    ...MERGE_RESULT.properties,
    blocked: { type: 'array', items: str, description: 'Treść objęta przeglądem, której nie dało się przeczytać' },
    warnings: { type: 'array', items: str, description: 'Pominięta treść spoza przeglądu i niedostępne narzędzia zewnętrzne, z powodem' },
  },
  required: [...MERGE_RESULT.required, 'blocked', 'warnings'],
}
const APPLY_RESULT = {
  type: 'object',
  properties: {
    applied: {
      type: 'array',
      items: {
        type: 'object',
        properties: { skill: str, finding: str, file: str, line: { type: 'integer' } },
        required: ['skill', 'finding', 'file', 'line'],
      },
    },
    skipped: SKIPPED,
    decisions: DECISIONS,
  },
  required: ['applied', 'skipped', 'decisions'],
}
const parallelApplyResult = count => ({
  type: 'object',
  properties: {
    ...APPLY_RESULT.properties,
    outside: {
      type: 'array',
      items: { type: 'integer', minimum: 1, maximum: count },
      description: 'Numery N z nagłówków === N · /skill === wyników, które wymagają zmiany pliku spoza listy',
    },
  },
  required: [...APPLY_RESULT.required, 'outside'],
})
const SPLIT_RESULT = {
  type: 'object',
  properties: {
    tasks: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        properties: { focus: str, files: { type: 'array', items: str } },
        required: ['focus', 'files'],
      },
    },
  },
  required: ['tasks'],
}
const CHECK_RESULT = {
  type: 'object',
  properties: {
    gaps: { type: 'array', items: str, description: 'Każdy niespełniony punkt jako osobna pozycja; pusta, gdy wszystko się zgadza' },
    warnings: { type: 'array', items: str, description: 'Punkty, których nie dało się sprawdzić przez środowisko, z powodem' },
    blocked: { type: 'array', items: str, description: 'Poprawki, których nie dało się sprawdzić z braku dostępu, z powodem' },
  },
  required: ['gaps', 'warnings', 'blocked'],
}
const REPAIR_REPORT = {
  type: 'object',
  properties: {
    cause: { type: 'string', description: 'Przyczyna każdej pozycji, ustalona przed zmianami' },
    fixed: { type: 'array', items: str, description: 'Co naprawa zmieniła: pliki, zamknięte procesy, ustawienia' },
    falseAlarms: { type: 'array', items: str, description: 'Pozycje, które są fałszywym alarmem weryfikatora, każda z dowodem' },
    unresolved: { type: 'array', items: str, description: 'Czego nie dało się naprawić i dlaczego' },
  },
  required: ['cause', 'fixed', 'falseAlarms', 'unresolved'],
}

const withRepair = schema => ({
  ...schema,
  properties: { ...schema.properties, repair: REPAIR_REPORT },
  required: [...schema.required, 'repair'],
})

const checklist = []
const decisions = []
const applied = []
const skipped = []
const repairs = []

class Stop extends Error {
  constructor(step, gaps) {
    super(`${where} / ${step}: ${gaps.join(', ')}`)
    this.stop = { where, step, gaps }
  }
}

const NO_TESTS = 'Nie uruchamiaj build ani testów. Wykona je jeden weryfikator dopiero po wszystkich etapach.'

const runInPhase = (prompt, opts) => agent([scope.context, NO_TESTS, prompt].filter(Boolean).join('\n'), { ...opts, phase: where })

async function runAgent(step, label, prompt, opts) {
  const result = await runInPhase(prompt, { ...opts, label })
  if (!result) throw new Stop(step, [`brak wyniku: ${label}`])
  return result
}

const repairPrompt = (stepPrompt, previous, check) =>
  'Zmiany kroku są już w plikach. Napraw tylko wykazane braki i nie osłabiaj testów. Fałszywy alarm uzasadnij w repair.falseAlarms.\n' +
  `Braki:\n${check.gaps.map(g => `- ${g}`).join('\n') || '- brak'}\n` +
  `Blokady środowiska:\n${check.blocked.map(b => `- ${b}`).join('\n') || '- brak'}\n\n` +
  `Wynik kroku:\n${JSON.stringify(previous)}\n\n` +
  'Zwróć pełny zaktualizowany wynik kroku (poprzednie pozycje plus zmiany z naprawy) i raport naprawy w repair.\n\n' +
  `Zadanie kroku:\n${stepPrompt}`

const checkPrompt = (applied, repair) =>
  'Sprawdź każdą poprawkę w plikach bez edycji. Niespełnione punkty zgłoś w gaps, brak dostępu w blocked.\n' +
  (repair
    ? `Przed tą weryfikacją agent naprawczy zgłosił: ${JSON.stringify(repair)}. Pozycję z falseAlarms uznaj za spełnioną tylko wtedy, gdy sam potwierdzisz jej dowód.\n`
    : '') +
  `Każda pozycja applied jest widoczna w \`${scope.diffCommand}\` (lub w nieśledzonym pliku) w podanym pliku blisko podanej linii: ${JSON.stringify(applied)}`

async function verifyAndRepair(step, firstResult, prompt) {
  let result = firstResult
  let repair = null
  for (let round = 1; ; round++) {
    if (!result.applied.length) {
      checklist.push({ where, step, round, gaps: [], warnings: [] })
      return result
    }

    const check = await runAgent(step, `weryfikacja ${step}`, checkPrompt(result.applied, repair), { ...LIGHT_AGENT, schema: CHECK_RESULT })
    checklist.push({ where, step, round, gaps: check.gaps, warnings: check.warnings })
    if (!check.gaps.length && !check.blocked.length) return result

    const failures = [...check.gaps, ...check.blocked.map(b => `środowisko: ${b}`)]
    if (round > MAX_REPAIRS) throw new Stop(step, failures)

    log(`${where}: ${step} → naprawa ${round}`)
    const { repair: report, ...repaired } = await runAgent(step, `${step} naprawa`, repairPrompt(prompt, result, check), {
      ...reviewAgent,
      schema: withRepair(APPLY_RESULT),
    })
    result = repaired
    repair = report
    repairs.push({ where, step, round, ...report })
    if (!report.fixed.length && !report.falseAlarms.length) throw new Stop(step, [...failures, ...report.unresolved])
  }
}

const scopeFiles = scope.filesCommand
  ? `całe pliki z \`${scope.filesCommand}\``
  : `pliki z \`${scope.diffCommand} --name-only\` i \`git ls-files --others --exclude-standard\``

const splitPrompt = (step, splitByCategory) =>
  'Podziel analizę ' + step + ' na zadania. Przeczytaj SKILL.md każdego skilla etapu w ~/.claude/skills i zakres ' + scopeFiles + '. ' +
  (splitByCategory
    ? 'Gdy jeden analizator może przeczytać cały zakres, dziel po kategoriach obejmujących wszystkie pliki. ' +
      'Gdy zakres wymaga grup plików, dziel po powiązanych modułach. Każda grupa sprawdza wszystkie kategorie, także duplikację i granice z sąsiednimi modułami. '
    : 'Dziel po rozłącznych grupach plików. Każda grupa wykonuje wszystkie skille etapu. ') +
  'Łącznie pokryj każdy plik i każdą kategorię. Mały zakres to jedno zadanie. Tylko podział.'

const selection =
  'Usuń duplikaty, rozstrzygnij Konflikty wg ~/.claude/skills/_shared/report.md i zastosuj regułę wyboru ' + finish.rules +
  ' Bez edycji i pytań. W findings podaj wybrane wyniki ze skillem bez /, pełnym tekstem raportu z diffem ' +
  'i wszystkimi zmienianymi plikami względem repo. Uwzględnij też miejsca użycia zmienianych nazw. ' +
  'W skipped podaj pominięcia z powodem.'

const analyzePrompt = (step, task) =>
  'Przeczytaj SKILL.md każdego skilla etapu ' + step + ' w ~/.claude/skills. Przeprowadź analizy dla ' + scope.desc + '. ' +
  (task ? 'Zakres zadania ' + task.focus + '\n' + task.files.join('\n') + '\n' : 'Cały zakres (' + scopeFiles + '). ') +
  'Przeczytaj całą treść wymaganą przez każdy skill. W blocked zgłoś tylko treść objętą przeglądem, której nie dało się przeczytać. ' +
  'Pominiętą treść spoza przeglądu (np. niezmienioną część dużego pliku przy przeglądzie diffu) i niedostępne narzędzie zewnętrzne ' +
  'zgłoś w warnings z tym, czego przez to nie sprawdzono. ' + selection

const applyPrompt = (findings, files) =>
  `Zastosuj poniższe wyniki przeglądu dla zakresu "${scope.desc}". Nie pytaj użytkownika. ` +
  (files
    ? `Zmieniaj tylko pliki: ${files.join(', ')} — inne pliki zmieniają w tym czasie równolegli agenci. ` +
      'Wynik, który wymaga zmiany innego pliku, zostaw w całości niezastosowany i podaj w outside tylko numer N z jego nagłówka ' +
      '=== N · /skill ===, nie numer z treści wyniku, bez wpisu w skipped. '
    : '') +
  'Przed zmianą nazwy znajdź wszystkie odwołania, także w testach. Po edycji sprawdź każde pozostałe użycie starej nazwy w tym zakresie. ' +
  'W applied podaj każdy zastosowany wynik ze skillem bez /, plikiem i linią zmiany, w skipped każdy pominięty ze skillem bez / i powodem.\n\n' +
  findings.map((f, i) => `=== ${i + 1} · /${f.skill} ===\n${f.text}`).join('\n\n')

// Lowercasing may wrongly join two files; that only costs parallelism.
const fileKey = path => path.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()

// Parallel appliers must not edit the same file, so findings sharing a file stay in one task.
function splitByFiles(findings) {
  let groups = []
  for (const finding of findings) {
    const keys = finding.files.map(fileKey)
    const touching = groups.filter(g => keys.some(k => g.keys.has(k)))
    groups = groups.filter(g => !touching.includes(g))
    groups.push({
      keys: new Set([...keys, ...touching.flatMap(g => [...g.keys])]),
      findings: [...touching.flatMap(g => g.findings), finding],
    })
  }

  const tasks = Array.from({ length: Math.min(groups.length, Math.ceil(findings.length / FINDINGS_PER_APPLIER)) }, () => [])
  for (const group of groups.sort((a, b) => b.findings.length - a.findings.length)) {
    tasks.reduce((min, t) => (t.length < min.length ? t : min)).push(...group.findings)
  }
  return tasks
}

async function applyFindings(step, applyAgent, findings) {
  const tasks = splitByFiles(findings)
  log(`${where}: ${step} → agenci stosujący: ${tasks.length}`)
  // A lone applier collides with no one, so the file limit would only push findings out to a second agent.
  if (tasks.length === 1) return runAgent(step, `${step} zastosowanie`, applyPrompt(findings), { ...applyAgent, schema: APPLY_RESULT })

  const results = await parallel(
    tasks.map((task, i) => () =>
      runInPhase(applyPrompt(task, [...new Set(task.flatMap(f => f.files))]), {
        ...applyAgent,
        schema: parallelApplyResult(task.length),
        label: `${step} zastosowanie ${i + 1}`,
      }),
    ),
  )
  if (results.some(r => !r)) throw new Stop(step, ['agent stosujący nie zwrócił wyniku'])

  const outside = results.flatMap((r, i) => r.outside.map(n => tasks[i][n - 1]))
  if (outside.length) results.push(await runAgent(step, `${step} poza grupami`, applyPrompt(outside), { ...applyAgent, schema: APPLY_RESULT }))

  return {
    applied: results.flatMap(r => r.applied),
    skipped: results.flatMap(r => r.skipped),
    decisions: results.flatMap(r => r.decisions),
  }
}

function combineCategoryTasks(tasks) {
  const groups = new Map()
  for (const { focus, files } of tasks) {
    const key = JSON.stringify([...files].sort())
    const group = groups.get(key)
    if (group) group.focus += ' + ' + focus
    else groups.set(key, { focus, files })
  }
  // A single shared file set is an intentional category split across the whole scope.
  return groups.size === 1 ? tasks : [...groups.values()]
}

const stageName = ({ skills }) => skills.map(s => '/' + s).join(' + ')
const applierFor = ({ applyModel }) => (applyModel ? { ...reviewAgent, model: applyModel } : reviewAgent)

async function runStage(stage) {
  const { splitByCategory } = stage
  const step = stageName(stage)
  let tasks = [null]
  if (!args.small) {
    const split = await runAgent(step, step + ' podział', splitPrompt(step, splitByCategory), { ...SPLIT_AGENT, schema: SPLIT_RESULT })
    tasks = splitByCategory ? combineCategoryTasks(split.tasks) : split.tasks
  }
  const reports = await parallel(tasks.map(task => () => runInPhase(analyzePrompt(step, task), {
    ...reviewAgent, label: step + ' · ' + (task ? task.focus : 'całość'), schema: ANALYSIS_RESULT,
  })))
  if (reports.some(r => !r)) throw new Stop(step, ['analizator nie zwrócił raportu'])
  const blocked = reports.flatMap(r => r.blocked)
  if (blocked.length) throw new Stop(step, blocked)
  const warnings = reports.flatMap(r => r.warnings)
  if (warnings.length) checklist.push({ where, step: step + ' analiza', round: 1, gaps: [], warnings })
  function collectDecisionsAndSkipped(report) {
    decisions.push(...report.decisions.map(d => ({ where, step, ...d })))
    skipped.push(...report.skipped.filter(s => s.worthUserDecision).map(s => ({ where, ...s })))
  }
  for (const report of reports) collectDecisionsAndSkipped(report)
  const selected = reports.map(r => r.findings).filter(group => group.length)
  let findings = selected[0] ?? []
  if (selected.length > 1) {
    const merged = await runAgent(step, step + ' scalenie', 'Scal raporty ' + step + ' dla ' + scope.desc + '. ' + selection + '\n' +
      JSON.stringify(selected), { ...reviewAgent, schema: MERGE_RESULT })
    collectDecisionsAndSkipped(merged)
    findings = merged.findings
  }
  if (!findings.length) {
    checklist.push({ where, step, round: 1, gaps: [], warnings: [] })
    return
  }
  const firstResult = await applyFindings(step, applierFor(stage), findings)
  const result = await verifyAndRepair(step, firstResult, applyPrompt(findings))
  collectDecisionsAndSkipped(result)
  applied.push(...result.applied)
}

// A sub-workflow loads by name at call time, so a mid-run edit can break it; a Stop keeps the result.
async function runFullTests() {
  let result
  try {
    result = await workflow('tests-run', { scope, repairAgent: reviewAgent, where })
  } catch (err) {
    throw new Stop('pełne testy', [`błąd tests-run: ${err}`])
  }
  checklist.push(...result.checklist)
  repairs.push(...result.repairs)
  if (result.stop) throw new Stop(result.stop.step, result.stop.gaps)
}

// exec-plan runs one group per call and records the result itself.
if (args.job) {
  const { step, stage, name, task, findings, files, applied } = args.job
  const stageConfig = finish.stages.find(s => s.skills.join('+') === stage)
  const label = [...new Set([stage, step, name])].join(' · ')
  if (step === stage) return runAgent(stage, label, analyzePrompt(stageName(stageConfig), task),
    { ...reviewAgent, schema: ANALYSIS_RESULT })
  if (step === 'apply') return runAgent(stage, label, applyPrompt(findings, files), {
    ...applierFor(stageConfig), schema: files ? parallelApplyResult(findings.length) : APPLY_RESULT,
  })
  if (step === 'verify') return runAgent(stage, label, checkPrompt(applied), { ...LIGHT_AGENT, schema: CHECK_RESULT })
  throw new Error('Nieznany podetap ' + step)
}

let stop = null
try {
  for (const stage of finish.stages) await runStage(stage)
  if (fullTests && applied.length) await runFullTests()
} catch (err) {
  if (!(err instanceof Stop)) throw err
  stop = err.stop
}
return { stop, checklist, decisions, applied, skipped, repairs }
