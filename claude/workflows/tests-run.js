export const meta = {
  name: 'tests-run',
  description: 'Pełny build i zestaw testów raz na koniec; gdy padnie, osobny agent naprawia, a pełny przebieg rusza od nowa',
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

const checkPrompt = repair =>
  'Weryfikacja faktów. Nie zmieniaj żadnych plików i niczego nie naprawiaj. Każdy niespełniony punkt zgłoś jako osobną pozycję gaps. ' +
  'Build albo testy, których nie da się uruchomić z powodu środowiska (np. brak Dockera dla testów integracyjnych), zgłoś w blocked, nie w warnings: bez nich zmian nie uznajemy za sprawdzone. ' +
  'Testy, których nie uruchomiono, bo build pada przez kod, to gap, nie blocked. Demona Dockera sprawdzaj przez `docker info --format "{{.ServerVersion}}"`: wersja znaczy, że działa (początek pełnego `docker info` to tylko sekcja Client). ' +
  'Inny punkt, którego nie da się sprawdzić z powodu środowiska (brak narzędzia, usługi lub demona), zgłoś w warnings, nie w gaps.\n' +
  (repair
    ? `Przed tą weryfikacją agent naprawczy zgłosił: ${JSON.stringify(repair)}. Pozycję z falseAlarms uznaj za spełnioną tylko wtedy, gdy sam potwierdzisz jej dowód.\n`
    : '') +
  '1. Uruchom pełny build i pełny zestaw testów projektu, komendami z CLAUDE.md, AGENTS.md lub konfiguracji repo — wszystko musi przejść. ' +
  'To końcowy przebieg. Niczego nie zawężaj. Na długi proces czekaj do wyniku przez powiadomienie lub po 30–60 s. ' +
  'Repo bez build i testów to nie gap — podaj w warnings, skąd to wiesz. ' +
  'Build to tu kompilacja i testy, które sprawdzają kod. Budowanie obrazu kontenera lub paczki (Dockerfile, docker compose) się nie liczy, ' +
  'chyba że CLAUDE.md lub AGENTS.md każe nim sprawdzać zmiany. ' +
  `Przy błędzie podaj komendę, nieprzechodzące testy i kluczowy fragment komunikatu. ${LOCKED_OUTPUT}`

const repairPrompt = check =>
  `Pełny build i zestaw testów nie przeszedł po zmianach z zakresu "${scope.desc}" (\`${scope.diffCommand}\`). Jesteś agentem naprawczym.\n` +
  'Przy każdej pozycji najpierw ustal przyczynę: kod, środowisko czy fałszywy alarm weryfikatora. Potem usuń przyczynę. ' +
  'Nie wyłączaj, nie pomijaj i nie osłabiaj testów. ' +
  'Naprawę sprawdzaj nieprzechodzącymi testami oraz buildem, lintem i testami dotkniętymi naprawą wg ~/.claude/skills/_shared/tests.md — pełny zestaw powtórzy weryfikator. ' +
  `Fałszywy alarm zostaw bez zmian i podaj dowód w falseAlarms. ${LOCKED_OUTPUT}\n\n` +
  `Braki:\n${check.gaps.map(g => `- ${g}`).join('\n') || '- brak'}\n` +
  `Blokady środowiska:\n${check.blocked.map(b => `- ${b}`).join('\n') || '- brak'}`

let stop = null
try {
  let repair = null
  for (let round = 1; ; round++) {
    const check = await runAgent(`weryfikacja ${step}`, checkPrompt(repair), { ...LIGHT_AGENT, schema: CHECK_RESULT })
    checklist.push({ where, step, round, gaps: check.gaps, warnings: check.warnings })
    if (!check.gaps.length && !check.blocked.length) break

    const failures = [...check.gaps, ...check.blocked.map(b => `środowisko: ${b}`)]
    if (round > MAX_REPAIRS) throw new Stop(failures)

    log(`${where}: ${step} → naprawa ${round}`)
    repair = await runAgent(`${step} naprawa`, repairPrompt(check), { ...repairAgent, schema: REPAIR_REPORT })
    repairs.push({ where, step, round, ...repair })
    // Nothing changed, so the next full run would fail the same way.
    if (!repair.fixed.length && !repair.falseAlarms.length) throw new Stop([...failures, ...repair.unresolved])
  }
} catch (err) {
  if (!(err instanceof Stop)) throw err
  stop = err.stop
}
return { stop, checklist, repairs }
