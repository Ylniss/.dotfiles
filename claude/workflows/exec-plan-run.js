export const meta = {
  name: 'exec-plan-run',
  description: 'Fazy planu falami: phase → finish etapów eachPhase → commit z weryfikacją i naprawą każdego kroku, fazy równoległe we własnych worktree z merge do bieżącego brancha, potem finish, code-review, pełne testy i commit względem bazy',
}

const { plan, planTracked, root, branch, runDir, waves, multiPhase, finalFrom, phaseModel, phaseEffort, reviewModel, reviewEffort, base, finish } = args
let verifiedHead = args.head
const notes = new Set(args.notes)
const MAX_REPAIRS = 3

const PHASE_AGENT = { model: phaseModel, effort: phaseEffort }
const REVIEW_AGENT = { model: reviewModel, effort: reviewEffort }
const LIGHT_AGENT = { model: 'sonnet', effort: 'low' }
const MECHANICAL_AGENT = { model: 'haiku', effort: 'low' }

const str = { type: 'string' }
const DECISIONS = {
  type: 'array',
  description: 'Decyzje podjęte bez użytkownika, które mógłby rozstrzygnąć inaczej',
  items: {
    type: 'object',
    properties: { decision: str, why: str, alternative: str },
    required: ['decision', 'why', 'alternative'],
  },
}
const TEST_COMMAND = { type: 'string', description: 'Komenda build i pełnego zestawu testów; pusta, gdy repo ich nie ma' }
const PHASE_RESULT = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['done', 'blocked'] },
    blockReason: str,
    decisions: DECISIONS,
    testCommand: TEST_COMMAND,
  },
  required: ['status', 'decisions', 'testCommand'],
}
const WORKTREE_RESULT = {
  type: 'object',
  properties: { created: { type: 'boolean' } },
  required: ['created'],
}
const MERGE_RESULT = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['done', 'blocked'] },
    blockReason: str,
    conflicts: {
      type: 'array',
      description: 'Każdy plik z konfliktem i sposób rozwiązania; pusta, gdy merge przeszedł bez konfliktów',
      items: {
        type: 'object',
        properties: { file: str, resolution: str },
        required: ['file', 'resolution'],
      },
    },
    decisions: DECISIONS,
    testCommand: TEST_COMMAND,
  },
  required: ['status', 'conflicts', 'decisions', 'testCommand'],
}
const CLEANUP_RESULT = {
  type: 'object',
  properties: { removed: { type: 'boolean' } },
  required: ['removed'],
}
const COMMIT_RESULT = {
  type: 'object',
  properties: { committed: { type: 'boolean' }, sha: str, message: str },
  required: ['committed', 'sha', 'message'],
}
const REVIEW_RESULT = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          summary: str,
          file: str,
          line: { type: 'integer' },
          failureScenario: { type: 'string', description: 'Konkretne wejście lub stan → zły wynik lub błąd' },
        },
        required: ['summary', 'file', 'line', 'failureScenario'],
      },
    },
  },
  required: ['findings'],
}
const APPLY_RESULT = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          summary: str,
          file: str,
          line: { type: 'integer' },
          outcome: { type: 'string', enum: ['fixed', 'rejected'] },
          reason: str,
        },
        required: ['summary', 'file', 'line', 'outcome', 'reason'],
      },
    },
    decisions: DECISIONS,
    testCommand: TEST_COMMAND,
  },
  required: ['findings', 'decisions', 'testCommand'],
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

const PHASE_SCOPE = { diffCommand: 'git diff HEAD', desc: 'niezacommitowane zmiany i nowe nieśledzone pliki' }
const BASE_SCOPE = {
  diffCommand: `git diff $(git merge-base ${base} HEAD)`,
  desc: `zmiany od merge-base z ${base}, łącznie z niezacommitowanymi`,
}

const PHASE_FINISH = { ...finish, stages: finish.stages.filter(s => s.eachPhase) }
// A single phase already went through its eachPhase stages on the same changes.
const FINAL_FINISH = multiPhase ? finish : { ...finish, stages: finish.stages.filter(s => !s.eachPhase) }

const checklist = []
const decisions = []
const skipped = []
const rejected = []
const repairs = []
const merges = []
const stops = []

class Stop extends Error {
  constructor(where, step, gaps) {
    super(`${where} / ${step}`)
    this.stop = { where, step, gaps }
  }
}

async function runAgent(where, step, label, prompt, opts) {
  const result = await agent(prompt, { ...opts, label, phase: where })
  if (!result) throw new Stop(where, step, [`brak wyniku: ${label}`])
  return result
}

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
      `Pełny zestaw to \`${r.testCommand}\`: wyprowadź z niego węższe wywołanie, nie uruchamiaj go w całości. ` +
      `Przy błędzie podaj komendę, nieprzechodzące testy i kluczowy fragment komunikatu. ${LOCKED_OUTPUT}`
    :'Wykonawca twierdzi, że repo nie ma build ani testów. Sprawdź to w CLAUDE.md, AGENTS.md i konfiguracji repo. ' +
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

const inDir = dir =>
  `Pracuj wyłącznie w katalogu ${dir} (worktree gita), nie w głównym katalogu repo. ` +
  `Katalog bieżący nie utrzymuje się między wywołaniami Bash, więc każdą komendę uruchamiaj jako \`git -C "${dir}" …\` albo \`cd "${dir}" && komenda\`, ` +
  'a narzędziom plikowym podawaj ścieżki bezwzględne pod tym katalogiem. ' +
  'Ścieżki od korzenia repo i komendy z dalszej części zlecenia dotyczą tego katalogu. Ścieżki bezwzględne spoza niego i ścieżki pod ~/.claude czytaj bez zmian.\n\n'

const consent = what =>
  `Użytkownik zatwierdził ${what}, wywołując /exec-plan: to jest zgoda, której reguły CLAUDE.md wymagają przed zmianą plików i commitem, więc nie pytaj o nią ponownie. `

const RESUMED =
  'Poprzedni run mógł przerwać ten krok w połowie, więc jego zmiany mogą już leżeć w katalogu roboczym. ' +
  'Sprawdź zastany stan, kontynuuj na nim, nie zaczynaj od nowa i niczego nie odrzucaj.\n\n'

async function runVerified(where, step, { executor, checker, repairer, dir }, task, schema, pointsFor) {
  const dirPrompt = dir ? inDir(dir) : ''
  let result = await runAgent(where, step, step, dirPrompt + task, { ...executor, schema })
  if (result.status === 'blocked') throw new Stop(where, step, [`faza zablokowana: ${result.blockReason}`])

  let repair = null
  for (let round = 1; ; round++) {
    const points = pointsFor(result)
    if (!points.length) {
      checklist.push({ where, step, round, gaps: [], warnings: [] })
      return result
    }

    const check = await runAgent(where, step, `weryfikacja ${step}`, dirPrompt + checkPrompt(points, repair), { ...checker, schema: CHECK_RESULT })
    checklist.push({ where, step, round, gaps: check.gaps, warnings: check.warnings })
    if (!check.gaps.length && !check.blocked.length) return result

    const failures = [...check.gaps, ...check.blocked.map(b => `środowisko: ${b}`)]
    if (round > MAX_REPAIRS) throw new Stop(where, step, failures)

    log(`${where}: ${step} → naprawa ${round}`)
    const { repair: report, ...repaired } = await runAgent(where, step, `naprawa ${step}`, dirPrompt + repairPrompt(task, result, check), {
      ...repairer,
      schema: withRepair(schema),
    })
    result = repaired
    repair = report
    repairs.push({ where, step, round, ...report })
    // Nothing changed, so the next verification would fail the same way.
    if (!report.fixed.length && !report.falseAlarms.length) throw new Stop(where, step, [...failures, ...report.unresolved])
  }
}

const notesHint = () => (notes.size ? ` Przed implementacją przeczytaj notatki wcześniejszych faz tego runu: ${[...notes].join(', ')}.` : '')

async function runPhase(where, n, resumed, worktree) {
  const skillArgs = worktree ? `"${root}/${plan}" ${n} auto worktree "${worktree.dir}" "${worktree.note}"` : `${plan} ${n} auto`
  const result = await runVerified(
    where,
    'phase',
    { executor: PHASE_AGENT, checker: LIGHT_AGENT, repairer: PHASE_AGENT, dir: worktree?.dir },
    (resumed ? RESUMED : '') +
      `Wywołaj skill phase z argumentami \`${skillArgs}\`. ` +
      (worktree
        ? 'W decisions zwróć każdą decyzję ⚠ zapisaną w notatce fazy.'
        : 'W decisions zwróć każdy wpis ⚠ dopisany w tej fazie do Decisions log planu.') +
      notesHint(),
    PHASE_RESULT,
    r => [
      'git status pokazuje zmiany w drzewie roboczym.',
      ...(worktree
        ? [
            `Plik notatki ${worktree.note} istnieje i mówi, co faza zmieniła, co założyła o pracy innych faz, czego jej brakowało i jakie wpisy idą do Decisions log.`,
            ...(planTracked ? [`\`git status --porcelain -- ${plan}\` jest pusty: faza nie zmieniła kopii planu.`] : []),
          ]
        : [`W ${plan} faza ${n} ma znacznik [x] w nagłówku w Phase detail i na liście Phases.`]),
      testsCheck(r, `\`${PHASE_SCOPE.diffCommand}\` i nieśledzone pliki`),
    ],
  )
  if (worktree) notes.add(worktree.note)
  decisions.push(...result.decisions.map(d => ({ where, step: 'phase', ...d })))
}

const collected = { checklist, decisions, skipped, repairs }

// A sub-workflow loads at call time, so a mid-run edit can break it; a Stop keeps the run's result.
async function runChild(where, step, name, childArgs) {
  const result = await workflow(name, childArgs).catch(err => {
    throw new Stop(where, step, [`błąd ${name}: ${err}`])
  })
  // Each child returns only some of these lists.
  for (const [key, list] of Object.entries(collected)) list.push(...(result[key] ?? []))
  if (result.stop) throw new Stop(result.stop.where, result.stop.step, result.stop.gaps)
}

const runFinish = (where, config, scope, dir) =>
  runChild(where, 'finish', 'finish-run', { finish: config, scope, reviewAgent: REVIEW_AGENT, where, dir, fullTests: false })

const REVIEW_PROMPT =
  `Wywołaj skill code-review z argumentami "${reviewEffort}" (zakres: ${BASE_SCOPE.desc}, \`${BASE_SCOPE.diffCommand}\`). ` +
  'Tylko raport — niczego nie naprawiaj i nie pytaj użytkownika. ' +
  'Jeśli skill zwróci wynik bez listy znalezisk (np. komunikat o czekaniu na testy), nie wywołuj go ponownie — przejrzyj ten sam zakres sam. ' +
  'Zwróć każde znalezisko z plikiem, linią i konkretnym scenariuszem błędu.'

const applyPrompt = findings =>
  `Poniżej znaleziska code-review dla zakresu "${BASE_SCOPE.desc}" (\`${BASE_SCOPE.diffCommand}\`). ` +
  'Najpierw spróbuj obalić każde: sprawdź w kodzie, czy scenariusz naprawdę zachodzi, czy gałąź jest osiągalna i czy czegoś nie chroni kod wyżej lub niżej. ' +
  'Obalone i takie, których realności nie jesteś pewien, odrzuć, resztę napraw. ' +
  'Nie uruchamiaj build ani testów, nawet jeśli reguły lub skill tak każą — zrobi to weryfikator. W testCommand podaj tylko komendę. Nie pytaj użytkownika. ' +
  'W findings podaj każde znalezisko: fixed, gdy naprawione, rejected z powodem, gdy nie.\n\n' +
  JSON.stringify(findings)

async function runCodeReview(where) {
  const step = 'code-review'
  const review = await runAgent(where, step, `przegląd ${step}`, REVIEW_PROMPT, { ...REVIEW_AGENT, schema: REVIEW_RESULT })
  log(`${where}: ${step} → ${review.findings.length} znalezisk`)
  if (!review.findings.length) {
    checklist.push({ where, step, round: 1, gaps: [], warnings: [] })
    return
  }

  const result = await runVerified(
    where,
    step,
    { executor: REVIEW_AGENT, checker: LIGHT_AGENT, repairer: REVIEW_AGENT },
    applyPrompt(review.findings),
    APPLY_RESULT,
    r => {
      const fixed = r.findings.filter(f => f.outcome === 'fixed')
      if (!fixed.length) return []

      return [
        `Każde znalezisko fixed jest naprawione w \`${BASE_SCOPE.diffCommand}\` w podanym pliku blisko podanej linii: ${JSON.stringify(fixed)}`,
        testsCheck(r, [...new Set(fixed.map(f => f.file))].join(', ')),
      ]
    },
  )
  decisions.push(...result.decisions.map(d => ({ where, step, ...d })))
  rejected.push(...result.findings.filter(f => f.outcome === 'rejected').map(f => ({ where, ...f })))
}

const TICKET_PREFIX =
  'Jeśli ostatnie commity w `git log --oneline -10` mają prefiks ticketu (np. `WELLMIFY-1234 - `), poprzedź wiadomość takim prefiksem z numerem z nazwy bieżącego brancha. '
const SEPARATE_CALLS =
  '`git add -A` i `git commit -m` uruchom każde osobnym wywołaniem Bash, bez łączenia z innymi komendami, a w wiadomości nie używaj apostrofów. '
const NO_COMMIT_TESTS =
  'Nie uruchamiaj build ani testów, nawet jeśli reguły projektu każą przed commitem: pełny zestaw przechodzi raz, na końcu runu. '

async function runCommit(where, { head, dir, withPlan }) {
  const result = await runVerified(
    where,
    'commit',
    { executor: MECHANICAL_AGENT, checker: MECHANICAL_AGENT, repairer: REVIEW_AGENT, dir },
    consent('ten commit') +
      'Zacommituj wszystkie zmiany: `git add -A`, potem `git commit` z jedną krótką linią opisującą, co zmieniono w kodzie. ' +
      SEPARATE_CALLS +
      'Bez nazwy planu, sluga i numeru fazy. Jeśli drzewo jest czyste, nie commituj i zwróć committed: false. ' +
      NO_COMMIT_TESTS +
      TICKET_PREFIX +
      'Zwróć sha HEAD po kroku i wiadomość.',
    COMMIT_RESULT,
    r => [
      '`git status --porcelain` jest pusty.',
      ...(r.committed
        ? [`HEAD to ${r.sha}, a \`git rev-parse HEAD~1\` to ${head}.`, `Wiadomość ostatniego commita to jedna krótka linia: "${r.message}".`]
        : [`HEAD to ${head}.`]),
      ...(withPlan ? [`Ostatni commit zawiera zmianę ${plan}.`] : []),
    ],
  )
  return result.sha
}

async function createWorktree(where, { head, phaseBranch, dir }) {
  await runVerified(
    where,
    'create-worktree',
    { executor: MECHANICAL_AGENT, checker: MECHANICAL_AGENT, repairer: REVIEW_AGENT },
    consent('utworzenie brancha i worktree tej fazy') +
      `Utwórz je jedną komendą z czubka bieżącego brancha ${branch}: \`git -C "${root}" worktree add "${dir}" -b ${phaseBranch}\`. ` +
      `Gdy branch ${phaseBranch} już istnieje bez worktree, podłącz go: \`git -C "${root}" worktree add "${dir}" ${phaseBranch}\`. ` +
      'Gdy worktree pod tą ścieżką na tym branchu już istnieje, niczego nie twórz i zwróć created: false. Niczego innego nie zmieniaj.',
    WORKTREE_RESULT,
    () => [
      `\`git -C "${root}" worktree list --porcelain\` zawiera worktree ${dir} na branchu refs/heads/${phaseBranch}.`,
      `\`git -C "${dir}" rev-parse HEAD\` to ${head}.`,
    ],
  )
}

// Leaves the merge uncommitted so repairs land in the merge commit.
async function runMerge(where, { n, phaseBranch, tip, note, wave }, resumed) {
  const result = await runVerified(
    where,
    'merge',
    { executor: PHASE_AGENT, checker: LIGHT_AGENT, repairer: PHASE_AGENT },
    (resumed ? RESUMED : '') +
      consent('ten merge i zmianę planu') +
      `Jesteś agentem mergującym. Pracuj w głównym katalogu repo ${root}, na branchu ${branch}.\n` +
      `1. Zmerguj branch fazy ${n}: \`git -C "${root}" merge --no-ff --no-commit ${phaseBranch}\`. ` +
      `Gdy MERGE_HEAD już istnieje i to ${tip}, ten merge jest w toku: kontynuuj na zastanym stanie. ` +
      'Inny MERGE_HEAD to merge innej fazy: niczego nie zmieniaj i zwróć status blocked z powodem.\n' +
      `2. Konflikty rozwiąż, edytując pliki, tak by zachować intencję obu stron. Goal i Scope faz tej fali (${wave.map(p => p.n).join(', ')}) są w ${root}/${plan}, ` +
      `a notatki faz w ${[...notes].join(', ')}. Nie odrzucaj zmian żadnej ze stron i nie używaj git rebase, reset --hard, restore, clean ani checkout --.\n` +
      `3. Zaktualizuj ${root}/${plan} wg sekcji Aktualizacja planu po fazie z ~/.claude/skills/plan/SKILL.md: faza ${n} dostaje [x] w nagłówku w Phase detail z dopiskiem \` — ${tip.slice(0, 7)}\` ` +
      `i [x] na liście Phases, do Decisions log wklej każdy wpis z notatki ${note}, podbij Last updated. ` +
      'Rozwiązanie konfliktu, które użytkownik mógłby rozstrzygnąć inaczej, dopisz do Decisions log jako wpis ⚠ i zwróć w decisions.\n' +
      `4. \`git -C "${root}" add -A\`. Nie commituj: commit merge'a robi następny krok, po weryfikacji.\n` +
      `Worktree faz tej fali (${wave.map(p => p.dir).join(', ')}) leżą pod głównym katalogiem repo, a inne fazy mogą w nich jeszcze pracować: ` +
      'niczego w nich nie zmieniaj, a gdy build lub testy repo wciągają ich pliki, podaj testCommand, który je wyklucza. ' +
      'Nie uruchamiaj build ani testów, zrobi to weryfikator. W testCommand podaj tylko komendę, w conflicts każdy plik z konfliktem i sposób rozwiązania.',
    MERGE_RESULT,
    r => [
      `\`git -C "${root}" rev-parse MERGE_HEAD\` to ${tip}: merge jest w toku i niezacommitowany.`,
      '`git diff --name-only --diff-filter=U` jest pusty, a żaden zmieniony plik nie zawiera znaczników konfliktu.',
      `W ${plan} faza ${n} ma znacznik [x] w nagłówku w Phase detail i na liście Phases.`,
      `Każdy wpis do Decisions log z notatki ${note} jest w Decisions log w ${plan}.`,
      testsCheck(r, `\`git -C "${root}" diff --name-only HEAD\``),
    ],
  )
  merges.push({ where, branch: phaseBranch, conflicts: result.conflicts })
  decisions.push(...result.decisions.map(d => ({ where, step: 'merge', ...d })))
}

async function runMergeCommit(where, { head, tip }) {
  const result = await runVerified(
    where,
    'merge-commit',
    { executor: MECHANICAL_AGENT, checker: MECHANICAL_AGENT, repairer: REVIEW_AGENT },
    consent('ten commit merge\'a') +
      `W głównym katalogu repo ${root} czeka zweryfikowany, niezacommitowany merge. Dokończ go: \`git add -A\`, potem \`git commit -m\` z jedną krótką linią ` +
      `\`Merge <co zmieniła faza>\`, ułożoną z wiadomości commita fazy (\`git log -1 --format=%s ${tip}\`). ` +
      SEPARATE_CALLS +
      'Bez nazwy planu, sluga, numeru fazy i nazwy brancha. ' +
      NO_COMMIT_TESTS +
      TICKET_PREFIX +
      'Zwróć committed: true, sha HEAD po kroku i wiadomość.',
    COMMIT_RESULT,
    r => [
      '`git status --porcelain` jest pusty.',
      `HEAD to ${r.sha}, \`git rev-parse HEAD^1\` to ${head}, a \`git rev-parse HEAD^2\` to ${tip}.`,
      `Wiadomość ostatniego commita to jedna krótka linia: "${r.message}", która po ewentualnym prefiksie ticketu zaczyna się od "Merge ".`,
      ...(planTracked ? [`\`git diff --name-only HEAD^1 HEAD\` zawiera ${plan}.`] : []),
    ],
  )
  return result.sha
}

async function runCleanup(where, { phaseBranch, dir }) {
  await runVerified(
    where,
    'cleanup',
    { executor: MECHANICAL_AGENT, checker: MECHANICAL_AGENT, repairer: REVIEW_AGENT },
    consent('usunięcie worktree i brancha zmergowanej fazy') +
      `Uruchom \`git -C "${root}" worktree remove "${dir}"\`, potem \`git -C "${root}" branch -d ${phaseBranch}\`. To, czego już nie ma, pomiń. ` +
      'Nie używaj --force ani -D: odmowa gita znaczy, że zostały niezacommitowane lub niezmergowane zmiany. Zostaw je wtedy i zwróć removed: false.',
    CLEANUP_RESULT,
    () => [
      `\`git -C "${root}" worktree list --porcelain\` nie zawiera worktree ${dir}.`,
      `\`git -C "${root}" branch --list ${phaseBranch}\` jest pusty.`,
    ],
  )
}

// A lost entry only makes the next run redo a step.
async function recordStep(where, stateName, step) {
  const file = `${runDir}/${stateName}.state`
  const written = await agent(
    `Dopisz na końcu pliku ${file} jedną linię o treści \`${step}\`. Utwórz plik, jeśli go nie ma. Niczego innego nie zmieniaj i niczego nie sprawdzaj.`,
    { ...MECHANICAL_AGENT, label: `stan ${step}`, phase: where },
  )
  if (!written) log(`${where}: nie zapisano kroku ${step} w ${file}`)
}

const ROOT_STEPS = ['phase', 'finish', 'commit']
const WORKTREE_STEPS = ['create-worktree', 'phase', 'finish', 'commit', 'merge', 'merge-commit', 'cleanup']
const FINAL_STEPS = ['finish', 'code-review', 'tests', 'commit']

// Only the first step of a resumed run may have been cut off midway.
async function runSteps(where, stateName, order, from, steps) {
  const start = Math.max(order.indexOf(from), 0)
  for (const [name, run] of Object.entries(steps)) {
    const i = order.indexOf(name)
    if (i < start) continue
    await run(name === from)
    await recordStep(where, stateName, name)
  }
}

async function catchStop(run) {
  try {
    await run()
    return null
  } catch (err) {
    if (!(err instanceof Stop)) throw err
    stops.push(err.stop)
    return err.stop
  }
}

async function runRootPhase({ n, name, from }) {
  const where = `F${n} · ${name}`
  phase(where)
  log(`Faza ${n}: ${name}${from ? ` (od ${from})` : ''}`)
  await runSteps(where, `phase-${n}`, ROOT_STEPS, from, {
    phase: resumed => runPhase(where, n, resumed),
    finish: () => runFinish(where, PHASE_FINISH, PHASE_SCOPE),
    commit: async () => {
      verifiedHead = await runCommit(where, { head: verifiedHead, withPlan: planTracked })
    },
  })
}

function worktreePhase({ n, name, phaseBranch, dir, from, tip, merging }, wave) {
  const where = `F${n} · ${name}`
  const note = `${runDir}/phase-${n}.md`
  tip ??= verifiedHead
  const run = steps => runSteps(where, `phase-${n}`, WORKTREE_STEPS, from, steps)

  return {
    where,
    merging,
    create: () =>
      run({
        'create-worktree': () => createWorktree(where, { head: tip, phaseBranch, dir }),
      }),
    work: () =>
      run({
        phase: resumed => runPhase(where, n, resumed, { dir, note }),
        finish: () => runFinish(where, PHASE_FINISH, PHASE_SCOPE, dir),
        commit: async () => {
          tip = await runCommit(where, { head: tip, dir, withPlan: false })
        },
      }),
    merge: () =>
      run({
        merge: resumed => runMerge(where, { n, phaseBranch, tip, note, wave }, resumed),
        'merge-commit': async () => {
          verifiedHead = await runMergeCommit(where, { head: verifiedHead, tip })
        },
        cleanup: () => runCleanup(where, { phaseBranch, dir }),
      }),
  }
}

async function runWave(wave) {
  log(`Fala równoległa: ${wave.map(p => `F${p.n}`).join(', ')}`)
  const members = wave.map(p => worktreePhase(p, wave))

  // One at a time, before any merge moves the tip: every worktree starts from the same commit.
  const created = []
  for (const member of members) if (!(await catchStop(member.create))) created.push(member)

  // Merges run in the root one at a time, in phase order, each as soon as its phase and the earlier merges are done.
  // The phase whose merge is in progress goes first: its MERGE_HEAD in the root would block any other merge.
  const order = [...created.filter(m => m.merging), ...created.filter(m => !m.merging)]
  let earlierMerges = Promise.resolve()
  let unfinishedMerge = null
  for (const member of order) {
    const workStop = catchStop(member.work)
    earlierMerges = Promise.all([workStop, earlierMerges]).then(async ([failed]) => {
      if (failed) return
      if (unfinishedMerge) {
        stops.push({ where: member.where, step: 'merge', gaps: [`główny katalog zajmuje niedokończony merge: ${unfinishedMerge}`] })
        return
      }
      const stop = await catchStop(member.merge)
      if (stop && stop.step !== 'cleanup') unfinishedMerge = stop.where
    })
  }
  await earlierMerges
}

async function runFinal() {
  const where = `Końcowy (${base})`
  phase(where)
  await runSteps(where, 'final', FINAL_STEPS, finalFrom, {
    finish: () => runFinish(where, FINAL_FINISH, BASE_SCOPE),
    'code-review': () => runCodeReview(where),
    tests: () => runChild(where, 'tests', 'tests-run', { scope: BASE_SCOPE, repairAgent: PHASE_AGENT, where }),
    commit: async () => {
      verifiedHead = await runCommit(where, { head: verifiedHead, withPlan: false })
    },
  })
}

// The launcher builds waves by hand, and without worktrees a wave would run only its first phase.
if (waves.some(wave => wave.length > 1 && wave.some(p => !p.dir || !p.phaseBranch))) {
  throw new Error('Każda faza fali z kilkoma fazami wymaga dir i phaseBranch.')
}

// A phase with a dir works in its own worktree, also when a resumed run leaves it alone in its wave.
for (const wave of waves) {
  if (stops.length) break
  if (wave.some(p => p.dir)) await runWave(wave)
  else await catchStop(() => runRootPhase(wave[0]))
}
if (!stops.length) await catchStop(runFinal)

return { stops, checklist, decisions, skipped, rejected, repairs, merges, notes: [...notes] }
