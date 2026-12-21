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
    testCommand: { type: 'string', description: 'Komenda build i pełnego zestawu testów; pusta, gdy repo ich nie ma' },
  },
  required: ['applied', 'skipped', 'decisions', 'testCommand'],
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
    blocked: { type: 'array', items: str, description: 'Build lub testy, których nie dało się uruchomić przez środowisko, z powodem' },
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
    super(`${where} / ${step}`)
    this.stop = { where, step, gaps }
  }
}

const runInPhase = (prompt, opts) => agent(scope.context ? scope.context + '\n' + prompt : prompt, { ...opts, phase: where })

async function runAgent(step, label, prompt, opts) {
  const result = await runInPhase(prompt, { ...opts, label })
  if (!result) throw new Stop(step, [`brak wyniku: ${label}`])
  return result
}

const NO_TESTS = 'Nie uruchamiaj build ani testów, nawet jeśli reguły lub skill tak każą — zrobi to weryfikator. W testCommand podaj tylko komendę.'

const LOCKED_OUTPUT =
  'Gdy build pada, bo plik wyjściowy trzyma działający proces, postąp wg sekcji "Zablokowany plik wyjściowy" w ~/.claude/skills/_shared/tests.md.'

const repairPrompt = (stepPrompt, previous, check) =>
  'Weryfikacja kroku nie przeszła. Jesteś agentem naprawczym. Drzewo zawiera już zmiany kroku, więc nie zaczynaj od nowa.\n' +
  'Przy każdej pozycji najpierw ustal przyczynę: kod, środowisko czy fałszywy alarm weryfikatora. Potem usuń przyczynę. ' +
  'Nie wyłączaj, nie pomijaj i nie osłabiaj testów ani nie zmieniaj zakresu kroku. ' +
  'Build, lint i testy dotknięte zmianą wg ~/.claude/skills/_shared/tests.md, nie pełny zestaw, uruchamiaj, żeby zbadać problem i sprawdzić naprawę, także gdy zadanie kroku tego zabrania. ' +
  `Fałszywy alarm zostaw bez zmian i podaj dowód w repair.falseAlarms. ${LOCKED_OUTPUT}\n\n` +
  `Braki:\n${check.gaps.map(g => `- ${g}`).join('\n') || '- brak'}\n` +
  `Blokady środowiska:\n${check.blocked.map(b => `- ${b}`).join('\n') || '- brak'}\n\n` +
  `Wynik kroku:\n${JSON.stringify(previous)}\n\n` +
  'Zwróć pełny zaktualizowany wynik kroku (poprzednie pozycje plus zmiany z naprawy) i raport naprawy w repair.\n\n' +
  `Zadanie kroku:\n${stepPrompt}`

const testsCheck = (r, changedFiles) =>
  r.testCommand
    ? `Dobierz build, lint i testy dotknięte zmianami tego kroku (${changedFiles}) wg ~/.claude/skills/_shared/tests.md i uruchom je — muszą przejść. ` +
      'Zawęź pełny zestaw ' + r.testCommand + ', chyba że repo lub plan wymaga pełnego przebiegu na tym etapie. ' +
      `Przy błędzie podaj komendę, nieprzechodzące testy i kluczowy fragment komunikatu. ${LOCKED_OUTPUT}`
    : 'Wykonawca twierdzi, że repo nie ma build ani testów. Sprawdź to w CLAUDE.md, AGENTS.md i konfiguracji repo. ' +
      'Build to tu kompilacja i testy, które sprawdzają kod. Budowanie obrazu kontenera lub paczki (Dockerfile, docker compose) się nie liczy, ' +
      'chyba że CLAUDE.md lub AGENTS.md każe nim sprawdzać zmiany.'

const checkPrompt = (points, repair) =>
  'Weryfikacja faktów. Nie zmieniaj żadnych plików i niczego nie naprawiaj. Każdy niespełniony punkt zgłoś jako osobną pozycję gaps. ' +
  'Build albo testy, których nie da się uruchomić z powodu środowiska (np. brak Dockera dla testów integracyjnych), zgłoś w blocked, nie w warnings: bez nich zmian nie uznajemy za sprawdzone. ' +
  'Testy, których nie uruchomiono, bo build pada przez kod, to gap, nie blocked. Demona Dockera sprawdzaj przez `docker info --format "{{.ServerVersion}}"`: wersja znaczy, że działa (początek pełnego `docker info` to tylko sekcja Client). ' +
  'Inny punkt, którego nie da się sprawdzić z powodu środowiska (brak narzędzia, usługi lub demona), zgłoś w warnings, nie w gaps.\n' +
  (repair
    ? `Przed tą weryfikacją agent naprawczy zgłosił: ${JSON.stringify(repair)}. Pozycję z falseAlarms uznaj za spełnioną tylko wtedy, gdy sam potwierdzisz jej dowód.\n`
    : '') +
  points.map((p, i) => `${i + 1}. ${p}`).join('\n')

async function verifyAndRepair(step, firstResult, prompt, pointsFor) {
  let result = firstResult
  let repair = null
  for (let round = 1; ; round++) {
    const points = pointsFor(result)
    if (!points.length) {
      checklist.push({ where, step, round, gaps: [], warnings: [] })
      return result
    }

    const check = await runAgent(step, `weryfikacja ${step}`, checkPrompt(points, repair), { ...LIGHT_AGENT, schema: CHECK_RESULT })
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
    // Nothing changed, so the next verification would fail the same way.
    if (!report.fixed.length && !report.falseAlarms.length) throw new Stop(step, [...failures, ...report.unresolved])
  }
}

// A path scope reviews whole files, so its file list cannot come from the diff.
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
  `Zastosuj poniższe wyniki przeglądu dla zakresu "${scope.desc}". ${NO_TESTS} Nie pytaj użytkownika. ` +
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
    testCommand: results.map(r => r.testCommand).find(Boolean) ?? '',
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

async function runStage({ skills, applyModel, splitByCategory }) {
  const step = skills.map(s => '/' + s).join(' + ')
  const tasks = args.small ? [null] : (await runAgent(step, step + ' podział', splitPrompt(step, splitByCategory),
    { ...SPLIT_AGENT, schema: SPLIT_RESULT })).tasks
  const analyses = splitByCategory && !args.small ? combineCategoryTasks(tasks) : tasks
  const reports = await parallel(analyses.map(task => () => runInPhase(analyzePrompt(step, task), {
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
  const applyAgent = applyModel ? { ...reviewAgent, model: applyModel } : reviewAgent
  const firstResult = await applyFindings(step, applyAgent, findings)
  const result = await verifyAndRepair(step, firstResult, applyPrompt(findings), r =>
    r.applied.length
      ? [
          `Każda pozycja applied jest widoczna w \`${scope.diffCommand}\` (lub w nieśledzonym pliku) w podanym pliku blisko podanej linii: ${JSON.stringify(r.applied)}`,
          testsCheck(r, [...new Set(r.applied.map(a => a.file))].join(', ')),
        ]
      : [],
  )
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

let stop = null
try {
  for (const stage of finish.stages) await runStage(stage)
  if (fullTests && applied.length) await runFullTests()
} catch (err) {
  if (!(err instanceof Stop)) throw err
  stop = err.stop
}
return { stop, checklist, decisions, applied, skipped, repairs }
