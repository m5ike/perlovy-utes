// Perlový útes – herní engine (běží pouze na serveru, klient jen zobrazuje výsledek).
// 5 válců × 3 řady, 10 výherních linií, wild, scatter, free spiny, gamble.

import { randomInt } from 'node:crypto';

export const REELS = 5;
export const ROWS = 3;

// Symboly. pays = násobek sázky na linii za 3 / 4 / 5 stejných zleva.
export const SYMBOLS = {
  WILD:     { id: 'WILD',     name: 'Zlatá perla',   pays: [60, 250, 1500], wild: true },
  SCATTER:  { id: 'SCATTER',  name: 'Perlorodka',    pays: [3, 15, 100],    scatter: true }, // násobek celkové sázky
  PEARL:    { id: 'PEARL',    name: 'Černá perla',   pays: [30, 150, 750] },
  CROWN:    { id: 'CROWN',    name: 'Korunka',       pays: [25, 100, 400] },
  CHEST:    { id: 'CHEST',    name: 'Truhla',        pays: [20, 75, 250] },
  STAR:     { id: 'STAR',     name: 'Hvězdice',      pays: [15, 50, 200] },
  ANCHOR:   { id: 'ANCHOR',   name: 'Kotva',         pays: [12, 40, 125] },
  RUBY:     { id: 'RUBY',     name: 'Rubín',         pays: [6, 25, 75] },
  EMERALD:  { id: 'EMERALD',  name: 'Smaragd',       pays: [6, 25, 75] },
  SAPPHIRE: { id: 'SAPPHIRE', name: 'Safír',         pays: [6, 20, 60] },
  AMETHYST: { id: 'AMETHYST', name: 'Ametyst',       pays: [6, 20, 60] },
};

// 10 výherních linií – index řady (0 = nahoře) pro každý válec.
export const LINES = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
  [0, 0, 1, 2, 2],
  [2, 2, 1, 0, 0],
  [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1],
  [1, 0, 1, 2, 1],
];

export const BETS = [10, 20, 50, 100, 200, 500]; // celková sázka v kreditech
export const FREE_SPINS_AWARD = 10;
export const FREE_SPINS_MULT = 3;
export const GAMBLE_MAX_STEPS = 5;

// Počty symbolů na jednotlivých válcích (laděno simulací, viz scripts/simulate.js).
const STRIP_COUNTS = [
  { WILD: 1, SCATTER: 1, PEARL: 2, CROWN: 2, CHEST: 3, STAR: 3, ANCHOR: 4, RUBY: 5, EMERALD: 5, SAPPHIRE: 6, AMETHYST: 6 },
  { WILD: 3, SCATTER: 2, PEARL: 2, CROWN: 2, CHEST: 3, STAR: 3, ANCHOR: 4, RUBY: 5, EMERALD: 5, SAPPHIRE: 6, AMETHYST: 6 },
  { WILD: 3, SCATTER: 2, PEARL: 2, CROWN: 2, CHEST: 3, STAR: 3, ANCHOR: 4, RUBY: 5, EMERALD: 5, SAPPHIRE: 6, AMETHYST: 6 },
  { WILD: 3, SCATTER: 2, PEARL: 2, CROWN: 2, CHEST: 3, STAR: 3, ANCHOR: 4, RUBY: 5, EMERALD: 5, SAPPHIRE: 6, AMETHYST: 6 },
  { WILD: 1, SCATTER: 1, PEARL: 2, CROWN: 2, CHEST: 3, STAR: 3, ANCHOR: 4, RUBY: 5, EMERALD: 5, SAPPHIRE: 6, AMETHYST: 6 },
];

// Deterministické zamíchání pásů (stejné pásy při každém startu serveru).
function seededShuffle(arr, seed) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildStrips(counts = STRIP_COUNTS) {
  return counts.map((c, r) => {
    const strip = [];
    for (const [sym, n] of Object.entries(c)) for (let i = 0; i < n; i++) strip.push(sym);
    seededShuffle(strip, 0xC0FFEE + r * 7919);
    // Zabránit dvěma scatterům nebo wildům těsně pod sebou (vypadá to nepřirozeně).
    for (let i = 0; i < strip.length; i++) {
      const a = strip[i], b = strip[(i + 1) % strip.length];
      if (a === b && (a === 'SCATTER' || a === 'WILD')) {
        const k = (i + 5) % strip.length;
        [strip[(i + 1) % strip.length], strip[k]] = [strip[k], strip[(i + 1) % strip.length]];
      }
    }
    return strip;
  });
}

export const STRIPS = buildStrips();

export const secureRng = (n) => randomInt(n);

// Vytočí mřížku grid[reel][row].
export function spinGrid(rng = secureRng, strips = STRIPS) {
  const stops = strips.map((strip) => rng(strip.length));
  const grid = strips.map((strip, r) => {
    const col = [];
    for (let row = 0; row < ROWS; row++) col.push(strip[(stops[r] + row) % strip.length]);
    return col;
  });
  return { grid, stops };
}

// Vyhodnotí jednu linii: nejlepší z (čistě wild) a (symbol + wildy).
function evalLine(symbols) {
  let wildRun = 0;
  while (wildRun < REELS && symbols[wildRun] === 'WILD') wildRun++;

  let best = { symbol: null, count: 0, mult: 0 };
  if (wildRun >= 3) best = { symbol: 'WILD', count: wildRun, mult: SYMBOLS.WILD.pays[wildRun - 3] };

  const base = symbols.find((s) => s !== 'WILD');
  if (base && base !== 'SCATTER') {
    let count = 0;
    while (count < REELS && (symbols[count] === base || symbols[count] === 'WILD')) count++;
    if (count >= 3) {
      const mult = SYMBOLS[base].pays[count - 3];
      if (mult > best.mult) best = { symbol: base, count, mult };
    }
  }
  return best;
}

// Vyhodnotí celou mřížku. totalBet = celková sázka, multiplier = násobič (free spiny).
export function evaluate(grid, totalBet, multiplier = 1) {
  const lineBet = totalBet / LINES.length;
  const wins = [];
  let total = 0;

  LINES.forEach((line, i) => {
    const syms = line.map((row, reel) => grid[reel][row]);
    const res = evalLine(syms);
    if (res.mult > 0) {
      const amount = res.mult * lineBet * multiplier;
      total += amount;
      wins.push({
        type: 'line', line: i, symbol: res.symbol, count: res.count, amount,
        cells: line.slice(0, res.count).map((row, reel) => [reel, row]),
      });
    }
  });

  const scatterCells = [];
  grid.forEach((col, reel) => col.forEach((s, row) => { if (s === 'SCATTER') scatterCells.push([reel, row]); }));
  const sc = Math.min(scatterCells.length, 5);
  let freeSpins = 0;
  if (sc >= 3) {
    const amount = SYMBOLS.SCATTER.pays[sc - 3] * totalBet * multiplier;
    total += amount;
    freeSpins = FREE_SPINS_AWARD;
    wins.push({ type: 'scatter', symbol: 'SCATTER', count: sc, amount, cells: scatterCells });
  }

  return { total: Math.round(total), wins, freeSpins };
}

// Gamble: hráč tipuje, ve které ze dvou lastur je perla (50 %).
export function gamble(choice, rng = secureRng) {
  const pearlAt = rng(2); // 0 = levá, 1 = pravá
  return { pearlAt, won: choice === pearlAt };
}
