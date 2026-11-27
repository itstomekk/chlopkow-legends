# Poprawki po wspólnym playteście minigier

Status: implemented locally, independently verified, and connected to the playtest hub. No commit/push/deploy. Bijatyka and Bitwa o stodołę are unchanged.

## Własność i izolacja

- `../arek-w-chlopkowie-tanks-feedback`, gałąź `feat/tanks-playtest-feedback`: worker artylerii, wyłącznie moduły tanks, CSS oraz testy tanks. Baza f713a98 + kopia dotychczasowej lokalnej gry. Oryginalny worktree pozostaje nienaruszony.
- `../arek-w-chlopkowie-sanki-feedback`, gałąź `feat/sanki-playtest-feedback`: worker sanek, moduły sanki i ich testy. Parent posiada muzykę, skrypt wejścia i test wyciszenia. Baza edfec53 + kopia dotychczasowych sanek i zgodnego board.js.
- Ten worktree (`arek-w-chlopkowie-games-feedback`, gałąź `feat/games-playtest-feedback`, baza origin/main d514389): worker map płynów posiada generator/dane/liquid/testy; worker biegu posiada sprint.js/testy kamery; parent posiada dokumentację, rejestr testów i wspólny podgląd. Żaden worker nie edytuje board.js.
- Nie nadpisujemy katalogów roboczych innych sesji. Nie zmieniamy prawdziwej mapy, PNG, kolizji wioski, prywatnych zdjęć ani zapisów produkcyjnych.

## Kryteria odbioru

### Wojna o miedzę
- [x] Wybór broni wyjaśnia naprzemienne wybieranie 10 sztuk, jednorazową amunicję i punktację (nie życie).
- [x] Polskie nazwy i opisy wszystkich broni, ilustracje rzeczywiście rozróżniające rodziny broni.
- [x] Czytelniejsza czcionka dla tej minigry (DOM i canvas), większe pole walki bez rozciągania obrazu oraz przycisk pełnego ekranu z bezpiecznym fallbackiem.
- [x] Celowanie myszą działa w rzeczywistych współrzędnych planszy; oddzielny świadomy strzał; klawiatura i dotyk nadal działają.
- [x] Widoczny kierunek i siła rzeczywistego wiatru, opcja wyłączenia; limit siły strzału pozostaje 100 (końcowa uwaga Tomka).
- [x] Lepsze pojazdy i zgodność rysunku lufy z geometrią kolizji; uczciwe rozróżnienie własnej interpretacji fizyki od oryginału.

### Skoki na sankach
- [x] Reprodukcja i naprawa pochylania klawiaturą/myszą; widoczny związek pozy z kontrolą lotu.
- [x] Większe skocznie i dłuższy realny lot, zmierzony przed/po, bez samego spowalniania animacji.
- [x] Kierunek/siła wiatru mają widoczny oraz mierzalny wpływ na lot.
- [x] Tylko efekty ślizgu po śniegu, lądowania i wiatru; muzyka wioski nie przecieka do menu/gry/wyników sanek, preferencja muzyki po wyjściu nie zmienia się.
- [x] Usunięte rozpraszające kolorowe billboardy Sokół/OSP/Bolonia/Piekarnia, zachowana zimowa sceneria.

### Wojna płynów
- [x] Szersze przejścia i bardziej otwarte przestrzenie, z pomiarem otwartości/spójności 12 plansz przed/po.
- [x] Zachowana sensowna geometria i stała liczba jednostek; zespoły nie są uwięzione; bez zmiany mapy wioski.

### Bieg
- [x] Wolny lub nieruchomy człowiek pozostaje w kadrze mimo daleko wyprzedzających komputerów, także gdy komputery już ukończyły bieg.
- [x] Regresja kamery na początku, środku i końcu trasy; bez teleportowania graczy lub fałszowania postępu/wyników.

## Weryfikacja i podgląd

Muzyka sanek: parent odtworzył przeciek muzyki pod overlayem (RED), dodał strefę `silent` tylko dla sanek, zatrzymuje Ogg i synth/master bez zmiany zapisanej preferencji i bez zawieszania kontekstu efektów. `board_music_isolation_test.py` oraz istniejący `music_test.py` zakończyły się kodem 0. Independent review found no blocking music issue. Parent independently verified all four feedback modules. Artillery: 109 Node contracts, Firefox + Chromium desktop/mobile full-match tests, lazy-load cancellation. Sled: Node physics, real keyboard/mouse/touch, sound RMS and music isolation. Liquid: all twelve regenerated maps, connectivity/gate metrics, gameplay/performance. Sprint: idle/slow/multiplayer camera and existing gameplay regression. Hub: 14 links, exact build bytes, HTTP/JS errors, desktop/mobile layout.

Testy Node oraz prawdziwa przeglądarka przez `test/isolated_browser_runner.py`, nigdy bez izolacji Nostr/API. Własne serwery: tanks 8831, sanki 8832, sprint/liquid 8833. Parent niezależnie sprawdza wyniki workerów, zrzuty desktop/telefon i pełne ścieżki zachowań. Hub `127.0.0.1:8826` now serves the verified feedback worktrees, preserving existing addresses and previous artillery/sled versions for comparison. This is local only, not a public deployment.
