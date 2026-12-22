export const meta = {
  name: 'exec-plan-run',
  description: 'Równoległe zadania exec-plan w Claude Code. Sesja główna obsługuje Git i stan pomiędzy wywołaniami.',
}

const { roles, tasks, step, mergeBase, finish, plan } = args
// Each run is a separate /workflows entry, so earlier steps would be invisible without this.
log('Przebieg: ' + args.progress.join(' | '))
const str = { type: 'string' }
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

const verify =
  'Bez edycji. Odczytaj wskazany plik JSON kontroli, wymagania planu i reguły repo. W podanym cwd sam przeczytaj git diff --cached i zmienione pliki. ' +
  (step === 'verify-resolution'
    ? 'Sprawdź rozstrzygnięcie, obie intencje i integrację. sincePhase to różnice względem fazy. Gdy tree === phaseReport.tree i środowisko jest równoważne, przywołaj już potwierdzone dowody z phaseReport. ' +
      'Powtórz zawsze kontrole wymagane na scaleniu. Przy zmianach sprawdź wpływ sincePhase na kryteria i testy. Bez phaseReport wykonaj pełną kontrolę. '
    : 'Sprawdź każdy punkt Scope i Done when oraz podane kryteria. ') +
  'Uruchom wymagany build, lint i testy wg ~/.claude/skills/_shared/tests.md. Tylko przy identycznym drzewie integracji uwzględnij opisane wyżej wyjątki. Plan i repo mogą wymagać pełnego zestawu na tym etapie. ' +
  'Na długą komendę czekaj do wyniku, korzystaj z powiadomienia lub oczekuj po 30–60 s na ten sam proces. ' +
  'Zwróć n i tree z pakietu. Dla każdego id z required podaj osobno dowód, konkretne lokalizacje diffu, wyniki kryteriów i kody wyjścia komend. ' +
  'W dowodzie tests podaj katalog, wynik git write-tree i liczby testów z własnego przebiegu. ' +
  'Oznacz dowody dostarczone przez koordynatora. Brak wyniku lub niepełne pokrycie oznacza blocked, stwierdzony błąd oznacza fail. ' +
  'Podejrzenie błędu, którego nie zbadałeś, wyklucza pass: zbadaj je albo zwróć blocked z jego opisem. '

const supplement = missing =>
  'Poprzedni weryfikator pominął pozycje ' + missing.join(', ') + '. Sprawdź je sam. ' +
  'Pozostałe przejmij z previous po wyrywkowym potwierdzeniu i zwróć komplet. '

async function dispatch(task) {
  const { n, name, cwd, context, packet, required } = task
  const checking = step === 'verify' || step === 'verify-resolution'
  const prompt = {
    phase: implement,
    repair: 'Usuń wskazaną przyczynę błędu bez osłabiania testów. Uzupełnij notatkę. ',
    resolve: 'Rozwiąż tylko wskazany konflikt w roocie. Zachowaj obie intencje i wykonaj reguły Shared. Opisz rozstrzygnięcie. ',
    verify,
    'verify-resolution': verify,
  }[step]
  if (!prompt || (checking && !(packet && required))) throw new Error('Niekompletne zadanie fazy')
  const label = 'F' + n + ' · ' + name + ' · ' + step
  const work = { ...options(checking ? 'check' : 'phase'), label, phase: 'F' + n + ' · ' + name }
  if (checking) work.schema = verification
  const input = { n, cwd, plan, packet, required, context }
  const result = await agent(common + prompt + JSON.stringify(input), work)
  if (!result || (checking && result.n !== n)) throw new Error('Brak wyniku dla ' + label)
  if (!checking || result.status !== 'pass') return { n, result }
  const missing = required.filter(id => !result.checks.some(check => check.id === id))
  if (!missing.length) return { n, result }
  log(label + ' → uzupełnienie: ' + missing.join(', '))
  const completed = await agent(common + prompt + supplement(missing) + JSON.stringify({ ...input, previous: result }),
    { ...work, label: label + ' · uzupełnienie' })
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
if (step === 'finish') {
  return workflow('finish-run', { finish, scope, reviewAgent, where, fullTests: false, small: args.small })
}
if (step === 'tests') return workflow('tests-run', { scope, repairAgent: reviewAgent, where })

const base = common + scope.diffCommand + ' oraz git ls-files --others --exclude-standard. ' + scope.context
async function review(prompt, label, schema) {
  const result = await agent(base + '\n' + prompt, { ...reviewAgent, phase: where, label, schema })
  if (!result) throw new Error('Brak wyniku: ' + label)
  return result
}
if (step === 'documents') {
  return review('Sprawdź kompletność wszystkich dokumentów, odwołania, format i kryteria całego planu. ' +
    'Zastosuj zatwierdzone poprawki dokumentacji. Wykonaj wymagane testy dokumentacji i podaj wyniki lub blokadę.', 'Przegląd dokumentów')
}
if (step !== 'review') throw new Error('Nieznany krok finału')
const list = { type: 'array', items: str }
const report = await review('Wykonaj code review pod kątem regresji. Tylko raport. Podaj plik, linię i konkretny scenariusz każdego błędu. ' +
  'W blocked podaj tylko części zmian, których nie dało się przejrzeć. Braki pokrycia testami i to, czego ten krok nie może sprawdzić, podaj w warnings.',
  'Przegląd regresji', {
    type: 'object',
    properties: { findings: list, blocked: list, warnings: list },
    required: ['findings', 'blocked', 'warnings'],
  })
if (report.blocked.length) return { stop: { where, step, gaps: report.blocked }, ...report }
if (!report.findings.length) return report
const fixes = await review('Spróbuj obalić każde zgłoszenie. Napraw potwierdzone błędy, dodaj testy regresji. ' +
  'Uzasadnij każde odrzucenie i podaj wyniki napraw, podjęte decyzje lub blokadę. Pełne testy wykona kolejny krok.\n' +
  JSON.stringify(report.findings), 'Weryfikacja i naprawa regresji')
return { ...report, fixes }
