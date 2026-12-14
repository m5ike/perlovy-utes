// Perlový útes – herní server (bez externích závislostí).
// Hráčské API + administrace enginu (/admin). Výsledky se počítají pouze zde.

import http from 'node:http';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GAME_ID, GAME_NAME, SYMBOLS, LINES, LINE_OPTIONS, LINE_BETS, LIMITS, REELS, ROWS, FREE_SPINS_MULT,
  GAMBLE_MAX_STEPS, SHELL_VALUES, WILD_MULT, RTP_PROFILES, DEFAULT_PROFILE,
} from './engine.js';
import { Director } from './director.js';
import { Game, HttpError, newSession } from './game.js';
import { adminRoutes } from './admin.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const KEY_FILE = path.join(DATA_DIR, 'admin.key');
const PORT = Number(process.env.PORT || 3000);
const CONTROL_ALLOWED = process.env.ENGINE_CONTROL !== '0';

const START_CREDITS = 10_000;
const REFILL_CREDITS = 5_000;

// ---------- Úložiště ----------
const DEFAULT_SETTINGS = {
  profile: DEFAULT_PROFILE, controlEnabled: CONTROL_ALLOWED, maxTotalBet: LIMITS.maxTotalBet, maxWin: LIMITS.maxWin,
  gambleEnabled: true, gambleMaxSteps: GAMBLE_MAX_STEPS, realityCheckMin: 30, refillCooldownMin: 10, maintenance: false,
  announcement: '',
};
let db = { version: 2 };
if (existsSync(DB_FILE)) {
  try { db = JSON.parse(readFileSync(DB_FILE, 'utf8')); } catch { console.warn('Poškozená db.json, začínám znovu.'); }
}
if (db.version !== 2) {
  // Migrace z verze 1: zachovat hráče a kredity, zbytek nově.
  const old = db.players || {};
  db = { version: 2, players: {} };
  for (const [id, p] of Object.entries(old)) {
    db.players[id] = { id, name: p.name, tokenHash: p.tokenHash, credits: p.credits + (p.pending || 0), createdAt: p.createdAt || Date.now() };
  }
}
db.players ||= {}; db.rounds ||= []; db.audit ||= []; db.metrics ||= []; db.rng ||= {}; db.director ||= {};
db.settings = { ...DEFAULT_SETTINGS, ...(db.settings || {}) };
if (!CONTROL_ALLOWED) db.settings.controlEnabled = false;
if (!RTP_PROFILES[db.settings.profile]) db.settings.profile = DEFAULT_PROFILE;
for (const p of Object.values(db.players)) {
  p.pending ??= 0; p.gambleSteps ??= 0; p.limits ||= {}; p.lastRefill ??= 0;
  p.stats ||= { spins: 0, rounds: 0, wagered: 0, won: 0, biggestWin: 0 };
  p.session ||= newSession(p);
}

const byToken = new Map();
const byName = new Map();
for (const p of Object.values(db.players)) { byToken.set(p.tokenHash, p); byName.set(p.name.toLowerCase(), p); }

let ADMIN_KEY = process.env.ADMIN_KEY;
if (!ADMIN_KEY) {
  if (existsSync(KEY_FILE)) ADMIN_KEY = readFileSync(KEY_FILE, 'utf8').trim();
  else { ADMIN_KEY = randomBytes(12).toString('base64url'); mkdirSync(DATA_DIR, { recursive: true }); writeFileSync(KEY_FILE, ADMIN_KEY + '\n', { mode: 0o600 }); }
}

let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    await mkdir(DATA_DIR, { recursive: true });
    const tmp = DB_FILE + '.tmp';
    await writeFile(tmp, JSON.stringify(db));
    await rename(tmp, DB_FILE);
  }, 400);
}

function audit(action, data = {}, by = 'system') {
  db.audit.push({ id: (db.auditSeq = (db.auditSeq || 0) + 1), at: Date.now(), by, action, data });
  if (db.audit.length > 3000) db.audit.splice(0, db.audit.length - 3000);
  save();
}

// ---------- Živé události (SSE) ----------
const clients = new Set();
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25_000);

function leaderboard() {
  const all = Object.values(db.players).filter((p) => !p.blocked);
  const top = (fn) => all.map((p) => ({ name: p.name, value: fn(p) })).filter((x) => x.value > 0).sort((a, b) => b.value - a.value).slice(0, 10);
  return { credits: top((p) => p.credits + p.pending + (p.fs?.bank || 0)), biggestWin: top((p) => p.stats.biggestWin) };
}
let lbTimer = null;
function pushLeaderboard() {
  if (lbTimer) return;
  lbTimer = setTimeout(() => { lbTimer = null; broadcast('leaderboard', leaderboard()); }, 1000);
}

// ---------- Aplikace ----------
const app = {
  db, audit, broadcast, leaderboard, clients, CONTROL_ALLOWED,
  save: () => { save(); pushLeaderboard(); },
  controlEnabled: () => CONTROL_ALLOWED && db.settings.controlEnabled,
  online: () => clients.size,
  byName, byToken,
};
app.director = new Director(db.director, audit);
app.game = new Game(app);
const game = app.game;

export function publicConfig() {
  return {
    gameId: GAME_ID, name: GAME_NAME, reels: REELS, rows: ROWS, lines: LINES, lineOptions: LINE_OPTIONS,
    lineBets: LINE_BETS.filter((b) => b <= db.settings.maxTotalBet), maxTotalBet: Math.min(LIMITS.maxTotalBet, db.settings.maxTotalBet),
    maxWin: Math.min(LIMITS.maxWin, db.settings.maxWin), freeSpinsMult: FREE_SPINS_MULT, wildMult: WILD_MULT, shellValues: SHELL_VALUES,
    gambleEnabled: db.settings.gambleEnabled, gambleMaxSteps: Math.min(GAMBLE_MAX_STEPS, db.settings.gambleMaxSteps),
    rtp: RTP_PROFILES[db.settings.profile].label, realityCheckMin: db.settings.realityCheckMin,
    controlEnabled: app.controlEnabled(), announcement: db.settings.announcement, maintenance: db.settings.maintenance,
    symbols: Object.fromEntries(Object.entries(SYMBOLS).map(([k, v]) => [k, { name: v.name, short: v.short, pays: v.pays, wild: !!v.wild, scatter: !!v.scatter }])),
  };
}
app.publicConfig = publicConfig;

// ---------- HTTP ----------
async function readJson(req) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 50_000) throw new HttpError(413, 'Příliš velký požadavek.'); }
  if (!body) return {};
  try { return JSON.parse(body); } catch { throw new HttpError(400, 'Neplatný JSON.'); }
}

const hashToken = (t) => createHash('sha256').update(t).digest('hex');
function auth(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const p = token && byToken.get(hashToken(token));
  if (!p) throw new HttpError(401, 'Nepřihlášen.');
  return p;
}
function adminAuth(req) {
  const k = Buffer.from(String(req.headers['x-admin-key'] || ''));
  const a = Buffer.from(ADMIN_KEY);
  if (k.length !== a.length || !timingSafeEqual(k, a)) throw new HttpError(401, 'Neplatný administrátorský klíč.');
}
function playing(req) {
  if (db.settings.maintenance) throw new HttpError(503, 'Hra je dočasně v údržbě.');
  return auth(req);
}

const routes = {
  'GET /api/config': () => publicConfig(),

  'POST /api/register': async (req) => {
    const { name } = await readJson(req);
    const clean = String(name || '').trim().replace(/\s+/g, ' ');
    if (!/^[\p{L}\p{N} _.-]{3,16}$/u.test(clean)) throw new HttpError(400, 'Přezdívka musí mít 3–16 znaků (písmena, čísla, mezera, _ . -).');
    if (byName.has(clean.toLowerCase())) throw new HttpError(409, 'Tato přezdívka je obsazená.');
    const token = randomBytes(24).toString('base64url');
    const id = randomBytes(8).toString('hex');
    const p = { id, name: clean, tokenHash: hashToken(token), credits: START_CREDITS, pending: 0, gambleSteps: 0,
      lastRefill: 0, createdAt: Date.now(), limits: {}, stats: { spins: 0, rounds: 0, wagered: 0, won: 0, biggestWin: 0 } };
    p.session = newSession(p);
    db.players[id] = p; byToken.set(p.tokenHash, p); byName.set(clean.toLowerCase(), p);
    audit('player.register', { playerId: id, name: clean }, 'player');
    app.save();
    broadcast('join', { name: p.name });
    return { token, player: game.publicPlayer(p) };
  },

  'GET /api/me': (req) => { const p = auth(req); game.touchSession(p); return { player: game.publicPlayer(p) }; },
  'POST /api/spin': async (req) => { const p = playing(req); return game.spin(p, await readJson(req)); },
  'POST /api/shell': async (req) => { const p = playing(req); return game.pickShell(p, (await readJson(req)).index); },
  'POST /api/gamble': async (req) => { const p = playing(req); return game.gamble(p, (await readJson(req)).choice); },
  'POST /api/collect': (req) => {
    const p = playing(req);
    const collected = p.pending;
    game.collectPending(p); app.save();
    return { collected, player: game.publicPlayer(p) };
  },
  'POST /api/refill': (req) => {
    const p = playing(req);
    if (p.credits + p.pending >= LINE_BETS[0] || p.fs || p.fsPick) throw new HttpError(409, 'Doplnění je možné jen při prázdném zůstatku.');
    if (Date.now() - p.lastRefill < db.settings.refillCooldownMin * 60000) throw new HttpError(429, 'Doplnění ještě není k dispozici.');
    p.credits += REFILL_CREDITS; p.lastRefill = Date.now();
    audit('player.refill', { playerId: p.id, amount: REFILL_CREDITS }, 'player');
    app.save();
    return { player: game.publicPlayer(p) };
  },
  'POST /api/limits': async (req) => {
    const p = auth(req);
    const b = await readJson(req);
    const n = (v) => (v === '' || v == null ? 0 : Math.max(0, Math.floor(Number(v)) || 0));
    p.limits = { lossLimit: n(b.lossLimit), sessionMinutes: n(b.sessionMinutes), maxBet: n(b.maxBet) };
    audit('player.limits', { playerId: p.id, ...p.limits }, 'player');
    app.save();
    return { player: game.publicPlayer(p) };
  },
  'POST /api/session/new': (req) => {
    const p = auth(req);
    if (p.fs || p.fsPick) throw new HttpError(409, 'Dokonči nejdřív free spiny.');
    (p.pastSessions ||= []).unshift({ ...p.session, endedAt: Date.now() }); p.pastSessions.splice(20);
    p.session = newSession(p); app.save();
    return { player: game.publicPlayer(p) };
  },
  'GET /api/history': (req) => {
    const p = auth(req);
    const rounds = db.rounds.filter((r) => r.playerId === p.id).slice(-60).reverse().map((r) => ({
      id: r.id, at: r.startedAt, bet: r.bet, lines: r.lines, win: r.win, fsSpins: r.fsSpins, gamble: r.gamble.length,
      controlled: r.controlled.length > 0, capped: r.capped,
    }));
    return { rounds };
  },
  'GET /api/round': (req, url) => {
    const p = auth(req);
    const r = db.rounds.find((x) => x.id === url.searchParams.get('id') && x.playerId === p.id);
    if (!r) throw new HttpError(404, 'Kolo nenalezeno.');
    return { round: r };
  },
  'GET /api/leaderboard': () => ({ ...leaderboard(), online: clients.size }),
};

for (const [k, fn] of Object.entries(adminRoutes(app, readJson))) {
  routes[k] = async (req, url) => { adminAuth(req); return fn(req, url); };
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
};

async function serveStatic(req, res, pathname) {
  if (pathname === '/admin' || pathname === '/admin/') pathname = '/admin.html';
  let file = path.normalize(path.join(PUBLIC, decodeURIComponent(pathname)));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
  if (pathname.endsWith('/')) file = path.join(file, 'index.html');
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Nenalezeno'); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const { pathname } = url;

  if (req.method === 'GET' && pathname === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(`event: hello\ndata: ${JSON.stringify({ ...leaderboard(), online: clients.size + 1 })}\n\n`);
    clients.add(res);
    broadcast('online', { online: clients.size });
    req.on('close', () => { clients.delete(res); broadcast('online', { online: clients.size }); });
    return;
  }

  const handler = routes[`${req.method} ${pathname}`];
  if (handler) {
    try {
      const data = await handler(req, url);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: status >= 500 ? 'Chyba serveru.' : e.message }));
    }
    return;
  }
  if (req.method === 'GET') return serveStatic(req, res, pathname);
  res.writeHead(405).end();
});

server.listen(PORT, () => {
  console.log(`${GAME_NAME} běží na http://localhost:${PORT}`);
  console.log(`Administrace: http://localhost:${PORT}/admin  (klíč: ${ADMIN_KEY})`);
  console.log(`Řízení výsledků: ${CONTROL_ALLOWED ? 'povoleno (ENGINE_CONTROL=0 vypne)' : 'vypnuto'}`);
});

async function shutdown() {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(DB_FILE, JSON.stringify(db));
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
