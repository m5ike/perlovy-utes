// Monte Carlo simulace herního kola (základní spin + free spiny). Sdíleno skriptem i administrací.
import {
  getStrips, randomStops, gridFromStops, evaluate, fastRng, shuffleShells,
  FREE_SPINS_MULT, LIMITS, DEFAULT_PROFILE,
} from './engine.js';

export const HIST_BUCKETS = [0, 0.5, 1, 2, 5, 10, 20, 50, 100, 500, 1000];

export function simulate({ profile = DEFAULT_PROFILE, lines = 9, lineBet = 1, spins = 1_000_000 } = {}) {
  const strips = getStrips(profile);
  const rng = fastRng();
  const bet = lineBet * lines;
  let wagered = 0, won = 0, baseWon = 0, fsWon = 0, hits = 0, triggers = 0, fsSpins = 0, maxWin = 0, capped = 0;
  let sumSq = 0;
  const hist = new Array(HIST_BUCKETS.length).fill(0);
  const bySymbol = {};

  for (let i = 0; i < spins; i++) {
    wagered += bet;
    const res = evaluate(gridFromStops(randomStops(rng, strips), strips), lineBet, lines);
    let round = res.total;
    baseWon += res.total;
    for (const w of res.wins) if (w.amount) bySymbol[w.symbol] = (bySymbol[w.symbol] || 0) + w.amount;

    if (res.trigger) {
      triggers++;
      let left = shuffleShells(rng)[0];
      let bank = 0;
      while (left > 0) {
        left--; fsSpins++;
        const fr = evaluate(gridFromStops(randomStops(rng, strips), strips), lineBet, lines, FREE_SPINS_MULT);
        bank += fr.total;
        if (fr.trigger) left += shuffleShells(rng)[0];
        if (round + bank >= LIMITS.maxWin) break;
      }
      fsWon += bank;
      round += bank;
    }
    if (round > LIMITS.maxWin) { round = LIMITS.maxWin; capped++; }
    if (round > 0) hits++;
    won += round;
    const x = round / bet;
    sumSq += x * x;
    if (x > maxWin) maxWin = x;
    let b = 0; while (b + 1 < HIST_BUCKETS.length && x >= HIST_BUCKETS[b + 1]) b++;
    if (x === 0) b = 0; else if (b === 0) b = 1;
    hist[b]++;
  }

  const rtp = won / wagered;
  const mean = rtp;
  const sd = Math.sqrt(sumSq / spins - mean * mean);
  return {
    profile, lines, lineBet, bet, spins,
    rtp, baseRtp: baseWon / wagered, fsRtp: fsWon / wagered,
    hitRate: hits / spins, fsFrequency: triggers ? spins / triggers : null,
    avgFsSpins: triggers ? fsSpins / triggers : 0,
    maxWinX: maxWin, capped, volatility: sd,
    ci95: 1.96 * sd / Math.sqrt(spins),
    histogram: HIST_BUCKETS.map((from, i) => ({ from, to: HIST_BUCKETS[i + 1] ?? null, count: hist[i] })),
    bySymbol: Object.fromEntries(Object.entries(bySymbol).map(([k, v]) => [k, v / wagered])),
  };
}
