# Finish w Codexie

Przeczytaj `finish.json` obok tego pliku oraz `../_shared/report.md`
i `../_shared/tests.md`. Ścieżki do skilli rozwiązuj względem katalogu
nadrzędnego. Agentom przekazuj zakres z kroku 1, katalog roboczy i pełne
ścieżki instrukcji. Korzystaj z natywnych subagentów Codexa. Dziedziczą
ustawienia sesji. Nazwa modelu Claude w `applyModel` dotyczy tylko Claude Code.
Każdemu agentowi poza końcowym weryfikatorem przekaż zakaz testów z tests.md.

Wykonuj `stages` po kolei na aktualnym stanie plików. Po zmianach z pierwszego
etapu odśwież diff lub listę plików. Uwzględnij nowe pliki i przeniesienia.

1. **Analiza.** Uruchom równolegle agentów dla skilli etapu. Gdy
   `splitByCategory` jest włączone, podziel również kategorie między
   agentów. Przy limicie wątków pracuj partiami i przydzielaj kolejne
   zadania wolnym agentom. Każdy czyta odpowiedni
   SKILL.md, sprawdza swój zakres i zwraca pełne wyniki z dowodami i flagami.
   Bez edycji i pytań. Nie rekomenduj zmian, których nie udało się potwierdzić.
2. **Wybór.** Zbierz wszystkie raporty etapu, usuń duplikaty i rozwiąż
   konflikty wg report.md. Wywołanie `$finish` oznacza wybór `recommended`
   zgodnie z `rules`. Pomiń pytanie „Which to apply?” z pojedynczych skilli.
   Przy prośbie tylko o raport zbierz raporty wszystkich etapów bez edycji.
3. **Zastosowanie.** Ustal wszystkie pliki każdej poprawki, w tym odwołania
   do zmienianych nazw. Wyniki ze wspólnymi plikami przydziel jednemu
   agentowi. Rozłączne grupy zleć równolegle. Każdy agent stosuje wyłącznie
   przekazane `✓` wg reguł skilla i zwraca pliki, linie i pominięcia z powodem.
   Jeśli poprawka wymaga pliku innej grupy, odłóż ją w całości i zastosuj
   po zakończeniu równoległych edycji. Zachowaj wcześniejsze zmiany użytkownika.
4. **Weryfikacja.** Po edycjach etapu niezależny agent sprawdza każdą poprawkę
   w plikach.
   Jeśli jedyny dostępny subagent wprowadził poprawki, zweryfikuj je sam.
   Dopiero po weryfikacji przejdź do następnego etapu. Po ostatnim etapie,
   jeśli zastosowano jakąkolwiek poprawkę, uruchom raz pełny build, lint i testy.

Przy błędach zleć diagnozę i naprawę w zakresie zastosowanych zmian, po czym
powtórz niezależną weryfikację. Testy ponawiaj wg tests.md. Zatrzymaj się po
trzech nieskutecznych naprawach danego kroku, przy braku postępu lub wyniku
agenta. Nie osłabiaj testów. Podaj blokadę, komendę i przyczynę w raporcie
z kroku 3. Zbierz też zastosowane poprawki, decyzje, pominięcia i ostrzeżenia.
