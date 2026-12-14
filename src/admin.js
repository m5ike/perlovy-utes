// Administrace enginu: přehled, detail enginu, hry (kola), sezení hráčů, řízení výsledků, audit, simulátor.
import {
  GAME_ID, GAME_NAME, SYMBOLS, LINES, LINE_OPTIONS, LINE_BETS, LIMITS, REELS, ROWS, FREE_SPINS_MULT, WILD_MULT,
  GAMBLE_MAX_STEPS, SHELL_VALUES, RTP_PROFILES, getStrips,
} from './engine.js';
import { simulate } from './sim.js';
import { RULE_TYPES, PRESETS, SCOPES } from './director.js';
import { HttpError, newSession } from './game.js';

const simCache = new Map();

export function adminRoutes(app, readJson) {
  const { db, director, game } = app;
  const bad = (fn) => { try { return fn(); } catch (e) { if (e.status) throw e; throw new HttpError(400, e.message); } };
  const player = (id) => { const p = db.players[id]; if (!p) throw new HttpError(404, 'Hráč nenalezen.'); return p; };

  const sessionView = (p) => {
    const s = p.session;
    return {
      id: p.id, name: p.name, credits: p.credits, pending: p.pending, blocked: !!p.blocked, limits: p.limits,
      inFreeSpins: !!p.fs, fs: p.fs, fsPick: !!p.fsPick, lineBet: p.lineBet, lines: p.lines,
      session: { ...s, durationMin: (s.lastAt - s.startedAt) / 60000, net: s.won - s.wagered, rtp: s.wagered ? s.won / s.wagered : null },
      stats: { ...p.stats, rtp: p.stats.wagered ? p.stats.won / p.stats.wagered : null },
      lastSeen: s.lastAt, online: Date.now() - s.lastAt < 120_000, createdAt: p.createdAt,
      activeRules: director.rules.filter((r) => r.active && r.scope === 'session' && r.playerId === p.id).length,
    };
  };

  const roundSummary = (r) => ({
    id: r.id, at: r.startedAt, playerId: r.playerId, playerName: r.playerName, sessionId: r.sessionId, profile: r.profile,
    bet: r.bet, lineBet: r.lineBet, lines: r.lines, win: r.win, x: r.bet ? r.win / r.bet : 0, fsSpins: r.fsSpins,
    gamble: r.gamble.length, controlled: r.controlled.length, capped: r.capped, state: r.state,
  });

  const engineInfo = () => {
    const profiles = Object.fromEntries(Object.entries(RTP_PROFILES).map(([k, v]) => {
      const strips = getStrips(k);
      return [k, { label: v.label, counts: v.counts, lengths: strips.map((s) => s.length), strips, cycle: strips.reduce((a, s) => a * s.length, 1), sim: simCache.get(`${k}:9:1`) || null }];
    }));
    return {
      gameId: GAME_ID, name: GAME_NAME, version: '2.0.0', reels: REELS, rows: ROWS, lines: LINES, lineOptions: LINE_OPTIONS,
      lineBets: LINE_BETS, limits: LIMITS, freeSpinsMult: FREE_SPINS_MULT, wildMult: WILD_MULT, gambleMaxSteps: GAMBLE_MAX_STEPS,
      shellValues: SHELL_VALUES, symbols: SYMBOLS, profiles, settings: db.settings, controlAllowed: app.CONTROL_ALLOWED,
      rng: { algorithm: 'crypto.randomInt (CSPRNG, Node.js)', search: 'xorshift128 seedovaný z crypto (jen pro hledání řízených výsledků a simulace)' },
    };
  };

  const rngReport = () => {
    const out = {};
    for (const [profile, reels] of Object.entries(db.rng)) {
      out[profile] = reels.map((counts) => {
        const n = counts.reduce((a, b) => a + b, 0);
        const e = n / counts.length;
        const chi2 = e ? counts.reduce((a, c) => a + (c - e) ** 2 / e, 0) : 0;
        const df = counts.length - 1;
        // Wilson–Hilferty aproximace p-hodnoty
        const z = df ? (Math.cbrt(chi2 / df) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df)) : 0;
        const p = 0.5 * erfc(z / Math.SQRT2);
        return { samples: n, chi2, df, p, counts };
      });
    }
    return out;
  };

  return {
    'GET /admin/api/meta': () => ({
      ruleTypes: RULE_TYPES, presets: PRESETS, scopes: SCOPES,
      symbols: Object.fromEntries(Object.entries(SYMBOLS).map(([k, v]) => [k, { name: v.name, short: v.short, pays: v.pays }])),
      lines: LINES.length, gameId: GAME_ID, controlAllowed: app.CONTROL_ALLOWED,
    }),

    'GET /admin/api/overview': () => {
      const players = Object.values(db.players);
      const totals = players.reduce((a, p) => ({ wagered: a.wagered + p.stats.wagered, won: a.won + p.stats.won, spins: a.spins + p.stats.spins }), { wagered: 0, won: 0, spins: 0 });
      const lastHour = db.metrics.filter((m) => m.t > Date.now() - 3600_000);
      const h = lastHour.reduce((a, m) => ({ wagered: a.wagered + m.wagered, won: a.won + m.won, spins: a.spins + m.spins, controlled: a.controlled + m.controlled }), { wagered: 0, won: 0, spins: 0, controlled: 0 });
      const rounds = db.rounds;
      return {
        online: app.online(), players: players.length, activeSessions: players.filter((p) => Date.now() - p.session.lastAt < 120_000).length,
        totals: { ...totals, rtp: totals.wagered ? totals.won / totals.wagered : null, ggr: totals.wagered - totals.won },
        lastHour: { ...h, rtp: h.wagered ? h.won / h.wagered : null },
        rounds: rounds.length, controlledRounds: rounds.filter((r) => r.controlled.length).length,
        hitRate: rounds.length ? rounds.filter((r) => r.win > 0).length / rounds.length : null,
        fsRounds: rounds.filter((r) => r.fsSpins > 0).length,
        activeRules: director.rules.filter((r) => r.active).length,
        biggest: [...rounds].sort((a, b) => b.win - a.win).slice(0, 5).map(roundSummary),
        metrics: db.metrics.slice(-120), settings: db.settings, controlEnabled: app.controlEnabled(), controlAllowed: app.CONTROL_ALLOWED,
        exposure: players.reduce((a, p) => a + p.pending + (p.fs?.bank || 0), 0),
      };
    },

    // ---------- Engine ----------
    'GET /admin/api/engine': () => engineInfo(),
    'GET /admin/api/rng': () => rngReport(),
    'POST /admin/api/rng/reset': () => { db.rng = {}; app.audit('rng.reset', {}, 'admin'); app.save(); return { ok: true }; },
    'POST /admin/api/settings': async (req) => {
      const b = await readJson(req);
      const s = db.settings;
      const changes = {};
      const set = (k, v) => { if (v !== undefined && s[k] !== v) { changes[k] = { from: s[k], to: v }; s[k] = v; } };
      if (b.profile !== undefined) { if (!RTP_PROFILES[b.profile]) throw new HttpError(400, 'Neznámý profil RTP.'); set('profile', b.profile); }
      if (b.controlEnabled !== undefined) { if (b.controlEnabled && !app.CONTROL_ALLOWED) throw new HttpError(403, 'Řízení je zakázáno (ENGINE_CONTROL=0).'); set('controlEnabled', !!b.controlEnabled); }
      if (b.maxTotalBet !== undefined) set('maxTotalBet', Math.max(1, Math.min(LIMITS.maxTotalBet, Number(b.maxTotalBet) || 1)));
      if (b.maxWin !== undefined) set('maxWin', Math.max(1000, Math.min(LIMITS.maxWin, Number(b.maxWin) || LIMITS.maxWin)));
      if (b.gambleEnabled !== undefined) set('gambleEnabled', !!b.gambleEnabled);
      if (b.gambleMaxSteps !== undefined) set('gambleMaxSteps', Math.max(0, Math.min(GAMBLE_MAX_STEPS, Number(b.gambleMaxSteps) | 0)));
      if (b.realityCheckMin !== undefined) set('realityCheckMin', Math.max(0, Number(b.realityCheckMin) | 0));
      if (b.refillCooldownMin !== undefined) set('refillCooldownMin', Math.max(0, Number(b.refillCooldownMin) | 0));
      if (b.maintenance !== undefined) set('maintenance', !!b.maintenance);
      if (b.announcement !== undefined) set('announcement', String(b.announcement).slice(0, 200));
      if (Object.keys(changes).length) {
        app.audit('settings.update', changes, 'admin');
        app.broadcast('config', app.publicConfig());
        app.save();
      }
      return { settings: s, controlEnabled: app.controlEnabled() };
    },
    'POST /admin/api/simulate': async (req) => {
      const b = await readJson(req);
      const profile = RTP_PROFILES[b.profile] ? b.profile : db.settings.profile;
      const lines = LINE_OPTIONS.includes(Number(b.lines)) ? Number(b.lines) : 9;
      const lineBet = LINE_BETS.includes(Number(b.lineBet)) ? Number(b.lineBet) : 1;
      const spins = Math.max(1000, Math.min(3_000_000, Number(b.spins) || 200_000));
      const t0 = Date.now();
      const r = simulate({ profile, lines, lineBet, spins });
      r.ms = Date.now() - t0;
      simCache.set(`${profile}:${lines}:${lineBet}`, r);
      app.audit('engine.simulate', { profile, lines, lineBet, spins, rtp: r.rtp }, 'admin');
      return r;
    },

    // ---------- Hry / kola ----------
    'GET /admin/api/rounds': (req, url) => {
      const q = url.searchParams;
      let list = db.rounds;
      if (q.get('player')) list = list.filter((r) => r.playerId === q.get('player'));
      if (q.get('session')) list = list.filter((r) => r.sessionId === q.get('session'));
      if (q.get('controlled') === '1') list = list.filter((r) => r.controlled.length);
      if (q.get('fs') === '1') list = list.filter((r) => r.fsSpins > 0);
      if (q.get('minX')) list = list.filter((r) => r.bet && r.win / r.bet >= Number(q.get('minX')));
      const limit = Math.min(500, Number(q.get('limit')) || 100);
      return { total: list.length, rounds: list.slice(-limit).reverse().map(roundSummary) };
    },
    'GET /admin/api/round': (req, url) => {
      const r = db.rounds.find((x) => x.id === url.searchParams.get('id'));
      if (!r) throw new HttpError(404, 'Kolo nenalezeno.');
      return { round: r };
    },

    // ---------- Hráči a sezení ----------
    'GET /admin/api/players': () => ({ players: Object.values(db.players).map(sessionView).sort((a, b) => b.lastSeen - a.lastSeen) }),
    'GET /admin/api/player': (req, url) => {
      const p = player(url.searchParams.get('id'));
      return {
        player: sessionView(p), pastSessions: p.pastSessions || [],
        rounds: db.rounds.filter((r) => r.playerId === p.id).slice(-50).reverse().map(roundSummary),
        rules: director.rules.filter((r) => r.scope === 'session' && r.playerId === p.id).slice(-30).reverse(),
        audit: db.audit.filter((a) => a.data?.playerId === p.id).slice(-50).reverse(),
      };
    },
    'POST /admin/api/player/action': async (req) => {
      const b = await readJson(req);
      const p = player(b.id);
      const amount = Math.floor(Number(b.amount) || 0);
      switch (b.action) {
        case 'credit': if (!amount) throw new HttpError(400, 'Zadej částku.'); p.credits = Math.max(0, p.credits + amount); break;
        case 'setBalance': p.credits = Math.max(0, amount); break;
        case 'block': p.blocked = true; break;
        case 'unblock': p.blocked = false; break;
        case 'resetSession':
          if (p.fs || p.fsPick) throw new HttpError(409, 'Hráč je ve free spinech.');
          (p.pastSessions ||= []).unshift({ ...p.session, endedAt: Date.now() }); p.pastSessions.splice(20);
          p.session = newSession(p); break;
        case 'endFreeSpins':
          if (!p.fs) throw new HttpError(409, 'Hráč není ve free spinech.');
          p.credits += p.fs.bank; p.fs = null; p.fsPick = null; game.closeRound(p); break;
        case 'collect': game.collectPending(p); break;
        case 'setLimits': p.limits = { lossLimit: Number(b.lossLimit) || 0, sessionMinutes: Number(b.sessionMinutes) || 0, maxBet: Number(b.maxBet) || 0 }; break;
        default: throw new HttpError(400, 'Neznámá akce.');
      }
      app.audit(`player.${b.action}`, { playerId: p.id, name: p.name, amount: amount || undefined, reason: b.reason || undefined }, 'admin');
      app.save();
      return { player: sessionView(p) };
    },

    // ---------- Řízení výsledků ----------
    'GET /admin/api/rules': () => ({
      rules: [...director.rules].reverse().slice(0, 200).map((r) => ({ ...r, playerName: r.playerId ? db.players[r.playerId]?.name : null })),
      controlEnabled: app.controlEnabled(),
    }),
    'POST /admin/api/rules': async (req) => {
      const b = await readJson(req);
      if (b.scope === 'session') { const p = player(b.playerId); b.sessionId = p.session.id; } else b.playerId = null;
      const rule = bad(() => director.create(b, 'admin'));
      if (b.sessionId) rule.sessionId = b.sessionId;
      if (b.scope === 'game') rule.gameId = GAME_ID;
      app.save();
      return { rule };
    },
    'POST /admin/api/rules/preset': async (req) => {
      const b = await readJson(req);
      const pre = PRESETS.find((x) => x.id === b.preset);
      if (!pre) throw new HttpError(404, 'Předvolba neexistuje.');
      const input = { type: pre.type, params: pre.params, count: pre.count, window: pre.window, scope: b.scope || 'engine', playerId: b.scope === 'session' ? b.playerId : null, note: pre.label };
      let sessionId = null;
      if (input.scope === 'session') sessionId = player(b.playerId).session.id;
      const rule = bad(() => director.create(input, 'admin'));
      if (sessionId) rule.sessionId = sessionId;
      if (input.scope === 'game') rule.gameId = GAME_ID;
      app.save();
      return { rule };
    },
    'POST /admin/api/rules/cancel': async (req) => { const b = await readJson(req); const r = bad(() => director.cancel(Number(b.id), 'admin')); app.save(); return { rule: r }; },
    'POST /admin/api/rules/cancelAll': () => { director.clearAll('admin'); app.save(); return { ok: true }; },

    // ---------- Audit a komunikace ----------
    'GET /admin/api/audit': (req, url) => {
      const q = url.searchParams;
      let list = db.audit;
      if (q.get('action')) list = list.filter((a) => a.action.startsWith(q.get('action')));
      return { audit: list.slice(-300).reverse() };
    },
    'POST /admin/api/broadcast': async (req) => {
      const { message } = await readJson(req);
      const m = String(message || '').trim().slice(0, 200);
      if (!m) throw new HttpError(400, 'Prázdná zpráva.');
      app.broadcast('system', { message: m });
      app.audit('broadcast', { message: m }, 'admin');
      return { ok: true };
    },
  };
}

function erfc(x) {
  // Numerical Recipes erfc
  const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
