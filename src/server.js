// Perlový útes – herní server (bez externích závislostí).
// Výsledky spinů se počítají pouze zde; klient dostává hotový výsledek.

import http from 'node:http';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SYMBOLS, LINES, BETS, REELS, ROWS, FREE_SPINS_MULT, GAMBLE_MAX_STEPS,
  spinGrid, evaluate, gamble,
} from './engine.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PORT = Number(process.env.PORT || 3000);

const START_CREDITS = 10_000;
const REFILL_CREDITS = 5_000;
const REFILL_COOLDOWN_MS = 10 * 60 * 1000;
const BIG_WIN_FACTOR = 20; // výhra ≥ 20× sázka jde do živého feedu

// ---------- Úložiště ----------
let db = { players: {} }; // id -> player
if (existsSync(DB_FILE)) {
  try { db = JSON.parse(readFileSync(DB_FILE, 'utf8')); } catch { console.warn('Poškozená db.json, začínám znovu.'); }
}
const byToken = new Map();
const byName = new Map();
for (const p of Object.values(db.players)) { byToken.set(p.tokenHash, p); byName.set(p.name.toLowerCase(), p); }

let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    await mkdir(DATA_DIR, { recursive: true });
    const tmp = DB_FILE + '.tmp';
    await writeFile(tmp, JSON.stringify(db));
    await rename(tmp, DB_FILE);
  }, 500);
}

const hashToken = (t) => createHash('sha256').update(t).digest('hex');

function publicPlayer(p) {
  return {
    name: p.name, credits: p.credits, pending: p.pending,
    gambleSteps: p.gambleSteps, freeSpins: p.freeSpins,
    stats: p.stats, refillAt: p.lastRefill + REFILL_COOLDOWN_MS,
  };
}

// ---------- Živý feed (Server-Sent Events) ----------
const clients = new Set();
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}
const onlineCount = () => clients.size;
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25_000);

function leaderboard() {
  const all = Object.values(db.players);
  const top = (key, fn) => all.map((p) => ({ name: p.name, value: fn(p) }))
    .filter((x) => x.value > 0).sort((a, b) => b.value - a.value).slice(0, 10);
  return {
    credits: top('credits', (p) => p.credits + p.pending),
    biggestWin: top('biggestWin', (p) => p.stats.biggestWin),
  };
}
let lbTimer = null;
function pushLeaderboard() {
  if (lbTimer) return;
  lbTimer = setTimeout(() => { lbTimer = null; broadcast('leaderboard', leaderboard()); }, 1000);
}

// ---------- Herní logika ----------
function collectPending(p) {
  if (p.pending > 0) { p.credits += p.pending; p.pending = 0; }
  p.gambleSteps = 0;
}

function doSpin(p, bet) {
  let freeSpin = false;
  let multiplier = 1;

  if (p.freeSpins) {
    freeSpin = true;
    bet = p.freeSpins.bet;
    multiplier = FREE_SPINS_MULT;
  } else {
    if (!BETS.includes(bet)) throw httpError(400, 'Neplatná sázka.');
    collectPending(p);
    if (p.credits < bet) throw httpError(402, 'Nedostatek kreditů.');
    p.credits -= bet;
    p.stats.wagered += bet;
  }

  const { grid, stops } = spinGrid();
  const res = evaluate(grid, bet, multiplier);
  p.stats.spins++;

  let fsEvent = null;
  if (freeSpin) {
    p.freeSpins.left--;
    p.freeSpins.won += res.total;
    p.credits += res.total;
    if (res.freeSpins) { p.freeSpins.left += res.freeSpins; p.freeSpins.total += res.freeSpins; fsEvent = 'retrigger'; }
    if (p.freeSpins.left <= 0) {
      fsEvent = 'end';
      const fsWon = p.freeSpins.won;
      p.freeSpinsSummary = { won: fsWon, total: p.freeSpins.total };
      if (fsWon >= bet * BIG_WIN_FACTOR) broadcast('bigwin', { name: p.name, amount: fsWon, bet, kind: 'free spiny' });
      p.freeSpins = null;
    }
  } else {
    p.pending = res.total; // výhru lze vzít, nebo riskovat
    p.gambleSteps = 0;
    if (res.freeSpins) {
      collectPending(p); // výhra ze spouštěcího spinu se při free spinech nedá riskovat
      p.freeSpins = { left: res.freeSpins, total: res.freeSpins, bet, won: 0 };
      fsEvent = 'start';
      broadcast('feature', { name: p.name, kind: 'free spiny' });
    }
  }

  p.stats.won += res.total;
  if (res.total > p.stats.biggestWin) p.stats.biggestWin = res.total;
  if (!freeSpin && res.total >= bet * BIG_WIN_FACTOR) broadcast('bigwin', { name: p.name, amount: res.total, bet, kind: 'spin' });

  scheduleSave();
  pushLeaderboard();
  return { grid, stops, win: res.total, wins: res.wins, freeSpin, multiplier, fsEvent, bet };
}

// ---------- HTTP ----------
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

async function readJson(req) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 10_000) throw httpError(413, 'Příliš velký požadavek.'); }
  if (!body) return {};
  try { return JSON.parse(body); } catch { throw httpError(400, 'Neplatný JSON.'); }
}

function auth(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const p = token && byToken.get(hashToken(token));
  if (!p) throw httpError(401, 'Nepřihlášen.');
  p.lastSeen = Date.now();
  return p;
}

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

const routes = {
  'GET /api/config': () => ({
    reels: REELS, rows: ROWS, lines: LINES, bets: BETS,
    freeSpinsMult: FREE_SPINS_MULT, gambleMaxSteps: GAMBLE_MAX_STEPS,
    symbols: Object.fromEntries(Object.entries(SYMBOLS).map(([k, v]) => [k, { name: v.name, pays: v.pays, wild: !!v.wild, scatter: !!v.scatter }])),
  }),

  'POST /api/register': async (req) => {
    const { name } = await readJson(req);
    const clean = String(name || '').trim().replace(/\s+/g, ' ');
    if (!/^[\p{L}\p{N} _.-]{3,16}$/u.test(clean)) throw httpError(400, 'Přezdívka musí mít 3–16 znaků (písmena, čísla, mezera, _ . -).');
    if (byName.has(clean.toLowerCase())) throw httpError(409, 'Tato přezdívka je obsazená.');
    const token = randomBytes(24).toString('base64url');
    const id = randomBytes(8).toString('hex');
    const p = {
      id, name: clean, tokenHash: hashToken(token), credits: START_CREDITS, pending: 0, gambleSteps: 0,
      freeSpins: null, lastRefill: 0, createdAt: Date.now(), lastSeen: Date.now(),
      stats: { spins: 0, wagered: 0, won: 0, biggestWin: 0 },
    };
    db.players[id] = p; byToken.set(p.tokenHash, p); byName.set(clean.toLowerCase(), p);
    scheduleSave(); pushLeaderboard();
    broadcast('join', { name: p.name });
    return { token, player: publicPlayer(p) };
  },

  'GET /api/me': (req) => ({ player: publicPlayer(auth(req)) }),

  'POST /api/spin': async (req) => {
    const p = auth(req);
    const { bet } = await readJson(req);
    const result = doSpin(p, Number(bet));
    const summary = p.freeSpinsSummary; delete p.freeSpinsSummary;
    return { ...result, fsSummary: summary || null, player: publicPlayer(p) };
  },

  'POST /api/collect': (req) => {
    const p = auth(req);
    const collected = p.pending;
    collectPending(p); scheduleSave();
    return { collected, player: publicPlayer(p) };
  },

  'POST /api/gamble': async (req) => {
    const p = auth(req);
    const { choice } = await readJson(req);
    if (p.freeSpins) throw httpError(409, 'Během free spinů nelze riskovat.');
    if (p.pending <= 0) throw httpError(409, 'Není co riskovat.');
    if (p.gambleSteps >= GAMBLE_MAX_STEPS) throw httpError(409, 'Dosažen limit riskování.');
    if (choice !== 0 && choice !== 1) throw httpError(400, 'Vyber levou (0) nebo pravou (1) lasturu.');
    const before = p.pending;
    const g = gamble(choice);
    if (g.won) { p.pending *= 2; p.gambleSteps++; p.stats.won += before; }
    else { p.stats.won -= before; p.pending = 0; p.gambleSteps = 0; }
    if (p.pending > p.stats.biggestWin) p.stats.biggestWin = p.pending;
    scheduleSave(); pushLeaderboard();
    return { ...g, amount: p.pending, player: publicPlayer(p) };
  },

  'POST /api/refill': (req) => {
    const p = auth(req);
    const now = Date.now();
    if (p.credits + p.pending >= BETS[0]) throw httpError(409, 'Doplnění je možné jen při prázdném zůstatku.');
    if (now - p.lastRefill < REFILL_COOLDOWN_MS) throw httpError(429, 'Doplnění ještě není k dispozici.');
    p.credits += REFILL_CREDITS; p.lastRefill = now;
    scheduleSave();
    return { player: publicPlayer(p) };
  },

  'GET /api/leaderboard': () => ({ ...leaderboard(), online: onlineCount() }),
};

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
};

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  let file = path.normalize(path.join(PUBLIC, decodeURIComponent(url.pathname)));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
  if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Nenalezeno'); }
}

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');

  if (req.method === 'GET' && pathname === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(`event: hello\ndata: ${JSON.stringify({ ...leaderboard(), online: clients.size + 1 })}\n\n`);
    clients.add(res);
    broadcast('online', { online: onlineCount() });
    req.on('close', () => { clients.delete(res); broadcast('online', { online: onlineCount() }); });
    return;
  }

  const handler = routes[`${req.method} ${pathname}`];
  if (handler) {
    try { send(res, 200, await handler(req)); }
    catch (e) { if (!e.status) console.error(e); send(res, e.status || 500, { error: e.status ? e.message : 'Chyba serveru.' }); }
    return;
  }
  if (req.method === 'GET') return serveStatic(req, res);
  res.writeHead(405).end();
});

server.listen(PORT, () => console.log(`Perlový útes běží na http://localhost:${PORT}`));

async function shutdown() {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(DB_FILE, JSON.stringify(db));
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
