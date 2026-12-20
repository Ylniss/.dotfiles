---
name: plan-review
description: >
  Adwersarialny przegląd zapisanego planu w plans/[slug].md: weryfikuje
  twierdzenia wobec repo, znajduje luki, proponuje alternatywy. Użyj, gdy
  użytkownik wywołuje "$plan-review [plan]" lub "/plan-review [plan]".
argument-hint: "[plan]"
---

# Plan review

Przejrzyj plan napisany przez skill plan, zanim /phase włoży w niego pracę.
Najpierw raport, potem od razu, bez pytania, zastosuj każdy wynik z
rekomendacją (`✓`), także taki, który zmienia decyzję projektową planu. Na
decyzję użytkownika czekają tylko wyniki bez rekomendacji (`✗`). Ten skill
edytuje plik planu i nic więcej — nigdy nie dotyka kodu.

W Codexie jawne wywołanie `$plan-review` spełnia wymóg zgody na edycję
z globalnego AGENTS.md. Po raporcie w tej samej turze wykonaj kroki 8 i 9.
Zgoda obejmuje też sam stempel Reviewed przy braku wyników. Jeśli użytkownik
poprosił tylko o raport, pomiń wszystkie zapisy, również stempel.

Najlepiej uruchomić w świeżym kontekście — po `/clear` lub kompaktowaniu. Sesja,
która napisała plan, ma skłonność go zatwierdzać. To rada, nie bramka.

Przed raportem wczytaj `~/.claude/skills/_shared/report.md`. Obowiązują z niego
tylko sekcje Tagi nagłówka i Format ciała. Reszta dotyczy kodu, nie planu.

## 1. Wybierz plan

- **Podano argument** — rozwiąż go jako slug lub ścieżkę pod
  `<git-root>/plans/`. Jeśli się nie rozwiązuje, przejdź do listy poniżej.
- **Brak argumentu** — wypisz każdy plan w `<git-root>/plans/`, numerowany, z
  datą last-updated, datą reviewed i liczbą faz (done/total). Zapytaj, który.
  Nigdy nie zakładaj najnowszego.
- Brak katalogu `plans/` lub pusty — powiedz to i zatrzymaj się.

Przeczytaj cały plik planu przed czymkolwiek innym.

## 2. Sprawdź rozjazd

Porównaj commit z **Last updated** planu z aktualnym `HEAD`. Przeczytaj pliki
wymienione w **Repo context** i potwierdź, że nadal istnieją i działają, jak
opisuje plan.

Rozjazd to wynik jak każdy inny (kategoria `claim`), zgłaszany z resztą. Nie
naprawiaj go po cichu i nie chowaj w preambule.

## 3. Weryfikuj twierdzenia (WYMAGANE)

Sprawdź każde stwierdzenie, które repo może potwierdzić lub obalić. Czytaj i
grepuj — pamięć nie jest dowodem.

Co najmniej:

- ścieżki plików i katalogów, także w polach `Touches` faz: czy istnieją
  (albo faza je tworzy)
- nazwy symboli — funkcje, typy, komendy, klucze konfiguracji, zmienne
  środowiskowe
- liczby i ilości — "12 miejsc wywołania", "trzy miejsca", "używane tylko tu"
- wersje, z lockfile lub manifestu
- "X już istnieje" i "Y jeszcze nie istnieje"
- twierdzenia o tym, jak działa istniejący kod

Wynik `claim` bez pola `evidence` nie nadaje się do zgłoszenia — odrzuć go.
Twierdzenia, których repo nie rozstrzygnie (zewnętrzne usługi, przyszła praca,
gust), są poza tym krokiem; mogą nadal być `gap`.

## 4. Znajdź luki

Wymóg miękki, wycelowany w to, czego plan faktycznie dotyka. Najpierw przeczytaj
kod, który plan zmieni, potem zapytaj, czego plan nie mówi. Odpal agenta
Explore, gdy temat obejmuje więcej, niż da się przeczytać bezpośrednio.

Punkty wyjścia, nie zamknięty zbiór:

- faza bez "Done when" lub z takim, którego nie da się sprawdzić
- faza, która sama zostawia repo zepsute
- poprzednicy w **Order** niezgodni z tym, jak kod naprawdę zależy: brak
  fazy, której kodu lub wyniku faza potrzebuje, albo poprzednik bez nawiasu,
  którego kod nie wymaga i który tylko wymusza kolejność
- **Order** sprzeczne z regułami sekcji Order i Touches w
  `~/.claude/skills/plan/SKILL.md`: faza pominięta lub wpisana dwa razy, faza w
  złej fali, poprzednik z nawiasem bez nakładania `Touches`
- nakładające się `Touches` faz, które /exec-plan wykonałby jednocześnie, wg
  reguły z tej samej sekcji
- łańcuch poprzedników, który inny podział faz skróciłby wg reguł 7 i 8
  podziału na fazy ze skilla plan
- Scope fazy, który zmieni coś spoza jej `Touches` i `Shared`
- brak rollbacku, migracji lub ścieżki danych tam, gdzie zmiana ich wymaga
- założenie nośne, którego plan nigdy nie wypowiada
- praca, którą plan implikuje, ale nie przypisuje żadnej fazie

Luka znaleziona przez czytanie kodu bije lukę znalezioną przez czytanie planu.

## 5. Alternatywy (max dwie)

Tylko gdy inne podejście istotnie zmieniłoby plan — inny kształt, nie wariant.
Dwie to sufit; zero to normalny wynik.

Każda alternatywa musi nazwać, co obecny plan robi lepiej. Alternatywa bez
podanego kompromisu to nie analiza — odrzuć ją.

Nie powtarzaj krytyki, którą skill plan zrobił przed zapisem planu. Podnoś tylko
to, co zapisany plan czyni widocznym.

## 6. Oceń i oflaguj

- Odrzuć drobiazgi. Zgłaszaj tylko to, co warto zmienić w planie.
- Szereguj wg wpływu: najpierw to, co zmarnowałoby najwięcej pracy.
- Nadaj każdemu wynikowi pewność: H, M lub L. Dla `claim` H znaczy, że dowód
  rozstrzyga.
- Nadaj flagę rekomendacji. `✓` znaczy "stosuję od razu": masz rekomendację —
  poprawkę faktu albo jedną z opcji, którą wybierasz, przy dowolnej pewności i
  także wtedy, gdy zmienia decyzję projektową planu. `✗` znaczy "pytam": nie
  masz rekomendacji, bo wybór zależy od zamiaru użytkownika, którego plan nie
  wypowiada, albo od założenia, którego nie dało się zweryfikować.
- Wynik z opcjami nazywa w polu `fix` opcję, którą wprowadzasz, i odrzucane.
  Alternatywa, której nie rekomendujesz, to też `✓` (zapis wg kroku 8).
- Czysty gust i powtórka wyboru, który plan już uzasadnia, nie trafiają do
  raportu.
- Jeśli nie ma nic wartego zmiany, powiedz to, ostempluj przegląd (krok 9) i
  zatrzymaj się. Nie wymyślaj wyniku, żeby mieć co zgłosić.

## 7. Raport

Numerowana lista, żeby użytkownik mógł wskazać wynik numerem:

    **N. [category][H|M|L][✓|✗] <sekcja planu lub faza> — krótki tytuł**
    ========== why ==========
    <jedna linia>
    ========== evidence ==========
    <co zwróciło repo — tylko wyniki claim>
    ========== fix ==========
    <co zmienia się w planie, jedna linia>

Kategoria w tagu: `claim`, `gap`, `sequencing`, `scope` lub `alternative`.

Wskazuj sekcję lub nazwę fazy planu, nie numer linii — zastosowanie przepisuje
plik.

Pole `evidence` jest wymagane dla każdego wyniku `claim` i nazywa, co
przeczytano lub zgrepowano, i co wróciło. Dla innych kategorii pomiń jego baner.

Bez bloków diff. Proza planu źle czyta się jako diff; pole `fix` niesie zmianę.

## 8. Zastosuj — wplataj, nigdy nie dopisuj

Zaraz po raporcie, bez pytania, zastosuj każdy wynik `✓`. Wyników `✗` nie
dotykaj przed odpowiedzią użytkownika (krok 10).

Plan ma wyjść tak, jakby od początku był tak napisany:

- Poprawione twierdzenie jest przepisane w swoim zdaniu, w miejscu.
- Nowa faza jest wstawiona na właściwej pozycji, przenumerowana, z sekcją
  **Order** i listą **Phases** u góry pliku zaktualizowanymi do zgodności.
- Usunięty zakres znika z linii Scope. Nie jest przekreślony, nie w nawiasie,
  nie oznaczony "dropped".
- Żadnego śladu przeglądu w treści planu: bez "(fixed in review)", bez sekcji
  "Review findings", bez datowanej adnotacji przy poprawce.
- Wyjątek: odrzucona opcja wyniku — nierekomendowana opcja `✓`, alternatywa,
  której nie rekomendujesz, lub opcja `✗`, której użytkownik nie wybrał — trafia
  do **Key decisions** jako "Rejected: …" z powodem, przy decyzji, której
  dotyczy. Ta sekcja istnieje dokładnie po to.
- **Decisions log** jest append-only i należy do implementacji. Wyniki przeglądu
  nigdy tam nie idą.
- Każdą nietkniętą sekcję zostaw bajt w bajt. Nie zawijaj, nie zmieniaj wcięć
  ani stylu prozy, której żaden wynik nie wskazał.

## 9. Ostempluj przegląd

Zawsze, nawet gdy nic nie znaleziono i nic nie zastosowano:

- Ustaw `_Reviewed: YYYY-MM-DD — commit <sha>_` bezpośrednio pod linią Last
  updated, z dzisiejszą datą i aktualnym `HEAD`. Wstaw ją, jeśli plan jest
  starszy niż ta konwencja.
- Podbij `_Last updated:_` tylko, jeśli treść pliku się zmieniła.

## 10. Podsumowanie i decyzje

Zastosowane wyniki wypisz w dwóch grupach:

- **Poprawki faktów** — jedna linia z numerami.
- **Decyzje podjęte za użytkownika** — każdy `✓`, który zmienia lub dopowiada
  decyzję projektową, jedna linia: numer i wprowadzona opcja.

Osobno zgłoś każdy `✓`, którego nie dało się zastosować tak, jak opisuje
raport, z powodem.

Potem wypisz pytania o wyniki `✗`. Na każdy przeznacz jedną linię z numerem
z raportu, krótkim tytułem, pytaniem i opcjami. Nie powtarzaj pól raportu.

- W Codexie na tym zakończ. Gdy nie ma `✗`, zakończ na podsumowaniu bez pytania.
- W Claude Code zakończ pytaniem "Which to apply, or which decision to reverse?
  (e.g. 2,4 / none)". Gdy nie ma `✗`, zapytaj "Reverse any decision? (e.g. 2,4 / none)".

Po odpowiedzi wpleć wybrane wyniki regułami kroku 8. Cofnięta decyzja wraca do
brzmienia sprzed przeglądu, a jej dopisana odrzucona opcja znika z **Key
decisions**. Sprawdź, czy nic nie psuje już zastosowanego, i podbij `_Last
updated:_`, jeśli treść się zmieniła.

Bez commita — reguły skilla plan obowiązują.
