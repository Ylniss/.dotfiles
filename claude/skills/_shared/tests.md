# Build, lint i testy dotknięte zmianą

Czytają go skille phase, exec-plan i finish oraz agenci workflowów
exec-plan-run i tests-run. Domyślnie sprawdzaj to, czego dotyczy
zmiana, a pełny zestaw na końcu. W fazie lub po scaleniu fali uruchom go
tylko wtedy, gdy plan wprost tego wymaga.

Przy długiej komendzie czekaj na powiadomienie lub po 30–60 s na ten sam
proces aż do uzyskania kodu wyjścia. Po przerwie odbierz wynik działającej
komendy. Raportuj komendę, kod wyjścia i tylko liczby potwierdzone dla
konkretnego zestawu. Ucięty wynik odczytaj we fragmentach.

## exec-plan i finish

W exec-plan testy fazy uruchamia tylko niezależny weryfikator raz na jej
końcu. Nie powtarzaj ich przy uzupełnianiu raportu. Po scaleniu sprawdź
tylko wymaganą integrację. W finish oraz w finale exec-plan wykonaj testy
raz po wszystkich poprawkach i review. Analizatorzy, wykonawcy i agenci
naprawczy nie uruchamiają testów, także przez inne komendy. Wykonawca fazy
może sam sprawdzić build i lint, jeśli komenda nie uruchamia testów.

Zapisz dokładne ID nieudanych przypadków, komendę, drzewo, wynik i liczby.
Po naprawie weryfikator uruchamia tylko te ID. Użyj dokładnego filtra
i porównaj rzeczywiście wykonane przypadki z listą. Każde kolejne ponowienie
obejmuje tylko nadal nieudane ID. Brak filtra, brak ID, niepełny przebieg
lub rozbieżność oznacza blokadę. Jeśli build zatrzymał pracę przed startem
testów, napraw go i wykonaj zaległy pierwszy przebieg. W raporcie rozdziel
pierwszy wynik od ponowień.

## Zawsze: build i lint

- Build zmienionych projektów lub pakietów.
- Linter i formatter projektu, jeśli je ma, w trybie sprawdzania (check /
  dry-run), na zmienionych plikach.

## Testy dotknięte zmianą

Ustal je z listy zmienionych plików i uruchom jednym wywołaniem runnera:

- Zmienione pliki testów.
- Testy zmienionych modułów: po konwencji nazw (`foo.ts` → `foo.test.ts`,
  `Foo` → `FooTests`) i po użyciach zmienionych typów i funkcji w testach.
- Testy modułów zależnych, gdy zmiana dotyka zachowania widocznego na zewnątrz
  modułu: publicznej sygnatury, kontraktu, formatu danych. Zmiana wewnątrz
  funkcji nie rozszerza zakresu.
- Natywny tryb runnera, gdy go ma, np. `jest --findRelatedTests`,
  `vitest related`, `nx affected`, pakiety zależne z `go list`,
  `cargo test -p`, `dotnet test` projektu testów z `--filter`.

Zmiana konfiguracji buildu, zależności, infrastruktury testów (fixture, helper,
setup) lub schematu bazy → cały projekt testowy, którego dotyczy. Same dokumenty
lub komentarze → tylko build i lint.

Nie pytaj o wybór. Podaj komendę i jednym zdaniem, dlaczego te testy.

## Reguły projektu

Reguła projektu (CLAUDE.md, AGENTS.md), która każe uruchomić pełny zestaw testów,
np. przed commitem lub przed oddaniem pracy, jest spełniona przez końcowy pełny
przebieg. Nie uruchamiaj z jej powodu pełnego zestawu.

## Zablokowany plik wyjściowy

Gdy build pada, bo plik wyjściowy trzyma działający proces (komunikat podaje
nazwę i PID), sprawdź, czym ten proces jest:

- Program uruchomiony tylko do sprawdzenia, np. gra lub aplikacja z tego repo →
  zamknij go narzędziem serwera MCP, który go uruchomił (np. `close`), a gdy
  takiego nie ma, sam proces, i powtórz komendę. Zamknięcie procesu
  nie jest zmianą plików.
- Proces, z którego korzysta sesja Claude Code: serwer MCP (także zbudowany
  z tego repo, patrz .mcp.json), IDE, serwer języka → nie zamykaj. Zbuduj
  i przetestuj bez zablokowanego projektu, a pominięty projekt zgłoś
  w warnings. Do blocked trafia to tylko, gdy zablokowany projekt sam zawiera
  zmiany albo bez niego nie da się zbudować reszty.
