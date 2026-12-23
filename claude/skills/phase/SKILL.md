---
name: phase
description: >
  Wykonuje jedną fazę zapisanego planu z plans/[slug].md, od bramki zarysu
  do bramki przeglądu. Użyj, gdy użytkownik wywołuje "/phase [plan] [N] [auto]".
argument-hint: "[plan] [N] [auto]"
---

# Phase

Wykonaj jedną fazę planu ze skilla plan. Dwie bramki: zarys przed kodem,
przegląd po weryfikacji. Argument `auto` wyłącza bramki i pytania — patrz
sekcja Tryb auto. Wykonawca fazy z /exec-plan pracuje wg sekcji Tryb
delegowany.

## Twarde reguły

1. **Jedna faza na wywołanie.** Zakres to sekcja Scope tej fazy — nic więcej.
   Sąsiednie ulepszenia trafiają na listę wyników lub do Open questions planu,
   nie do diffa.
2. **Dwie bramki zatwierdzenia** (poza trybem auto). Żadnego kodu przed zatwierdzeniem zarysu.
   Żadnej zmiany z listy wyników przed zatwierdzeniem na bramce przeglądu.
3. **Plik planu jest kanoniczny.** Każdą zmianę stanu (faza done/blocked,
   podjęte decyzje) zapisuj do pliku planu wg reguł aktualizacji ze skilla plan.
   Plik i rzeczywistość nigdy nie mogą się rozjechać. W trybie delegowanym
   plan zapisuje wywołujący.
4. **Zielona bramka.** Build, lint i testy dotknięte zmianą przechodzą przed
   bramką przeglądu. W trybie delegowanym odpowiada za to weryfikator
   wywołującego. Nigdy nie zgłaszaj fazy jako gotowej na czerwono.
5. **Nigdy nie commituj.** Ten skill nie robi `git commit` i nie pyta o commit.
   Faza kończy się niezacommitowanymi zmianami w drzewie roboczym. Commit wydaje
   użytkownik.

## Przebieg

### 1. Wczytaj i zweryfikuj

- Rozwiąż plan: arg to slug lub ścieżka pod `<git-root>/plans/`. Jeśli się nie
  rozwiązuje, wypisz dostępne plany i zatrzymaj się. Brak argumentu: jeden plan
  w `plans/` → weź go; więcej → wypisz je i zapytaj.
- Wybierz fazę: jawne N, jeśli podano, inaczej pierwsza faza `[ ]` w **Phase
  detail**. Jeśli żadna nie została, powiedz to i zatrzymaj się.
- Sprawdź nieaktualność: porównaj commit z Last updated planu z `HEAD`;
  przeczytaj pliki z Repo context i potwierdź, że nadal istnieją i działają jak
  opisano. Przy rozjeździe: zgłoś go, zaktualizuj plan z użytkownikiem, jeszcze
  nie implementuj.
- Sprawdź przegląd: linia **Reviewed** planu. `never` lub brak = plan nigdy nie
  był przeglądany. Powiedz to i zapytaj, czy najpierw uruchomić `/plan-review`.
  Użytkownik może pominąć — nie blokuj na tym. Stempel starszy niż **Last
  updated** jest w porządku — nie pytaj ponownie.
- Sprawdź, że poprzednicy fazy w **Order** planu są `[x]`, poza tymi z
  nawiasem: te tylko szeregują fazy, które /exec-plan puściłby jednocześnie.
  Jeśli nie, zatrzymaj się i powiedz, których brakuje.

### 2. Bramka zarysu

Przedstaw krótki zarys implementacji oparty na aktualnym kodzie: podejście,
dotykane pliki, kolejność zmian i jak zweryfikujesz "Done when". Jeszcze bez
kodu. Poproś o zgodę — zatwierdza ona kod tylko dla zakresu tej fazy.

### 3. Implementuj

- Trzymaj się Scope fazy.
- Wybory podjęte po drodze dopisuj do Decisions log planu (`YYYY-MM-DD — decyzja
  — dlaczego`).
- Jeśli faza okaże się niewykonalna jak zaplanowano: zatrzymaj się, zgłoś
  dlaczego, zaproponuj oznaczenie `[!]` blocked z wpisem w Decisions log i
  czekaj.

### 4. Weryfikuj

- Uruchom build, lint i testy dotknięte zmianą wg
  `~/.claude/skills/_shared/tests.md` (komendy z CLAUDE.md lub AGENTS.md
  projektu albo oczywistej konwencji; zapytaj, jeśli niejasne).
- Sprawdź jawnie kryterium "Done when" fazy.
- Czerwono → napraw w zakresie. Nie da się w zakresie → zatrzymaj się i zgłoś;
  nie poszerzaj zakresu po cichu.

### 5. Samoprzegląd

Wczytaj `~/.claude/skills/clarify/SKILL.md`, `~/.claude/skills/polish/SKILL.md`
i ich plik wspólny `~/.claude/skills/_shared/report.md`. Zastosuj kryteria
przeglądu obu skilli tylko do diffa fazy — zmian tej fazy, nie całego
`git diff HEAD`. Tylko raport: pomiń własne kroki apply/ask tych skilli i scal
oba przeglądy w jedną numerowaną listę wyników.

### 6. Bramka przeglądu

Przedstaw razem: podsumowanie diffa (pliki + co się zmieniło per zagadnienie),
wynik testów, listę wyników. Zapytaj, które wyniki zastosować.

Po zatwierdzeniu:

- Zastosuj tylko wybrane wyniki.
- Uruchom raz pełny build i pełny zestaw testów. Czerwono → napraw w zakresie
  i powtórz pełny przebieg; nie da się w zakresie → zatrzymaj się i zgłoś.
- Zaktualizuj plan: oznacz fazę `[x]` w Phase detail, oznacz `[x]` na liście
  Phases u góry, podbij Last updated (data + sha `HEAD`).
- Zgłoś: faza gotowa, zmiany niezacommitowane, następna oczekująca faza.

## Tryb auto

Wywołanie bez człowieka przy klawiaturze (np. z /exec-plan). Nie pytaj o nic i
na nic nie czekaj. Plan i N są zawsze podane. Reszta przebiegu bez zmian, poza:

- **Krok 1:** pomiń pytanie o `/plan-review`. Rozjazd planu z repo lub
  brakujący poprzednik → nie implementuj, zgłoś powód i zakończ.
- **Krok 2:** zarys zrób dla siebie i przejdź od razu do implementacji.
- **Krok 3:** faza niewykonalna jak zaplanowano → oznacz ją `[!]` z wpisem w
  Decisions log i zakończ.
- **Krok 4:** niejasna komenda build lub testów → wybierz oczywistą konwencję
  repo.
- **Krok 5:** pomiń — przegląd robi później /finish.
- **Krok 6:** bez bramki i bez pełnego zestawu testów — uruchamia go raz
  wywołujący. Po zielonych testach z kroku 4 od razu zaktualizuj plan i zgłoś.

Każde miejsce, w którym zwykle pytasz, rozstrzygnij wg własnej rekomendacji.
Decyzję, którą użytkownik mógłby podjąć inaczej, zapisz w Decisions log jako
wpis ⚠ wg skilla plan.

## Tryb delegowany

Włącza go /exec-plan w zleceniu dla wykonawcy fazy. Wywołujący podaje plan
ścieżką bezwzględną do pliku w głównym katalogu repo, N, katalog roboczy
(root repo albo worktree fazy), listę przypadków do sprawdzenia z ID i,
jeśli wykonawca ma do niej dostęp, ścieżkę notatki. Reszta przebiegu jak w
trybie auto, poza:

- **Katalog roboczy.** Czytaj i zmieniaj tylko w katalogu roboczym. `HEAD`,
  `git status` i diff fazy to stan tego katalogu. Bez zmian indeksu i
  commitów.
- **Plan tylko do odczytu.** Czytaj plan z podanej ścieżki. Nie zapisuj go ani
  jego kopii w katalogu roboczym: znaczniki faz, Last updated i Decisions log
  prowadzi wywołujący. Wyjątek: Scope fazy wprost zmienia treść planu.
- **Decyzje.** Wybory rozstrzygaj wg własnej rekomendacji i zapisz w notatce
  jako wpis ⚠ z odrzuconymi opcjami. Wyboru, który wykracza poza Scope lub
  Touches fazy albo zmienia Key decision, nie wdrażaj: opisz w notatce opcje i
  rekomendację, rozstrzygnie go wywołujący. Decyzja nie jest powodem blokady.
- **Krok 3:** faza niewykonalna jak zaplanowano → nie oznaczaj jej `[!]`,
  napisz notatkę i zakończ, zgłaszając blokadę z powodem.
- **Brak czegoś od fazy równoległej.** Inne fazy mogą pracować w tym samym
  czasie we własnych katalogach i ich zmian tu nie ma. Gdy potrzebujesz
  czegoś, co ma dać jedna z nich, przyjmij założenie, zapisz je jako decyzję
  ⚠ i idź dalej. Gdy bez tego nie da się skończyć fazy, zgłoś blokadę.
- **Krok 4:** dodaj testy wymagane przez fazę i wykonaj wymagane formatowanie.
  W całej fazie i przy naprawach nie uruchamiaj testów, także pośrednio
  przez build lub skrypty projektu. Sam build i lint możesz uruchomić, żeby nie
  oddać kodu, który się nie kompiluje. Build, lint i testy fazy wykonuje raz na
  końcu niezależny weryfikator. Dla każdego warunku "Done when" i każdego
  przypadku z listy wywołującego wskaż test lub obserwację, która go sprawdzi.
- **Krok 6:** zamiast aktualizować plan zapisz notatkę pod podaną ścieżką
  (jedyny zapis poza katalogiem roboczym), a bez ścieżki zwróć jej treść.
  Notatka zawiera:
  - co faza zmieniła: pliki i jedna linia na zagadnienie,
  - dla każdego przypadku: test, próbę do wykonania albo brak,
  - co założyła o pracy innych faz,
  - czego potrzebowała, a czego nie miała,
  - wybory poza zakresem fazy: opcje i rekomendacja,
  - na końcu, gdy są, sekcję `## Decisions log` z wpisami w formacie skilla
    plan, gotowymi do wklejenia.
