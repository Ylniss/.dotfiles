# Natywny Workflow Claude Code

Użyj tylko przy hoście `claude` i obu parach Claude. Pytania przed startem
obsłuż przez AskUserQuestion w głównej sesji. Ta sama sesja wykonuje kolejno
polecenia RUN wg koordynatora. Nie deleguj operacji Git do pośredników.
Nie uruchamiaj drugiego przebiegu.

Zadania zlecaj przez Workflow z `name` równym `exec-plan-run`, nigdy przez
`script` lub `scriptPath`. Każde wywołanie obsługuje jeden rodzaj pracy
i dostaje w `args.progress` listę `progress` z ostatniej odpowiedzi RUN:
Workflow pokazuje ją jako historię przebiegu. Powiedz raz o postępie w
`/workflows`. Zapisz ID i przypisania w dzienniku. Czekaj na powiadomienia.
Po przerwie sprawdź aktywne Workflow i procesy przed wznowieniem.

## Fazy

Przekaż w `args` pola `roles` z zapisanego stanu, `plan` (ścieżka bezwzględna),
`step` i `tasks`. Ścieżki z ukośnikami `/`. Każde zadanie ma
`{n, name, cwd, context}` i do kontroli również `packet` i `required`
z RUN check. Workflow sam zleca jedno uzupełnienie, gdy raport `pass` pomija ID.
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

Dla każdego wskazanego przez `next` kroku finału uruchom `exec-plan-run`
z `args` zawierającymi `roles`, `plan`, `step`, `progress`, `mergeBase` ze
stanu i `context` z ograniczeniami i zgodą na zakres poprawek. Pomiń `tasks`.
Dla `finish` dodaj `finish` z `finish/finish.json` i `small` równe true tylko
gdy jeden analizator może dokładnie przeczytać cały zakres. Workflow
wykorzystuje `finish-run` oraz, na kroku `tests`, `tests-run`.
Przy `documents` wystarcza jeden przegląd. Przy `review` agent naprawczy
rusza tylko dla zgłoszonych regresji. Przed RUN final sprawdź wynik,
`stop`, `warnings`, diff i wymagane testy. Zachowaj wyniki do raportu. Po pustym
`next` wykonaj RUN close zgodnie z instrukcją koordynatora.
