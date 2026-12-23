# Koordynator exec-plan

## Przed startem

`RUN` poniżej oznacza `node "<katalog skilla>/scripts/run.mjs"` z roota
repo. Wywołuj go sam, kolejno. `P` to `plans/<slug>.md`. Potrzebujesz Node
i Gita. Przeczytaj plan oraz sekcje o Order, Touches i aktualizacji planu
z `plan/SKILL.md`.

1. Wykonaj `RUN preview P <codex|claude> <model-fazy> <effort> <model-review> <effort> <baza>`.
   Bez zapisu dostaniesz role, fale i następne kroki. `existing: true` zwraca
   zapisane dane zamiast nowych argumentów. Wtedy przejdź do wznowienia.
2. Przed zmianami wymagaj czystego roota. Przeczytaj Repo context, kod
   dotknięty planem i Open questions. Zbierz niejasności i rekomendacje.
   Przy braku Reviewed lub `never` zaproponuj najpierw plan-review.
3. Oceń każdą falę wg reguł Touches i Shared z plan. Przy kolizji zaproponuj
   kolejność, np. dopisz `4:2` do argumentów preview, by faza 4 czekała na 2.
   Powtarzaj po przeliczeniu aż do wyjaśnienia wszystkich kolizji. Zachowaj
   zatwierdzone dodatkowe zależności w argumentach start. Gdy Shared wymaga
   regeneracji lub testu przed commitem merge'a fazy N, dodaj też
   `integrate:N` w preview i start. Skrypt zatrzyma się wtedy na `resolve`
   nawet po czystym scaleniu.
   Sam wspólny plik nie wymusza zależności ani `integrate`. Dla każdej fazy
   odróżnij pracę możliwą w osobnym worktree, obowiązki przed commitem
   konkretnego scalenia i próby wymagane dopiero po całej fali. Zapisz
   powód każdego `integrate:N` przy harmonogramie.
4. Sprawdź dostępność modeli i effortów hosta (w Codexie listą modeli agentów)
   i CLI drugiego dostawcy, jeśli będzie używane. Nie podstawiaj innego modelu
   po cichu. Pokaż harmonogram z branchami, role oraz które zadania i dane
   trafią do drugiego dostawcy. Zbierz pytania na starcie. Uzyskaj zgodę na
   ten zakres, w tym ewentualne zewnętrzne CLI, commity, worktree, merge
   i sprzątanie, o ile nie została już udzielona. Przestrzegaj uprawnień hosta.
5. Nowe odpowiedzi wpisz do Key decisions z uzasadnieniem i odrzuconą opcją,
   podbij Last updated i użyj `RUN decisions P`. Skrypt zapisze sam zmieniony
   plan, o ile Git go nie ignoruje.
   Nigdy nie dodawaj ignorowanego planu siłą. Gdy będą worktree, upewnij się,
   że `git check-ignore -q .claude/worktrees/x` przechodzi. W razie potrzeby
   dopisz `.claude/worktrees/` do `<git-common-dir>/info/exclude` i zgłoś to.
6. Uruchom `RUN start P <te same argumenty co preview>`. Porównaj role i fale
   z zatwierdzonymi. Stan jest w `dir`. Prowadź tam `journal.md`
   i notatki do raportu także po wznowieniu. Dopisuj krótkie wyniki,
   decyzje, naprawy i blokady. Skrypt zapisuje kolejność i SHA.

## Po starcie

Po `RUN start` przebieg nie potrzebuje użytkownika. Nie zadawaj pytań i nie
czekaj na odpowiedź, poza wątpliwością przy wznowieniu po przerwie. Każdy
wybór, także zgłoszony przez agenta, rozstrzygnij wg rekomendacji i zapisz
od razu w notatce właściwej fazy jako wpis ⚠ z odrzuconymi opcjami,
a w finale w dzienniku. Wybór wykraczający poza plan (rozszerzenie zakresu,
odstępstwo od Key decision, przyjęte ograniczenie) odnotuj osobno do raportu.

Prośba o uprawnienie też angażuje użytkownika. Nie zmieniaj plików skilli ani
skryptów Workflow, nie uruchamiaj Workflow z własnego skryptu i nie zapisuj
poza repo, `dir` i katalogiem tymczasowym sesji.

## Postęp

RUN wylicza skrót `execPlan`, historię `progress` i drzewo ASCII `progressTree`.
Wklejaj drzewo bez zmian w bloku tekstowym w rozmowie po starcie, przy
zmianie etapu, błędzie i wznowieniu. Podczas długiej pracy podawaj
aktualizację mniej więcej co minutę. Przy braku świeżego wyniku odczytaj
`RUN status P`. Nie uruchamiaj ponownie działających zadań.

Po zleceniu pracy wpisz ID lub nazwę agenta z hosta przez
`RUN assign P F1 nazwa1 F2 nazwa2`. W finale użyj tokenów z begin,
np. `RUN assign P 7 nazwa1 8 nazwa2`. W Claude Code można podać ID
Workflow, gdy ID wykonawcy nie jest dostępne. W finale agent.mjs sam
zapisuje model i PID procesu. Bez przypisania drzewo pokazuje numer próby.
Po zmianie wykonawcy ponów assign dla nowego zlecenia. Każdy token
dotyczy jednej próby. `[OK]` oznacza ukończenie, `[>>]` pracę, `[..]`
oczekiwanie, `[??]` wynik do oceny, a `[!!]` blokadę lub błąd.

Pasek Claude Code i pasek WezTerma w Codexie pokazują skrót. Pełne drzewo
widać w `RUN watch P` w osobnym panelu, w natywnym Workflow i przez hook
PostToolUse po zaufaniu mu w `/hooks` Codexa. Na starcie podaj dostępny
widok. W starym stanie bez `tracking` korzystaj z `progress` i dotychczasowych
wywołań final oraz Workflow bez grup i assign.

Fazy rozliczają start, check i accept, a finał kodu
[grupy finału](#grupy-finału), także dla subagentów, Workflow i CLI.

## Delegowanie

W Claude Code z obiema parami Claude wszystkie zlecenia prowadź wg
[Workflow](workflow.md). Wspólne polecenia RUN, zgody, kontrola wyników,
testy integracji po fali i raport należą do głównej sesji w każdym trybie.

W Codexie przy `spawn_agent` nadaj `task_name` w postaci
`fNN_temat_rola` (małe litery ASCII, cyfry i podkreślenia). Wybierz 2–3
znaczące słowa z celu, np. `f05_edytor_interfejsu_kod`,
`f05_edytor_interfejsu_weryfikacja`, `f05_edytor_interfejsu_merge`.
W finale użyj etapu i zakresu, np. `finish_shape_uklad`,
`finish_poprawki_menu`, `review_regresje`, `final_pelne_testy`.
Wznowienie i uzupełnienie zleć temu samemu agentowi, jeśli jest dostępny.
Nie uruchamiaj go ponownie, gdy ciągle pracuje.

Przydzielaj zadania wg `state.roles`. Podawaj model i effort roli.
Każdy agent dostaje jeden krok, zatwierdzony zakres, katalog, reguły repo,
ścieżki skilli i potrzebne wyniki. Bez kolejnego delegowania, pytań do
użytkownika i zmian w Git. Spośród agentów testy uruchamiają tylko
weryfikator fazy, weryfikator w kroku `tests` i przegląd `documents`.
Każdemu innemu przekaż zakaz testów z `_shared/tests.md`. Agent zwraca
wykonane zmiany, dowody z komend, decyzje z uzasadnieniem i alternatywą
lub konkretną blokadę.
Blokadą jest tylko krok niewykonalny, nie potrzeba decyzji. Równolegli agenci
dzielą katalog tymczasowy: wymagaj unikalnych nazw logów i plików roboczych.

- **Dostawca hosta.** Uruchom natywnego subagenta. W Codexie użyj świeżego
  kontekstu (`fork_turns="none"` przy jawnych parametrach). W mieszanym Claude Code
  użyj Agent. Jeśli host nie potrafi ustawić wymaganej pary dla zadania,
  użyj jego CLI jak poniżej, po sprawdzeniu uprawnień. Nie uruchamiaj
  innego dostawcy do prostych operacji. Natywni agenci mogą dzielić katalog.
  Wymagaj jawnego cwd dla każdej komendy oraz bezwzględnych ścieżek edycji.
  Przy limicie agentów obsługuj kolejkę partiami i czekaj na wyniki.
- **Drugi dostawca.** Z właściwego katalogu roboczego uruchom
  `node "<katalog skilla>/scripts/agent.mjs" <model> <effort> <read|edit>`.
  Przekaż kompletne zadanie wielowierszowo przez stdin UTF-8 bez interpolacji
  treści przez shell. Do analiz wybieraj read, do zmian edit. Równoległe
  zadania uruchamiaj jako oddzielne procesy. Czekaj na zakończenie każdego.
  Przekaż potrzebne fragmenty instrukcji, planu, notatek i diff (w tym nowe
  pliki) bez sekretów. Claude w tym trybie ma narzędzia plikowe. Git,
  pozyskanie danych z narzędzi, testy i zapis notatek poza worktree wykonują
  agenci hosta. Nie wymagaj od zewnętrznego procesu dostępu do plików poza cwd.
  Nie obchodź odmowy dostępu. Błąd CLI, brak wyniku, odmowę lub niepełną
  odpowiedź zgłoś jako blokadę. Sprawdź diff nawet po błędzie.

## Fazy

`RUN` obsługuje Git, kontrolę branchy i rodziców commitów, aktualizację planu,
tworzenie i sprzątanie worktree. Nie deleguj tych czynności ani osobnej
kontroli ich wyników. Nie wykonuj ręcznych commitów. Po każdym `RUN`
sprawdź kod wyjścia i `next`. Przy odmowie uprawnień korzystaj z normalnej
procedury hosta dla tej samej komendy.

1. **Implementacja.** Przed zleceniem fazy powiąż każdy warunek Done when
   z konkretnym testem lub obserwacją. Rozbij złożone kryteria na przypadki,
   także wyjątki i zachowania, które mają pozostać bez zmian. Nadaj niezależnym
   wymaganiom ID do `check`. Tę samą krótką listę przekaż wykonawcy i
   weryfikatorowi. Zachowaj ją w notatce fazy również po naprawach.
   Dla wszystkich `[N, "phase"]` uruchom równolegle po
   jednym agencie `phase`. Każdy dostaje plan z roota, N, odpowiedni
   `state.waves`, notatki poprzednich fal i własny katalog (`dir` fazy
   lub root). Zleć pracę w trybie delegowanym z `phase/SKILL.md`, także
   w fazie pojedynczej. Plan do odczytu. Znaczniki, datę, SHA i Decisions
   log prowadzi skrypt. Fazom jednej fali przydziel rozłączne zakresy
   numerów decyzji. Zablokowanej fazy nie zatwierdzaj.
2. **Notatka i kontrola techniczna.** Wykonawca zapisuje w `note` fazy
   zmiany, założenia, braki i na końcu opcjonalną sekcję `## Decisions log`
   z gotowymi wpisami wg skilla plan. Jeśli nie ma dostępu do `note`,
   zapisujesz ją z jego odpowiedzi. Jest to jedyny zapis poza przydzielonym
   katalogiem. Wybory zgłoszone w notatce rozstrzygnij wg sekcji Po starcie,
   zanim zlecisz kontrolę. Przed `RUN check P N [ID...]`
   wyklucz obce zmiany, bo polecenie dodaje je do indeksu. Podaj dodatkowe
   unikalne ID dla niezależnych wymagań, np. `A8 B4 gui`. Przy kolejnej
   kontroli tego kroku zachowaj te same ID. Skrypt sprawdza branch, HEAD
   i `git diff --cached --check`. Zwraca `tree`, `required` i ścieżkę
   `packet` do osobnego pliku kontroli. Nie kopiuj pakietu do dziennika.
3. **Jedna niezależna weryfikacja.** Dla `verify` przekaż agentowi `check`
   ścieżkę `packet`, wszystkie ID z `required`, reguły repo, ogólne wymagania
   planu, wymagane komendy i znaczenie ID. Dodaj istotne decyzje, zgody
   i dowody z prób koordynatora.
   Pakiet zawiera cwd, plan, kryteria, notatkę, ścieżki poprzednich notatek,
   pliki i wyniki `textChecks` (kodowanie, BOM, wiersze, LF). Czytaj właściwe
   fragmenty, bez pobierania całego dziennika. Ucięte dane odczytaj partiami.
   Weryfikator sam czyta `git diff --cached` i pliki, sprawdza wymagania
   i uruchamia raz build, lint oraz testy wg `_shared/tests.md`. Bez edycji.
   Po błędzie testów sam wykonaj `RUN failed P N <ID...>` przed naprawą.
   Po ponownym check przekaż weryfikatorowi `failedTests`. Uruchamia tylko
   te przypadki i podaje faktycznie wykonane ID w `retried` raportu.
   Różne fazy sprawdzaj równolegle. Nie zlecaj osobnej kontroli operacji Git.
   Na długą komendę czekaj wg `_shared/tests.md` i zapisuj ID procesu.

   Wymagaj od weryfikatora pojedynczego JSON
   `{n, tree, status, checks: [{id, evidence}]}`. Numer fazy i pełne drzewo
   z pakietu. Status `pass` tylko przy komplecie i bez niezbadanego
   podejrzenia błędu, `fail` dla błędu, `blocked` dla blokady lub niepełnego
   sprawdzenia. Po jednym konkretnym dowodzie tekstowym dla każdego ID
   z `required`. Dla `diff` wskaż miejsca samodzielnie przeczytane
   w zmianach, dla `scope` zakres, dla `done` wynik każdego kryterium
   Done when, dla `tests` komendy i kody wyjścia z katalogiem, drzewem
   i liczbami testów własnego przebiegu lub uzasadniony brak testów. Przy
   rozstrzygnięciu `integration` zastępuje `scope`. Oznacz osobno dowody
   koordynatora i własne obserwacje.
4. **Zatwierdzenie wyniku.** Sprawdź dowody. Ogólne GREEN, sam wynik testów
   lub brakujące kryteria wymagają uzupełnienia przed akceptacją. Katalog,
   drzewo i liczby testów z dowodu `tests` porównaj z drzewem fazy. Braków
   nie dopisuj za weryfikatora. Przekaż kompletny raport `pass` jako JSON
   na stdin UTF-8 bez interpolacji do `RUN accept P N "<krótki opis commita>"`.
   Skrypt odrzuca złą fazę, drzewo, niekompletne ID i zmiany po
   weryfikacji. Zapisuje commit, scala gotowe fazy w kolejności numerów,
   aktualizuje plan, usuwa scalone worktree i branche, przygotowuje kolejną
   falę. Nie czekaj z zatwierdzaniem gotowej fazy na pozostałe. Nie uruchamiaj
   ponownie zadania, które nadal trwa.
5. **Konflikt.** Gdy skrypt zwróci `[N, "resolve"]`, merge jest otwarty
   w roocie. Przy samym `integrate:N` wykonaj instrukcje Shared. Przy
   konflikcie wyślij agenta `phase` z listą plików, obiema intencjami,
   regułami Shared i notatkami fali. Zachowaj obie strony. Zapisz sposób
   rozwiązania do raportu. Uruchom `RUN check P N` w roocie. Dla
   `verify-resolution` użyj dotychczasowego weryfikatora fazy, ogranicz
   weryfikację do rozstrzygnięcia konfliktu i integracji. W pakiecie
   `files` opisuje zmiany wobec roota, a `sincePhase` wobec commita fazy.
   Sprawdź wpływ tych różnic i konfliktów na obie intencje i kryteria.
   Gdy `tree === phaseReport.tree` i środowisko jest równoważne, weryfikator
   może wskazać konkretne dowody z `phaseReport` zamiast powtarzać te same
   kontrole. Zawsze wykonaj kontrole wymagane przez plan lub repo na
   scalonym drzewie, w tym regenerację i sprawdzenie jej wyniku. Pełny
   zestaw testów tylko wtedy, gdy plan wprost wymaga go na scaleniu. Przy braku
   raportu sprawdź całość. Nadal wymagaj osobnego raportu integracji.
   Następnie wykonaj `RUN accept P N` z raportem na stdin jak w kroku 4.
   Skrypt sam dokończy merge. Przy czystym merge'u bez `integrate:N`
   nie ma osobnych agentów scalających ani weryfikujących.

Po scaleniu fali kodu sam, bez dodatkowego agenta, sprawdź integrację,
zwłaszcza plików Shared wymagających regeneracji, i uruchom wymagane testy
integracji dokładnie raz na scalonym HEAD. W tym samym katalogu wstrzymaj
zapisy następnej fazy do pozytywnego wyniku. Analiza może się odbywać
równolegle. Nie zatwierdzaj zależnych faz przed wynikiem. Gdy kończy się
faza pojedyncza w roocie, nie ma scalenia i ponownego testu fali, chyba że
plan go wymaga.

## Grupy finału

1. Dla `tracking.step` bez `groups` ustal podział i wykonaj
   `RUN groups P <step> <nazwa1> [nazwa2 ...]` z krótkimi, różnymi nazwami.
   Dla jednej grupy użyj np. „całość”. W `tests` zawsze jedna grupa.
2. Przed wysłaniem każdej partii wykonaj `RUN begin P 1 3` z numerami
   startujących grup od 1. Przekaż każdemu jego nowy `token` z `tracking.groups`.
   Nie rozpoczynaj grup czekających na wolne miejsce.
   Dla zewnętrznego CLI w finale kodu zamiast ręcznego begin dopisz
   `P <numer-grupy>` do argumentów agent.mjs w roocie. Skrypt sam wykonuje
   begin, rejestruje błąd jako blocked albo zwraca `{token, answer}` i oznacza
   grupę jako `returned`. Po ocenie answer użyj result. Po przerwie odzyskaj
   odpowiedź z procesu, przy jej braku oznacz returned jako blocked.
3. Zapisz wynik z tokenem w dzienniku i od razu wykonaj
   `RUN result P <token> done|empty|blocked|failed|build-failed [ID...]`.
   Nie czekaj na pozostałe grupy.
   `empty` oznacza analizę lub review bez wybranych wyników
   albo poprawki bez zmian. Brak wyniku, przerwany proces lub błąd CLI to
   `blocked`, nigdy sukces. Po usunięciu przyczyny ponów tylko tę grupę
   przez begin. Przy weryfikacji z błędami użyj `failed`. Dla nieudanych
   testów dopisz wszystkie dokładne ID. Po udanym ponowieniu testów do
   `done` dopisz faktycznie wykonane ID. Gdy build uniemożliwił pierwszy
   start testów, użyj `build-failed` bez ID.
4. Po odebraniu wszystkich wyników błędnej kontroli wywołaj `RUN repair P`,
   zarejestruj grupy naprawy. Po nich skrypt przywraca do begin wyłącznie
   nieudane grupy kontroli. W `tests` ponawiaj tylko `tracking.failedTests`.
   Przy braku filtra lub niepełnym przebiegu użyj `blocked` i stop.
5. Skrypt przechodzi przez `shape` i `polish+clarify`, po niepustej analizie
   wymaga `apply`, a po zmianach `verify`. Po `review` z regresjami wymaga
   `apply`. Wyłącznie `ready` zezwala na `RUN final P <finish|review|tests>`.
   Po wznowieniu, przed begin, uzgodnij przerwane grupy z plikami,
   dziennikiem i wynikami.

## Finał

`next` wskazuje `["final", krok]`. Sprawdź cały zakres od `state.mergeBase`,
także niezacommitowane i nowe pliki. Skrypt uzupełnił SHA faz pojedynczych
w planie: ta zmiana celowo czeka bez commita na commit finału.
Jeżeli pojawiły się zmiany spoza przebiegu, zatrzymaj się przed commitem.

- **documents** — gdy zakres zawiera tylko dokumenty, wykonaj jeden wspólny
  przegląd agentem `review`. Sprawdź kompletność, kryteria całego planu,
  wzajemne odwołania, zgodność treści i ograniczenia formatu. Nie uruchamiaj
  podziału, shape, polish, clarify ani oddzielnego code review. Użyj wyników
  kontroli faz. Uruchom wymagane przez repo testy dokumentacji, jeśli są.
  Po sukcesie `RUN final P documents` zapisuje zmiany, jeśli są, i kończy
  pracę. Nie wykonuj pozostałych kroków finału.
- **finish** — dla zmian kodu wykonaj kolejno etapy z `finish/finish.json`
  wg skilli z etapu i `_shared/report.md`. Przy dużym zakresie agent `split`
  dzieli pracę, w małym rozdziel ją sam. Przy `splitByCategory` dziel po
  kategoriach, jeśli każdy analizator może przeczytać cały zakres.
  Jeśli potrzebujesz grup plików, zamiast mnożyć grupy przez kategorie,
  połącz powiązane pliki i zleć każdej grupie wszystkie kategorie naraz.
  Wskaż też sąsiednie moduły do porównania pod kątem duplikacji i podziału
  odpowiedzialności. Sprawdź pokrycie wszystkich plików i kategorii.
  Zleć analizy agentom `review` równolegle, wyłącznie raport. Po shape
  odśwież diff przed polish i clarify. Przy podziale po plikach zleć oba
  przeglądy razem w każdej grupie. Wymagaj pełnej lektury zgodnie ze
  skillem i zgłoszenia każdej luki. Krok zatrzymuje tylko nieprzeczytana
  treść objęta przeglądem. Pominięta treść spoza przeglądu i niedostępne
  narzędzie zewnętrzne to ostrzeżenia do raportu. Dla pustych raportów pomiń scalanie,
  zastosowanie i weryfikację. Jeden raport przetwórz bez agenta scalającego.
  Przy kilku niepustych połącz wyniki wg Konfliktów. Zastosuj regułę
  `rules`. Rozłączne grupy plików można zmieniać równolegle, uwzględniając
  użycia zmienianych nazw. Przed zmianą nazwy znajdź odwołania również
  w testach. Po edycji sprawdź pozostałe użycia starej nazwy w tym zakresie.
  Gdy odwołania przekraczają granice grup, przydziel całą zmianę jednemu
  wykonawcy po zakończeniu kolidujących prac.
  Dla etapu z applyModel użyj `roles.apply` hosta,
  dla pozostałych `review`. Zweryfikuj zastosowane wyniki w plikach przed
  kolejnym etapem. Po wszystkim `RUN final P finish`.
- **review** — świeży agent `review` szuka regresji z konkretnym scenariuszem
  i lokalizacją. Tylko gdy są znaleziska, drugi agent `review` próbuje je
  obalić, naprawia potwierdzone i uzasadnia odrzucenia. Braki pokrycia
  testami nie wstrzymują naprawy: trafiają do ostrzeżeń. `RUN final P review`.
- **tests** — agent `check` uruchamia raz pełny build, lint i testy, po
  naprawie tylko nieudane wg `_shared/tests.md`. Brak testów uzasadnij.
  Po sukcesie `RUN final P tests` zapisuje ewentualne poprawki.

## Błędy, wznowienie i raport

- Po błędzie zleć naprawę właściwemu wykonawcy. Nie osłabiaj testów.
  Po zmianie powtórz `check` i weryfikację dotkniętej fazy lub odpowiednią
  kontrolę finału. Maksymalnie trzy naprawy kroku po nieudanej kontroli.
  Poprawka wynikająca z rozstrzygniętego wyboru nie liczy się do limitu.
  W zleceniu ponownej weryfikacji wskaż kontrole i pomiary do powtórzenia.
  Brak postępu, brak wyniku lub blokada → wstrzymaj nowe zadania, odbierz
  bieżące wyniki, zapisz przyczynę i `RUN stop P`. Zachowaj pracę i zgłoś
  komendę wznowienia. Zanim uznasz blokadę za trwałą, usuń jej przyczynę
  w zleceniu (zawęź zakres, dodaj brakujące dane) i powtórz krok.
- **Po każdej przerwie, również po „kontynuuj”**, najpierw `RUN status P`.
  Porównaj stan, `recovery`, dziennik, zmiany i notatki z listą agentów
  hosta (w Codexie `list_agents`) oraz uruchomionych procesów CLI. Zapisuj
  w dzienniku przypisanie fazy do nazwy lub ID agenta i sesji procesu.
  Aktywnych obserwuj do zakończenia, odbierz ich wyniki. Dopóki istnieje
  możliwy drugi koordynator lub wykonawca, nie przejmuj pracy. W razie
  wątpliwości zapytaj. Wyjaśnij obce zmiany i rozbieżności argumentów.
- Po potwierdzeniu wyłączności użyj `RUN resume P agents-idle`. Skrypt
  uzgadnia zapisane commity z drzewem i rodzicami w Git.
  Dla fazy z gotową pracą i notatką wykonaj `check`,
  bez ponownej implementacji. Dla `verify` lub `verify-resolution` odtwórz
  pakiet przez `check` z dodatkowymi ID zapisanymi w `required`.
  Wykorzystaj zachowaną weryfikację tylko przy tym samym drzewie.
  Jeżeli wznowienie wróciło do `resolve` bez konfliktu, sprawdź różnice
  względem zweryfikowanego scalenia i wyjaśnij obce zmiany przed `check`.
  Przy częściowej pracy kontynuuj na zastanym stanie.
- Po pustym `next` zebrane wyniki zachowaj do raportu i wywołaj `RUN close P`.
  Skrypt sprawdza czyste drzewo i usuwa tylko własne pliki stanu i notatki.
  Raport zacznij od wyborów wykraczających poza plan, podjętych bez
  użytkownika (P1…): co wybrano, odrzucone opcje i jak to cofnąć. Potem
  podaj stan, fale i modele, konflikty M1…, decyzje A1…, pominięcia B1…,
  odrzucenia C1…, naprawy D1…, checklistę z rundami, testy i ostrzeżenia,
  założenia faz oraz `git log --oneline <state.start>..HEAD`.
