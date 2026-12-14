---
name: exec-plan
description: >
  Wykonuje cały plan z plans/[slug].md bez nadzoru: pytania na starcie, potem
  workflow phase → finish etapów eachPhase → commit dla każdej fazy, a na
  końcu finish, code-review, pełne testy i commit względem bazy.
argument-hint: "<model-phase> <effort-phase> <model-review> <effort-review> <plan> [baza]"
disable-model-invocation: true
---

# Exec plan

Jedyny moment rozmowy z użytkownikiem to pytania na starcie i raport na końcu.
Wszystko pomiędzy robi workflow, który weryfikuje każdy krok niezależnym
agentem. Brak albo blokadę środowiska bada i naprawia agent naprawczy, po czym
weryfikacja rusza od nowa. Workflow staje, gdy trzy naprawy nie wystarczą albo
naprawa niczego nie zmieni. Kroki weryfikują buildem, lintem i testami
dotkniętymi zmianą; pełny zestaw testów przechodzi raz, przed końcowym
commitem.

Fazy idą falami: fazy bez wzajemnych zależności jednocześnie, każda na własnym
branchu we własnym worktree, a agent mergujący wciąga je pojedynczo do
bieżącego brancha. Kolejne wywołanie z tymi samymi argumentami wznawia
przerwany run.

## 1. Argumenty

- Modele: `haiku`, `sonnet`, `opus`, `fable`. Efforty: `low`, `medium`, `high`,
  `xhigh`, `max`. Para phase obsługuje skill phase i merge faz; para review
  obsługuje finish i code-review, poza modelem z `applyModel` etapu w
  `finish.json`.
- Plan: ścieżka (także z `@`) lub slug pod `<git-root>/plans/`.
- Baza: domyślnie gałąź, od której wyszedł bieżący branch. Spośród `develop`,
  `master` i `release/*` (lokalnych, a gdy ich brak — `origin/`) wybierz tę z
  najmniejszym `git rev-list --count <kandydat>..HEAD`. Remis → zapytaj w
  kroku 5.

Brak wymaganego argumentu lub nieznana wartość → wypisz składnię z
argument-hint i zakończ.

## 2. Stan poprzedniego runu

Katalog runu to `<git-common-dir>/exec-plan/<bieżący branch>/<slug planu>/`
(`git rev-parse --path-format=absolute --git-common-dir`). Workflow trzyma w nim
`phase-<N>.state` i `final.state` (jedna linia na zweryfikowany krok, w
kolejności) oraz notatki `phase-<N>.md` faz równoległych, a plik `running`
leży w nim od kroku 7 do raportu. Jest `running` → zapytaj od razu, jak w
kroku 5, czy run wykonuje jeszcze inna sesja: tak → zakończ. Katalog istnieje →
poprzedni run stanął lub został przerwany i ten run go wznawia. Wyjątek:
`final.state` kończy się linią `commit` → poprzedni run doszedł do końca, a
przerwano go przed usunięciem katalogu: usuń katalog. Brak katalogu → świeży
run: pomiń resztę tego kroku.

Kroki fazy w roocie: `phase`, `finish`, `commit`. Kroki fazy w worktree:
`create-worktree`, `phase`, `finish`, `commit`, `merge`, `merge-commit`,
`cleanup`.
Kroki etapu końcowego: `finish`, `code-review`, `tests` (pełny zestaw testów),
`commit`. Krok startowy to
następny po ostatniej linii pliku stanu, a potem poprawka wg gita, który przy
rozjeździe wygrywa:

- **Faza w worktree** (istnieje jej branch lub worktree wg reguły nazw z
  kroku 4 albo plik stanu z linią `create-worktree`):
  - faza `[x]` w planie w `HEAD`, brancha i worktree nie ma → gotowa,
  - inaczej brancha i worktree nie ma → faza od nowa: usuń jej plik stanu i
    notatkę,
  - faza `[x]` w planie w `HEAD`, a branch lub worktree został → `cleanup`
    (nie `git branch --merged`: obejmuje też branch bez własnych commitów),
  - `MERGE_HEAD` roota to czubek jej brancha → `merge`, a gdy stan ma linię
    `merge` → `merge-commit`,
  - branch ma commit ponad `git merge-base` z bieżącym branchem, a worktree
    jest czysty → `merge`,
  - inaczej krok ze stanu, nie dalej niż `commit`; stan bez linii
    `create-worktree` przy istniejącym worktree → `phase`.
- **Faza w roocie:** `[x]` w planie w `HEAD` → gotowa. Inaczej krok ze stanu,
  a bez pliku stanu `phase`: skill phase stawia `[x]` przed weryfikacją, więc
  `[x]` w drzewie roboczym nie znaczy, że krok `phase` przeszedł.
- **Etap końcowy:** wszystkie fazy gotowe → krok po ostatniej linii
  `final.state`, a bez pliku `finish`.

Plan ignorowany przez git (`git check-ignore`) nie ma znaczników w `HEAD`:
zamiast `[x]` w planie w `HEAD` sprawdzaj linię `commit` w pliku stanu fazy w
roocie, a przy fazie w worktree linię `merge-commit` w jej pliku stanu albo
merge commit w historii `HEAD`, którego drugi rodzic to czubek jej brancha
(`git log --merges --format=%P`): linia mogła przepaść po udanym commicie.

Niejednoznaczność trafia do pytań z kroku 5, z rekomendacją: branch fazy bez
worktree lub worktree bez brancha, brudny root, którego nie tłumaczy ani faza w
roocie w toku, ani merge w toku, `MERGE_HEAD` spoza branchy faz, plan ze
znacznikiem sprzecznym z gitem.

## 3. Kontrole

Zatrzymaj się z powodem, gdy:

- `HEAD` jest odłączony (`git branch --show-current` pusty),
- bieżący branch to baza,
- drzewo robocze roota nie jest czyste, a krok 2 nie wykrył wznowienia, które
  te zmiany tłumaczy,
- baza nie istnieje,
- w planie nie została żadna faza `[ ]`, a krok 2 nie wykrył fazy ani etapu
  końcowego do wznowienia,
- plan z kilkoma fazami nie ma sekcji **Order** (starszy format z `Depends on`
  w fazach): poproś o jej dopisanie wg skilla plan,
- faza do wykonania ma w **Order** poprzednika `[!]` lub `[~]`.

## 4. Harmonogram fal

- Fazy do wykonania to fazy `[ ]` i fazy wznawiane z kroku 2.
- Poprzednicy z sekcji **Order** planu wyznaczają fale: fala to fazy, których
  wszyscy poprzednicy są gotowi albo w falach wcześniejszych. Gotowa jest faza
  `[x]`, która nie jest do wykonania: faza wznawiana może mieć `[x]` w drzewie
  roboczym przed swoim commitem. Fal z Order nie przepisuj: ułożono je razem
  z fazami gotowymi, a bez nich faza może trafić do wcześniejszej fali.
- Sprawdź, czy `Touches` faz jednej fali się nakładają, wg reguły z sekcji
  Order i Touches w `~/.claude/skills/plan/SKILL.md`.
- Każde nakładanie to pytanie w kroku 5. Rekomendacja: faza o wyższym numerze
  czeka na niższą, jakby ta była jej poprzednikiem. Po odpowiedzi przelicz
  fale.
- Fala z jedną fazą idzie w roocie, bez brancha i worktree, a faza sama
  odhacza plan. Wyjątek: faza wznawiana, która ma już branch lub worktree,
  zostaje w worktree.
- **Reguła nazw.** Faza w worktree dostaje slug: `p<N>-` i dwa–trzy pierwsze
  słowa nazwy w kebab-case ASCII (np. `p3-test-t1`). Faza wznawiana zachowuje
  slug swojego brancha. Jej branch to `<bieżący>-<slug>`, a worktree
  `<git-root>/.claude/worktrees/<bieżący>-<slug>`.
- Któraś fala ma co najmniej dwie fazy → pokaż harmonogram (fale, fazy,
  branche) jako pytanie do potwierdzenia w kroku 5. Inaczej → jedna linia
  informacyjna, bez pytania.

## 5. Pytania

- Przeczytaj cały plan, a poza wznowieniem także pliki z Repo context i kod,
  którego dotykają fazy do wykonania.
- Zbierz każde pytanie, którego odpowiedź może zmienić implementację:
  niejasny zakres, wybór między podejściami, konwencja, ryzyko, Open questions
  planu. Nie pytaj o to, co plan lub repo już rozstrzyga. Przy wznowieniu
  pomiń te pytania: zadał je run, który stanął.
- Dodaj pytania z kroków 2 i 4.
- Plan z `Reviewed: never` → dodaj pytanie, czy najpierw uruchomić
  `/plan-review`. Tak → zakończ z prośbą o `/plan-review`, a potem ponowne
  `/exec-plan`.
- Pytaj przez AskUserQuestion, do 4 pytań na wywołanie, w kolejnych rundach aż
  do wyczerpania. Rekomendowana opcja pierwsza.
- Brak pytań → powiedz to w jednej linii i idź dalej.

## 6. Zapisz odpowiedzi

Przy wznowieniu pomiń ten krok: commit planu wciągnąłby zmiany wznawianego
kroku.

- Dopisz odpowiedzi do Key decisions (pre-implementation) planu: decyzja,
  dlaczego, co odrzucono. Podbij Last updated.
- Zacommituj sam plan jedną krótką linią opisującą zmianę, żeby odpowiedzi nie
  wpadły do commitu fazy 1. Plan ignorowany przez git (`git check-ignore`) →
  nie commituj go i nie dodawaj siłą.

## 7. Uruchom workflow

Wywołanie tego skilla to zgoda użytkownika na workflow oraz na jego commity,
branche, worktree, merge i usuwanie zmergowanych branchy.

- Harmonogram ma fazę w worktree, a `git check-ignore -q .claude/worktrees/x`
  nie potwierdza ignorowania → dopisz linię `.claude/worktrees/` do
  `<git-common-dir>/info/exclude` i powiedz to w jednej linii.
- Utwórz katalog runu, jeśli go nie ma, i pusty plik `running` w nim.
- Wczytaj `~/.claude/skills/finish/finish.json`.
- Uruchom Workflow z `name` = `exec-plan-run` i `args`, każda ścieżka z
  ukośnikami `/`:
  - `plan` — ścieżka planu od korzenia repo,
  - `root` — bezwzględna ścieżka korzenia repo (`git rev-parse
    --show-toplevel`),
  - `branch` — bieżący branch,
  - `runDir` — bezwzględna ścieżka katalogu runu,
  - `waves` — fale w kolejności, pusta przy wznowieniu etapu końcowego. Fala to
    lista faz `{ n, name }` w kolejności numerów. Faza w worktree dostaje też
    `phaseBranch` i `dir`: branch i bezwzględną ścieżkę worktree wg reguły
    nazw z kroku 4. Faza wznawiana dostaje `from` z krokiem startowym, a gdy
    jej branch istnieje, także `tip` z sha czubka tego brancha. Faza, której
    czubek to `MERGE_HEAD` roota, dostaje też `merging: true`,
  - `notes` — bezwzględne ścieżki notatek `phase-<N>.md`, które już leżą w
    katalogu runu; pusta lista przy świeżym runie,
  - `multiPhase` — czy plan ma więcej niż jedną fazę,
  - `finalFrom` — krok startowy wznawianego etapu końcowego; pomiń bez
    takiego wznowienia,
  - `head` — sha HEAD roota po kroku 6,
  - `planTracked` — false, gdy plan jest ignorowany przez git,
  - `phaseModel`, `phaseEffort`, `reviewModel`, `reviewEffort`, `base`,
  - `finish` — zawartość `finish.json`.
- Powiedz w jednej linii, że workflow ruszył i że postęp widać w `/workflows`.
  Czekaj na powiadomienie o końcu — nie odpytuj.

## 8. Raport

Z wyniku workflowu:

- **Stan:** wszystkie fazy gotowe albo zatrzymany — każdy wpis `stops`: gdzie,
  na którym kroku, z jakimi brakami. Przy stopie dodaj: zmiany tego kroku leżą
  niezacommitowane w roocie albo w worktree fazy, a faza zablokowana w
  worktree zostaje w planie jako `[ ]`; po naprawie ponowne `/exec-plan` z
  tymi samymi argumentami wznowi run od tego kroku.
- **Fale:** harmonogram, który poszedł: fale, fazy i tryb każdej (root albo
  branch w worktree).
- **Merge'e** (`merges`): faza, branch i każdy rozwiązany konflikt (plik, jak
  rozwiązano) — M1, M2... Merge bez konfliktów to jedna linia.
- **Notatki** (`notes`): przeczytaj pliki i podaj dla każdej fazy, co założyła
  o pracy innych faz i czego jej brakowało. Pomiń, gdy brak.
- **Checklista:** każda faza i krok ze statusem i liczbą rund weryfikacji.
  Przy planie z jedną fazą zaznacz, że końcowy finish pominął etapy
  `eachPhase`.
- **Naprawy** (`repairs`): gdzie, krok, runda, przyczyna, co zmieniono,
  fałszywe alarmy i czego nie naprawiono — D1, D2... Pomiń, gdy brak.
- **Ostrzeżenia** (`warnings` z `checklist`): czego weryfikator nie mógł
  sprawdzić przez środowisko i dlaczego. Pomiń, gdy brak.
- **Decyzje** (`decisions`): decyzja, dlaczego, alternatywa — oznaczone A1,
  A2...
- **Pominięte ✗ warte decyzji** (`skipped`) — B1, B2...
- **Odrzucone znaleziska code-review** (`rejected`) — C1, C2...
- **Commity:** `git log --oneline` od `head` przekazanego workflowowi.

Po raporcie usuń plik `running`, a po runie bez stopu (`stops` puste) cały
katalog runu. Po stopie zostaw katalog: jest podstawą wznowienia.
