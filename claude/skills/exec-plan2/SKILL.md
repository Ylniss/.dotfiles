---
name: exec-plan2
description: >
  Wykonuje cały plan z plans/<slug>.md bez nadzoru: pytania na starcie, potem
  workflow phase2 → finish etapów eachPhase → commit dla każdej fazy, a na
  końcu finish, code-review i commit względem bazy. Użyj, gdy użytkownik
  wywołuje "/exec-plan2".
argument-hint: "<model-phase> <effort-phase> <model-review> <effort-review> <plan> [baza]"
---

<!-- Kopia na czas migracji z plans/exec-plan2.md. Duplikacja z oryginałem (ten
sam skill bez dwójki w nazwie) jest celowa. Oryginał jest zamrożony do fazy 8
tego planu: nie przenoś do niego zmian z tej kopii. Tę kopię usuwa faza 8. -->

# Exec plan 2

Jedyny moment rozmowy z użytkownikiem to pytania na starcie i raport na końcu.
Wszystko pomiędzy robi workflow, który weryfikuje każdy krok niezależnym
agentem. Brak albo blokadę środowiska bada i naprawia agent naprawczy, po czym
weryfikacja rusza od nowa. Workflow staje, gdy trzy naprawy nie wystarczą albo
naprawa niczego nie zmieni.

## 1. Argumenty

- Modele: `haiku`, `sonnet`, `opus`, `fable`. Efforty: `low`, `medium`, `high`,
  `xhigh`, `max`. Para phase obsługuje skill phase2; para review obsługuje
  finish i code-review, poza modelem z `applyModel` etapu w `finish.json`.
- Plan: ścieżka (także z `@`) lub slug pod `<git-root>/plans/`.
- Baza: domyślnie gałąź, od której wyszedł bieżący branch. Spośród `develop`,
  `master` i `release/*` (lokalnych, a gdy ich brak — `origin/`) wybierz tę z
  najmniejszym `git rev-list --count <kandydat>..HEAD`. Remis → zapytaj w
  kroku 3.
- Wznowienie (opcjonalne, także opisane słowami), gdy poprzedni run stanął po
  wcześniejszych krokach: faza i krok `phase`, `finish` lub `commit`, od
  którego ją zacząć, albo etap końcowy i krok `finish`, `code-review` lub
  `commit`.

Brak wymaganego argumentu lub nieznana wartość → wypisz składnię z
argument-hint i zakończ.

## 2. Kontrole

Zatrzymaj się z powodem, gdy:

- bieżący branch to baza,
- drzewo robocze nie jest czyste — chyba że wznowienie zaczyna od kroku po
  `phase` lub od etapu końcowego; wtedy drzewo to zmiany wznawianego kroku,
- baza nie istnieje,
- w planie nie została żadna faza `[ ]`, faza wznawiana ani wznawiany etap
  końcowy.

Wznowienie od kroku po `phase` → oznacz fazę `[x]` w planie, jeśli jeszcze nie
jest, jak zrobiłby to krok phase.

## 3. Pytania

- Przeczytaj cały plan, pliki z Repo context i kod, którego dotykają fazy
  `[ ]`.
- Zbierz każde pytanie, którego odpowiedź może zmienić implementację:
  niejasny zakres, wybór między podejściami, konwencja, ryzyko, Open questions
  planu. Nie pytaj o to, co plan lub repo już rozstrzyga.
- Plan z `Reviewed: never` → dodaj pytanie, czy najpierw uruchomić
  `/plan-review2`. Tak → zakończ z prośbą o `/plan-review2`, a potem ponowne
  `/exec-plan2`.
- Pytaj przez AskUserQuestion, do 4 pytań na wywołanie, w kolejnych rundach aż
  do wyczerpania. Rekomendowana opcja pierwsza.
- Brak pytań → powiedz to w jednej linii i idź dalej.

## 4. Zapisz odpowiedzi

- Dopisz odpowiedzi do Key decisions (pre-implementation) planu: decyzja,
  dlaczego, co odrzucono. Podbij Last updated.
- Zacommituj sam plan jedną krótką linią opisującą zmianę, żeby odpowiedzi nie
  wpadły do commitu fazy 1. Plan ignorowany przez git (`git check-ignore`) →
  nie commituj go i nie dodawaj siłą.

## 5. Uruchom workflow

Wywołanie tego skilla to zgoda użytkownika na workflow i na jego commity.

- Wczytaj `~/.claude/skills/finish/finish.json`.
- Uruchom Workflow z `name` = `exec-plan2-run` i `args`:
  - `plan` — ścieżka planu od korzenia repo,
  - `phases` — faza wznawiana i fazy `[ ]` w kolejności, każda `{ n, name }`;
    wznawiana dostaje też `from` z krokiem startowym; pusta przy wznowieniu
    etapu końcowego,
  - `multiPhase` — czy plan ma więcej niż jedną fazę,
  - `finalFrom` — krok startowy wznawianego etapu końcowego; pomiń bez
    takiego wznowienia,
  - `head` — sha HEAD po commicie planu z kroku 4,
  - `planTracked` — false, gdy plan jest ignorowany przez git,
  - `phaseModel`, `phaseEffort`, `reviewModel`, `reviewEffort`, `base`,
  - `finish` — zawartość `finish.json`.
- Powiedz w jednej linii, że workflow ruszył i że postęp widać w `/workflows`.
  Czekaj na powiadomienie o końcu — nie odpytuj.

## 6. Raport

Z wyniku workflowu:

- **Stan:** wszystkie fazy gotowe albo zatrzymany — gdzie, na którym kroku, z
  jakimi brakami. Przy stopie dodaj: zmiany tego kroku leżą niezacommitowane;
  po naprawie wznów `/exec-plan2` od tego kroku albo zacommituj je lub odrzuć
  i uruchom go ponownie.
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
- **Commity:** `git log --oneline` od commitu z kroku 4.
