# Build, lint i testy dotknięte zmianą

Czytają go skill phase oraz weryfikatory i agenci naprawczy workflowów
exec-plan-run, finish-run i tests-run. Domyślnie sprawdzaj to, czego dotyczy
zmiana, a pełny zestaw na końcu. Jeżeli plan lub repo wymaga więcej,
np. pełnego zestawu w każdej fazie i po scaleniu fali, wykonaj go też wtedy.

Przy długiej komendzie czekaj na powiadomienie lub po 30–60 s na ten sam
proces aż do uzyskania kodu wyjścia. Po przerwie odbierz wynik działającej
komendy. Raportuj komendę, kod wyjścia i tylko liczby potwierdzone dla
konkretnego zestawu. Ucięty wynik odczytaj we fragmentach.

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

Reguła projektu (CLAUDE.md, AGENTS.md), która każe uruchomić pełny zestaw testów
przed commitem lub przed oddaniem pracy, jest spełniona przez końcowy pełny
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
