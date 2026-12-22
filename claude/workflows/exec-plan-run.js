export const meta = {
  name: 'exec-plan-run',
  description: 'Równoległe zadania exec-plan w Claude Code. Sesja główna obsługuje Git i stan pomiędzy wywołaniami.',
}

const { roles, tasks, step, mergeBase, finish, plan, tracking } = args
// Each run is a separate /workflows entry, so earlier steps would be invisible without this.
log(args.progressTree ?? 'Przebieg: ' + args.progress.join(' | '))
const str = { type: 'string' }
const list = { type: 'array', items: str }
const verification = {
  type: 'object',
  properties: {
    n: { type: 'integer' }, tree: str,
    status: { type: 'string', enum: ['pass', 'fail', 'blocked'] },
    checks: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: str, evidence: str },
        required: ['id', 'evidence'],
      },
    },
  },
  required: ['n', 'tree', 'status', 'checks'],
}
const retryVerification = {
  ...verification,
  properties: { ...verification.properties, retried: { ...list, description: 'Faktycznie uruchomione ID testów' } },
  required: [...verification.required, 'retried'],
}

function options(role) {
  const { provider, model, effort } = roles[role]
  if (provider !== 'claude') throw new Error('Dla modeli mieszanych użyj koordynatora i CLI')
  return { model, effort }
}

const common =
  'Wykonaj tylko przydzielony krok. Używaj jawnego katalogu każdej komendy i bezwzględnych ścieżek edycji. ' +
  'Pliki zmieniaj narzędziami edycji, powłoki używaj tylko do zmian hurtowych. ' +
  'Logi i pliki tymczasowe nazywaj unikalnie, z numerem fazy lub nazwą kroku i losowym dopiskiem: równolegli agenci dzielą katalog tymczasowy. ' +
  'Bez delegowania, pytań do użytkownika, zmian indeksu i commitów. Plan tylko do odczytu, chyba że Scope fazy wprost zmienia jego treść. ' +
  'Wybory rozstrzygaj wg własnej rekomendacji i podaj je z odrzuconymi opcjami. Wyboru, który wykracza poza zlecony zakres, nie wdrażaj: ' +
  'opisz opcje i rekomendację w wyniku. Blokadę zgłoś tylko wtedy, gdy kroku nie da się wykonać. '

const implement =
  'Przeczytaj ~/.claude/skills/phase/SKILL.md i wykonaj fazę n z planu w trybie delegowanym, w katalogu cwd. ' +
  'Lista przypadków do sprawdzenia z ID jest w context. Zwróć treść notatki fazy. '

const noTests = 'Nie uruchamiaj testów ani komend, które je uruchomią. Testy wykonuje wyłącznie weryfikator. '

const fixFindings = noTests + 'Spróbuj obalić każde zgłoszenie. Napraw potwierdzone błędy, dodaj testy regresji. ' +
  'Uzasadnij każde odrzucenie i podaj wyniki napraw, podjęte decyzje lub blokadę. '

const verify =
  'Bez edycji. Odczytaj wskazany plik JSON kontroli, wymagania planu i reguły repo. W podanym cwd sam przeczytaj git diff --cached i zmienione pliki. ' +
  (step === 'verify-resolution'
    ? 'Sprawdź rozstrzygnięcie, obie intencje i integrację. sincePhase to różnice względem fazy. Gdy tree === phaseReport.tree i środowisko jest równoważne, przywołaj już potwierdzone dowody z phaseReport. ' +
      'Powtórz zawsze kontrole wymagane na scaleniu. Przy zmianach sprawdź wpływ sincePhase na kryteria i testy. Bez phaseReport wykonaj pełną kontrolę. '
    : 'Sprawdź każdy punkt Scope i Done when oraz podane kryteria. ') +
  'Gdy podano failedTests, uruchom tylko te ID, faktycznie wykonane wpisz do retried, a bez dokładnego filtra zwróć blocked. ' +
  'W przeciwnym razie uruchom raz build, lint i testy wg ~/.claude/skills/_shared/tests.md, przy integracji z powyższymi wyjątkami. ' +
  'Na długą komendę czekaj do wyniku, korzystaj z powiadomienia lub oczekuj po 30–60 s na ten sam proces. ' +
  'Zwróć n i tree z pakietu. Dla każdego id z required podaj osobno dowód, konkretne lokalizacje diffu, wyniki kryteriów i kody wyjścia komend. ' +
  'W dowodzie tests podaj katalog, wynik git write-tree i liczby testów z własnego przebiegu. ' +
  'Oznacz dowody dostarczone przez koordynatora. Brak wyniku lub niepełne pokrycie oznacza blocked, stwierdzony błąd oznacza fail. ' +
  'Podejrzenie błędu, którego nie zbadałeś, wyklucza pass: zbadaj je albo zwróć blocked z jego opisem. '

const supplement = missing =>
  'Bez edycji. Poprzedni weryfikator pominął pozycje ' + missing.join(', ') + '. Sprawdź je sam. ' +
  'Pozostałe przejmij z previous po wyrywkowym potwierdzeniu i zwróć komplet. Nie powtarzaj wykonanych testów. '

async function dispatch(task) {
  const { n, name, cwd, context, packet, required, failedTests } = task
  const checking = step === 'verify' || step === 'verify-resolution'
  const prompt = {
    phase: implement,
    repair: 'Usuń wskazaną przyczynę błędu bez osłabiania testów. Uzupełnij notatkę. ',
    resolve: 'Rozwiąż tylko wskazany konflikt w roocie. Zachowaj obie intencje i wykonaj reguły Shared. Opisz rozstrzygnięcie. ',
    verify,
    'verify-resolution': verify,
  }[step]
  if (!prompt || (checking && !(packet && required))) throw new Error('Niekompletne zadanie fazy')
  const phaseTitle = 'F' + n + ' · ' + name
  const label = phaseTitle + ' · ' + step
  const agentOptions = { ...options(checking ? 'check' : 'phase'), label, phase: phaseTitle }
  if (checking) agentOptions.schema = failedTests ? retryVerification : verification
  const input = { n, cwd, plan, packet, required, context, failedTests }
  const result = await agent(common + prompt + (checking ? '' : noTests) + JSON.stringify(input), agentOptions)
  if (!result || (checking && result.n !== n)) throw new Error('Brak wyniku dla ' + label)
  if (!checking || result.status !== 'pass') return { n, result }
  const missing = required.filter(id => !result.checks.some(check => check.id === id))
  if (!missing.length) return { n, result }
  log(label + ' → uzupełnienie: ' + missing.join(', '))
  const completed = await agent(common + supplement(missing) + JSON.stringify({ ...input, previous: result }),
    { ...agentOptions, label: label + ' · uzupełnienie' })
  if (!completed || completed.n !== n) throw new Error('Brak wyniku dla ' + label)
  return { n, result: completed }
}

if (tasks) {
  if (!tasks.length || new Set(tasks.map(t => t.n)).size !== tasks.length) throw new Error('Nieprawidłowa lista faz')
  const settled = await Promise.allSettled(tasks.map(dispatch))
  return settled.map((s, i) => s.status === 'fulfilled' ? s.value : { n: tasks[i].n, blocked: String(s.reason) })
}

const where = 'Finał'
const reviewAgent = options('review')
const scope = {
  diffCommand: 'git diff ' + mergeBase, desc: 'zmiany od ' + mergeBase + ' wraz z nowymi plikami',
  context: 'Plan ' + plan + '. Przestrzegaj zatwierdzonego zakresu i wyłączeń także przy stosowaniu rekomendacji. ' + args.context,
}
const finalInstructions = common + scope.diffCommand + ' oraz git ls-files --others --exclude-standard. ' + scope.context

async function runReviewAgent(prompt, label, schema) {
  const result = await agent(finalInstructions + '\n' + prompt, { ...reviewAgent, phase: where, label, schema })
  if (!result) throw new Error('Brak wyniku: ' + label)
  return result
}

function reviewRegressions() {
  return runReviewAgent(noTests + 'Wykonaj code review pod kątem regresji. Tylko raport. Podaj plik, linię i konkretny scenariusz każdego błędu. ' +
    'W blocked podaj tylko części zmian, których nie dało się przejrzeć. Braki pokrycia testami podaj w warnings.',
    'Przegląd regresji', {
      type: 'object', properties: { findings: list, blocked: list, warnings: list }, required: ['findings', 'blocked', 'warnings'],
    })
}

async function runGroup() {
  const group = tracking.groups?.find(g => g.token === args.token && g.status === 'running')
  if (!group) throw new Error('Nieaktywna grupa')
  const job = { ...args.input, stage: tracking.stage, step: tracking.step, name: group.name }
  const label = [...new Set([job.stage, job.step, job.name])].join(' · ')
  log('Trwa ' + label)
  try {
    let result
    if (job.step === 'repair' || (step === 'review' && job.step === 'apply')) {
      const tests = tracking.failedTests ? ' ID nieudanych testów: ' + JSON.stringify(tracking.failedTests) : ''
      result = await runReviewAgent(fixFindings + 'Zgłoszenia podano wyżej.' + tests, label)
    } else if (step === 'finish') {
      result = await workflow('finish-run', { finish, scope, reviewAgent, where, job })
    } else if (step === 'tests') {
      result = await workflow('tests-run', { scope, repairAgent: reviewAgent, where, single: true, failedTests: tracking.failedTests })
    } else if (step === 'review') {
      result = await reviewRegressions()
    } else throw new Error('Nieznany krok finału')
    const outcome =
      result.stop || result.blocked?.length || result.outside?.length ? 'blocked' :
      result.checklist?.[0]?.buildFailedBeforeTests ? 'build-failed' :
      result.failures || result.gaps?.length ? 'failed' :
      result.findings?.length === 0 || result.applied?.length === 0 ? 'empty' :
      'done'
    log(label + ' · ' + outcome)
    return { token: group.token, outcome, result }
  } catch (error) {
    log(label + ' · błąd ' + String(error))
    return { token: group.token, outcome: 'blocked', error: String(error) }
  }
}

if (tracking && step !== 'documents') return runGroup()
if (step === 'finish') {
  return workflow('finish-run', { finish, scope, reviewAgent, where, fullTests: false, small: args.small })
}
if (step === 'tests') return workflow('tests-run', { scope, repairAgent: reviewAgent, where })
if (step === 'documents') {
  return runReviewAgent('Sprawdź kompletność wszystkich dokumentów, odwołania, format i kryteria całego planu. ' +
    'Zastosuj zatwierdzone poprawki dokumentacji. Wykonaj wymagane testy dokumentacji i podaj wyniki lub blokadę.', 'Przegląd dokumentów')
}
if (step !== 'review') throw new Error('Nieznany krok finału')
const report = await reviewRegressions()
if (report.blocked.length) return { stop: { where, step, gaps: report.blocked }, ...report }
if (!report.findings.length) return report
const fixes = await runReviewAgent(fixFindings + '\n' + JSON.stringify(report.findings), 'Weryfikacja i naprawa regresji')
return { ...report, fixes }
