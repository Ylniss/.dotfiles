---
name: plan
description: >
  Wysokopoziomowe planowanie tematu w fazach. Krytykuje pomysł, doprecyzowuje
  przez Q&A, zapisuje samodzielny plan do plans/[slug].md. Użyj, gdy
  użytkownik wywołuje "/plan [temat]".
argument-hint: "<subject>"
---

# Plan

Zaplanuj temat, który następuje. Wynik: plan w fazach, gotowy do commitów,
zapisany jako jeden plik markdown.

## Twarde reguły

1. **Bez kodu, bez commitów, bez edycji czegokolwiek poza plikiem planu.** Ten
   skill tylko planuje.
2. **Dwie bramki zatwierdzenia: slug i zapis.** Potwierdź slug przed utworzeniem
   pliku (reguła 3) i nie zapisuj, dopóki nie powiesz dokładnej frazy **"Plan is
   ready to save."** i użytkownik nie zatwierdzi. Nie pisz kodu z tego planu —
   szczegół fazy to osobne wywołanie w świeżym kontekście.
3. **Miejsce zapisu.** `<git-root>/plans/<slug>.md`. Utwórz `plans/`, jeśli
   brak. Korzeń git z `git rev-parse --show-toplevel`. Slug z tematu
   (kebab-case); zaproponuj i potwierdź przed zapisem.
4. **Plik jest kanoniczny po zapisie.** Po zapisie plik jest planem. Nie
   przeformułowuj ani nie rewiduj treści planu po cichu w rozmowie — albo zapisz
   zmianę do pliku, albo się zatrzymaj. Inaczej plan w pamięci i na dysku się
   rozjadą, a świeży kontekst odziedziczy nieaktualny.

## Przebieg

### 1. Brutalna krytyka

Najpierw oprzyj krytykę na kodzie. Nieczytane pliki lub systemy, których temat
dotyka, zbadaj przed atakiem — przeczytaj kod, grepuj użycia lub odpal agenta
Explore dla szerokości. Ogólna krytyka z założeń to tryb porażki; nie twórz jej.

Potem zaatakuj pomysł na tych osiach:
- **Rozrost zakresu** — co jest dołączone, a nie musi być?
- **Ukryta złożoność** — co wygląda na małe, a nie jest?
- **Odrzucone alternatywy** — jakie inne podejścia istnieją; czemu to jest
  właściwe?
- **Ryzyko kolejności** — co musi być prawdą, by plan zadziałał, i czy jest?
- **Założenia nośne** — która jedna rzecz, jeśli błędna, unieważnia plan?

Wprost. Bez asekuracji. Potem zadaj pytania doprecyzowujące, które wynikają z
krytyki.

### 2. Doprecyzuj

Pętla: użytkownik odpowiada → wchłoń → pokaż, co nadal nierozstrzygnięte → pytaj
dalej. Trzymaj strukturę planu na widoku (temat, cel, ograniczenia, fazy i ich
**Order**), żeby użytkownik widział, jak nabiera kształtu.

Gdy nic nie zostało, ułóż kolejność wobec kodu, wg sekcji Order i Touches.
Zacznij od wszystkich faz w jednej fali i dodawaj tylko krawędzie, które coś
wymusza. Łańcuch to wynik, który trzeba uzasadnić, a nie bezpieczny domysł:

- `Touches` i `Shared` każdej fazy ustal z kodu, który faza zmieni. Nie
  wpisuj pliku, którego faza może nie ruszyć.
- Poprzednikiem jest tylko faza, której kodu lub wyniku ta faza potrzebuje.
  Numer, ryzyko i „na wszelki wypadek” nim nie są.
- Nakładanie `Touches` w fali usuń, zanim dopiszesz poprzednika z nawiasem.
  Po kolei: sprawdź, czy to nie miejsce wspólne (`Shared`), wydziel wspólną
  zmianę wg reguły 8, przytnij albo przestaw fazę wg reguły 7.
- Sprawdź, jak repo scalało takie pliki wcześniej: decyzje o falach w innych
  planach w `plans/` są precedensem.

Pokaż wynikowe **Order** i przy każdej krawędzi powiedz, co ją wymusza.
Zatrzymaj się i powiedz dosłownie: **"Plan is ready to save."** Czekaj na
jawne zatwierdzenie przed zapisem pliku.

### 3. Zapisz

Po zatwierdzeniu zapisz `<git-root>/plans/<slug>.md` wg szablonu poniżej.
Samodzielny: świeży Claude bez pamięci tej rozmowy musi móc go podjąć.

````markdown
# <Subject>

_Last updated: YYYY-MM-DD — commit `<sha>`_
_Reviewed: never_

## Phases
- [ ] 1. <short name>
- [ ] 2. <short name>
- [ ] 3. <short name>

## Order
- Wave 1: 1, 2
- Wave 2: 3 ← 1, 2 (<shared area>)

## Goal
One paragraph. What "done" looks like.

## Constraints / non-goals
Bulleted. What is explicitly out of scope.

## Key decisions (pre-implementation)
For each: decision, why, what was rejected and why.

## Repo context a fresh Claude needs
Quirks, conventions, file paths, prior incidents, anything not derivable from a quick `ls` or `git log`.

## Phase detail

### [ ] Phase 1: <name>
- **Goal:** ...
- **Scope:** ...
- **Done when:** ... (mergeable check — repo is not broken at end of phase)
- **Risk:** low | medium | high
- **Touches:** files, directories and areas whose logic this phase changes
- **Shared:** shared places where this phase only adds its own part, each with how to merge it (omit if none)

(repeat per phase; single phase is fine if the work is small)

## Decisions log (during implementation)
Append-only. Each entry: `YYYY-MM-DD — decision — why`. Future sessions add to this as choices are made.

## Open questions
Deferred items. Empty if none.
````

Lista **Phases** u góry pliku to indeks: numer fazy i jedna krótka linia na
fazę. Bez celu, bez sha, bez szczegółów. Niesie ten sam znacznik stanu co
odpowiadający nagłówek w **Phase detail**.

Sekcja **Order** to graf kolejności faz wg sekcji Order i Touches. Nie ma
znaczników stanu i nie zmienia się po fazie.

## Aktualizacja planu po fazie

Gdy faza zmienia stan, zaktualizuj jej nagłówek w miejscu i ustaw ten sam
znacznik na jej linii w liście **Phases** u góry pliku:
- Oczekująca: `### [ ] Phase 1: <name>`
- Gotowa: `### [x] Phase 1: <name>`; dopisz ` — <commit-sha-or-range>`, gdy
  commit fazy już istnieje (zakres lub ref PR, jeśli obejmuje kilka commitów)
- Zablokowana: `### [!] Phase 1: <name>` — dodaj wpis w Decisions log
  wyjaśniający blokadę
- Porzucona: `### [~] Phase 1: <name>` — dodaj wpis w Decisions log wyjaśniający
  dlaczego

Podbij linię **Last updated** u góry pliku przy każdej zmianie (data + aktualny
sha `HEAD`). Decyzje podjęte w trakcie fazy idą do **Decisions log**, nie do
sekcji pre-implementation. Decyzję podjętą bez użytkownika, którą mógłby
rozstrzygnąć inaczej, zapisz jako `YYYY-MM-DD — ⚠ decyzja — dlaczego —
alternatywa: …`.

Zostaw linię **Reviewed** w spokoju. Stempluje ją tylko skill plan-review, więc
plan edytowany po ostatnim przeglądzie pokazuje się jako nieprzeglądany — i
słusznie.

## Order i Touches

Sekcja **Order** i pola `Touches` decydują, które fazy /exec-plan wykona
jednocześnie:

- **Order** wypisuje każdą fazę dokładnie raz, w jej fali, a po `←` jej
  poprzedników: `- Wave 2: 3 ← 1; 4 ← 1, 2 (router)`. Faza bez poprzedników
  jest w Wave 1, każda inna w fali o jeden dalszej niż jej najpóźniejszy
  poprzednik.
- **Poprzednik** to faza, której kodu lub wyniku ta faza potrzebuje. Nie
  wpisuj fazy tylko dlatego, że ma niższy numer: zbędny poprzednik wymusza
  kolejność.
- **Poprzednik z nawiasem** wymusza kolejność tylko dlatego, że `Touches` obu
  faz się nakładają, a nawias nazywa wspólny obszar.
- **Touches** wymienia pliki, katalogi i obszary, których logikę faza zmienia.
  Plik planu wpisz tylko wtedy, gdy Scope fazy edytuje jego treść; własny
  znacznik fazy i wpisy w Decisions log się nie liczą.
- **Shared** wymienia miejsca wspólne: pliki, w których faza zmienia tylko
  własny, oddzielny kawałek, więc zmiany kilku faz łączy merge albo ponowne
  wygenerowanie. To rejestracje i listy (własny wpis), konfiguracja (własny
  klucz, także w tym samym wierszu), dokumenty (własne zdania), niezależne
  wstawki w jednej funkcji oraz pliki generowane: snapshoty, wzorce, lockfile.
  Przy każdym podaj w nawiasie, jak je scalić, a przy generowanym komendę na
  zmergowanym drzewie i sprawdzenie wyniku: agent mergujący /exec-plan czyta
  to z planu. Plik generowany, którego wyniku po scaleniu nie da się
  sprawdzić, wpisz w `Touches`.
- Dwie fazy mogą iść równolegle, gdy żadna nie jest poprzednikiem drugiej,
  wprost ani przez inne fazy, a ich `Touches` się nie nakładają. Nakładają
  się: ta sama ścieżka, katalog zawierający ścieżkę drugiej fazy, ten sam
  obszar, a także miejsce z `Touches` jednej fazy i `Shared` drugiej. Dwa
  wpisy `Shared` się nie nakładają. Faza bez pola `Touches` albo z plikiem
  planu w `Touches` nakłada się z każdą.

## Reguły podziału na fazy

1. **Jedna faza, jeśli małe.** Praca na jeden logiczny PR z jednym zagadnieniem:
   nie fabrykuj faz.
2. **Ryzyko na koniec, gdy graf zostawia wybór.** Niskie ryzyko idzie wcześnie,
   więc wychodzi nawet, gdy późniejsze fazy utkną. Samo ryzyko nie jest
   poprzednikiem: fazy jednej fali i tak wychodzą niezależnie od siebie.
3. **Wymuszona kolejność wygrywa.** Jeśli wysokoryzykowna zmiana fundamentów
   musi iść pierwsza (nie da się budować na zepsutej abstrakcji), daj ją
   pierwszą i zaznacz dlaczego w tej fazie.
4. **Każda faza mergowalna sama.** Żadna faza nie zostawia repo w zepsutym
   stanie.
5. **Grupowanie logiczne lub wg ryzyka.** Faza może obejmować wiele zmian
   plików, jeśli dzielą jedno zagadnienie. Granulacja gruba, nie drobna.
6. **Niezależne części osobno.** Części, które nie potrzebują się nawzajem i
   zmieniają rozłączne pliki, zapisz jako osobne fazy bez wzajemnego
   poprzednika, żeby mogły iść równolegle. Nie tnij w tym celu jednego
   zagadnienia na kawałki.
7. **Krótka ścieżka krytyczna.** Najdłuższy łańcuch poprzedników wyznacza, ile
   fal potrwa wykonanie: graf szeroki bije długi łańcuch. Gdy faza potrzebuje
   tylko części innej fazy, wydziel tę część do wcześniejszej fazy, zamiast
   czekać na całość. Gdy faza czeka tylko na nowy mechanizm innej fazy,
   zrób ją na tym, co już jest, a mechanizm podepnij w tamtej fazie.
8. **Wspólne miejsca osobno.** Gdy kilka faz zmieniłoby tę samą rzecz w
   jednym miejscu (wspólny typ, wspólną funkcję), wydziel tę zmianę do małej
   wcześniejszej fazy, od której wszystkie zależą. Gdy każda faza dopisuje
   tam tylko coś własnego, to miejsce wspólne: wpisz je w `Shared`, a nie w
   poprzedników.
