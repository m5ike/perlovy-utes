// Director – řízení výsledků enginu pro testování, QA a předvádění.
//
// Pravidla mají rozsah (scope):
//   engine  – platí pro všechny hry a všechny hráče
//   game    – platí pro jednu hru (GAME_ID) a všechny hráče
//   session – platí jen pro jedno sezení konkrétního hráče
// a plán „X výsledků v příštích Y spinech“. Výsledky se nevymýšlejí – hledají se skutečné
// pozice válců (stopy), které daný výsledek dají, takže řízený spin vypadá stejně jako náhodný.
//
// Transparentnost: řízení je zapnuté jen s ENGINE_CONTROL=1, každý řízený výsledek se
// zapíše do auditu a do záznamu kola a hráč u něj ve hře vidí označení.

import {
  SYMBOLS, LINES, searchOutcome, constructLine, constructScatters, gridFromStops, evaluate, SHELL_VALUES,
} from './engine.js';

export const SCOPES = { engine: 'Engine (vše)', game: 'Hra', session: 'Sezení hráče' };

// Typy pravidel. kind: spin | gamble | shell | steer.
export const RULE_TYPES = {
  win_range:   { kind: 'spin',   label: 'Výhra v rozmezí',           params: { minX: 'Min × sázka', maxX: 'Max × sázka' } },
  line_win:    { kind: 'spin',   label: 'Výherní linie (X × symbol)', params: { symbol: 'Symbol', count: 'Počet (2–5)', line: 'Linie (0 = libovolná)' } },
  big_win:     { kind: 'spin',   label: 'Velká výhra',               params: { minX: 'Min × sázka' } },
  any_win:     { kind: 'spin',   label: 'Jakákoliv výhra',           params: {} },
  small_win:   { kind: 'spin',   label: 'Malá výhra (pod sázku)',    params: {} },
  loss:        { kind: 'spin',   label: 'Prohra',                    params: {} },
  near_miss:   { kind: 'spin',   label: 'Těsně vedle (2 bonusy)',    params: {} },
  wild_win:    { kind: 'spin',   label: 'Výhra s wildem (×2)',       params: {} },
  scatter_pay: { kind: 'spin',   label: 'Scatter na linii',          params: { count: 'Počet (2–5)' } },
  free_spins:  { kind: 'spin',   label: 'Spustit free spiny',        params: { spins: 'Počet free spinů (5–25, 0 = náhodně)' } },
  exact_stops: { kind: 'spin',   label: 'Přesné pozice válců',       params: { stops: 'Stopy (5 čísel, čárkou)' } },
  gamble_win:  { kind: 'gamble', label: 'Riskování vyhraje',          params: {} },
  gamble_lose: { kind: 'gamble', label: 'Riskování prohraje',         params: {} },
  shell_value: { kind: 'shell',  label: 'Hodnota mušle',              params: { spins: 'Počet free spinů (5–25)' } },
  rtp_target:  { kind: 'steer',  label: 'Cílové RTP sezení',          params: { target: 'Cíl %', tolerance: 'Tolerance %' } },
};

// Přednastavená pravidla (alespoň 10) – pro engine, hru i sezení.
export const PRESETS = [
  { id: 'welcome',      label: 'Uvítací série: 3 výhry 2–10× v příštích 10 spinech', type: 'win_range', params: { minX: 2, maxX: 10 }, count: 3, window: 10 },
  { id: 'fs_soon',      label: 'Free spiny během 20 spinů',                         type: 'free_spins', params: { spins: 0 }, count: 1, window: 20 },
  { id: 'fs_25',        label: 'Free spiny hned, 25 otočení',                       type: 'free_spins', params: { spins: 25 }, count: 1, window: 1 },
  { id: 'big_50',       label: 'Velká výhra ≥ 50× v příštích 30 spinech',           type: 'big_win', params: { minX: 50 }, count: 1, window: 30 },
  { id: 'five_wild',    label: '5× Černá perla na linii 1 (příští spin)',           type: 'line_win', params: { symbol: 'WILD', count: 5, line: 1 }, count: 1, window: 1 },
  { id: 'five_wheel',   label: '5× Kormidlo na libovolné linii v 5 spinech',        type: 'line_win', params: { symbol: 'WHEEL', count: 5, line: 0 }, count: 1, window: 5 },
  { id: 'hot',          label: 'Horká série: 10 výher za sebou',                    type: 'any_win', params: {}, count: 10, window: 10 },
  { id: 'cold',         label: 'Studená série: 20 proher za sebou',                 type: 'loss', params: {}, count: 20, window: 20 },
  { id: 'ldw',          label: 'Malé výhry pod sázku: 10 z 15',                     type: 'small_win', params: {}, count: 10, window: 15 },
  { id: 'near_miss',    label: 'Těsně vedle: 5× v 10 spinech',                      type: 'near_miss', params: {}, count: 5, window: 10 },
  { id: 'wild_wins',    label: 'Výhry s wildem: 3 v 10 spinech',                    type: 'wild_win', params: {}, count: 3, window: 10 },
  { id: 'scatter5',     label: '5 bonusů na linii (500×) v 10 spinech',             type: 'scatter_pay', params: { count: 5 }, count: 1, window: 10 },
  { id: 'gamble_win3',  label: 'Riskování vyhraje 3× za sebou',                     type: 'gamble_win', params: {}, count: 3, window: 3 },
  { id: 'gamble_lose',  label: 'Riskování vždy prohraje (5×)',                      type: 'gamble_lose', params: {}, count: 5, window: 5 },
  { id: 'shell_25',     label: 'Příští mušle obsahuje 25 free spinů',               type: 'shell_value', params: { spins: 25 }, count: 1, window: 1 },
  { id: 'rtp_80',       label: 'Sezení drží RTP 80 % (100 spinů)',                  type: 'rtp_target', params: { target: 80, tolerance: 5 }, count: 100, window: 100 },
  { id: 'rtp_120',      label: 'Sezení drží RTP 120 % (100 spinů)',                 type: 'rtp_target', params: { target: 120, tolerance: 5 }, count: 100, window: 100 },
];

const num = (v, d) => (v === '' || v == null || Number.isNaN(Number(v)) ? d : Number(v));

// Validace a normalizace parametrů pravidla.
export function normalizeRule(input) {
  const t = RULE_TYPES[input.type];
  if (!t) throw new Error('Neznámý typ pravidla.');
  if (!SCOPES[input.scope]) throw new Error('Neznámý rozsah pravidla.');
  const p = { ...(input.params || {}) };
  switch (input.type) {
    case 'win_range': p.minX = num(p.minX, 1); p.maxX = num(p.maxX, p.minX * 2); if (p.maxX < p.minX) throw new Error('Max < min.'); break;
    case 'big_win': p.minX = num(p.minX, 50); break;
    case 'line_win':
      if (!SYMBOLS[p.symbol]) throw new Error('Neznámý symbol.');
      p.count = num(p.count, 3); p.line = num(p.line, 0);
      if (!SYMBOLS[p.symbol].pays[p.count]) throw new Error(`Symbol ${SYMBOLS[p.symbol].name} nevyplácí ${p.count}×.`);
      if (p.line < 0 || p.line > LINES.length) throw new Error('Neplatná linie.');
      break;
    case 'scatter_pay': p.count = num(p.count, 3); if (!SYMBOLS.SCATTER.pays[p.count]) throw new Error('Počet 2–5.'); break;
    case 'free_spins': p.spins = num(p.spins, 0); if (p.spins && !SHELL_VALUES.includes(p.spins)) throw new Error('Free spiny: 5, 10, 15, 20 nebo 25.'); break;
    case 'shell_value': p.spins = num(p.spins, 25); if (!SHELL_VALUES.includes(p.spins)) throw new Error('Free spiny: 5, 10, 15, 20 nebo 25.'); break;
    case 'exact_stops': {
      const s = Array.isArray(p.stops) ? p.stops : String(p.stops || '').split(/[,\s]+/).filter(Boolean).map(Number);
      if (s.length !== 5 || s.some((x) => !Number.isInteger(x) || x < 0)) throw new Error('Zadej 5 celých čísel.');
      p.stops = s; break;
    }
    case 'rtp_target': p.target = num(p.target, 96); p.tolerance = num(p.tolerance, 5); break;
  }
  const window = Math.max(1, Math.floor(num(input.window, 1)));
  const count = Math.max(1, Math.min(window, Math.floor(num(input.count, 1))));
  return { type: input.type, scope: input.scope, playerId: input.playerId || null, gameId: input.gameId || null, params: p, count, window, note: String(input.note || '').slice(0, 200) };
}

export function describeRule(r) {
  const t = RULE_TYPES[r.type];
  const p = r.params;
  let d = t.label;
  if (r.type === 'win_range') d += ` ${p.minX}–${p.maxX}×`;
  if (r.type === 'big_win') d += ` ≥ ${p.minX}×`;
  if (r.type === 'line_win') d = `${p.count}× ${SYMBOLS[p.symbol].name} na ${p.line ? `linii ${p.line}` : 'libovolné linii'}`;
  if (r.type === 'scatter_pay') d += ` ${p.count}×`;
  if (r.type === 'free_spins') d += p.spins ? ` (${p.spins})` : '';
  if (r.type === 'shell_value') d += ` ${p.spins}`;
  if (r.type === 'exact_stops') d += ` [${p.stops.join(', ')}]`;
  if (r.type === 'rtp_target') d += ` ${p.target} % ± ${p.tolerance}`;
  return t.kind === 'steer' ? `${d} · ${r.window} spinů` : `${d} · ${r.count}× v ${r.window} ${t.kind === 'spin' ? 'spinech' : 'pokusech'}`;
}

// ---------- Predikáty a konstruktory ----------
function lineWins(res) { return res.wins.filter((w) => w.type === 'line'); }

export function buildSpinTarget(rule, { strips, lineBet, lines }) {
  const bet = lineBet * lines;
  const p = rule.params;
  const randLine = (rng) => {
    // Náhodná výherní linie (pro rychlejší nalezení výher).
    const pool = ['NINE', 'TEN', 'JACK', 'QUEEN', 'KING', 'ACE', 'WHEEL'];
    const symbol = pool[rng(pool.length)];
    return constructLine(strips, rng, { symbol, count: 3 + rng(3), lines });
  };
  switch (rule.type) {
    case 'win_range': return {
      predicate: (r) => !r.trigger && r.total >= p.minX * bet && r.total <= p.maxX * bet,
      constructor: (rng) => {
        const pool = Object.keys(SYMBOLS).filter((s) => s !== 'SCATTER');
        const symbol = pool[rng(pool.length)];
        const counts = Object.keys(SYMBOLS[symbol].pays).map(Number);
        return constructLine(strips, rng, { symbol, count: counts[rng(counts.length)], lines });
      },
    };
    case 'big_win': return {
      predicate: (r) => !r.trigger && r.total >= p.minX * bet,
      constructor: (rng) => {
        const pool = ['WILD', 'WHEEL', 'ACE', 'KING', 'QUEEN'];
        return constructLine(strips, rng, { symbol: pool[rng(pool.length)], count: 4 + rng(2), lines });
      },
    };
    case 'line_win': {
      const line = p.line ? p.line - 1 : null;
      if (line != null && line >= lines) return { error: `Linie ${p.line} není aktivní (hraje se ${lines} linií).` };
      return {
        predicate: (r) => lineWins(r).some((w) => w.symbol === p.symbol && w.count === p.count && (line == null || w.line === line)) && !r.trigger,
        constructor: (rng) => constructLine(strips, rng, { symbol: p.symbol, count: p.count, line: line ?? rng(lines), lines, wild: false }),
      };
    }
    case 'any_win': return { predicate: (r) => r.total > 0 && !r.trigger, constructor: randLine };
    case 'small_win': return { predicate: (r) => r.total > 0 && r.total < bet && !r.trigger, constructor: randLine };
    case 'loss': return { predicate: (r) => r.total === 0 && !r.trigger };
    case 'near_miss': return {
      predicate: (r) => r.scatterReels === 2 && r.total === 0,
      constructor: (rng) => constructScatters(strips, rng, 2),
    };
    case 'wild_win': return {
      predicate: (r) => !r.trigger && lineWins(r).some((w) => w.wild || w.symbol === 'WILD'),
      constructor: randLine,
    };
    case 'scatter_pay': return {
      predicate: (r) => lineWins(r).some((w) => w.symbol === 'SCATTER' && w.count === p.count),
      constructor: (rng) => constructLine(strips, rng, { symbol: 'SCATTER', count: p.count, line: rng(lines), lines, wild: false }),
    };
    case 'free_spins': return {
      predicate: (r) => r.trigger,
      constructor: (rng) => constructScatters(strips, rng, 3 + (rng(4) === 0 ? 1 : 0)),
    };
    case 'exact_stops': return { exact: p.stops.map((s, i) => s % strips[i].length) };
    default: return { error: 'Pravidlo nelze použít na spin.' };
  }
}

// ---------- Plánovač ----------
// Rozhodne, zda má být tento spin/pokus řízený: rozloží `remaining` zásahů náhodně do `left` zbývajících spinů.
export function shouldFire(rule, rng = Math.random) {
  if (rule.remaining <= 0 || rule.left <= 0) return false;
  if (rule.remaining >= rule.left) return true;
  return rng() < rule.remaining / rule.left;
}

export class Director {
  constructor(store, audit) {
    this.store = store; // { rules: [] }
    this.audit = audit;
    this.store.rules ||= [];
    this.store.nextRuleId ||= 1;
  }

  get rules() { return this.store.rules; }

  create(input, by = 'admin') {
    const r = normalizeRule(input);
    const rule = { id: this.store.nextRuleId++, ...r, remaining: r.count, left: r.window, fired: 0, failed: 0,
      active: true, createdAt: Date.now(), createdBy: by, history: [] };
    rule.description = describeRule(rule);
    this.rules.push(rule);
    this.audit('rule.create', { ruleId: rule.id, scope: rule.scope, playerId: rule.playerId, description: rule.description }, by);
    return rule;
  }

  cancel(id, by = 'admin') {
    const r = this.rules.find((x) => x.id === id);
    if (!r) throw new Error('Pravidlo neexistuje.');
    r.active = false; r.endedAt = Date.now(); r.endReason = 'zrušeno';
    this.audit('rule.cancel', { ruleId: id }, by);
    return r;
  }

  clearAll(by = 'admin') {
    for (const r of this.rules) if (r.active) { r.active = false; r.endedAt = Date.now(); r.endReason = 'zrušeno (vše)'; }
    this.audit('rule.cancelAll', {}, by);
  }

  // Aktivní pravidla relevantní pro hráče a hru, od nejkonkrétnějšího (sezení → hra → engine).
  applicable(player, gameId, kind) {
    const order = { session: 0, game: 1, engine: 2 };
    return this.rules
      .filter((r) => r.active && RULE_TYPES[r.type].kind === kind)
      .filter((r) => r.scope === 'engine' || (r.scope === 'game' && (!r.gameId || r.gameId === gameId))
        || (r.scope === 'session' && r.playerId === player.id && (!r.sessionId || r.sessionId === player.session.id)))
      .sort((a, b) => order[a.scope] - order[b.scope] || a.id - b.id);
  }

  finish(rule, reason) {
    rule.active = false; rule.endedAt = Date.now(); rule.endReason = reason;
  }

  // Volá se před každým základním spinem. Vrací { rule, target } nebo null; zároveň posouvá okna pravidel.
  planSpin(player, gameId, ctx) {
    let chosen = null;
    // Řízení RTP sezení (steer) – převádí se na loss / any_win.
    for (const r of this.applicable(player, gameId, 'steer')) {
      r.left--;
      if (!chosen) {
        const s = player.session;
        const rtp = s.wagered ? (100 * s.won) / s.wagered : 100;
        if (rtp > r.params.target + r.params.tolerance && Math.random() < 0.85) chosen = { rule: r, as: 'loss' };
        else if (rtp < r.params.target - r.params.tolerance && Math.random() < 0.5) chosen = { rule: r, as: 'any_win' };
      }
      if (r.left <= 0) this.finish(r, 'okno vypršelo');
    }
    // Přednost mají pravidla, která musí padnout hned (zbývá stejně zásahů jako spinů).
    const spinRules = this.applicable(player, gameId, 'spin');
    const mandatory = spinRules.filter((r) => r.remaining >= r.left);
    if (!chosen && mandatory.length) chosen = { rule: mandatory[0], as: mandatory[0].type };
    for (const r of spinRules) {
      if (chosen?.rule === r) { r.left--; continue; }
      // Povinné pravidlo, na které nezbyl spin, se odkládá (okno se neposouvá).
      if (mandatory.includes(r)) continue;
      const fire = !chosen && shouldFire(r);
      r.left--;
      if (fire) chosen = { rule: r, as: r.type };
      else if (r.left <= 0) this.finish(r, r.remaining > 0 ? `nesplněno (${r.remaining} zbývalo)` : 'splněno');
    }
    if (!chosen) return null;
    const ruleLike = chosen.as === chosen.rule.type ? chosen.rule : { ...chosen.rule, type: chosen.as, params: {} };
    const target = buildSpinTarget(ruleLike, ctx);
    return { ...chosen, target };
  }

  // Provede řízený spin. Vrací { stops, grid, res, attempts } nebo null (nepodařilo se → náhodný spin).
  resolveSpin(plan, ctx) {
    const { target, rule } = plan;
    if (target.error) { rule.failed++; rule.lastError = target.error; this.finish(rule, `chyba: ${target.error}`); return null; }
    let out;
    if (target.exact) {
      const grid = gridFromStops(target.exact, ctx.strips);
      out = { stops: target.exact, grid, res: evaluate(grid, ctx.lineBet, ctx.lines, ctx.mult), attempts: 1 };
    } else {
      out = searchOutcome({ ...ctx, predicate: target.predicate, constructor: target.constructor });
    }
    if (!out) {
      rule.failed++; rule.lastError = 'Výsledek nenalezen.';
      if (rule.failed >= 3) this.finish(rule, 'chyba: výsledek nenalezen');
      return null;
    }
    return out;
  }

  commit(plan, info) {
    const r = plan.rule;
    if (RULE_TYPES[r.type].kind !== 'steer') {
      r.remaining--; r.fired++;
      if (r.remaining <= 0) this.finish(r, 'splněno');
    } else r.fired++;
    r.history.push({ at: Date.now(), ...info });
    if (r.history.length > 50) r.history.shift();
  }

  // Riskování: vrátí true/false (vynucený výsledek) nebo null.
  planGamble(player, gameId) {
    for (const r of this.applicable(player, gameId, 'gamble')) {
      const fire = shouldFire(r);
      r.left--;
      if (fire) {
        r.remaining--; r.fired++;
        r.history.push({ at: Date.now(), playerId: player.id });
        if (r.remaining <= 0 || r.left <= 0) this.finish(r, 'splněno');
        return { rule: r, win: r.type === 'gamble_win' };
      }
      if (r.left <= 0) this.finish(r, 'okno vypršelo');
    }
    return null;
  }

  // Výběr mušle: vrátí vynucenou hodnotu nebo null.
  planShell(player, gameId, triggerRule) {
    if (triggerRule?.type === 'free_spins' && triggerRule.params.spins) return { rule: triggerRule, value: triggerRule.params.spins };
    for (const r of this.applicable(player, gameId, 'shell')) {
      r.left--; r.remaining--; r.fired++;
      r.history.push({ at: Date.now(), playerId: player.id });
      if (r.remaining <= 0 || r.left <= 0) this.finish(r, 'splněno');
      return { rule: r, value: r.params.spins };
    }
    return null;
  }
}
