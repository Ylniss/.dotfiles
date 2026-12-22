# Natywny Workflow Claude Code

Użyj tylko przy hoście `claude` i obu parach Claude. Pytania przed startem
obsłuż przez AskUserQuestion w głównej sesji. Ta sama sesja wykonuje kolejno
polecenia RUN wg koordynatora. Nie deleguj operacji Git do pośredników.
Nie uruchamiaj drugiego przebiegu.

Zadania zlecaj przez Workflow z `name` równym `exec-plan-run`, nigdy przez
`script` lub `scriptPath`. Każde wywołanie obsługuje jeden rodzaj pracy
i dostaje w `args.progressTree` drzewo `progressTree` z ostatniej odpowiedzi
RUN, a w `args.progress` listę `progress` dla starszych stanów.
Workflow wyświetla drzewo lub wcześniejszą listę. Powiedz raz o postępie w
`/workflows`. Zapisz ID i przypisania w dzienniku. Czekaj na powiadomienia.
Po przerwie sprawdź aktywne Workflow i procesy przed wznowieniem.

## Fazy

Przekaż w `args` pola `roles` z zapisanego stanu, `plan` (ścieżka bezwzględna),
`step` i `tasks`. Ścieżki z ukośnikami `/`. Każde zadanie ma
`{n, name, cwd, context}` i do kontroli również `packet` i `required`
z RUN check. Dołącz też `failedTests` z check, jeśli są. Workflow sam zleca
jedno uzupełnienie, gdy raport `pass` pomija ID.
W `context` podaj zatwierdzony zakres, wymagania planu i repo, ścieżki
notatek i potrzebne decyzje. Już dla `phase` podaj listę przypadków Done when
z ID i sposobem sprawdzenia. Przekaż ją bez zmian do `repair` i `verify`,
dodając weryfikatorowi wyniki prób koordynatora.

- Dla `phase` i `verify` wysyłaj niezależne fazy z `next` osobnymi
  wywołaniami Workflow równolegle, z jednym elementem w `tasks`. Odbieraj
  każdy wynik od razu. Grupuj zadania tylko gdy musisz poczekać na całą
  grupę. Wybór zgłoszony w wyniku rozstrzygnij wg sekcji Po starcie
  koordynatora i przekaż go ze stanem pracy w `context` przy kontynuacji fazy.
- Z listy wyników `{n, result}` zapisz notatki w `note` odpowiednich faz.
  Wykonaj RUN check dla każdej gotowej fazy. Zleć `verify` dla gotowych
  pakietów równolegle. W `result` dostaniesz raport do oceny i przekazania
  na stdin RUN accept. Akceptuj wyłącznie po pełnej weryfikacji.
- `repair` dostaje tylko błędne fazy i opis usterek. Po zmianie powtórz
  RUN check i `verify`. Obowiązują limity napraw koordynatora.
- `resolve` zleć tylko dla konfliktu w roocie. Podaj obie intencje i Shared.
  Po RUN check zleć `verify-resolution` w roocie z opisem rozstrzygnięcia.
  Pakiet zawiera wcześniejszy raport w `phaseReport` i różnice `sincePhase`.
  Przekaż obowiązki Shared na tym scaleniu, także przy identycznym drzewie.
  Przy wznowieniu bez raportu wykonaj pełną kontrolę.

Pole `blocked`, pusty wynik, status `blocked` lub błąd Workflow oznacza
nieukończoną pracę. Zachowaj wyniki pozostałych zadań. Usuń przyczynę
w `context` (zawęź zakres, dodaj brakujące dane) i powtórz krok tym samym
Workflow. Przy trwałej blokadzie zastosuj procedurę stop.

## Finał

Dla każdej uruchomionej grupy z sekcji Grupy finału koordynatora uruchom
`exec-plan-run` z `args` zawierającymi `roles`, `plan`, `step`, `progress`,
`mergeBase` ze stanu i `context` z ograniczeniami i zgodą na zakres poprawek.
Pomiń `tasks`.
`step` to krok z `next`, np. `finish`. Dodaj `tracking` i tekstowy `token`
z begin. Niezależne grupy uruchamiaj równolegle, każdą osobno. Po otrzymaniu
`{token, outcome, result}` sprawdź wynik i od razu wykonaj RUN result.
Przy błędach testów przekaż także `result.failedTests`, po udanym ponowieniu
`result.checklist[0].retried`. Nie zaliczaj blokady,
niepełnego wyniku ani zgłoszeń `outside` jako sukcesu. Poprawki poza grupami
rozlicz po zakończeniu kolidujących prac.

Dla `finish` dołącz `finish` z `finish/finish.json`. Podział i scalenie
prowadź wg koordynatora. Do `input` dla analizy wpisz `task: {focus, files}`
(pomiń dla całości), dla `apply` listę `findings` i przy równoległości
`files`, dla `verify` listę `applied`. Dla `repair` oraz `apply` w kroku
`review` przekaż raporty i dokładne usterki w `context`, nie w `input`.

Krok `documents` i stare stany bez `tracking` mają jedno wywołanie na krok,
bez grup i tokenu. W starym stanie `finish` otrzymuje też `small` równe true,
gdy jeden analizator może przeczytać cały zakres. Przed RUN final sprawdź
wynik, `stop`, `warnings` i diff. Zachowaj wyniki do raportu.
