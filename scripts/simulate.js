// Monte Carlo simulace RTP. Použití: node scripts/simulate.js [počet_spinů]
import { spinGrid, evaluate, FREE_SPINS_MULT, STRIPS } from '../src/engine.js';

const N = Number(process.argv[2] || 2_000_000);
const BET = 100;
const fast = (n) => Math.floor(Math.random() * n);

let wagered = 0, won = 0, baseWon = 0, fsWon = 0, hits = 0, fsTriggers = 0, maxWin = 0;
const bySymbol = {};

for (let i = 0; i < N; i++) {
  wagered += BET;
  let { grid } = spinGrid(fast);
  let res = evaluate(grid, BET);
  let spinTotal = res.total;
  baseWon += res.total;
  if (res.total > 0) hits++;
  for (const w of res.wins) bySymbol[w.symbol] = (bySymbol[w.symbol] || 0) + w.amount;

  let left = res.freeSpins;
  if (left) fsTriggers++;
  while (left > 0) {
    left--;
    ({ grid } = spinGrid(fast));
    const fr = evaluate(grid, BET, FREE_SPINS_MULT);
    spinTotal += fr.total;
    fsWon += fr.total;
    left += fr.freeSpins;
  }
  won += spinTotal;
  if (spinTotal > maxWin) maxWin = spinTotal;
}

const pct = (x) => (100 * x / wagered).toFixed(2) + ' %';
console.log(`Spinů:            ${N.toLocaleString('cs')}`);
console.log(`Délky pásů:       ${STRIPS.map((s) => s.length).join(', ')}`);
console.log(`RTP celkem:       ${pct(won)}`);
console.log(`  základní hra:   ${pct(baseWon)}`);
console.log(`  free spiny:     ${pct(fsWon)}`);
console.log(`Hit rate:         ${(100 * hits / N).toFixed(2)} %`);
console.log(`Free spiny 1 z:   ${(N / Math.max(fsTriggers, 1)).toFixed(0)}`);
console.log(`Max výhra:        ${maxWin / BET}× sázka`);
console.log('Podíl symbolů na RTP (základní hra):');
for (const [s, v] of Object.entries(bySymbol).sort((a, b) => b[1] - a[1])) console.log(`  ${s.padEnd(9)} ${pct(v)}`);
