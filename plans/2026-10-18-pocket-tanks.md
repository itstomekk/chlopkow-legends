# Wojna o miedzę: Pocket Tanks w CHŁOPKÓW LEGENDS

Status: realizacja lokalna zatwierdzona przez Tomka. Bez commit/push/deploy.
Worktree: `C:/Users/Lenovo/Hermes/projects/games/arek-w-chlopkowie-tanks`, gałąź `feat/pocket-tanks`, baza `origin/main` f713a98.

## Cel i zaakceptowany projekt

Odtworzyć mechanikę klasycznego Pocket Tanks PC możliwie wiernie, a nie zastąpić jej luźną wiejską grą w rzucanie. Kosmetyczna oprawa Chłopkowa nie zmienia reguł. Dwie osoby lub człowiek i CPU, draft 20 losowych sztuk broni naprzemiennie po 10, 10 salw, punkty za przeciwnika i minus za siebie, niezniszczalne pojazdy, ograniczone ruchy na cały mecz, ręczny kąt/siła bez przyszłej trajektorii. Osobny trening z niewyczerpaną amunicją. Bitmapowy teren umożliwia jaskinie, zasypywanie i niszczenie, a nie tylko obniżenie wykresu wysokości. Wioska nie jest niszczona.

Źródła zasad: https://www.blitwise.com/pocket-tanks oraz poradniki klasycznej wersji PC https://gamefaqs.gamespot.com/pc/582344-pocket-tanks/faqs/22955 i https://gamefaqs.gamespot.com/iphone/962146-pocket-tanks/faqs/22887 (nagłówek FAQ PC). Wiatr jest opcją oryginału, domyślnie wyłączony. FAQ podaje cztery ruchy na cały mecz i kąt pełnego obrotu. Opisy/reguły są źródłem zachowania; kod, obrazy i dźwięki oryginału nie są kopiowane. Nie deklarujemy zgodności numerycznej fizyki bez pomiarów oryginalnego programu.

## Podział plików i własność tej sesji

- `docs/js/tanks-engine.js`: niezależna od DOM symulacja, bronie, draft, punktacja, CPU; worker silnika jest jedynym autorem podczas pracy.
- `test/tanks_engine_test.cjs`: deterministyczne testy Node, worker silnika.
- `docs/js/tanks.js`: mały rejestr wejścia w wiosce i lazy load.
- `docs/js/tanks-ui.js`, `docs/tanks.css`: interfejs, canvas, dźwięk, lokalne opcje; parent.
- `docs/index.html`, `docs/js/devtools.js`: tylko podłączenie modułu i szybki dostęp; parent.
- `test/tanks_test.py`, `test/run_all.py`: przeglądarka i rejestracja testu; parent.
- `gen/tanks/`: dowody z testów, bez prywatnych zdjęć.

## Kolejność i weryfikacja

Stan 2026-10-18: silnik (97 testów Node), interfejs, wejście z mapy i testy przeglądarkowe działają lokalnie. Kąt jest klasyczny (0 w prawo, 90 w górę). Stałe fizyki to oszacowania. Poniższa lista to historia planu, aktualny stan jest w HANDOFF.md.

- [x] Sprawdzić stan repo, nie naruszać głównego brudnego checkoutu, utworzyć izolowany worktree z origin/main.
- [ ] RED→GREEN: draft i pełny cykl 20 strzałów; dokładne ograniczenia ruchu i amunicji.
- [ ] RED→GREEN: bitmapa gruntu, kratery, dosypywanie, kolizja podziemna, punktacja i samouszkodzenia.
- [ ] RED→GREEN: rozróżnialne rodziny broni, skończony czas efektów i dobieranie strzału CPU.
- [ ] Lokalny interfejs: menu, draft, pojedynek, trening, wynik, rewanż, Escape i telefon.
- [ ] Wejście z mapy przy strzelnicy, zajętość świata, ładowanie na żądanie i ?play=tanks.
- [ ] Node: `node --test test/tanks_engine_test.cjs`; JavaScript: `node --check` dla nowych/zmienionych modułów.
- [ ] Przeglądarka przez `test/isolated_browser_runner.py`: desktop i telefon, klawiatura i kliknięcia, CPU, wyjście, brak zapisów produkcyjnych, zrzuty i brak błędów HTTP/JS.
- [ ] Regresje board/devtools/minigames oraz aktualizacja PLAN/HANDOFF. Pokazać rzeczywisty lokalny podgląd, bez nazywania go publikacją.
