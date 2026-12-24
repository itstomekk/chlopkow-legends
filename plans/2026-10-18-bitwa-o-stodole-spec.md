# BITWA O STODOŁĘ: specyfikacja wiernego rdzenia (greybox)

**Stan 2026-12-23: gra skończona (osiem pól, grafika, dźwięk, dotyk, pauza, koszenie); aktualny opis w `HANDOFF.md`. Poniżej zapis etapu greybox.**

Status: zatwierdzone przez Tomka („go”, 2026-10-18). Etap 1–2 z planu: specyfikacja i greybox bez grafiki.
**Wynik 2026-10-18: greybox gotowy lokalnie, czeka na playtest Tomka (etap 3).** Silnik `docs/js/stodola-core.js`:
`node --test test/stodola_core_test.cjs` 41/41 (14 testów akceptacyjnych + reguły + 8 soaków po 20 000 klatek).
Przeglądarka: `test/stodola_board_test.py` PASS dwa razy z rzędu; regresje `sprint_board_test`, `liquid_board_test`,
`devtools_test` PASS po zmianach w `board.js`. Rozstrzygnięcia z ASM (m.in. murek stodoły ma 8 px grubości, wpis 6 tabeli
bonusów to granat, czołgi się blokują) są w nagłówku silnika. Ograniczenia: brak sterowania dotykiem (telefon tylko ogląda),
pomijane animacje końca etapu, RNG nie jest strumieniem z ROM-u.
Worktree: `C:/Users/Lenovo/Hermes/projects/games/arek-w-chlopkowie-stodola`, gałąź `feat/stodola-greybox`, baza `origin/main` f713a98.
Research: `plans/research/2026-10-18-bitwa-o-stodole-battle-city.md` (w głównym checkoutcie).
Bez commita, pusha i publikacji, dopóki Tomek nie zagra i nie zaakceptuje.

## Cel

Minigra „BITWA O STODOŁĘ” gra się jak Battle City (NES, 1985): te same zasady ruchu, strzelania, terenu,
przeciwników i bonusów. Rolnicza jest tylko oprawa. Ten etap to **greybox**: kolorowe prostokąty, bez sprite'ów,
bez koszenia. Ma odpowiedzieć na jedno pytanie: czy to „czuje się” jak Tanki z Pegasusa.

Decyzja domyślna (Tomek nie wybrał inaczej): gracz prowadzi **kombajn**. W greyboxie to tylko kolor i nazwa.

## Zakres greyboxa

- Jedna własna arena 13 × 13 pól (nie kopiujemy plansz z ROM-u), stodoła na dole pośrodku jak orzeł.
- 20 przeciwników, 1 albo 2 graczy na jednej klawiaturze / padach (kooperacja).
- Opcja w lobby: skład przeciwników `klasyczny` (jak etap 1 oryginału: 18 zwykłych, 2 szybkie) albo `mieszany`
  (8 zwykłych, 5 szybkich, 4 z mocnym pociskiem, 3 pancerne), żeby dało się przetestować wszystkie cztery typy.
- Koniec: wszystkie 20 zniszczone (wygrana), stodoła trafiona albo obaj gracze bez żyć (przegrana).
  Wynik = punkty jak w oryginale. Szybkie „JESZCZE RAZ” z frameworka plansz.
- Poza zakresem: koszenie, grafika, dźwięki inne niż proste syntezatorowe, kolejne etapy, wejście z mapy wsi.
  Wejście tylko przez `?play=stodola` i panel deweloperski (`?dev=1`).

## Zasady do odtworzenia (źródło: deasemblacja; numery linii z `Battle City (J).asm` @ 629ecc2)

Wszystkie liczby w klatkach przy 60 Hz i w pikselach logicznych pola 208 × 208. Pole = 26 × 26 kafli 8 × 8.

| Obszar | Zasada | ASM |
|---|---|---|
| Ruch gracza | 1 px na tick; tick gracza w klatkach `f%4 ∈ {0,1,3}` (0,75 px/klatkę), niezależnie od gwiazdek | 4611–4617, 4698–4718 |
| Ruch wrogów | szybki (typ fast) co klatkę, pozostali co drugą klatkę z przesunięciem fazy wg slotu | 4720–4736 |
| Skręt gracza | skręt o 90°: x i y := `(v+4) & ~7`; zawrócenie bez wyrównania; ten sam tick od razu jedzie | 4661–4684 |
| Blokada ruchu | sonda dwóch punktów krawędzi czołowej na kafle 8 × 8; blokuje każda niepusta wartość < $20 (cegła nawet z jedną ćwiartką, stal, woda, ramka) i znacznik zajętości innych czołgów; lód i zboże (las) nie blokują | 4809–4879, $E181 |
| Strzał gracza | tylko na nowe wciśnięcie; brak cooldownu poza slotem; 0–1 gwiazdka: 1 slot, 2–3 gwiazdki: drugi slot | 5738–5778 |
| Pocisk | start = środek czołgu + kierunek × 8; 2 px/klatkę, bit0 właściwości = drugi krok (4 px/klatkę) | 5553–5583, 5612–5662 |
| Prędkość pocisku | gracz 0★ wolny, 1–3★ szybki, 3★ przebija stal; wróg: tylko „power” szybki | 5612–5662 |
| Trafienie | stan wybuchu pocisku $33 → 9 klatek zajętego slotu; zderzenie pocisków i tarcza zwalniają slot od razu | 5589–5606, 6687–6689, 7069–7131, 6779–6783 |
| Cegły | ćwiartki 4 × 4 w kaflu 8 × 8; zwykły pocisk zdejmuje pas, 3★ czyści cały kafel 8 × 8 (też stal); ramka niezniszczalna | 3719–3757, 6662–6724 |
| Teren dla pocisku | woda, lód i zboże przepuszczają pocisk | 6684–6686 |
| Pociski vs pociski | gasną tylko gdy przynajmniej jeden jest gracza i różni właściciele, `|dx|<6 && |dy|<6`, bez wybuchu | 7069–7131 |
| Pocisk vs czołg | wg dokumentu feichao `tank-and-bullet.md` §5 (`|d|<10` od środka); wróg nie rani wroga | $E70C |
| Trafienie partnera | ogłuszenie, nie śmierć: licznik $C8 w tickach gracza (~4,4 s), bez ruchu, tarcza chroni | 6926–7004, 4619–4631 |
| Stodoła | jedno trafienie dowolnego pocisku (także własnego) = przegrana | 6667–6681 |
| Wrogowie | 20 na etap; 4 naraz w 1P, 6 w 2P (sloty liczą też spawn i wybuch); kolejność wejść: środek, prawo, lewo | 760–764, 1937–1949, 4573–4604 |
| Interwał spawnu | `190 − 4×etap` klatek, w 2P −20; pierwszy od razu | 789–811 |
| Typy wrogów | basic 100 pkt, fast 200, power 300, armor 400 i 4 trafienia | 6280–6291, 6860–6876 |
| Bonusowi | 4., 11. i 18. wróg miga; bonus przy pierwszym trafieniu; nowy bonusowy chowa stary bonus | 6213–6219 |
| AI wrogów | decyzja na kratkach 8 px z prawd. 1/16; przeszkoda: czekanie albo zawrócenie; fazy losowo → gracz → stodoła wg czasu etapu | 4794–4914, feichao `spawn-ai.md` §4 |
| Strzały wrogów | co klatkę 1/32, gdy slot pusty i wróg nie zamrożony | feichao `spawn-ai.md` §5 |
| Bonusy | gwiazdka, hełm (tarcza 10 jedn.), zegar (zamrożenie 10 jedn.), łopata (20 jedn., miga przy ≤3), granat, życie; jednostka = granica 64 klatek; 16 stałych punktów; 500 pkt | 7138–7262, 6032–6055 |
| Gwiazdki | +1 do 3; śmierć zeruje; 3★ ponownie: brak efektu poza 500 pkt | 7252–7262, 6786–6792 |
| Życia | 3 na start; dodatkowe przy pierwszych 20 000 pkt | feichao `powerups-effects-flow.md` |
| Lód | tylko gracz ślizga się (28 kroków, blokada przy ≥16) | feichao `tank-and-bullet.md` §10 |

Gdzie dokumenty wtórne i ASM się różnią, rozstrzyga ASM. Rozbieżności, których nie da się rozstrzygnąć z kodu,
zapisujemy w nagłówku silnika jako „znane przybliżenie”.

Świadome odstępstwa w greyboxie:

- RNG: własny, deterministyczny z ziarnem (mulberry32); nie odtwarzamy strumienia losowego ROM-u.
- Klawiatura: przy kilku wciśniętych kierunkach wygrywa ostatnio wciśnięty (NES ma krzyżak z jednym kierunkiem).
- Plansza i skład `mieszany` są nasze.

## Architektura

| Plik | Zawartość | Autor |
|---|---|---|
| `docs/js/stodola-core.js` | czysta symulacja bez DOM: mapa, czołgi, pociski, AI, bonusy, punkty; UMD (`window.STODOLA_CORE`, `module.exports`) | worker silnika |
| `test/stodola_core_test.cjs` | testy Node (`node --test`), deterministyczne | worker silnika |
| `docs/js/boards/stodola.js` | rejestracja planszy w `board.js`, wejście, rysowanie greyboxa, HUD | parent |
| `docs/js/board.js` | addytywnie: `def.slotCount`, `def.types`, przycisk strzału na padzie | parent |
| `docs/index.html` | dwa tagi skryptów | parent |
| `test/stodola_board_test.py`, `test/run_all.py` | test przeglądarkowy i rejestracja | parent |

### Kontrakt silnika

```js
const g = STODOLA_CORE.create({ seed, players: 1 | 2, roster: 'classic' | 'mixed', stage: 1 });
g.step(inputs);   // jedna klatka 60 Hz; inputs[i] = { dir: -1 | 0..3, fire: bool }  (fire = nowe wciśnięcie w tej klatce)
g.state;          // stan do rysowania i testów (patrz niżej); nie modyfikować z zewnątrz
g.results();      // [{ player: 0|1, score, kills: { basic, fast, power, armor } }]
STODOLA_CORE.DIR  // { UP: 0, LEFT: 1, DOWN: 2, RIGHT: 3 } — kolejność jak w ROM (przeciwny = dir ^ 2)
STODOLA_CORE.TILE // kody kafli jak w ROM: EMPTY 0, BRICK 1..15 (maska ćwiartek), STEEL 0x10, WATER 0x12, ICE 0x21, GRAIN 0x22, BASE 0xC8..0xCF
```

`state` (wszystko w pikselach pola 0..208, czołg = lewy górny róg 16 × 16):

- `frame`, `phase: 'play' | 'won' | 'lost'`, `lostReason: null | 'base' | 'lives'`
- `tiles: Uint8Array(26*26)`, `baseAlive`, `shovel: { t, blink }`, `freeze`
- `tanks: [{ id, side: 'player'|'enemy', player, type: 'basic'|'fast'|'power'|'armor'|null, x, y, dir, hp, bonus, stars,
  state: 'spawn'|'alive'|'explode', shield, stun, moving }]`
- `bullets: [{ owner, x, y, dir, fast, state: 'fly'|'hit' }]`
- `powerup: null | { type, x, y }`
- `players: [{ lives, score, stars, alive }]`, `enemiesLeft` (jeszcze nie wpuszczeni), `enemiesAlive`
- `events: [...]` zdarzenia z ostatniej klatki: `shot, brick, steel, kill, playerDie, pickup, powerupSpawn, baseHit, stageClear`

Arena: zdefiniowana w silniku jako 13 wierszy tekstu po 26 znaków albo podobny czytelny format,
z obowiązkowym murkiem wokół stodoły w miejscu oryginalnego (kafle wokół bloku (6,12)) i wolnymi punktami wejść.

## Testy akceptacyjne (muszą przejść)

Silnik (Node):

1. Ten sam seed i te same wejścia = identyczny stan po 3000 klatkach.
2. Gracz jedzie 75 px w 100 klatek przy 0, 1, 2 i 3 gwiazdkach (± faza startu, ale ta sama dla każdej liczby gwiazdek).
3. Skręt o 90° wyrównuje x i y do wielokrotności 8; zawrócenie nie wyrównuje.
4. Przytrzymany strzał = jeden pocisk; ponowne wciśnięcie przy zajętym slocie nic nie robi.
5. 2★: dwa pociski naraz, trzeci nie; 0★ i 1★: jeden.
6. Po trafieniu w ścianę slot jest zajęty dokładnie 9 klatek.
7. Prędkość pocisku: 2 px/klatkę przy 0★, 4 przy 1★; wróg power 4, pozostali 2.
8. Cegła traci ćwiartki stopniowo; kafel z jedną ćwiartką nadal blokuje czołg; 3★ czyści kafel i stal.
9. Woda blokuje czołg, przepuszcza pocisk; zboże i lód nie blokują nic.
10. Limit 4 wrogów w 1P i 6 w 2P, licząc spawn i wybuch; kolejność wejść środek, prawo, lewo.
11. Bonusowi to 4., 11. i 18.; armor potrzebuje 4 trafień, także bonusowy.
12. Własny pocisk w stodołę = `lost`/`base`; pocisk w partnera = ogłuszenie, nie utrata życia.
13. Zderzenie pocisku gracza z pociskiem wroga gasi oba i od razu zwalnia slot; dwa pociski wrogów się mijają.
14. Zegar zamraża wrogów (bez ruchu i strzałów) na 577–640 klatek; łopata zamienia murek w stal i go odbudowuje.

Przeglądarka (`test/stodola_board_test.py` przez izolowany runner): `?play=stodola` startuje grę bez błędów
strony i bez odpowiedzi ≥ 400; ruch i strzał z prawdziwej klawiatury zmieniają stan; Escape wraca do lobby;
wynik i „JESZCZE RAZ” działają; zrzuty ekranu desktop i telefon w `gen/stodola/`.

## Dalsze etapy (bez zmian względem planu)

3. Playtest Tomka i poprawki, każda zapisana jako znana różnica.
4. Koszenie za przełącznikiem: zboże zasłania, kombajn gracza zostawia pas ścierniska. Nic poza tym.
5. Grafika i dźwięki rolnicze.
6. Flaga przy prawdziwej stodole we wsi, publikacja razem z innymi postaciami, po zgodzie Tomka.
