// Monte Carlo simulace RTP. Použití: node scripts/simulate.js [spinů] [profil] [linií]
import { simulate } from '../src/sim.js';
import { getStrips, RTP_PROFILES } from '../src/engine.js';

const spins = Number(process.argv[2] || 2_000_000);
const profiles = process.argv[3] ? [process.argv[3]] : Object.keys(RTP_PROFILES);
const lines = Number(process.argv[4] || 9);
const pct = (x) => (100 * x).toFixed(2) + ' %';

for (const profile of profiles) {
  const r = simulate({ profile, spins, lines });
  console.log(`\n=== Profil ${profile} · ${lines} linií · ${spins.toLocaleString('cs')} kol ===`);
  console.log(`Délky pásů:     ${getStrips(profile).map((s) => s.length).join(', ')}`);
  console.log(`RTP:            ${pct(r.rtp)} (±${pct(r.ci95)})  základ ${pct(r.baseRtp)} · free spiny ${pct(r.fsRtp)}`);
  console.log(`Hit rate:       ${pct(r.hitRate)}`);
  console.log(`Free spiny:     1 z ${r.fsFrequency?.toFixed(0)} · průměrně ${r.avgFsSpins.toFixed(1)} spinů`);
  console.log(`Max výhra:      ${r.maxWinX.toFixed(0)}× sázka · volatilita σ=${r.volatility.toFixed(1)}`);
  console.log('Symboly:        ' + Object.entries(r.bySymbol).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v)}`).join(', '));
}
