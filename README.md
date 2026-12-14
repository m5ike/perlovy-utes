# Perlový útes

Online automat v retro stylu staré herny. Hraje se pouze za **virtuální kredity** bez peněžní hodnoty.

Projekt obsahuje:
- **herní engine** se třemi profily návratnosti,
- **server** s online prvky,
- **administrační konzoli** pro detail enginu, her a sezení a pro řízení výsledků (QA, testování, předvádění).

## Spuštění

Potřebuješ Node.js 18 nebo novější. Projekt nemá žádné externí závislosti.

```bash
npm start                 # hra na http://localhost:3000, administrace na /admin
npm run simulate          # Monte Carlo ověření RTP všech profilů
```

Proměnné prostředí:
- `PORT`: port serveru (výchozí 3000).
- `ADMIN_KEY`: administrátorský klíč. Pokud ho nezadáš, server ho vygeneruje, uloží do `data/admin.key` a vypíše při startu.
- `ENGINE_CONTROL=0`: úplně zakáže řízení výsledků. V administraci ho pak nejde zapnout.

## Herní plán

| | |
|---|---|
| Mřížka | 5 válců × 3 řady |
| Výherní linie | 9, aktivních 1 / 3 / 5 / 7 / 9 |
| Sázka na linii | 1, 2, 5, 10, 20, 50, 100, 200 |
| Maximální sázka | 1 000 kreditů |
| Maximální výhra | 1 000 000 kreditů za kolo (pak kolo končí) |
| Návratnost | 94 / 96 / 97 % (volí se v administraci) |
| Funkce | divoký symbol, scatter, bonusová hra (výběr mušle), free spiny, riskování |

- **Černá perla (WILD)** nahrazuje všechny symboly kromě scatteru. Výhru, ve které nahrazuje, zdvojnásobí. Tři a více wildů za sebou platí podle tabulky.
- **Perla v lastuře (scatter)**:
  - 2–5 za sebou zleva na aktivní linii platí podle tabulky.
  - 3 a více na různých válcích spustí bonusovou hru.
- **Bonusová hra**:
  - Hráč si vybere 1 z 5 mušlí, které skrývají 5 / 10 / 15 / 20 / 25 free spinů.
  - Výhry ve free spinech se násobí ×3 a ukládají do **FREE BANKu**, který se na konci připíše na kredit.
  - Free spiny lze vyhrát znovu.
  - Hraje se se sázkou a počtem linií z kola, ve kterém bonus začal.
- **Riskování**: 50 % na zdvojnásobení výhry ze základní hry, nejvýše 5× za sebou.

Výherní tabulka (násobky sázky na linii):

| Symbol | 5× | 4× | 3× | 2× |
|---|---|---|---|---|
| Černá perla (wild) | 1000 | 750 | 200 | – |
| Perla v lastuře (scatter) | 500 | 20 | 5 | 2 |
| Lodní kormidlo | 750 | 125 | 25 | – |
| A | 400 | 100 | 20 | – |
| K | 250 | 75 | 15 | – |
| Q | 125 | 50 | 10 | – |
| J | 100 | 25 | 10 | – |
| 10 | 100 | 25 | 5 | – |
| 9 | 100 | 25 | 5 | 2 |

Pásy válců jsou vyladěné tak, aby návratnost seděla na profily. Ladil jsem je analytickým výpočtem a výsledek ověřil Monte Carlo simulací 4 milionů kol na profil:

| Profil | Simulované RTP | Free spiny | Hit rate |
|---|---|---|---|
| 94 % | 94,6 % ± 0,5 | 1 z 186 kol | 40 % |
| 96 % | 96,4 % ± 0,5 | 1 z 180 kol | 42 % |
| 97 % | 97,4 % ± 0,5 | 1 z 180 kol | 40 % |

## Obrazovky hráče

- **Hra**: skříň automatu, LED displeje (kredit, linie, sázka na linii, sázka, výhra) a tlačítka LINIE, SÁZKA ±, MAX, RISK, BRÁT, AUTO a START. Mezerník točí; dalším stiskem během točení válce zastavíš.
- **Výherní plán**: hodnoty přepočtené na aktuální sázku, výherní linie, pravidla.
- **Výběr mušle**, **free spiny** s FREE BANKem a **riskování**.
- **Historie**: odehraná kola s detailem každého spinu (mřížka, stopy válců, výhry, mušle, riskování) a označením řízených kol.
- **Sezení**: délka, spiny, vsazeno, vyhráno, bilance a návratnost; možnost začít nové sezení.
- **Limity**: vlastní limit ztráty za sezení, maximální délka sezení a maximální sázka.
- **Kontrola reality**: připomínka po nastaveném počtu minut.
- **Online**: tabule rekordů, živý feed (velké výhry, bonusy, zprávy provozovatele) a počet hráčů online.

## Administrace (`/admin`)

| Obrazovka | Obsah |
|---|---|
| Přehled | Online hráči, obrat, výplaty, GGR, skutečné RTP (celkem i za hodinu), hit rate, řízená kola, expozice, graf obratu po minutách, největší výhry |
| Řízení výsledků | Vlastní pravidla (rozsah, typ, parametry, „X zásahů v příštích Y spinech“), 17 předvoleb, průběh a rušení pravidel |
| Hráči a sezení | Seznam sezení a detail hráče: statistiky, limity, pravidla sezení, poslední kola, předchozí sezení. Akce: připsat nebo nastavit kredit, blokovat, nové sezení, vybrat výhru, ukončit free spiny, předvolba pro sezení |
| Hry (kola) | Filtrování (řízená, s free spiny, minimální násobek, hráč) a detail kola se všemi spiny, stopami, výhrami, mušlemi, riskováním a informací o řízení |
| Engine | Nastavení (profil RTP, maximální sázka a výhra, riskování, kontrola reality, doplnění kreditu, řízení, údržba, oznámení), detail enginu, výherní tabulka, linie, pásy válců |
| Simulátor | Monte Carlo pro libovolný profil, počet linií a sázku: RTP s intervalem spolehlivosti, podíl základní hry a free spinů, hit rate, četnost bonusu, volatilita, histogram výher, podíl symbolů |
| RNG test | χ² test rovnoměrnosti zastavení válců z ostrých (neřízených) spinů |
| Audit | Všechny zásahy: pravidla, řízené spiny, mušle a riskování, akce s hráči, nastavení, simulace, zprávy |
| Komunikace | Zpráva do živého feedu všech hráčů |

### Řízení výsledků

Pravidlo má tři části:
- **Rozsah**: engine (vše), hra, nebo sezení konkrétního hráče.
- **Typ** a jeho parametry.
- **Plán**: X zásahů v příštích Y spinech, rozložených náhodně. Pravidlo, kterému už zbývá stejně zásahů jako spinů, má přednost; ostatní se odloží.

Typy pravidel:

| Typ | Co dělá |
|---|---|
| `win_range` | výhra v rozmezí min–max × sázka |
| `line_win` | X × symbol Z na linii L (nebo libovolné) |
| `big_win` | výhra ≥ N × sázka |
| `any_win` | jakákoliv výhra |
| `small_win` | výhra menší než sázka |
| `loss` | prohra |
| `near_miss` | dva bonusové symboly bez výhry („těsně vedle“) |
| `wild_win` | výhra s wildem |
| `scatter_pay` | scatter na linii |
| `free_spins` | spuštění bonusu, volitelně s daným počtem free spinů |
| `exact_stops` | přesné pozice válců |
| `gamble_win` / `gamble_lose` | výsledek riskování |
| `shell_value` | obsah mušle |
| `rtp_target` | drží RTP sezení kolem cíle |

Engine si výsledek nevymýšlí. Hledá skutečné pozice válců, které požadovaný výsledek dají, takže řízený spin je vždy platná kombinace z pásů.

**Transparentnost**:
- Když je řízení zapnuté, hráči vidí banner testovacího režimu.
- Každé řízené kolo, mušle i riskování mají u hráče označení „ŘÍZENÝ VÝSLEDEK“ a jsou zapsané v historii i v auditu.
- `ENGINE_CONTROL=0` řízení úplně vypne.

## Architektura

| Soubor | Účel |
|---|---|
| `src/engine.js` | Symboly, linie, výherní tabulka, profily pásů, vyhodnocení, RNG (`crypto.randomInt`), hledání výsledků |
| `src/sim.js` | Monte Carlo simulace kola (základní spin, free spiny, strop výhry) |
| `src/director.js` | Řízení výsledků: typy pravidel, předvolby, plánovač, predikáty a konstrukce výsledků |
| `src/game.js` | Kola, sezení, free spiny s mušlemi, FREE BANK, riskování, limity, metriky |
| `src/admin.js` | Administrační API |
| `src/server.js` | HTTP server, hráčské API, SSE, úložiště `data/db.json`, audit |
| `public/` | Klient hry (`index.html`, `app.js`, `symbols.js`) a administrace (`admin.html`, `admin.js`) |
| `scripts/simulate.js` | Simulace RTP z příkazové řádky |
