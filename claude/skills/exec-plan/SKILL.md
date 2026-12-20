---
name: exec-plan
description: >
  Wykonuje wskazany plan fazami w Codexie i Claude Code, również z mieszanymi
  modelami. Osobno wybierasz model i effort faz oraz przeglądu. Używaj tylko
  na wyraźne wywołanie exec-plan, także do wznowienia.
disable-model-invocation: true
argument-hint: "<model-phase> <effort-phase> <model-review> <effort-review> <plan> [baza]"
---

# Exec plan

- Codex, np. `$exec-plan astra high astra low koszyk main`
- Claude Code, np. `/exec-plan fable high opus high koszyk main`
- Mieszane, np. `$exec-plan astra high opus high koszyk main` lub
  `/exec-plan opus high astra low koszyk main`

## 1. Argumenty i wybór wykonania

Hostem jest bieżąca aplikacja, niezależnie od wybranych modeli. Pierwsza
para obsługuje implementację i merge, druga finish i code review. Effort
każdej pary to `low`, `medium`, `high`, `xhigh` lub `max`. Aliasy są w
[models.json](models.json). Dopuszczaj też pełne identyfikatory `gpt-*`.
Brak pary lub nieznana wartość → podaj składnię i zakończ.

Pracuj z katalogu głównego repo. Plan to slug albo ścieżka (również z `@`)
do `plans/<slug>.md`. Gdy pominięto plan, wybierz jedyny dostępny lub zapytaj.
Bazę domyślnie wybierz spośród `main`, `develop`, `master` i `release/*`
(lokalnych, przy ich braku odpowiedników `origin/`), z najmniejszym
`git rev-list --count <kandydat>..HEAD`. Przy remisie lub braku zapytaj.
Nie pracuj na bazie ani na odłączonym HEAD.

Ustal katalog wspólny Gita (`git rev-parse --path-format=absolute --git-common-dir`).
Każdy nowy przebieg, także w Claude Code z obiema parami Claude, prowadź wg
[koordynatora](references/coordinator.md). Stan wszystkich nowych przebiegów
to `exec-plan-codex/<branch>/<slug>/state.json` w katalogu wspólnym.
Wznawiaj z zapisanym hostem, modelami i bazą. Przy dwóch parach Claude
w Claude Code użyj [natywnego Workflow](references/workflow.md).
W Codexie i w trybie mieszanym uruchamiaj subagentów równolegle dla
niezależnych faz, niezależnej weryfikacji, analiz i rozłącznych poprawek.

Wyjątek dla starego stanu w `exec-plan/<branch>/<slug>/` w katalogu wspólnym.
Tylko w Claude Code z obiema parami Claude użyj wtedy [wznowienia starego
Workflow](references/claude.md). W innym trybie lub przy obu stanach zatrzymaj
się. Nie uruchamiaj dwóch koordynatorów dla tego samego planu.

Pliki pomocnicze rozwiązuj względem katalogu tego skilla, skille siostrzane
względem katalogu nadrzędnego. Odwołania do `~/.claude/skills` w ich treści
oznaczają ten sam zestaw skilli również w Codexie. Przekazuj agentom pełne
ścieżki.
