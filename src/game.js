// Herní logika nad enginem: kola, sezení, free spiny s výběrem mušle, FREE BANK, riskování, limity.
import { randomBytes } from 'node:crypto';
import {
  GAME_ID, LIMITS, FREE_SPINS_MULT, GAMBLE_MAX_STEPS, LINE_BETS,
  getStrips, randomStops, gridFromStops, evaluate, validateBet, shuffleShells, gamble, secureRng,
} from './engine.js';

export const SESSION_IDLE_MS = 30 * 60 * 1000;
const MAX_ROUNDS = 5000;

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

export function newSession(p) {
  return { id: randomBytes(6).toString('hex'), startedAt: Date.now(), lastAt: Date.now(), spins: 0, rounds: 0,
    wagered: 0, won: 0, biggestWin: 0, startCredits: p.credits, controlled: 0, fsTriggers: 0 };
}

export class Game {
  constructor(app) {
    this.app = app; // { db, director, audit, broadcast, settings, save }
  }

  get db() { return this.app.db; }
  get settings() { return this.app.db.settings; }

  touchSession(p) {
    if (!p.session || Date.now() - p.session.lastAt > SESSION_IDLE_MS) {
      if (p.session) (p.pastSessions ||= []).unshift({ ...p.session, endedAt: p.session.lastAt }), p.pastSessions.splice(20);
      p.session = newSession(p);
    }
    p.session.lastAt = Date.now();
  }

  maxBet(p) { return Math.min(LIMITS.maxTotalBet, this.settings.maxTotalBet, p.limits?.maxBet || Infinity); }
  maxWin() { return Math.min(LIMITS.maxWin, this.settings.maxWin); }

  newRound(p, lineBet, lines) {
    const r = {
      id: `${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`, gameId: GAME_ID,
      playerId: p.id, playerName: p.name, sessionId: p.session.id, startedAt: Date.now(), endedAt: null,
      profile: this.settings.profile, lineBet, lines, bet: lineBet * lines,
      balanceBefore: p.credits + p.pending, balanceAfter: null,
      spins: [], shells: [], gamble: [], win: 0, baseWin: 0, fsWin: 0, fsSpins: 0, capped: false, controlled: [], state: 'open',
    };
    this.db.rounds.push(r);
    if (this.db.rounds.length > MAX_ROUNDS) this.db.rounds.splice(0, this.db.rounds.length - MAX_ROUNDS);
    p.roundId = r.id;
    return r;
  }

  round(p) { return p.roundId ? this.db.rounds.find((r) => r.id === p.roundId) : null; }

  closeRound(p) {
    const r = this.round(p);
    if (r && r.state === 'open') {
      r.state = 'closed'; r.endedAt = Date.now(); r.balanceAfter = p.credits + p.pending;
      const net = r.win;
      if (net > p.session.biggestWin) p.session.biggestWin = net;
      if (net > p.stats.biggestWin) p.stats.biggestWin = net;
      if (net >= r.bet * 20) this.app.broadcast('bigwin', { name: p.name, amount: net, bet: r.bet, fs: r.fsSpins > 0 });
    }
    p.roundId = null;
  }

  collectPending(p) {
    if (p.pending > 0) { p.credits += p.pending; p.pending = 0; }
    p.gambleSteps = 0;
    this.closeRound(p);
  }

  checkLimits(p, bet) {
    if (p.blocked) throw new HttpError(403, 'Účet je zablokován provozovatelem.');
    const s = p.session;
    if (p.limits?.sessionMinutes && Date.now() - s.startedAt > p.limits.sessionMinutes * 60000)
      throw new HttpError(403, `Dosažen tvůj limit délky sezení (${p.limits.sessionMinutes} min). Dej si pauzu.`);
    if (p.limits?.lossLimit && s.wagered - s.won + bet > p.limits.lossLimit)
      throw new HttpError(403, `Sázka by překročila tvůj limit ztráty za sezení (${p.limits.lossLimit}).`);
  }

  record(r, entry) { r.spins.push(entry); }

  metric(wagered, won, controlled) {
    const t = Math.floor(Date.now() / 60000) * 60000;
    const m = this.db.metrics;
    let last = m[m.length - 1];
    if (!last || last.t !== t) { last = { t, spins: 0, wagered: 0, won: 0, controlled: 0 }; m.push(last); if (m.length > 1440) m.shift(); }
    last.spins++; last.wagered += wagered; last.won += won; if (controlled) last.controlled++;
  }

  rngSample(stops) {
    const s = this.db.rng[this.settings.profile] ||= getStrips(this.settings.profile).map((st) => new Array(st.length).fill(0));
    stops.forEach((x, i) => { s[i][x]++; });
  }

  // ---------- Spin ----------
  spin(p, { lineBet, lines }) {
    this.touchSession(p);
    if (p.fsPick) throw new HttpError(409, 'Nejdřív vyber mušli.');
    if (p.fs) return this.freeSpin(p);

    lineBet = Number(lineBet); lines = Number(lines);
    const err = validateBet(lineBet, lines);
    if (err) throw new HttpError(400, err);
    const bet = lineBet * lines;
    if (bet > this.maxBet(p)) throw new HttpError(400, `Maximální sázka je ${this.maxBet(p)}.`);
    this.collectPending(p);
    this.checkLimits(p, bet);
    if (p.credits < bet) throw new HttpError(402, 'Nedostatek kreditů.');

    p.credits -= bet;
    p.lineBet = lineBet; p.lines = lines;
    const r = this.newRound(p, lineBet, lines);
    const strips = getStrips(this.settings.profile);
    const ctx = { strips, lineBet, lines, mult: 1 };

    let out = null, controlled = null;
    if (this.app.controlEnabled()) {
      const plan = this.app.director.planSpin(p, GAME_ID, ctx);
      if (plan) {
        out = this.app.director.resolveSpin(plan, ctx);
        if (out) {
          this.app.director.commit(plan, { playerId: p.id, roundId: r.id });
          controlled = { ruleId: plan.rule.id, type: plan.as, scope: plan.rule.scope, description: plan.rule.description, attempts: out.attempts };
          r.controlled.push({ phase: 'spin', ...controlled });
          this.app.audit('spin.controlled', { roundId: r.id, playerId: p.id, ...controlled }, 'director');
        }
      }
    }
    if (!out) {
      const stops = randomStops(secureRng, strips);
      const grid = gridFromStops(stops, strips);
      out = { stops, grid, res: evaluate(grid, lineBet, lines) };
      this.rngSample(stops);
    }

    const cap = this.maxWin();
    let win = out.res.total;
    if (win > cap) { win = cap; r.capped = true; }
    r.win = win; r.baseWin = win;
    this.record(r, { kind: 'base', stops: out.stops, grid: out.grid, wins: out.res.wins, win, controlled });

    // statistiky
    for (const s of [p.session, p.stats]) { s.spins++; s.wagered += bet; s.won += win; }
    p.session.rounds++; p.stats.rounds = (p.stats.rounds || 0) + 1;
    if (controlled) p.session.controlled++;
    this.metric(bet, win, !!controlled);

    let fsEvent = null;
    if (out.res.trigger && !r.capped) {
      p.credits += win; // výhra spouštěcího spinu se připisuje hned
      p.fs = { left: 0, total: 0, lineBet, lines, bank: 0, roundId: r.id, mult: FREE_SPINS_MULT };
      this.openShellPick(p, r, controlled);
      p.session.fsTriggers++;
      fsEvent = 'pick';
      this.app.broadcast('feature', { name: p.name });
    } else {
      p.pending = win; p.gambleSteps = 0;
      if (!win) this.closeRound(p);
    }

    this.app.save();
    return this.spinResponse(p, r, { stops: out.stops, grid: out.grid, wins: out.res.wins, win, freeSpin: false, fsEvent, controlled });
  }

  openShellPick(p, r, triggerControlled) {
    const forced = this.app.controlEnabled()
      ? this.app.director.planShell(p, GAME_ID, triggerControlled ? this.app.director.rules.find((x) => x.id === triggerControlled.ruleId) : null)
      : null;
    p.fsPick = { options: shuffleShells(), forced: forced ? { value: forced.value, ruleId: forced.rule.id, description: forced.rule.description } : null, roundId: r.id };
  }

  pickShell(p, index) {
    if (!p.fsPick) throw new HttpError(409, 'Není co vybírat.');
    index = Number(index);
    if (!(index >= 0 && index < 5)) throw new HttpError(400, 'Vyber mušli 1–5.');
    const pick = p.fsPick;
    const options = [...pick.options];
    let controlled = null;
    if (pick.forced) {
      const j = options.indexOf(pick.forced.value);
      [options[index], options[j]] = [options[j], options[index]];
      controlled = { ruleId: pick.forced.ruleId, type: 'shell_value', description: pick.forced.description };
    }
    const value = options[index];
    const r = this.db.rounds.find((x) => x.id === pick.roundId);
    p.fs.left += value; p.fs.total += value;
    p.fsPick = null;
    if (r) {
      r.shells.push({ options, index, value, controlled });
      if (controlled) { r.controlled.push({ phase: 'shell', ...controlled }); this.app.audit('shell.controlled', { roundId: r.id, playerId: p.id, value }, 'director'); }
    }
    this.app.save();
    return { options, index, value, controlled, fs: p.fs, player: this.publicPlayer(p) };
  }

  freeSpin(p) {
    const fs = p.fs;
    const r = this.db.rounds.find((x) => x.id === fs.roundId);
    const strips = getStrips(this.settings.profile);
    const stops = randomStops(secureRng, strips);
    const grid = gridFromStops(stops, strips);
    const res = evaluate(grid, fs.lineBet, fs.lines, fs.mult);
    this.rngSample(stops);

    const cap = this.maxWin();
    let win = res.total;
    const already = (r?.baseWin || 0) + fs.bank;
    if (already + win >= cap) { win = Math.max(0, cap - already); if (r) r.capped = true; }
    fs.left--; fs.bank += win;
    for (const s of [p.session, p.stats]) { s.spins++; s.won += win; }
    this.metric(0, win, false);
    if (r) { r.fsWin = fs.bank; r.fsSpins++; r.win = r.baseWin + fs.bank; this.record(r, { kind: 'free', stops, grid, wins: res.wins, win }); }

    let fsEvent = null;
    if (r?.capped) { fs.left = 0; fsEvent = 'capped'; }
    else if (res.trigger) { this.openShellPick(p, r, null); fsEvent = 'retrigger'; }

    let summary = null;
    if (fs.left <= 0 && !p.fsPick) {
      summary = { bank: fs.bank, total: fs.total, capped: !!r?.capped };
      p.credits += fs.bank;
      p.fs = null;
      this.closeRound(p);
      fsEvent = fsEvent === 'capped' ? 'capped' : 'end';
    }
    this.app.save();
    return this.spinResponse(p, r, { stops, grid, wins: res.wins, win, freeSpin: true, fsEvent, summary });
  }

  spinResponse(p, r, extra) {
    return { roundId: r?.id, lineBet: r?.lineBet, lines: r?.lines, bet: r?.bet, ...extra, player: this.publicPlayer(p) };
  }

  // ---------- Riskování ----------
  gamble(p, choice) {
    if (p.fs || p.fsPick) throw new HttpError(409, 'Během free spinů nelze riskovat.');
    if (p.pending <= 0) throw new HttpError(409, 'Není co riskovat.');
    if (p.gambleSteps >= Math.min(GAMBLE_MAX_STEPS, this.settings.gambleMaxSteps)) throw new HttpError(409, 'Dosažen limit riskování.');
    if (!this.settings.gambleEnabled) throw new HttpError(409, 'Riskování je vypnuté.');
    if (p.pending * 2 > this.maxWin()) throw new HttpError(409, 'Výhra by překročila maximální výhru.');
    choice = Number(choice);
    if (choice !== 0 && choice !== 1) throw new HttpError(400, 'Vyber levou (0) nebo pravou (1) lasturu.');
    const r = this.round(p);
    const forced = this.app.controlEnabled() ? this.app.director.planGamble(p, GAME_ID) : null;
    let g = gamble(choice);
    let controlled = null;
    if (forced) {
      g = { won: forced.win, pearlAt: forced.win ? choice : 1 - choice };
      controlled = { ruleId: forced.rule.id, type: forced.rule.type, description: forced.rule.description };
      this.app.audit('gamble.controlled', { roundId: r?.id, playerId: p.id, won: g.won }, 'director');
    }
    const before = p.pending;
    if (g.won) { p.pending *= 2; p.gambleSteps++; }
    else { p.pending = 0; p.gambleSteps = 0; }
    const delta = p.pending - before;
    p.session.won += delta; p.stats.won += delta;
    if (r) { r.gamble.push({ stake: before, choice, ...g, controlled }); r.win += delta; if (controlled) r.controlled.push({ phase: 'gamble', ...controlled }); }
    if (!g.won) this.closeRound(p);
    this.app.save();
    return { ...g, amount: p.pending, controlled, player: this.publicPlayer(p) };
  }

  publicPlayer(p) {
    const fs = p.fs ? { left: p.fs.left, total: p.fs.total, bank: p.fs.bank, lineBet: p.fs.lineBet, lines: p.fs.lines, mult: p.fs.mult } : null;
    return {
      id: p.id, name: p.name, credits: p.credits, pending: p.pending, gambleSteps: p.gambleSteps,
      lineBet: p.lineBet || LINE_BETS[0], lines: p.lines || 9,
      fs, fsPick: !!p.fsPick, blocked: !!p.blocked, limits: p.limits || {},
      session: p.session, stats: p.stats, refillAt: (p.lastRefill || 0) + this.settings.refillCooldownMin * 60000,
    };
  }
}
