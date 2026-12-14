# Perlový útes

Originální online automat s perlovým tématem. Hraje se pouze za **virtuální kredity** bez peněžní hodnoty.

## Spuštění

Potřebuješ Node.js 18 nebo novější. Projekt nemá žádné externí závislosti.

```bash
npm start            # server na http://localhost:3000 (port lze změnit přes PORT=…)
npm run simulate     # Monte Carlo ověření RTP (výchozí 2 mil. spinů)
```

## Hra

- 5 válců × 3 řady, 10 výherních linií. Sázky jsou 10–500 kreditů.
- **Zlatá perla (WILD)** nahrazuje všechny symboly kromě perlorodky.
- 3 a více **perlorodek (BONUS)** kdekoliv vyplatí násobek sázky a spustí 10 free spinů s výhrami ×3. Free spiny lze znovu spustit.
- Po výhře v základní hře můžeš výhru **riskovat**: vybereš jednu ze dvou lastur, šance je 50 % a riskovat lze až 5× za sebou.
- RTP je přibližně **96 %**: základní hra ~65,6 %, free spiny ~30,4 %. Free spiny padnou zhruba 1× za 75 spinů.

## Architektura

| Soubor | Účel |
|---|---|
| `src/engine.js` | Herní engine: symboly, výplatní tabulka, pásy válců, vyhodnocení linií a scatterů, gamble. RNG je `crypto.randomInt`. |
| `src/server.js` | HTTP server bez závislostí: API, ukládání hráčů do `data/db.json`, živé události přes SSE. |
| `public/` | Klient: canvas válce, procedurálně kreslené symboly, WebAudio zvuky, žebříček a živý feed. |
| `scripts/simulate.js` | Simulace RTP, hit rate, četnosti free spinů a podílů jednotlivých symbolů. |

Výsledek spinu určuje **výhradně server**. Klient dostane hotovou mřížku a výhry a jen je animuje.

### API

| Metoda | Cesta | Popis |
|---|---|---|
| GET | `/api/config` | Symboly, výplatní tabulka, linie, sázky |
| POST | `/api/register` | `{name}` → `{token, player}` (start 10 000 kreditů) |
| GET | `/api/me` | Stav hráče |
| POST | `/api/spin` | `{bet}` → mřížka, výhry, stav free spinů |
| POST | `/api/collect` | Připíše čekající výhru |
| POST | `/api/gamble` | `{choice: 0\|1}` → riskování výhry |
| POST | `/api/refill` | Doplnění 5 000 kreditů při prázdném zůstatku (jednou za 10 min) |
| GET | `/api/leaderboard` | Žebříčky a počet hráčů online |
| GET | `/api/events` | SSE: `online`, `join`, `bigwin`, `feature`, `leaderboard` |

Autentizace probíhá přes `Authorization: Bearer <token>`. Token se uloží do `localStorage`, na serveru je uložen pouze jeho SHA-256 hash.

## Ladění matematiky

Pásy válců (`STRIP_COUNTS`) a výplatní tabulka (`SYMBOLS`) jsou v `src/engine.js`. Po každé změně spusť `npm run simulate` a zkontroluj RTP.
