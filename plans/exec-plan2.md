# exec-plan2: równoległe fazy planu

_Last updated: 2026-12-14 — commit `4d8b5e7`_
_Reviewed: 2026-12-14 — commit `45689c7`_

## Phases
- [x] 1. Przygotowanie: kopie, format planu, praca we wskazanym katalogu
- [x] 2. Orkiestracja: fale, worktree, merge, notatki, stan, wznawianie
- [x] 3. Test T1: plik a i wspólny plik
- [x] 4. Test T2: plik b i wspólny plik
- [x] 5. Test T3: plik c z treści T1 i T2
- [x] 6. Test T4: plik d z treści T1 i T2
- [x] 7. Test T5: sprawdzenie, sprzątanie, odblokowanie fazy 8
- [x] 8. Podmiana: nowe pliki pod starymi nazwami, usunięcie kopii

## Goal

`/exec-plan` wykonuje fazy planu falami: fazy bez wzajemnych zależności idą
jednocześnie, każda na własnym branchu `<bieżący>-<slug fazy>` we własnym
worktree, a osobny agent merguje je do bieżącego brancha i rozwiązuje
konflikty. Faza zależna startuje dopiero po zmergowaniu swoich zależności.
Zależności i dotykane obszary zapisuje już `/plan`. Przerwany run wznawia
kolejne wywołanie `/exec-plan` bez podawania miejsca, w miarę możliwości od
kroku, na którym stanął. Na końcu w repo zostają tylko nowe wersje pod starymi
nazwami (`exec-plan`, `phase`, `plan`, `plan-review`, `exec-plan-run`,
`finish-run`), a kopie z dwójką znikają.

## Constraints / non-goals

- **Nic ręcznie.** Cały plan wykonują trzy runy: run 1 starym `/exec-plan`
  (fazy 1–2), run 2 nowym `/exec-plan2` (fazy 3–7), run 3 starym `/exec-plan`
  (faza 8). Jedyne czynności użytkownika to wywołania komend i
  `/reload-skills` (lub nowa sesja) między runami.
- **Stare pliki nietknięte do fazy 8.** Fazy 1–7 i etapy końcowe runów 1 i 2
  nie zmieniają ani bajtu w `claude/skills/{exec-plan,phase,plan,plan-review}/`
  i `claude/workflows/{exec-plan-run,finish-run,code-review-run}.js`. Repo jest
  żywą konfiguracją, więc każda zmiana działa od razu we wszystkich sesjach, w
  tym w runie, który ją robi, i w runach użytkownika w innych projektach.
- **Zgodność wstecz nowych wersji.** `phase2` i `finish2-run` wywołane tak jak
  dzisiejsze `phase` i `finish-run` (te same argumenty, bez nowych) zachowują
  się jak one. Wymaga tego faza 8, ręczne `/phase` i `/finish` oraz stare runy,
  które przeżyją podmianę.
- **Bez zmian:** skill `finish`, `finish.json`, skille `shape`, `polish`,
  `clarify`, `_shared/report.md`.
- **Poza zakresem:** podział jednej fazy na kilku agentów (odłożone, patrz
  Open questions), żywa komunikacja między agentami, start fazy „gdy tylko
  zależności są zmergowane” zamiast fal, limit jednoczesnych faz.
- **Bez rebase, bez odrzucania zmian.** Ustawienia użytkownika blokują
  `git rebase`, `git reset --hard`, `git clean`, `git restore`,
  `git checkout --` i `git push`. Workflow ich nie używa i ich nie obchodzi.

## Key decisions (pre-implementation)

- **Fale z `Depends on`.** Fala to fazy do wykonania, których wszystkie
  zależności są `[x]` albo w falach wcześniejszych. Odrzucono start „gdy
  gotowe”: samotna faza pracuje wprost w roocie, a root bywa wtedy zajęty
  merge'em; fale łatwiej też wznawiać.
- **Fala z jedną fazą idzie wprost na bieżącym branchu w roocie, jak dziś**
  (bez brancha i worktree, faza sama odhacza plan). Plan w pełni sekwencyjny
  zachowuje się jak pod starym exec-plan. Odrzucono worktree dla każdej fazy:
  zimny start (restore, pełny build) i brak ignorowanych plików byłyby
  regresją dla planów sekwencyjnych.
- **Fala z co najmniej dwiema fazami:** każda faza dostaje branch
  `<bieżący>-<slug fazy>` i worktree `.claude/worktrees/<branch>`, tworzone z
  czubka bieżącego brancha. Slug fazy to `p<N>-` i dwa–trzy pierwsze słowa
  nazwy w kebab-case ASCII (np. `p3-test-t1`): numer daje unikalność, a krótka
  ścieżka worktree nie wpada w limit długości ścieżek Windows. W tym katalogu
  idą wszystkie jej kroki: phase, finish etapów `eachPhase`, naprawy, commit
  (jeden commit na fazę). Odrzucono katalog obok repo (`../<repo>-<branch>`):
  zapis poza katalogiem sesji wymaga zgody, a `.claude/worktrees/` to
  udokumentowane miejsce Claude Code. Odrzucono `isolation: 'worktree'` w
  `agent()`: daje każdemu agentowi osobny świeży worktree, a kroki fazy
  (phase, weryfikacja, naprawa, finish, commit) muszą dzielić jeden. Gdy
  harmonogram ma taką falę, a `.claude/worktrees/` nie jest ignorowane przez
  git, launcher dopisuje je do `<git-common-dir>/info/exclude` i mówi to w
  jednej linii. Odrzucono zatrzymanie launchera: wymusza ręczną zmianę
  śledzonego `.gitignore`, a plan sekwencyjny worktree nie potrzebuje.
- **Agent mergujący, pojedynczo, w roocie, w kolejności numerów faz.** Zwykły
  `git merge --no-ff` (merge commity w historii), model i effort pary phase.
  Dostaje Goal i Scope mergowanych faz oraz ich notatki. Po merge'u build i
  testy z pętlą weryfikacja → naprawa jak w pozostałych krokach, bo dwie
  zielone fazy mogą dać czerwoną sumę bez konfliktu tekstowego. Potem usuwa
  worktree i branch (`git branch -d`). Odrzucono historię liniową
  (cherry-pick, squash): decyzja użytkownika.
- **Plan kanoniczny to plik w roocie.** Agenci faz w worktree czytają go po
  ścieżce bezwzględnej i nie zapisują ani jego, ani kopii w worktree. `[x]`,
  sha, wpisy Decisions log i Last updated zapisuje agent mergujący, w tym
  samym commicie co merge. Jeden piszący, więc plan nigdy nie daje konfliktu.
- **Awaria fazy w fali:** pozostałe fazy fali kończą i się mergują, potem run
  staje. Kolejne fale nie startują.
- **Notatki zamiast rozmowy.** Każda faza fali z co najmniej dwiema fazami
  kończy notatką: co zmieniła, co założyła o cudzej pracy, czego potrzebowała.
  Czyta je agent mergujący i fazy kolejnych fal. Faza samotna w fali notatki
  nie pisze: nie ma rodzeństwa, a jej decyzje trafiają wprost do Decisions log.
  Faza, której brakuje czegoś od rodzeństwa, przyjmuje założenie, zapisuje je
  jako ⚠ i idzie dalej; twardy brak to `blocked`.
  Odrzucono czat: agent workflowu to jedno wywołanie i nie czeka na odpowiedź,
  a potrzeba rozmowy między równoległymi fazami oznacza błąd planu.
- **Katalog runu we wspólnym katalogu gita**
  (`<git-common-dir>/exec-plan/<slug planu>/`): nigdy nie jest śledzony,
  widzą go wszystkie worktree, przeżywa sesję. Każda faza ma własny plik stanu
  i własny plik notatki, żeby równoległe fazy nie nadpisywały sobie zapisów.
  Launcher usuwa katalog po raporcie z runu zakończonego bez stopu; zostaje po
  stopie lub przerwaniu jako podstawa wznowienia. Odrzucono zostawianie go po
  udanym runie: każdy kolejny run planu wykryłby „poprzedni run”.
- **Wznawianie automatyczne.** Po każdym zweryfikowanym kroku lekki agent
  (haiku, low) dopisuje wpis do pliku stanu fazy. Odrzucono wpis przez
  weryfikatora: ten ma zakaz zmiany plików, a krok bez punktów weryfikacji
  (np. finish bez zastosowanych wyników) nie ma weryfikatora. Launcher na
  starcie uzgadnia stan z gitem (branche, worktree, commit fazy, merge w toku,
  znaczniki planu); przy rozjeździe wygrywa git, a niejednoznaczność trafia do
  pytań startowych. Krok przerwany w połowie jest kontynuowany na zastanych
  zmianach. Odrzucono wbudowane wznawianie Workflow (`resumeFromRunId`): działa
  tylko w tej samej sesji i zależy od kolejności startu agentów. Odrzucono
  argument wznowienia ze starego exec-plan: zastępuje go wykrywanie.
- **Format planu:** `Depends on` znaczy „potrzebuje kodu lub wyniku tej fazy”,
  a nowe pole `Touches` wymienia pliki, katalogi i obszary, które faza zmienia,
  łącznie ze wspólnymi (rejestracje, konfiguracja, migracje). Fazy bez ścieżki
  zależności i z rozłącznym `Touches` mogą iść równolegle. Faza bez pola
  `Touches` (plan sprzed nowego `/plan`) nakłada się z każdą fazą swojej fali.
  Przy nakładającym się `Touches` w jednej fali launcher rekomenduje kolejność
  po numerach.
- **Kopie wszystkiego, co się zmienia, podmiana na końcu.** Odrzucono zmiany w
  miejscu, nawet zgodne wstecz: wpół zmieniony plik zepsułby działające runy.
  `code-review-run` się nie zmienia, bo etap końcowy idzie w roocie, więc
  `exec-plan2-run` woła oryginał. Odrzucono kopię `code-review2-run` z
  argumentem katalogu roboczego: nic nie wołałoby jej w worktree.
- **Trzy runy sterowane znacznikiem `[!]`.** Stary i nowy launcher biorą tylko
  fazy `[ ]`, więc fazy następnego etapu startują jako `[!]`, a ostatnia faza
  etapu zmienia je na `[ ]`. Każdy run kończy się czysto, z etapem końcowym.
  Odrzucono dwa pliki planu i ręczny rename: decyzja użytkownika.
- **Fazę 8 wykonuje stary exec-plan.** exec-plan2 usunąłby `finish2-run` i
  `phase2`, których jego własne kolejne kroki używają po nazwie. Stary run po
  podmianie woła `finish-run` i dostaje nową treść, co działa dzięki zgodności
  wstecz. Odrzucono podmianę w dwóch fazach: między nimi istniałyby dwie kopie
  kodu i `/shape` by je scalał.
- **Komentarz migracyjny w każdej kopii i w każdym pliku testowym.** Bez niego
  `/shape` zgłosi kopie jako duplikację, a pliki testowe jako zbędne, i
  zastosuje poprawkę. Komentarz w kopii mówi też, że jej oryginał jest
  zamrożony do fazy 8: przegląd zgłasza wyniki także spoza zakresu diffa i
  mógłby powtórzyć poprawkę kopii w żywym oryginale.
- **Harmonogram do potwierdzenia tylko przy równoległości.** Launcher pyta o
  harmonogram fal, gdy któraś fala ma co najmniej dwie fazy albo `Touches` się
  nakładają. Plan w pełni sekwencyjny dostaje jedną linię informacyjną bez
  pytania. Odrzucono pytanie zawsze: plan sekwencyjny ma działać jak pod
  starym exec-plan.
- **Wiadomość merge commita jak commit fazy:** jedna linia
  `Merge <co zmieniła faza>`, bez nazwy planu i numeru fazy, z prefiksem
  ticketu wg tej samej reguły co commit fazy. Odrzucono domyślną wiadomość
  gita: niesie numer fazy w nazwie brancha.
- **Merge bez czekania na całą falę.** Faza fali merguje się, gdy skończy, a
  wszystkie fazy fali o niższych numerach są już zmergowane lub padły.
  Odrzucono merge dopiero po całej fali: root czekałby bezczynnie na
  najwolniejszą fazę.
- **Plik planu w `Touches` nakłada się z każdą fazą fali.** Faza, której Scope
  edytuje plan, przechodzi przez istniejące pytanie o nakładające się
  `Touches` i z rekomendacją idzie sama, w roocie. Odrzucono edycje planu
  opisane w notatce i wprowadzane przez agenta mergującego: nowy mechanizm dla
  rzadkiego przypadku. Odrzucono brak obsługi: faza po cichu pominęłaby edycję
  planu albo stanęła.
- **Poprawka promptu o Dockerze także w `code-review-run`, w fazie 8.** Run 2
  pokazał, że weryfikator przy pustej komendzie testów uznaje budowanie obrazu
  z `Dockerfile` za build, a agent naprawczy włącza wtedy Docker Desktop.
  Kopie dostały w trakcie runu 2 zdanie w `testsCheck`, że budowanie obrazu
  kontenera lub paczki się nie liczy, i faza 8 przenosi je do `exec-plan-run`
  i `finish-run`. To samo zdanie faza 8 dopisuje do `code-review-run`, który
  bez tego zostałby jedynym workflowem ze starym promptem. Odrzucono
  zostawienie `code-review-run` bez zmian: decyzja użytkownika.

## Repo context a fresh Claude needs

- **Żywa konfiguracja.** Katalog konfiguracji Claude Code użytkownika linkuje
  `skills`, `workflows`, `rules` i `agents` do `claude/` w tym repo. Edycja
  pliku w roocie repo działa natychmiast. Pliki w worktree pod
  `.claude/worktrees/` nie są żywe, dopóki nie trafią do roota przez merge.
- **Pliki źródłowe:** `claude/skills/exec-plan/SKILL.md` (launcher),
  `claude/workflows/exec-plan-run.js` (fazy: phase → finish → commit, etap
  końcowy), `claude/workflows/finish-run.js`, `claude/workflows/code-review-run.js`,
  `claude/skills/phase/SKILL.md` (sekcja Tryb auto), `claude/skills/plan/SKILL.md`
  (szablon i reguły aktualizacji planu), `claude/skills/plan-review/SKILL.md`,
  `claude/skills/finish/{SKILL.md,finish.json}`.
- **Skrypt workflowu:** czysty JavaScript bez dostępu do plików i bez
  `Date.now()`; stan na dysku mogą zapisywać tylko agenci. Sub-workflow
  (`workflow('nazwa')`) ładuje się po nazwie w chwili wywołania, zagnieżdżenie
  tylko jeden poziom. Do 16 agentów naraz. `parallel()` zamienia wyjątek na
  `null`, dlatego istniejący kod używa `Promise.allSettled`, gdy potrzebuje
  treści błędu. Trzy skrypty powielają pomocnicze stałe i funkcje, bo skrypt
  nie może importować.
- **Wynik spike'a z 2026-12-14** (agenci workflowu, tryb auto, to repo):
  bez pytań o zgodę przeszło `git worktree add .claude/worktrees/<n> -b <b>`,
  Write/Edit/Read w worktree, `git -C <dir> add/commit`, `git merge --no-ff`,
  `git worktree remove`, `git branch -d` i `-D`, zapis w `.git/`. Katalog
  roboczy **nie** utrzymuje się między wywołaniami Bash: każdy prompt musi
  podać ścieżkę bezwzględną i kazać używać `git -C <dir>` albo
  `cd <dir> && komenda`. Kilku agentów dzieli jeden worktree po samej ścieżce.
  Agent workflowu nie ma narzędzi Agent ani Workflow; ma Skill, ToolSearch i
  (przez ToolSearch) SendMessage.
- **Zgoda w promptach.** Globalne reguły użytkownika wymagają zgody przed
  zmianą plików i commitem. Istniejący prompt commita mówi wprost, że
  wywołanie `/exec-plan` jest tą zgodą; to samo muszą mówić prompty tworzenia
  brancha i worktree, merge'a i usuwania brancha.
- **To repo nie ma buildu ani testów**, a jego branch główny to `main`.
  exec-plan szuka bazy wśród `develop`, `master` i `release/*`, więc bazę
  `main` trzeba podać jawnie.
- **Rejestr workflowów i skilli** odświeża `/reload-skills` albo nowa sesja.
  Bez tego `/exec-plan2` i `exec-plan2-run` nie istnieją po runie 1, a nowe
  wersje pod starymi nazwami po runie 3.
- **Nazwy kopii:** skille `exec-plan2`, `phase2`, `plan2`, `plan-review2`;
  workflowy `exec-plan2-run`, `finish2-run`.
- **Przebieg:**
  - Przed runem 1: zacommitować ten plan, wyjść z `main` na branch.
  - Run 1: `/exec-plan <modele i efforty> exec-plan2 main` → fazy 1–2.
  - `/reload-skills`.
  - Run 2: `/exec-plan2 <modele i efforty> exec-plan2 main` → fazy 3–7. Warto
    raz celowo przerwać run w trakcie fali i wywołać komendę ponownie: to test
    wznawiania. Błąd w exec-plan2 → poprawka w zwykłej sesji i ponowne
    `/exec-plan2`.
  - Run 3: `/exec-plan <modele i efforty> exec-plan2 main` → faza 8, najlepiej
    gdy w innych projektach nie działa stary run.
  - `/reload-skills`.

## Phase detail

### [x] Phase 1: Przygotowanie: kopie, format planu, praca we wskazanym katalogu
- **Goal:** Komplet kopii z dwójką w nazwie, które wywołane po staremu
  działają jak oryginały, a dodatkowo znają nowy format planu i umieją
  pracować we wskazanym katalogu.
- **Scope:**
  - Kopie sześciu plików pod nazwami z Repo context. Kopie odwołują się do
    siebie nawzajem, nigdy do oryginałów z tego zestawu: każde odwołanie po
    nazwie, także w prozie i promptach (np. „skill phase”, „skilla plan”,
    `/plan-review`, `/exec-plan` w prompcie commita). `exec-plan2-run` woła
    niezmieniony `code-review-run`. Frontmatter i opisy z nowymi nazwami.
  - Na górze każdej kopii komentarz: kopia na czas migracji, duplikacja
    celowa, oryginał zamrożony do fazy 8, usuwa ją faza 8 planu
    `plans/exec-plan2.md`.
  - `plan2`: reguła `Depends on` i pole `Touches` w szablonie, reguła, kiedy
    fazy mogą iść równolegle, oraz zachęta, by niezależne części były osobnymi
    fazami.
  - `plan-review2`: sprawdza `Touches` wobec repo, zgłasza nakładające się
    `Touches` faz bez ścieżki zależności i `Depends on` niezgodne z kodem.
  - `phase2`: tryb worktree, włączany przez wywołującego. Dostaje bezwzględną
    ścieżkę katalogu roboczego, ścieżkę planu w roocie i ścieżkę pliku notatki.
    Pracuje tylko w katalogu roboczym, planu nie zapisuje, decyzje ⚠ zwraca w
    wyniku, na końcu pisze notatkę. Bez tego trybu działa jak dzisiejsze
    `phase`.
  - `finish2-run`: opcjonalny argument z katalogiem roboczym. Podany → każdy
    prompt każe pracować w tym katalogu wg reguły ze spike'a. Niepodany →
    prompty takie jak dziś.
- **Done when:** `git status` pokazuje tylko nowe pliki (oraz ten plan); w
  kopiach nie ma odwołań do oryginałów z zestawu; przeczytanie kodu
  potwierdza, że `finish2-run` bez nowego argumentu buduje te same prompty co
  oryginał, a `phase2` bez trybu worktree ma ten sam przebieg co `phase`.
- **Risk:** low
- **Depends on:** none
- **Touches:** `claude/skills/{exec-plan2,phase2,plan2,plan-review2}/`,
  `claude/workflows/{exec-plan2-run,finish2-run}.js`

### [x] Phase 2: Orkiestracja: fale, worktree, merge, notatki, stan, wznawianie
- **Goal:** `/exec-plan2` wykonuje plan falami wg Key decisions i wznawia
  przerwany run bez argumentu.
- **Scope:**
  - Launcher `exec-plan2`: te same argumenty co exec-plan, bez wznowienia.
    Kontrole (branch to nie baza, czyste drzewo poza wykrytym wznowieniem).
    Fale z `Depends on`; zależność od fazy `[!]` lub `[~]` zatrzymuje z
    powodem. Harmonogram i nakładające się `Touches` (brak pola to
    nakładanie) w pytaniach startowych. `.claude/worktrees/` w `info/exclude`,
    gdy jest fala równoległa, a git go nie ignoruje. Wykrycie stanu
    poprzedniego runu z katalogu runu i gita. Raport rozszerzony o fale,
    merge'e z rozwiązanymi konfliktami i notatki; po raporcie z runu bez stopu
    usunięcie katalogu runu.
  - Skrypt `exec-plan2-run`: fala z jedną fazą jak dziś; fala z wieloma wg Key
    decisions (branch i worktree, kroki fazy w worktree, merge pojedynczo z
    weryfikacją i aktualizacją planu, sprzątanie); awaria w fali; wpis stanu
    lekkim agentem po każdym zweryfikowanym kroku; start każdej fazy od kroku
    ze stanu; kontynuacja przerwanego kroku na zastanych zmianach; wznowienie
    merge'a w toku. Etap końcowy bez zmian, w roocie.
  - Każdy prompt dla agenta pracującego w worktree podaje ścieżki bezwzględne
    i regułę `git -C` / `cd <dir> &&`; prompty zmieniające git zawierają
    zdanie o zgodzie.
  - Na końcu: w tym planie zmień fazy 3–7 z `[!]` na `[ ]` (lista Phases i
    Phase detail) i dopisz wpis w Decisions log.
- **Done when:** skrypt i skill są kompletne wobec Key decisions przy
  przeczytaniu; żaden oryginał nie jest zmieniony; fazy 3–7 mają `[ ]`.
  Działanie potwierdza dopiero run 2, bo repo nie ma buildu ani testów.
- **Risk:** high. Duża, nieweryfikowalna przed runem 2 faza; błędy wyjdą w
  teście.
- **Depends on:** phase 1
- **Touches:** `claude/skills/exec-plan2/`, `claude/workflows/exec-plan2-run.js`,
  `plans/exec-plan2.md`

### [x] Phase 3: Test T1: plik a i wspólny plik — 0a6e556
- **Goal:** Sztuczna faza testu exec-plan2; pierwsza z pary równoległej.
- **Scope:** Utwórz `claude/exec-plan-test/a.md` i
  `claude/exec-plan-test/shared.md`. Pierwsza linia każdego pliku testowego w
  fazach 3–6 to komentarz: sztuczny plik testu exec-plan2, celowy, nie
  zmieniać w przeglądzie, usuwa go faza 7 planu `plans/exec-plan2.md`. Druga
  linia obu plików: `T1`. `shared.md` celowo nie jest w `Touches`: to
  symulacja błędu planowania, która ma dać konflikt z fazą 4.
- **Done when:** oba pliki istnieją z opisaną treścią.
- **Risk:** low
- **Depends on:** phase 2
- **Touches:** `claude/exec-plan-test/a.md`

### [x] Phase 4: Test T2: plik b i wspólny plik — 78f428f
- **Goal:** Sztuczna faza testu; druga z pary równoległej, konflikt z fazą 3.
- **Scope:** Utwórz `claude/exec-plan-test/b.md` i
  `claude/exec-plan-test/shared.md` wg zasad z fazy 3, z drugą linią `T2`.
  Oczekiwany wynik merge'a obu faz: `shared.md` z komentarzem, potem `T1`,
  potem `T2`.
- **Done when:** oba pliki istnieją z opisaną treścią.
- **Risk:** low
- **Depends on:** phase 2
- **Touches:** `claude/exec-plan-test/b.md`

### [x] Phase 5: Test T3: plik c z treści T1 i T2 — 531d00d
- **Goal:** Sztuczna faza testu; sprawdza, że faza zależna widzi zmergowane
  fazy 3 i 4.
- **Scope:** Utwórz `claude/exec-plan-test/c.md`: komentarz jak w fazie 3,
  potem linie `T1` i `T2` przepisane z `shared.md`, potem `T3`. Brak
  `shared.md` lub którejś z linii → faza zablokowana.
- **Done when:** plik istnieje z opisaną treścią.
- **Risk:** low
- **Depends on:** phase 3, phase 4
- **Touches:** `claude/exec-plan-test/c.md`

### [x] Phase 6: Test T4: plik d z treści T1 i T2 — b6f8c29
- **Goal:** Sztuczna faza testu; druga faza drugiej fali równoległej.
- **Scope:** Utwórz `claude/exec-plan-test/d.md`: komentarz jak w fazie 3,
  potem druga linia z `a.md`, druga linia z `b.md`, potem `T4`. Brak `a.md`
  lub `b.md` → faza zablokowana.
- **Done when:** plik istnieje z opisaną treścią.
- **Risk:** low
- **Depends on:** phase 3, phase 4
- **Touches:** `claude/exec-plan-test/d.md`

### [x] Phase 7: Test T5: sprawdzenie, sprzątanie, odblokowanie fazy 8
- **Goal:** Potwierdzić wynik testu, usunąć sztuczne pliki i oddać plan
  staremu exec-plan.
- **Scope:**
  - Sprawdź: `shared.md`, `c.md` i `d.md` mają oczekiwaną treść; historia
    zawiera merge commity faz 3, 4, 5 i 6; `git worktree list` pokazuje tylko
    root; nie ma branchy `<bieżący>-<slug>` po fazach testu; fazy 3–6 mają
    `[x]` z sha; każda decyzja ⚠ wymieniona w notatkach faz 3–6 ma wpis w
    Decisions log, a brak takich decyzji nie jest niespełnionym punktem;
    katalog runu ma notatki i stan faz 3–6.
  - Niespełniony punkt → zostaw pliki jako dowód i oznacz fazę `[!]` z wpisem
    w Decisions log.
  - Wszystko spełnione → usuń `claude/exec-plan-test/`, zmień fazę 8 z `[!]`
    na `[ ]` (lista Phases i Phase detail), dopisz wpis w Decisions log.
- **Done when:** katalog testowy nie istnieje; faza 8 ma `[ ]`.
- **Risk:** low
- **Depends on:** phase 5, phase 6
- **Touches:** `claude/exec-plan-test/`, `plans/exec-plan2.md`

### [x] Phase 8: Podmiana: nowe pliki pod starymi nazwami, usunięcie kopii
- **Goal:** W repo zostają tylko nowe wersje pod starymi nazwami.
- **Scope:** Wykonuje stary `/exec-plan` (run 3). Każdą kopię przenieś na
  miejsce oryginału (nadpisując go), przywróć nazwy bez dwójki we
  frontmatterze, opisach, `meta` workflowów i wszystkich wzajemnych
  odwołaniach, usuń komentarze migracyjne, usuń katalogi i pliki kopii. Nie
  zmieniaj zachowania. Plik tego planu zachowuje nazwę. W `testsCheck`
  `code-review-run.js` dopisz zdanie o budowaniu obrazu kontenera lub paczki,
  takie jak w `testsCheck` kopii.
- **Done when:** grep po `claude/` nie znajduje `exec-plan2`, `phase2`,
  `plan2`, `plan-review2` ani `finish2-run`; kopie nie istnieją; sześć plików
  pod starymi nazwami ma treść kopii z poprawionymi nazwami, a
  `code-review-run.js` różni się od wersji sprzed fazy tylko tym zdaniem.
- **Risk:** medium. Run, który to robi, po tej fazie woła `finish-run` już w
  nowej treści; działa to tylko przy zgodności wstecz z fazy 1.
- **Depends on:** phase 7
- **Touches:** `claude/skills/{exec-plan,phase,plan,plan-review}/`,
  `claude/skills/{exec-plan2,phase2,plan2,plan-review2}/`,
  `claude/workflows/`

## Decisions log (during implementation)
Append-only. Each entry: `YYYY-MM-DD — decision — why`. Future sessions add to this as choices are made.

- 2026-12-14 — fazy 3–7 startują jako `[!]` — wykonuje je dopiero
  `/exec-plan2`, który powstaje w fazach 1–2; odblokowuje je faza 2.
- 2026-12-14 — faza 8 startuje jako `[!]` — wykonuje ją stary `/exec-plan` po
  teście; odblokowuje ją faza 7.
- 2026-12-14 — komentarz migracyjny w kopiach skilli stoi pod frontmatterem,
  a w kopiach workflowów w pierwszej linii, i nie podaje ścieżki oryginału
  („ten sam plik bez dwójki”) — frontmatter musi zaczynać plik, a ścieżka
  oryginału byłaby odwołaniem, którego zabrania Done when fazy 1.
- 2026-12-14 — ⚠ tryb worktree w `phase2` włączają argumenty
  `worktree <katalog> <notatka>` po `auto`, a plan idzie jako ścieżka
  bezwzględna w pierwszym argumencie — wywołanie bez nich jest identyczne z
  dzisiejszym `phase`, a tryb widać w argument-hint — alternatywa: ścieżki
  podane prozą w prompcie wywołującego, bez nowych argumentów.
- 2026-12-14 — ⚠ w trybie worktree `phase2` zapisuje w notatce wszystkie
  decyzje jako gotowe wpisy Decisions log, a w wyniku zwraca tylko ⚠ — planu
  nie wolno jej zapisać, więc bez tego zwykłe decyzje by przepadły —
  alternatywa: notatka tylko z ⚠, zwykłe decyzje pominięte.
- 2026-12-14 — ⚠ `finish2-run` bierze katalog roboczy w argumencie `dir` i
  dokleja regułę pracy w katalogu na początku każdego promptu (podział,
  analiza, scalenie, zastosowanie, weryfikacja, naprawa) — jedno miejsce
  zamiast zmiany każdego promptu, a bez `dir` prompty są bajt w bajt jak w
  oryginale — alternatywa: reguła wpleciona osobno w treść każdego promptu
  i w komendy zakresu (`git -C` w `diffCommand`).
- 2026-12-14 — ⚠ zwrot decyzji ⚠ w wyniku trybu worktree nakazuje prompt
  wywołania `phase2` w `exec-plan2-run`, który pisze faza 2, a nie skill —
  w trybie auto kontrakt wyniku niesie już prompt wywołującego, więc oba
  tryby mają go w jednym miejscu — alternatywa: zdanie o zwrocie ⚠ w sekcji
  Tryb worktree skilla `phase2`.

- 2026-12-14 — fazy 3–7 zmienione z `[!]` na `[ ]` — faza 2 dostarczyła
  `/exec-plan2`, który je wykonuje w runie 2.
- 2026-12-14 — tryb fazy wyznacza pole `slug` w argumentach skryptu, nie
  rozmiar fali — faza wznawiana, która po zmergowaniu rodzeństwa została sama
  w fali, ma już branch i worktree i musi w nich dokończyć.
- 2026-12-14 — skrypt zwraca listę `stops` zamiast jednego `stop` — w fali
  równoległej może paść kilka faz naraz, a raport ma pokazać każdą.
- 2026-12-14 — launcher przekazuje skryptowi `root`, `branch`, `runDir`,
  `waves` i `notes`, a ścieżki brancha, worktree, stanu i notatki fazy składa
  skrypt — skrypt nie czyta plików ani gita, a jedno miejsce składania
  ścieżek nie pozwala launcherowi i skryptowi się rozjechać.
- 2026-12-14 — ⚠ merge fazy to trzy weryfikowane kroki: `merge`
  (`git merge --no-ff --no-commit`, konflikty, aktualizacja planu, bez
  commita), `merge-commit` i `cleanup` — build i testy sprawdzają merge przed
  commitem, więc poprawki agenta naprawczego i zmiana planu trafiają do
  merge commita zamiast do osobnego commita po nim — alternatywa: jeden krok
  z commitem od razu i osobny commit naprawczy przy czerwonej sumie.
- 2026-12-14 — ⚠ stop na kroku `merge` lub `merge-commit` wstrzymuje merge
  kolejnych faz tej fali (zostają zacommitowane na swoich branchach, do
  wznowienia od `merge`) — root trzyma wtedy niedokończony merge i nie
  przyjmie następnego; Key decisions mówi, że pozostałe fazy fali się
  mergują, co działa tylko, gdy pada faza, a nie jej merge — alternatywa:
  `git merge --abort` nieudanego merge'a i merge pozostałych faz.
- 2026-12-14 — ⚠ worktree faz fali powstają pojedynczo na początku fali,
  dopiero potem fazy ruszają równolegle — wszystkie startują z tego samego
  commita, a równoległe `git worktree add` nie ścigają się o blokady gita —
  alternatywa: każda faza tworzy swój worktree jako pierwszy krok
  równoległego łańcucha.
- 2026-12-14 — ⚠ faza zablokowana w worktree zostaje w planie jako `[ ]`,
  a powód niesie tylko raport runu — w trybie worktree `phase2` nie zapisuje
  planu, a agent mergujący nie rusza dla fazy, która nie doszła do commita;
  ponowne `/exec-plan2` próbuje ją od kroku `phase` — alternatywa: lekki
  agent oznacza ją `[!]` w planie w roocie z wpisem w Decisions log.
- 2026-12-14 — ⚠ nieudany zapis stanu kroku nie zatrzymuje runu, tylko
  trafia do logu — plik stanu służy wyłącznie wznawianiu, a launcher i tak
  uzgadnia go z gitem — alternatywa: stop runu przy każdym nieudanym
  zapisie.
- 2026-12-14 — ⚠ przy wznowieniu launcher pomija pytania o implementację i
  krok zapisu odpowiedzi z commitem planu; pyta tylko o niejednoznaczny stan
  i harmonogram — root może zawierać zmiany wznawianego kroku, które commit
  planu by wciągnął, a pytania zadał już run, który stanął — alternatywa:
  pełna runda pytań także przy wznowieniu, z odpowiedziami zapisanymi w
  planie bez commita.
- 2026-12-14 — ⚠ pierwszy krok wznawianej fazy zawsze dostaje w prompcie
  dopisek o możliwie zastanych zmianach, bez ustalania, czy krok faktycznie
  przerwano — launcher nie odróżni kroku przerwanego od nierozpoczętego, a
  dopisek nie szkodzi, gdy zmian nie ma — alternatywa: wpis „start kroku” w
  pliku stanu, czyli drugi lekki agent na każdy krok.
- 2026-12-14 — nazwę brancha i ścieżkę worktree fazy składa tylko launcher,
  wg reguły nazw z kroku 4 `exec-plan2`, i podaje je w `waves` jako
  `phaseBranch` i `dir`; tryb fazy wyznacza teraz pole `dir`, nie `slug`.
  Odwraca to wpis o składaniu ścieżek brancha i worktree w skrypcie —
  launcher i tak musi znać te nazwy przed startem skryptu (wykrywanie
  wznowienia, harmonogram), więc składanie także w skrypcie dawało drugie
  miejsce do rozjazdu.
- 2026-12-14 — ⚠ komentarz plików testowych fazy 3 to jedna linia HTML
  `<!-- Sztuczny plik testu exec-plan2, celowy: nie zmieniać w przeglądzie. Usuwa go faza 7 planu plans/exec-plan2.md. -->`
  — plan podaje sens komentarza, nie tekst, a komentarz HTML jest jedyną
  składnią komentarza w markdown i mieści się w „pierwszej linii”; faza 4
  może zapisać go innymi słowami, wtedy merge `shared.md` zostawia jeden —
  alternatywa: dosłowny tekst komentarza ustalony w planie dla faz 3–6.
- 2026-12-14 — weryfikacja fazy 3 to sprawdzenie treści obu plików i
  `git status` — repo nie ma buildu ani testów.
- 2026-12-14 — ⚠ komentarz plików testowych fazy 4 to jedna linia HTML
  `<!-- Sztuczny plik testu exec-plan2: celowy, nie zmieniać w przeglądzie. Usuwa go faza 7 planu plans/exec-plan2.md. -->`
  — plan podaje treść komentarza, nie brzmienie, a faza 3 pisze swój
  równolegle; przy merge'u `shared.md` zostaje jeden komentarz — alternatywa:
  brzmienie ustalone dosłownie w planie, wspólne dla faz 3–6.
- 2026-12-14 — ⚠ konflikt add/add w `claude/exec-plan-test/shared.md`
  rozwiązany jako komentarz w brzmieniu fazy 3, potem `T1`, potem `T2` —
  plan oczekuje jednego komentarza i obu linii w tej kolejności, a komentarz
  fazy 3 był już na branchu docelowym; komentarze obu faz różnią się tylko
  interpunkcją, więc `b.md` zachowuje brzmienie fazy 4 — alternatywa:
  komentarz w brzmieniu fazy 4 albo ujednolicenie komentarza w `a.md`,
  `b.md` i `shared.md`.
- 2026-12-14 — ⚠ komentarz w `c.md` to dosłownie pierwsza linia `shared.md`
  (brzmienie fazy 3, które zostało po merge'u) — plan mówi „komentarz jak w
  fazie 3”, a fazy 3 i 4 zapisały go różnymi słowami — alternatywa: brzmienie
  fazy 4 albo własne.
- 2026-12-14 — weryfikacja fazy 5 to porównanie `c.md` z `shared.md` i
  `git status` — repo nie ma buildu ani testów.
- 2026-12-14 — ⚠ komentarz w `d.md` przepisany dosłownie z pierwszej linii
  `a.md` (brzmienie fazy 3) — komentarze `a.md` i `b.md` różnią się
  interpunkcją, a Scope mówi „komentarz jak w fazie 3” — alternatywa:
  brzmienie z `b.md` albo jedno brzmienie ujednolicone we wszystkich plikach
  testowych.
- 2026-12-14 — weryfikacja fazy 6 to odczyt `d.md` i `git status` — repo nie
  ma buildu ani testów.
- 2026-12-14 — test exec-plan2 potwierdzony, wszystkie punkty fazy 7
  spełnione: `shared.md`, `c.md` i `d.md` miały oczekiwaną treść; historia ma
  merge commity faz 3–6 (`0eb44be`, `6bd3e9a`, `3a947b7`, `a5e931a`);
  `git worktree list` pokazuje tylko root; nie ma branchy faz testu; fazy 3–6
  mają `[x]` z sha; każda decyzja ⚠ z notatek faz 3–6 ma wpis w tym logu;
  katalog runu ma notatki i pliki stanu faz 3–6 z kompletem siedmiu kroków.
- 2026-12-14 — usunięto `claude/exec-plan-test/`, faza 8 zmieniona z `[!]` na
  `[ ]` — test przeszedł, fazę 8 wykonuje stary `/exec-plan` w runie 3.
- 2026-12-14 — weryfikacja fazy 7 to brak katalogu testowego, znacznik fazy 8
  i `git status` — repo nie ma buildu ani testów.
- 2026-12-14 — nagłówki H1 czterech skilli wróciły do brzmienia bez dwójki
  (`# Exec plan`, `# Phase`, `# Plan`, `# Plan review`) — Scope fazy 8
  wymienia frontmatter, opisy, `meta` i odwołania, ale dwójka w nagłówku też
  była nazwą kopii, a oryginały miały te nagłówki.
- 2026-12-14 — weryfikacja fazy 8 to grep nazw kopii po `claude/`, diff
  każdego z sześciu plików wobec jego kopii z `HEAD` (różnią się tylko
  nazwami, nagłówkiem i komentarzem migracyjnym) i diff `code-review-run.js`
  (tylko zdanie w `testsCheck`) — repo nie ma buildu ani testów.

## Open questions

- Podział jednej fazy na kilku agentów: odłożony do czasu, aż równoległe fazy
  wejdą w użycie. Agent workflowu nie tworzy subagentów, więc dzieliłby
  skrypt.
- To repo nie ma buildu ani testów, więc test nie pokrywa zimnego startu
  worktree (restore, pełny build), braku ignorowanych plików (`.env`, lokalne
  ustawienia) ani równoległych buildów i testów współdzielących Dockera,
  porty i bazy. Wyjdzie to przy pierwszym użyciu w repo .NET.
- Agent workflowu ma SendMessage. Nie sprawdzono, czy dosięgnie nim
  rodzeństwo ani czy to do czegoś potrzebne.
- Worktree pod `.claude/worktrees/` w repo z własnym `.claude/skills/`: nie
  sprawdzono, czy Claude Code nie wykryje skilli z zagnieżdżonego worktree
  jako osobnych.
- Trzy etapy końcowe (finish i code-review względem `main`) przechodzą po tym
  samym diffie, a poprawki z etapu końcowego runu 2 trafiają do kodu
  exec-plan2 już po teście.
