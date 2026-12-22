export const meta = {
  name: 'tests-run',
  description: 'Pełny zestaw raz na koniec. Po naprawie ponawia tylko nieudane testy.',
}

const { scope, repairAgent, where } = args
const MAX_REPAIRS = 3

const LIGHT_AGENT = { model: 'sonnet', effort: 'low' }

const str = { type: 'string' }
const CHECK_RESULT = {
  type: 'object',
  properties: {
    gaps: { type: 'array', items: str, description: 'Każdy niespełniony punkt jako osobna pozycja; pusta, gdy wszystko się zgadza' },
    warnings: { type: 'array', items: str, description: 'Punkty, których nie dało się sprawdzić przez środowisko, z powodem' },
    blocked: { type: 'array', items: str },
    failedTests: { type: 'array', items: str },
    retried: { type: 'array', items: str },
    buildFailedBeforeTests: { type: 'boolean' },
  },
  required: ['gaps', 'warnings', 'blocked', 'failedTests', 'retried', 'buildFailedBeforeTests'],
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

const step = 'pełne testy'
const checklist = []
const repairs = []

class Stop extends Error {
  constructor(gaps) {
    super(`${where} / ${step}`)
    this.stop = { where, step, gaps }
  }
}

async function runAgent(label, prompt, opts) {
  const result = await agent(scope.context ? scope.context + '\n' + prompt : prompt, { ...opts, label, phase: where })
  if (!result) throw new Stop([`brak wyniku: ${label}`])
  return result
}

const LOCKED_OUTPUT =
  'Gdy build pada, bo plik wyjściowy trzyma działający proces, postąp wg sekcji "Zablokowany plik wyjściowy" w ~/.claude/skills/_shared/tests.md.'

const checkPrompt = (repair, ids) =>
  'Weryfikacja faktów. Nie zmieniaj żadnych plików i niczego nie naprawiaj. Każdy niespełniony punkt zgłoś jako osobną pozycję gaps. ' +
  'Build albo testy, których nie da się uruchomić z powodu środowiska (np. brak Dockera dla testów integracyjnych), zgłoś w blocked, nie w warnings: bez nich zmian nie uznajemy za sprawdzone. ' +
  'Demona Dockera sprawdzaj przez `docker info --format "{{.ServerVersion}}"`: wersja znaczy, że działa (początek pełnego `docker info` to tylko sekcja Client). ' +
  'Inny punkt, którego nie da się sprawdzić z powodu środowiska (brak narzędzia, usługi lub demona), zgłoś w warnings, nie w gaps.\n' +
  (repair
    ? `Przed tą weryfikacją agent naprawczy zgłosił: ${JSON.stringify(repair)}. Pozycję z falseAlarms uznaj za spełnioną tylko wtedy, gdy sam potwierdzisz jej dowód.\n`
    : '') +
  (ids.length
    ? 'Uruchom wyłącznie testy o ID ' + JSON.stringify(ids) + '. W retried podaj faktycznie wykonane ID. Gdy nie da się ich wybrać, zwróć blocked bez uruchamiania innych testów. '
    : 'Uruchom raz pełny build, lint i pełny zestaw testów wg konfiguracji repo. W retried podaj []. ') +
  'Dokładne ID nieudanych testów podaj w failedTests, a komendę i kluczowy fragment komunikatu każdego błędu w gaps. ' +
  'Gdy build pada przez kod, zanim ruszą testy, zgłoś gap i ustaw buildFailedBeforeTests. Każdy inny niepełny przebieg lub brak ID to blocked. ' +
  'Czekaj na ten sam proces do wyniku. ' +
  'Repo bez build i testów to nie gap — podaj w warnings, skąd to wiesz. ' +
  'Build to tu kompilacja i testy, które sprawdzają kod. Budowanie obrazu kontenera lub paczki (Dockerfile, docker compose) się nie liczy, ' +
  'chyba że CLAUDE.md lub AGENTS.md każe nim sprawdzać zmiany. ' +
  LOCKED_OUTPUT

const repairPrompt = (check, ids) =>
  `Pełny build i zestaw testów nie przeszedł po zmianach z zakresu "${scope.desc}" (\`${scope.diffCommand}\`). Jesteś agentem naprawczym.\n` +
  'Przy każdej pozycji najpierw ustal przyczynę: kod, środowisko czy fałszywy alarm weryfikatora. Potem usuń przyczynę. ' +
  'Nie wyłączaj, nie pomijaj i nie osłabiaj testów. ' +
  'Nie uruchamiaj build ani testów. Weryfikator sprawdzi naprawę. ' +
  'Fałszywy alarm zostaw bez zmian i podaj dowód w falseAlarms.\n\n' +
  `ID do ponowienia przez weryfikatora: ${JSON.stringify(ids)}\n` +
  `Braki:\n${check.gaps.map(g => `- ${g}`).join('\n') || '- brak'}`

let stop = null
try {
  let repair = null
  let ids = args.failedTests ?? []
  for (let round = 1; ; round++) {
    const label = ids.length ? 'ponowienie ' + ids.join(', ') : 'weryfikacja ' + step
    log(where + ' · ' + label)
    const check = await runAgent(label, checkPrompt(repair, ids), { ...LIGHT_AGENT, schema: CHECK_RESULT })
    const { failedTests, retried } = check
    checklist.push({ where, step, round, ...check })
    if (check.blocked.length) throw new Stop(check.blocked)
    if (check.buildFailedBeforeTests && (retried.length || failedTests.length)) throw new Stop(['Sprzeczny wynik buildu i testów'])
    if (ids.length && !check.buildFailedBeforeTests && (retried.length !== ids.length || ids.some(id => !retried.includes(id)) ||
        failedTests.some(id => !ids.includes(id)))) throw new Stop(['Niezgodny zakres ponowienia'])
    const repairable = failedTests.length || check.buildFailedBeforeTests
    if (!repairable && !check.gaps.length) break

    const failures = [...check.gaps, ...failedTests]
    if (!repairable || round > MAX_REPAIRS) throw new Stop(failures)
    if (failedTests.length) ids = failedTests
    if (args.single) return { checklist, failures, failedTests }

    log(`${where}: ${step} → naprawa ${round}`)
    repair = await runAgent(`${step} naprawa`, repairPrompt(check, ids), { ...repairAgent, schema: REPAIR_REPORT })
    repairs.push({ where, step, round, ...repair })
    if (!repair.fixed.length && !repair.falseAlarms.length) throw new Stop([...failures, ...repair.unresolved])
  }
} catch (err) {
  if (!(err instanceof Stop)) throw err
  stop = err.stop
}
return { stop, checklist, repairs }
