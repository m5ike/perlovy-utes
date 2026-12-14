// Perlový útes – herní engine.
// Herní plán: 5 válců × 3 řady, 9 výherních linií (aktivní 1/3/5/7/9), výhry zleva doprava.
// WILD nahrazuje symboly (kromě scatteru) a výhru s náhradou zdvojnásobuje.
// SCATTER platí na liniích zleva (2–5 ks) a 3+ na různých válcích spustí výběr z 5 mušlí (5–25 free spinů).
// Free spiny: výhry ×3 do FREE BANKu, připsáno na konci. Možné opakované spuštění.

import { randomInt, randomBytes } from 'node:crypto';

export const GAME_ID = 'perlovy-utes';
export const GAME_NAME = 'Perlový útes';
export const REELS = 5;
export const ROWS = 3;

// pays: počet stejných zleva → násobek sázky na linii.
export const SYMBOLS = {
  WILD:    { name: 'Černá perla',      short: 'WILD', pays: { 3: 200, 4: 750, 5: 1000 }, wild: true },
  SCATTER: { name: 'Perla v lastuře',  short: 'BONUS', pays: { 2: 2, 3: 5, 4: 20, 5: 500 }, scatter: true },
  WHEEL:   { name: 'Lodní kormidlo',   short: 'Kormidlo', pays: { 3: 25, 4: 125, 5: 750 } },
  ACE:     { name: 'Eso',              short: 'A',  pays: { 3: 20, 4: 100, 5: 400 } },
  KING:    { name: 'Král',             short: 'K',  pays: { 3: 15, 4: 75, 5: 250 } },
  QUEEN:   { name: 'Dáma',             short: 'Q',  pays: { 3: 10, 4: 50, 5: 125 } },
  JACK:    { name: 'Kluk',             short: 'J',  pays: { 3: 10, 4: 25, 5: 100 } },
  TEN:     { name: 'Desítka',          short: '10', pays: { 3: 5, 4: 25, 5: 100 } },
  NINE:    { name: 'Devítka',          short: '9',  pays: { 2: 2, 3: 5, 4: 25, 5: 100 } },
};
export const SYMBOL_IDS = Object.keys(SYMBOLS);

// 9 výherních linií (index řady pro každý válec, 0 = nahoře).
export const LINES = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
  [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1],
  [2, 2, 1, 0, 0],
  [0, 0, 1, 2, 2],
];
export const LINE_OPTIONS = [1, 3, 5, 7, 9];
export const LINE_BETS = [1, 2, 5, 10, 20, 50, 100, 200];
export const LIMITS = { maxTotalBet: 1000, maxWin: 1_000_000 };
export const FREE_SPINS_MULT = 3;
export const SHELL_VALUES = [5, 10, 15, 20, 25];
export const WILD_MULT = 2;
export const GAMBLE_MAX_STEPS = 5;

// Profily návratnosti (RTP) – počty symbolů na pásech, laděno simulací (scripts/simulate.js).
export const RTP_PROFILES = {
  '94': { label: '94 %', counts: [
      {WILD:  1,  SCATTER:  1,  WHEEL:  4,  ACE:  4,  KING:  6,  QUEEN:  6,  JACK:  3,  TEN:  8,  NINE:  9},
      {WILD:  1,  SCATTER:  1,  WHEEL:  4,  ACE:  5,  KING:  1,  QUEEN:  7,  JACK:  11,  TEN:  8,  NINE:  9},
      {WILD:  1,  SCATTER:  1,  WHEEL:  1,  ACE:  2,  KING:  6,  QUEEN:  7,  JACK:  9,  TEN:  9,  NINE:  11},
      {WILD:  1,  SCATTER:  3,  WHEEL:  5,  ACE:  8,  KING:  6,  QUEEN:  5,  JACK:  8,  TEN:  7,  NINE:  6},
      {WILD:  1,  SCATTER:  1,  WHEEL:  7,  ACE:  6,  KING:  8,  QUEEN:  8,  JACK:  6,  TEN:  7,  NINE:  1},
    ] },
  '96': { label: '96 %', counts: [
      {WILD:  1,  SCATTER:  1,  WHEEL:  4,  ACE:  4,  KING:  6,  QUEEN:  6,  JACK:  3,  TEN:  8,  NINE:  9},
      {WILD:  1,  SCATTER:  1,  WHEEL:  4,  ACE:  5,  KING:  1,  QUEEN:  7,  JACK:  10,  TEN:  8,  NINE:  10},
      {WILD:  1,  SCATTER:  1,  WHEEL:  1,  ACE:  2,  KING:  6,  QUEEN:  7,  JACK:  9,  TEN:  9,  NINE:  11},
      {WILD:  1,  SCATTER:  3,  WHEEL:  5,  ACE:  8,  KING:  6,  QUEEN:  5,  JACK:  8,  TEN:  7,  NINE:  4},
      {WILD:  1,  SCATTER:  1,  WHEEL:  7,  ACE:  6,  KING:  7,  QUEEN:  8,  JACK:  6,  TEN:  7,  NINE:  2},
    ] },
  '97': { label: '97 %', counts: [
      {WILD:  1,  SCATTER:  1,  WHEEL:  4,  ACE:  4,  KING:  6,  QUEEN:  6,  JACK:  2,  TEN:  8,  NINE:  9},
      {WILD:  1,  SCATTER:  1,  WHEEL:  4,  ACE:  5,  KING:  1,  QUEEN:  7,  JACK:  10,  TEN:  8,  NINE:  11},
      {WILD:  1,  SCATTER:  1,  WHEEL:  1,  ACE:  2,  KING:  6,  QUEEN:  7,  JACK:  9,  TEN:  9,  NINE:  11},
      {WILD:  1,  SCATTER:  3,  WHEEL:  5,  ACE:  8,  KING:  6,  QUEEN:  5,  JACK:  8,  TEN:  6,  NINE:  6},
      {WILD:  1,  SCATTER:  1,  WHEEL:  7,  ACE:  6,  KING:  6,  QUEEN:  8,  JACK:  6,  TEN:  7,  NINE:  1},
    ] },
};
export const DEFAULT_PROFILE = '96';

function seededShuffle(arr, seed) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildStrips(counts) {
  return counts.map((c, r) => {
    const strip = [];
    for (const [sym, n] of Object.entries(c)) for (let i = 0; i < n; i++) strip.push(sym);
    seededShuffle(strip, 0xBEEF + r * 7919);
    // Scattery a wildy rozmístit tak, aby mezi stejnými byly alespoň 3 pozice (max. 1 viditelný na válci).
    const len = strip.length;
    const tooClose = (i) => {
      const s = strip[i];
      if (s !== 'SCATTER' && s !== 'WILD') return false;
      for (let d = 1; d < ROWS; d++) if (strip[(i + d) % len] === s || strip[(i - d + len) % len] === s) return true;
      return false;
    };
    for (let guard = 0; guard < 500; guard++) {
      const i = strip.findIndex((_, k) => tooClose(k));
      if (i < 0) break;
      const k = (i + 5 + guard * 7) % len;
      [strip[i], strip[k]] = [strip[k], strip[i]];
    }
    return strip;
  });
}

const stripCache = new Map();
export function getStrips(profile = DEFAULT_PROFILE) {
  if (!stripCache.has(profile)) stripCache.set(profile, buildStrips(RTP_PROFILES[profile].counts));
  return stripCache.get(profile);
}

// ---------- RNG ----------
export const secureRng = (n) => randomInt(n);
// Rychlý PRNG (xorshift128) seedovaný z crypto – pro hledání řízených výsledků a simulace.
export function fastRng(seed) {
  const b = seed ?? randomBytes(16);
  let s0 = b.readUInt32LE(0) | 1, s1 = b.readUInt32LE(4) | 1, s2 = b.readUInt32LE(8) | 1, s3 = b.readUInt32LE(12) | 1;
  return (n) => {
    const t = s0 ^ (s0 << 11);
    s0 = s1; s1 = s2; s2 = s3;
    s3 = (s3 ^ (s3 >>> 19) ^ (t ^ (t >>> 8))) >>> 0;
    return Math.floor((s3 / 4294967296) * n);
  };
}

// ---------- Mřížka ----------
export function randomStops(rng, strips) { return strips.map((s) => rng(s.length)); }
export function gridFromStops(stops, strips) {
  return strips.map((strip, r) => [0, 1, 2].map((row) => strip[(stops[r] + row) % strip.length]));
}

// ---------- Vyhodnocení ----------
function evalLine(syms) {
  // 1) Scatter na linii zleva (wild ho nenahrazuje).
  if (syms[0] === 'SCATTER') {
    let n = 0; while (n < REELS && syms[n] === 'SCATTER') n++;
    const m = SYMBOLS.SCATTER.pays[n] || 0;
    return m ? { symbol: 'SCATTER', count: n, mult: m, wild: false } : null;
  }
  // 2) Čisté wildy.
  let w = 0; while (w < REELS && syms[w] === 'WILD') w++;
  let best = null;
  const wm = SYMBOLS.WILD.pays[w] || 0;
  if (wm) best = { symbol: 'WILD', count: w, mult: wm, wild: false };
  // 3) Symbol + wildy (náhrada → ×2).
  const baseSym = syms.find((s) => s !== 'WILD');
  if (baseSym && baseSym !== 'SCATTER') {
    let n = 0, usedWild = false;
    while (n < REELS && (syms[n] === baseSym || syms[n] === 'WILD')) { if (syms[n] === 'WILD') usedWild = true; n++; }
    const pm = SYMBOLS[baseSym].pays[n] || 0;
    const m = pm * (usedWild ? WILD_MULT : 1);
    if (m && (!best || m > best.mult)) best = { symbol: baseSym, count: n, mult: m, wild: usedWild };
  }
  return best;
}

/**
 * grid[reel][row], lineBet = sázka na linii, lines = počet aktivních linií, mult = násobič (free spiny).
 */
export function evaluate(grid, lineBet, lines, mult = 1) {
  const wins = [];
  let total = 0;
  for (let i = 0; i < lines; i++) {
    const line = LINES[i];
    const syms = line.map((row, reel) => grid[reel][row]);
    const res = evalLine(syms);
    if (res) {
      const amount = res.mult * lineBet * mult;
      total += amount;
      wins.push({ type: 'line', line: i, symbol: res.symbol, count: res.count, wild: res.wild, base: res.mult, amount,
        cells: line.slice(0, res.count).map((row, reel) => [reel, row]) });
    }
  }
  const scatterReels = grid.reduce((n, col) => n + (col.includes('SCATTER') ? 1 : 0), 0);
  const trigger = scatterReels >= 3;
  if (trigger) {
    const cells = [];
    grid.forEach((col, reel) => col.forEach((s, row) => { if (s === 'SCATTER') cells.push([reel, row]); }));
    wins.push({ type: 'trigger', symbol: 'SCATTER', count: scatterReels, amount: 0, cells });
  }
  return { total, wins, scatterReels, trigger };
}

export function totalBet(lineBet, lines) { return lineBet * lines; }

export function validateBet(lineBet, lines) {
  if (!LINE_BETS.includes(lineBet)) return 'Neplatná sázka na linii.';
  if (!LINE_OPTIONS.includes(lines)) return 'Neplatný počet linií.';
  if (lineBet * lines > LIMITS.maxTotalBet) return `Maximální sázka je ${LIMITS.maxTotalBet}.`;
  return null;
}

// Mušle: náhodná permutace hodnot 5–25.
export function shuffleShells(rng = secureRng) {
  const v = [...SHELL_VALUES];
  for (let i = v.length - 1; i > 0; i--) { const j = rng(i + 1); [v[i], v[j]] = [v[j], v[i]]; }
  return v;
}

export function gamble(choice, rng = secureRng) {
  const pearlAt = rng(2);
  return { pearlAt, won: choice === pearlAt };
}

// ---------- Hledání řízeného výsledku ----------
const posCache = new Map();
function positions(strips) {
  if (!posCache.has(strips)) {
    posCache.set(strips, strips.map((strip) => {
      const m = {}; strip.forEach((s, i) => (m[s] ||= []).push(i)); return m;
    }));
  }
  return posCache.get(strips);
}

// Stop tak, aby na řádku `row` válce `reel` byl symbol `sym`.
function stopFor(strips, reel, row, sym, rng) {
  const list = positions(strips)[reel][sym];
  if (!list) return null;
  const idx = list[rng(list.length)];
  const len = strips[reel].length;
  return (idx - row + len) % len;
}

// Konstrukce: symbol na linii zleva v počtu count (s náhodnou příměsí wildů, pokud wild=true).
export function constructLine(strips, rng, { symbol, count, line, lines, wild = true }) {
  const li = line ?? rng(lines);
  const L = LINES[li];
  const stops = randomStops(rng, strips);
  for (let r = 0; r < count; r++) {
    const s = wild && symbol !== 'WILD' && symbol !== 'SCATTER' && rng(6) === 0 ? 'WILD' : symbol;
    const st = stopFor(strips, r, L[r], s, rng) ?? stopFor(strips, r, L[r], symbol, rng);
    if (st != null) stops[r] = st;
  }
  return stops;
}

// Konstrukce: scattery na `count` různých válcích.
export function constructScatters(strips, rng, count) {
  const stops = randomStops(rng, strips);
  const reels = [0, 1, 2, 3, 4];
  for (let i = reels.length - 1; i > 0; i--) { const j = rng(i + 1); [reels[i], reels[j]] = [reels[j], reels[i]]; }
  for (const r of reels.slice(0, count)) { const st = stopFor(strips, r, rng(3), 'SCATTER', rng); if (st != null) stops[r] = st; }
  return stops;
}

/**
 * Najde výsledek splňující predikát. constructor(rng) volitelně navrhne stopy.
 * Vrací { stops, grid, res, attempts } nebo null.
 */
export function searchOutcome({ strips, lineBet, lines, mult = 1, predicate, constructor, maxAttempts = 400_000 }) {
  const rng = fastRng();
  for (let a = 1; a <= maxAttempts; a++) {
    const stops = constructor && a % 2 === 0 ? constructor(rng) : randomStops(rng, strips);
    const grid = gridFromStops(stops, strips);
    const res = evaluate(grid, lineBet, lines, mult);
    if (predicate(res, grid)) return { stops, grid, res, attempts: a };
  }
  return null;
}
