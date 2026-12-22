---
name: finish
description: >
  Uruchamia etapy skilli przeglądu z finish.json po kolei jako workflow:
  równoległe analizy skilli etapu, scalenie, równoległe zastosowanie ✓ po
  rozłącznych plikach i weryfikacja etapu z naprawą, a na koniec raz pełny
  zestaw testów. Użyj, gdy użytkownik wywołuje "$finish" lub "/finish".
argument-hint: "[branch bazowy | ścieżki lub opis plików]"
---

# Finish

W Codexie jawne wywołanie `$finish` spełnia wymóg zgody na edycję z globalnego
AGENTS.md. Zastosuj wszystkie `✓` bez ponownego pytania, pomiń `✗`, zweryfikuj
zmiany i zostaw je bez commita. Przekaż tę zgodę i zakres agentom stosującym
poprawki i naprawiającym błędy. Przy prośbie tylko o raport zakończ na analizie.

## 1. Zakres

- Bez argumentu: `git status --porcelain` pusty → wypisz „Drzewo czyste. Podaj
  branch bazowy: /finish <branch>.” i zakończ. W przeciwnym razie zakres to
  `diffCommand` = `git diff HEAD`, `desc` = „niezacommitowane zmiany i nowe
  nieśledzone pliki”.
- Argument to rev (`git rev-parse --verify --quiet "<argument>^{commit}"`
  przechodzi) → branch bazowy: weź `git merge-base <branch> HEAD`, nie czubek
  brancha — czubek, który poszedł dalej, wniósłby do diffu cudze commity na
  odwrót.
  - Błąd → wypisz „Brak merge-base z <branch>: <stderr>” i zakończ.
  - `git diff --quiet <sha>` bez różnic → wypisz „Brak zmian względem
    <branch>.” i zakończ.
  - W przeciwnym razie `diffCommand` = `git diff <sha>`, `desc` = „zmiany od
    merge-base <sha> z <branch>, łącznie z niezacommitowanymi”.
- Inny argument to ścieżki albo opis plików → przegląd całych plików, nie
  diffu:
  - Zamień argument na pathspeki gita. `filesCommand` =
    `git ls-files --cached --others --exclude-standard -- <pathspeki>`.
  - Pusta lista → wypisz „Brak plików dla: <argument>.” i zakończ.
  - `diffCommand` = `git diff HEAD`, `desc` = „całe pliki <opis>: <N> plików,
    <L> linii; przegląd wskazanej ścieżki, nie diffu”.
  - Przed startem podaj w jednej linii pathspeki oraz liczbę plików i linii.

## 2. Uruchom workflow

Testy prowadź wg sekcji „exec-plan i finish” w
[tests.md](../_shared/tests.md).

W Codexie wykonaj [etapy z subagentami](codex.md), potem przejdź do kroku 3.
Poniższe wywołanie Workflow dotyczy tylko Claude Code.

- Wczytaj `~/.claude/skills/finish/finish.json`.
- Uruchom Workflow z `name` = `finish-run` i `args`:
  - `finish` — zawartość `finish.json`,
  - `scope` — `{ diffCommand, desc }` z kroku 1, przy ścieżkach także
    `filesCommand`,
  - `reviewAgent` — `{}`, agenci dziedziczą model i effort sesji; etap z
    `applyModel` stosuje wyniki tym modelem,
  - `where` — `finish`.
- Powiedz w jednej linii, że workflow ruszył i że postęp widać w `/workflows`.
  Czekaj na powiadomienie o końcu — nie odpytuj.

## 3. Raport

Z wyniku workflowu:

- **Stan:** wszystkie etapy gotowe albo zatrzymany — na którym etapie, z
  jakimi brakami. Przy stopie dodaj: zmiany leżą niezacommitowane do
  przejrzenia.
- **Ostrzeżenia** (`warnings` z `checklist`): czego analizator lub
  weryfikator nie mógł sprawdzić (pominięta treść spoza przeglądu,
  niedostępne narzędzie, środowisko) i dlaczego. Pomiń, gdy brak.
- **Naprawy** (`repairs`): etap, runda, przyczyna, co zmieniono, fałszywe
  alarmy i czego nie naprawiono — C1, C2... Pomiń, gdy brak.
- **Zastosowane** (`applied`): per skill, z plikiem i linią.
- **Decyzje** (`decisions`): decyzja, dlaczego, alternatywa — oznaczone A1,
  A2...
- **Pominięte ✗ warte decyzji** (`skipped`) — B1, B2...
