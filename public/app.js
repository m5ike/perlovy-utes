import { renderSymbol, drawShell, SYMBOL_IDS } from './symbols.js';

// ---------- Pomocné ----------
const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('cs-CZ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LINE_COLORS = ['#e8222a', '#1f6fe0', '#1fa64a', '#f08a00', '#9b2fd1', '#00a6b4', '#d4148a', '#6b8e00', '#8a5a00'];

const state = {
  token: localStorage.getItem('pu_token'),
  player: null, config: null,
  lines: 9, lineBetIndex: 0,
  spinning: false, busy: false, auto: 0,
  sound: localStorage.getItem('pu_sound') !== 'off',
  turbo: localStorage.getItem('pu_turbo') === '1',
  lbTab: 'credits', lb: { credits: [], biggestWin: [] },
  displayCredits: 0, lastReality: Date.now(),
};

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Chyba spojení.'); e.status = res.status; throw e; }
  return data;
}

// ---------- Zvuk (retro pípání) ----------
let audio = null;
function tone(freq, dur = 0.1, type = 'square', vol = 0.06, delay = 0) {
  if (!state.sound) return;
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  const t = audio.currentTime + delay;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  stop: () => tone(110, 0.07, 'square', 0.08),
  tick: () => tone(1400, 0.02, 'square', 0.03),
  win: () => [784, 988, 1175].forEach((f, i) => tone(f, 0.12, 'square', 0.05, i * 0.07)),
  big: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0.16, 'square', 0.06, i * 0.09)),
  scatter: () => tone(1320, 0.18, 'triangle', 0.08),
  tease: () => tone(220, 0.4, 'sawtooth', 0.03),
  click: () => tone(900, 0.03, 'square', 0.03),
  lose: () => [330, 220].forEach((f, i) => tone(f, 0.18, 'sawtooth', 0.05, i * 0.12)),
};

// ---------- Válce (canvas) ----------
const canvas = $('reels');
const ctx = canvas.getContext('2d');
const COLS = 5, ROWS = 3, CELL = 140, MX = 36, MY = 6;
const W = COLS * CELL + MX * 2, H = ROWS * CELL + MY * 2;
const DPR = Math.min(window.devicePixelRatio || 1, 2);
canvas.width = W * DPR; canvas.height = H * DPR; ctx.scale(DPR, DPR);

const IMG = Object.fromEntries(SYMBOL_IDS.map((id) => [id, renderSymbol(id, CELL * DPR)]));
const FILLER = ['NINE', 'TEN', 'JACK', 'QUEEN', 'KING', 'ACE', 'WHEEL', 'NINE', 'TEN', 'JACK', 'QUEEN', 'WILD', 'SCATTER'];
const randSym = () => FILLER[Math.floor(Math.random() * FILLER.length)];
const reels = Array.from({ length: COLS }, () => ({ seq: [randSym(), randSym(), randSym()], pos: 0, anim: null, tease: false }));
let highlight = null;

function symAt(reel, idx) {
  if (idx < 0 || idx >= reel.seq.length) { reel.extra ||= {}; return (reel.extra[idx] ||= randSym()); }
  return reel.seq[idx];
}

// Pozice značky linie po stranách (několik linií na stejném řádku se rozprostře).
function markerY(lineIdx, side) {
  const lines = state.config?.lines || [];
  const row = lines[lineIdx][side === 'L' ? 0 : 4];
  const same = lines.map((l, i) => [l[side === 'L' ? 0 : 4], i]).filter(([r]) => r === row).map(([, i]) => i);
  const k = same.indexOf(lineIdx);
  return MY + row * CELL + CELL / 2 + (k - (same.length - 1) / 2) * 34;
}

function drawFrame(now) {
  ctx.clearRect(0, 0, W, H);
  // rám a pozadí válců (papírový pás)
  ctx.fillStyle = '#1a0a03'; ctx.fillRect(0, 0, W, H);
  for (let c = 0; c < COLS; c++) {
    const x = MX + c * CELL;
    const g = ctx.createLinearGradient(x, 0, x + CELL, 0);
    g.addColorStop(0, '#cdb98c'); g.addColorStop(0.5, '#fbf1d6'); g.addColorStop(1, '#cdb98c');
    ctx.fillStyle = g; ctx.fillRect(x, MY, CELL, ROWS * CELL);
    if (reels[c].tease) { ctx.fillStyle = `rgba(255,40,160,${0.18 + 0.12 * Math.sin(now / 80)})`; ctx.fillRect(x, MY, CELL, ROWS * CELL); }
  }

  const cur = highlight && highlight.current >= 0 ? highlight.wins[highlight.current] : null;
  const active = cur ? new Set(cur.cells.map(([r, w]) => `${r},${w}`)) : highlight?.cellsAll;

  for (let c = 0; c < COLS; c++) {
    const reel = reels[c];
    const base = Math.floor(reel.pos), frac = reel.pos - base;
    const moving = !!reel.anim;
    const x = MX + c * CELL;
    ctx.save(); ctx.beginPath(); ctx.rect(x, MY, CELL, ROWS * CELL); ctx.clip();
    for (let k = -1; k <= ROWS; k++) {
      const sym = symAt(reel, base + k);
      const y = MY + (k - frac) * CELL;
      const isWin = !moving && active && frac === 0 && active.has(`${c},${k}`);
      if (moving) {
        ctx.globalAlpha = 0.9; ctx.drawImage(IMG[sym], x + 10, y - 10, CELL - 20, CELL + 20); ctx.globalAlpha = 1;
      } else if (isWin) {
        const p = 1 + 0.07 * Math.sin(now / 110), s = CELL * p, o = (CELL - s) / 2;
        ctx.fillStyle = `rgba(255,214,0,${0.35 + 0.15 * Math.sin(now / 110)})`; ctx.fillRect(x + 3, y + 3, CELL - 6, CELL - 6);
        ctx.drawImage(IMG[sym], x + o, y + o, s, s);
      } else {
        if (active) ctx.globalAlpha = 0.4;
        ctx.drawImage(IMG[sym], x + 4, y + 4, CELL - 8, CELL - 8);
        ctx.globalAlpha = 1;
      }
    }
    // stín válce nahoře a dole (zakřivení)
    const sh = ctx.createLinearGradient(0, MY, 0, MY + ROWS * CELL);
    sh.addColorStop(0, 'rgba(0,0,0,0.35)'); sh.addColorStop(0.12, 'rgba(0,0,0,0)'); sh.addColorStop(0.88, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = sh; ctx.fillRect(x, MY, CELL, ROWS * CELL);
    ctx.restore();
    ctx.fillStyle = '#1a0a03'; ctx.fillRect(x - 1, MY, 2, ROWS * CELL);
  }

  // výherní linie
  if (highlight) {
    const list = cur ? [cur] : highlight.wins;
    for (const w of list) {
      if (w.type === 'line') {
        const line = state.config.lines[w.line];
        ctx.strokeStyle = LINE_COLORS[w.line]; ctx.lineWidth = 6; ctx.lineJoin = 'round';
        ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
        ctx.beginPath(); ctx.moveTo(MX - 4, markerY(w.line, 'L'));
        line.forEach((row, reel) => ctx.lineTo(MX + reel * CELL + CELL / 2, MY + row * CELL + CELL / 2));
        ctx.lineTo(W - MX + 4, markerY(w.line, 'R')); ctx.stroke(); ctx.shadowBlur = 0;
      }
      ctx.strokeStyle = w.type === 'line' ? LINE_COLORS[w.line] : '#ff2fa0'; ctx.lineWidth = 4;
      for (const [r, row] of w.cells) ctx.strokeRect(MX + r * CELL + 5, MY + row * CELL + 5, CELL - 10, CELL - 10);
    }
  }

  // značky linií po stranách
  if (state.config) {
    const activeLines = state.player?.fs ? state.player.fs.lines : state.lines;
    state.config.lines.forEach((_, i) => {
      const on = i < activeLines;
      const lit = cur?.type === 'line' && cur.line === i;
      for (const side of ['L', 'R']) {
        const y = markerY(i, side), x = side === 'L' ? 4 : W - MX + 4;
        ctx.fillStyle = on ? LINE_COLORS[i] : '#3a2a20';
        ctx.globalAlpha = on ? 1 : 0.6;
        ctx.beginPath(); ctx.roundRect(x, y - 13, MX - 8, 26, 6); ctx.fill();
        if (lit) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke(); }
        ctx.fillStyle = on ? '#fff' : '#8a7a6a'; ctx.font = '900 15px "Arial Black", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), x + (MX - 8) / 2, y + 1);
        ctx.globalAlpha = 1;
      }
    });
  }
}

function easeOutBack(t) { const c1 = 0.7, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
function tick(now) {
  for (const reel of reels) {
    const a = reel.anim; if (!a) continue;
    const t = Math.min(1, (now - a.start) / a.dur);
    reel.pos = a.from * (1 - easeOutBack(t));
    if (t >= 1) { reel.pos = 0; reel.anim = null; reel.tease = false; reel.extra = null; reel.seq = reel.seq.slice(0, 3); a.done(); }
  }
  drawFrame(now);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

function animateReels(finalGrid, fast) {
  const baseN = fast ? 7 : 14, step = fast ? 3 : 5, ms = fast ? 20 : 30;
  let sc = 0, teaseFrom = Infinity;
  for (let c = 0; c < COLS; c++) { if (sc >= 2 && teaseFrom === Infinity) teaseFrom = c; if (finalGrid[c].includes('SCATTER')) sc++; }
  const now = performance.now();
  return Promise.all(reels.map((reel, c) => new Promise((resolve) => {
    const tease = c >= teaseFrom && !fast;
    const n = baseN + c * step + (tease ? 14 + (c - teaseFrom) * 10 : 0);
    const visible = reel.seq.slice(0, 3);
    reel.seq = [...finalGrid[c], ...Array.from({ length: n }, randSym), ...visible];
    reel.pos = reel.seq.length - 3; reel.extra = null;
    const from = reel.pos;
    if (tease) setTimeout(() => { if (reel.anim) { reel.tease = true; sfx.tease(); } }, Math.max(0, (n - 12) * ms));
    reel.anim = { start: now, dur: from * ms + 240, from, done: () => { sfx.stop(); if (finalGrid[c].includes('SCATTER')) sfx.scatter(); resolve(); } };
  })));
}
function quickStop() {
  const now = performance.now();
  for (const reel of reels) {
    const a = reel.anim; if (!a) continue;
    if ((now - a.start) / a.dur < 0.85) { a.dur = 1200; a.start = now - a.dur * 0.85; }
  }
}

// ---------- UI ----------
const ui = { credits: $('credits'), win: $('win'), bet: $('bet'), msg: $('message'), spin: $('btn-spin') };
const lineBet = () => state.config.lineBets[state.lineBetIndex];
const totalBet = () => lineBet() * state.lines;
function setMessage(t) { ui.msg.textContent = t; }

function fitBet() {
  // Zajistí, aby celková sázka nepřekročila maximum.
  while (state.lineBetIndex > 0 && totalBet() > state.config.maxTotalBet) state.lineBetIndex--;
}

function render() {
  const p = state.player; if (!p || !state.config) return;
  const fs = p.fs;
  $('player-name').textContent = p.name;
  ui.credits.textContent = fmt(state.displayCredits);
  $('lines').textContent = fs ? fs.lines : state.lines;
  $('linebet').textContent = fmt(fs ? fs.lineBet : lineBet());
  ui.bet.textContent = fmt(fs ? fs.lineBet * fs.lines : totalBet());
  $('fs-bar').classList.toggle('hidden', !fs || !fs.total);
  if (fs) { $('fs-left').textContent = fs.left; $('fs-total').textContent = fs.total; $('fs-bank').textContent = fmt(fs.bank); $('fs-mult').textContent = fs.mult; }

  const idle = !state.spinning && !state.busy;
  const lock = !idle || !!fs || p.fsPick || state.auto > 0;
  $('btn-lines').disabled = lock;
  $('btn-bet-down').disabled = lock || state.lineBetIndex === 0;
  $('btn-bet-up').disabled = lock || state.lineBetIndex >= state.config.lineBets.length - 1 || state.config.lineBets[state.lineBetIndex + 1] * state.lines > state.config.maxTotalBet;
  $('btn-max').disabled = lock;
  $('btn-gamble').disabled = !(idle && !fs && p.pending > 0 && state.config.gambleEnabled && p.gambleSteps < state.config.gambleMaxSteps && state.auto === 0 && p.pending * 2 <= state.config.maxWin);
  $('btn-collect').disabled = !(idle && p.pending > 0 && !fs);
  ui.spin.disabled = state.busy;
  ui.spin.textContent = state.auto > 0 ? `STOP ${state.auto}` : fs ? 'FREE' : 'START';
  ui.spin.classList.toggle('stop', state.auto > 0);
  ui.spin.classList.toggle('free', !!fs && state.auto === 0);
  renderSession();
}

function sessionRows(s, full) {
  const min = Math.floor((Date.now() - s.startedAt) / 60000);
  const net = s.won - s.wagered;
  const rows = [
    ['Délka', `${min} min`], ['Spinů', fmt(s.spins)], ['Vsazeno', fmt(s.wagered)], ['Vyhráno', fmt(s.won)],
    ['Bilance', (net >= 0 ? '+' : '') + fmt(net)], ['Návratnost', s.wagered ? ((100 * s.won) / s.wagered).toFixed(1) + ' %' : '–'],
  ];
  if (full) rows.push(['Kol', fmt(s.rounds)], ['Free spiny spuštěny', fmt(s.fsTriggers || 0)], ['Největší výhra', fmt(s.biggestWin)],
    ['Řízených kol', fmt(s.controlled || 0)], ['Začátek', new Date(s.startedAt).toLocaleTimeString('cs-CZ')], ['Kredit na začátku', fmt(s.startCredits)]);
  return rows.map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('');
}
function renderSession() {
  const s = state.player?.session; if (!s) return;
  $('session-mini').innerHTML = sessionRows(s, false);
  $('session-full').innerHTML = sessionRows(s, true);
}

function countUp(el, from, to, ms = 800) {
  return new Promise((resolve) => {
    const start = performance.now();
    let lastTick = 0;
    const step = (now) => {
      const t = Math.min(1, (now - start) / ms);
      el.textContent = fmt(from + (to - from) * (1 - Math.pow(1 - t, 3)));
      if (now - lastTick > 60 && t < 1) { sfx.tick(); lastTick = now; }
      t < 1 ? requestAnimationFrame(step) : resolve();
    };
    requestAnimationFrame(step);
  });
}

async function overlay(title, amount, ms = 2000) {
  const ov = $('win-overlay');
  $('win-title').textContent = title;
  $('win-amount').style.display = amount == null ? 'none' : '';
  ov.classList.remove('hidden');
  if (amount != null) { await countUp($('win-amount'), 0, amount, Math.min(1800, ms)); await sleep(800); } else await sleep(ms);
  ov.classList.add('hidden');
}

let cycleTimer = null;
function startHighlight(wins) {
  stopHighlight();
  const list = wins.filter((w) => w.amount > 0 || w.type === 'trigger');
  if (!list.length) return;
  highlight = { wins: list, current: -1, cellsAll: new Set(list.flatMap((w) => w.cells.map(([r, row]) => `${r},${row}`))) };
  const total = list.reduce((a, w) => a + w.amount, 0);
  if (total) setMessage(`VÝHRA ${fmt(total)}`);
  const desc = (w) => {
    const name = state.config.symbols[w.symbol].name;
    if (w.type === 'trigger') return `${w.count}× ${name} – BONUSOVÁ HRA`;
    return `LINIE ${w.line + 1}: ${w.count}× ${name}${w.wild ? ' (WILD ×2)' : ''} = ${fmt(w.amount)}`;
  };
  let i = -1;
  cycleTimer = setInterval(() => { i = (i + 1) % list.length; highlight.current = i; setMessage(desc(list[i])); }, 1400);
}
function stopHighlight() { clearInterval(cycleTimer); cycleTimer = null; highlight = null; }

function showControlled(c) {
  const b = $('controlled-badge');
  if (c) { b.textContent = `ŘÍZENÝ VÝSLEDEK · ${c.description}`; b.classList.remove('hidden'); }
  else b.classList.add('hidden');
}

// ---------- Hra ----------
async function spin() {
  if (state.spinning || state.busy || !state.player) return;
  const p = state.player;
  if (p.fsPick) return openShells();
  if (!p.fs && p.credits + p.pending < totalBet()) {
    state.auto = 0;
    if (p.credits + p.pending < state.config.lineBets[0]) openRefill();
    else setMessage('NEDOSTATEK KREDITU – SNIŽ SÁZKU NEBO POČET LINIÍ');
    render(); return;
  }

  state.spinning = true;
  stopHighlight(); showControlled(null);
  if (!p.fs) { state.displayCredits = p.credits + p.pending - totalBet(); ui.win.textContent = '0'; setMessage('HODNĚ ŠTĚSTÍ…'); }
  else setMessage(`FREE SPIN ${p.fs.total - p.fs.left + 1} / ${p.fs.total}`);
  render();

  let res;
  try { res = await api('POST', '/api/spin', { lineBet: lineBet(), lines: state.lines }); }
  catch (e) {
    state.spinning = false; state.auto = 0; setMessage(e.message.toUpperCase());
    if (e.status === 401) return logout();
    try { setPlayer((await api('GET', '/api/me')).player); } catch {}
    return;
  }

  await animateReels(res.grid, state.turbo || state.auto > 0 || res.freeSpin);
  state.spinning = false;
  state.player = res.player;
  showControlled(res.controlled);

  const x = res.bet ? res.win / res.bet : 0;
  if (res.wins.length) startHighlight(res.wins);
  if (res.win > 0) {
    if (x >= 15 && !res.freeSpin) {
      sfx.big(); state.busy = true; render();
      await overlay(x >= 100 ? 'SUPER VÝHRA!' : x >= 40 ? 'MEGA VÝHRA!' : 'VELKÁ VÝHRA!', res.win, 2200);
      state.busy = false;
      if (state.auto > 0 && $('auto-stop-big').checked && x >= 20) state.auto = 0;
    } else sfx.win();
    if (res.freeSpin) countUp(ui.win, 0, res.player.fs?.bank ?? res.summary?.bank ?? res.win, 400);
    else countUp(ui.win, 0, res.win, 500);
  } else if (!res.wins.length) setMessage(res.freeSpin ? 'FREE SPIN BEZ VÝHRY' : 'ZKUS TO ZNOVU');

  state.displayCredits = res.player.credits;
  render();

  if (res.fsEvent === 'pick' || res.fsEvent === 'retrigger') {
    if (state.auto > 0 && $('auto-stop-fs').checked) state.auto = 0;
    state.busy = true; render();
    await sleep(900);
    await overlay(res.fsEvent === 'pick' ? 'BONUSOVÁ HRA!' : 'DALŠÍ FREE SPINY!', null, 1400);
    state.busy = false;
    return openShells();
  }
  if (res.summary) {
    state.busy = true; render();
    await sleep(500);
    await overlay(res.summary.capped ? 'MAXIMÁLNÍ VÝHRA!' : `FREE BANK (${res.summary.total} spinů)`, res.summary.bank, 2600);
    state.busy = false;
    ui.win.textContent = fmt(res.summary.bank);
    setMessage(`FREE BANK ${fmt(res.summary.bank)} PŘIPSÁN NA KREDIT`);
    render();
  }

  if (state.player.fs) { await sleep(res.win > 0 ? 1100 : 400); return spin(); }
  if (state.auto > 0) {
    state.auto--; render();
    if (state.auto > 0) { await sleep(res.win > 0 ? 900 : 250); if (state.auto > 0) return spin(); }
  }
  checkReality();
}

// ---------- Výběr mušle ----------
function openShells() {
  const row = $('shell-row');
  row.innerHTML = '';
  $('shell-msg').textContent = '';
  for (let i = 0; i < 5; i++) {
    const b = document.createElement('button');
    const c = document.createElement('canvas'); c.width = c.height = 160;
    drawShell(c, 'closed', String(i + 1));
    b.append(c); row.append(b);
    b.addEventListener('click', () => pickShell(i));
  }
  $('modal-shells').classList.remove('hidden');
}
async function pickShell(i) {
  const btns = [...$('shell-row').children];
  btns.forEach((b) => (b.disabled = true));
  let r;
  try { r = await api('POST', '/api/shell', { index: i }); }
  catch (e) { $('shell-msg').textContent = e.message; btns.forEach((b) => (b.disabled = false)); return; }
  sfx.big();
  btns.forEach((b, k) => {
    const c = b.querySelector('canvas');
    drawShell(c, 'pearl', String(r.options[k]));
    b.style.opacity = k === i ? 1 : 0.45;
    if (k === i) b.style.borderColor = '#ffd34d';
  });
  $('shell-msg').textContent = `${r.value} FREE SPINŮ!${r.controlled ? ' (řízený výsledek)' : ''}`;
  $('shell-msg').className = 'gamble-msg win';
  state.player = r.player;
  render();
  await sleep(2000);
  $('modal-shells').classList.add('hidden');
  spin();
}

// ---------- Riskování ----------
const shellBtns = [...document.querySelectorAll('.shell-btn')];
function gambleReset() {
  shellBtns.forEach((b) => { drawShell(b.querySelector('canvas'), 'closed'); b.disabled = false; });
  const a = state.player.pending;
  $('gamble-amount').textContent = fmt(a);
  $('gamble-double').textContent = fmt(a * 2);
  $('gamble-msg').textContent = `Vyber lasturu (zbývá ${state.config.gambleMaxSteps - state.player.gambleSteps}×)`;
  $('gamble-msg').className = 'gamble-msg';
}
shellBtns.forEach((btn) => btn.addEventListener('click', async () => {
  shellBtns.forEach((b) => (b.disabled = true));
  let r;
  try { r = await api('POST', '/api/gamble', { choice: Number(btn.dataset.choice) }); }
  catch (e) { $('gamble-msg').textContent = e.message; return; }
  shellBtns.forEach((b, i) => drawShell(b.querySelector('canvas'), i === r.pearlAt ? 'pearl' : 'empty'));
  state.player = r.player;
  const m = $('gamble-msg');
  const ctrl = r.controlled ? ' (řízený výsledek)' : '';
  if (r.won) {
    sfx.win(); m.textContent = `PERLA! ${fmt(r.amount)}${ctrl}`; m.className = 'gamble-msg win'; ui.win.textContent = fmt(r.amount);
    await sleep(1200);
    const canMore = state.player.gambleSteps < state.config.gambleMaxSteps && state.player.pending * 2 <= state.config.maxWin;
    if (canMore) gambleReset(); else { await collect(); $('modal-gamble').classList.add('hidden'); }
  } else {
    sfx.lose(); m.textContent = `PRÁZDNÁ LASTURA…${ctrl}`; m.className = 'gamble-msg lose'; ui.win.textContent = '0';
    await sleep(1400); $('modal-gamble').classList.add('hidden'); setMessage('SMŮLA. DALŠÍ HRA?');
  }
  render();
}));
$('gamble-collect').addEventListener('click', async () => { await collect(); $('modal-gamble').classList.add('hidden'); });

async function collect() {
  if (!state.player?.pending) return;
  const from = state.displayCredits;
  const r = await api('POST', '/api/collect');
  state.player = r.player; sfx.click();
  await countUp(ui.credits, from, r.player.credits, 500);
  state.displayCredits = r.player.credits;
  render();
}

// ---------- Doplnění ----------
function openRefill() {
  const wait = state.player.refillAt - Date.now();
  $('refill-text').textContent = wait > 0 ? `Doplnění bude možné za ${Math.ceil(wait / 60000)} min.` : 'Můžeš si doplnit 5 000 virtuálních kreditů.';
  $('btn-refill').disabled = wait > 0;
  $('modal-refill').classList.remove('hidden');
}
$('btn-refill').addEventListener('click', async () => {
  try { const r = await api('POST', '/api/refill'); setPlayer(r.player); $('modal-refill').classList.add('hidden'); setMessage('KREDITY DOPLNĚNY'); }
  catch (e) { $('refill-text').textContent = e.message; }
});

// ---------- Výherní plán ----------
function buildHelp() {
  const lb = lineBet();
  $('help-linebet').textContent = fmt(lb);
  const pt = $('paytable'); pt.innerHTML = '';
  for (const [id, s] of Object.entries(state.config.symbols)) {
    const div = document.createElement('div'); div.className = 'pay';
    div.append(renderSymbol(id, 128));
    const tag = s.wild ? 'Divoký symbol' : s.scatter ? 'Scatter · bonus' : '';
    const rows = Object.entries(s.pays).sort((a, b) => b[0] - a[0]).map(([n, v]) => `<tr><td>${n}×</td><td>${fmt(v * lb)}</td></tr>`).join('');
    div.insertAdjacentHTML('beforeend', `<div><div class="pname">${esc(s.name)}</div>${tag ? `<div class="ptag">${tag}</div>` : ''}<table>${rows}</table></div>`);
    pt.append(div);
  }
  const lg = $('lines-grid'); lg.innerHTML = '';
  state.config.lines.forEach((line, i) => {
    const c = document.createElement('canvas'); c.width = 110; c.height = 70;
    const x = c.getContext('2d');
    x.fillStyle = '#f1e3bf'; x.fillRect(0, 0, 110, 70);
    for (let r = 0; r < 5; r++) for (let k = 0; k < 3; k++) { x.fillStyle = line[r] === k ? LINE_COLORS[i] : 'rgba(0,0,0,0.1)'; x.fillRect(r * 21 + 3, k * 21 + 4, 18, 18); }
    x.fillStyle = '#000'; x.font = 'bold 12px sans-serif'; x.fillText(String(i + 1), 4, 68);
    lg.append(c);
  });
  const c = state.config;
  $('rules').innerHTML = [
    `Hraje se na 5 válcích a 3 řadách, s ${c.lines.length} výherními liniemi. Aktivních linií může být ${c.lineOptions.join(', ')}.`,
    'Výhry se počítají zleva doprava od prvního válce. Na každé linii se vyplácí jen nejvyšší výhra.',
    `<b>${c.symbols.WILD.name}</b> je divoký symbol. Nahrazuje všechny symboly kromě scatteru a výhru, ve které nahrazuje, <b>zdvojnásobí</b>. Tři a více divokých symbolů za sebou platí podle tabulky.`,
    `<b>${c.symbols.SCATTER.name}</b>: 2 a více za sebou zleva na aktivní linii platí podle tabulky. <b>3 a více</b> na různých válcích (kdekoliv) spustí bonusovou hru.`,
    `V bonusové hře si vybereš jednu z 5 mušlí. Skrývají ${c.shellValues.join(', ')} free spinů. Všechny výhry se násobí <b>×${c.freeSpinsMult}</b> a ukládají do FREE BANKu, který se připíše na konci. Free spiny lze vyhrát znovu.`,
    'Ve free spinech se hraje se sázkou a počtem linií z kola, ve kterém bonus začal.',
    `Výhru ze základní hry můžeš <b>riskovat</b> (50 %), nejvýše ${c.gambleMaxSteps}× za sebou.`,
    `Maximální sázka je ${fmt(c.maxTotalBet)}. Maximální výhra v jednom kole je ${fmt(c.maxWin)}; po jejím dosažení kolo končí.`,
    `Teoretická návratnost (RTP) je ${c.rtp}.`,
  ].map((t) => `<li>${t}</li>`).join('');
}

// ---------- Historie ----------
async function loadHistory() {
  const { rounds } = await api('GET', '/api/history');
  $('history-body').innerHTML = rounds.map((r) => `<tr class="click" data-id="${r.id}"><td>${new Date(r.at).toLocaleTimeString('cs-CZ')}</td><td>${fmt(r.bet)}</td><td>${fmt(r.win)}</td><td>${r.fsSpins || ''}</td><td>${r.controlled ? '<span class="tag ctrl">ŘÍZENO</span>' : ''}${r.capped ? '<span class="tag cap">MAX</span>' : ''}</td></tr>`).join('')
    || '<tr><td colspan="5">Zatím žádné hry.</td></tr>';
  $('history-body').querySelectorAll('tr.click').forEach((tr) => tr.addEventListener('click', () => showRound(tr.dataset.id)));
}
function miniGrid(grid, wins) {
  const s = 44, c = document.createElement('canvas'); c.width = s * 5 * 2; c.height = s * 3 * 2;
  const x = c.getContext('2d'); x.scale(2, 2);
  x.fillStyle = '#f1e3bf'; x.fillRect(0, 0, s * 5, s * 3);
  const cells = new Set((wins || []).flatMap((w) => w.cells.map(([r, k]) => `${r},${k}`)));
  grid.forEach((col, r) => col.forEach((sym, k) => {
    if (cells.has(`${r},${k}`)) { x.fillStyle = 'rgba(255,214,0,0.6)'; x.fillRect(r * s, k * s, s, s); }
    x.drawImage(IMG[sym], r * s + 2, k * s + 2, s - 4, s - 4);
  }));
  return c;
}
async function showRound(id) {
  const { round: r } = await api('GET', `/api/round?id=${encodeURIComponent(id)}`);
  const d = $('round-detail');
  d.innerHTML = `<h3>Kolo ${esc(r.id)}</h3>
    <div class="kv"><span>Čas</span><b>${new Date(r.startedAt).toLocaleString('cs-CZ')}</b><span>Sázka</span><b>${fmt(r.bet)} (${r.lines} × ${fmt(r.lineBet)})</b>
    <span>Výhra celkem</span><b>${fmt(r.win)}</b><span>Free spinů</span><b>${r.fsSpins}</b><span>Kredit před / po</span><b>${fmt(r.balanceBefore)} / ${r.balanceAfter == null ? '…' : fmt(r.balanceAfter)}</b></div>
    ${r.controlled.length ? `<p><span class="tag ctrl">ŘÍZENO</span> ${r.controlled.map((c) => esc(`${c.phase}: ${c.description}`)).join('; ')}</p>` : ''}`;
  r.spins.slice(0, 8).forEach((s, i) => {
    const h = document.createElement('div');
    h.innerHTML = `<b>${s.kind === 'base' ? 'Základní spin' : `Free spin ${i}`}</b> – výhra ${fmt(s.win)} · stopy [${s.stops.join(', ')}]`;
    d.append(h, miniGrid(s.grid, s.wins));
  });
  if (r.spins.length > 8) d.insertAdjacentHTML('beforeend', `<p class="hint">… a dalších ${r.spins.length - 8} spinů</p>`);
  if (r.shells.length) d.insertAdjacentHTML('beforeend', `<p>Mušle: ${r.shells.map((s) => `${s.value} (z ${s.options.join('/')})`).join(', ')}</p>`);
  if (r.gamble.length) d.insertAdjacentHTML('beforeend', `<p>Riskování: ${r.gamble.map((g) => `${fmt(g.stake)} → ${g.won ? 'výhra' : 'prohra'}`).join(', ')}</p>`);
}

// ---------- Kontrola reality ----------
function checkReality() {
  const minutes = state.config.realityCheckMin;
  if (!minutes || !state.player) return;
  if (Date.now() - state.lastReality < minutes * 60000) return;
  state.lastReality = Date.now();
  const s = state.player.session;
  const net = s.won - s.wagered;
  state.auto = 0;
  $('reality-text').innerHTML = `Hraješ už <b>${Math.round((Date.now() - s.startedAt) / 60000)} minut</b>. Odehráno ${fmt(s.spins)} spinů, vsazeno ${fmt(s.wagered)}, bilance <b>${net >= 0 ? '+' : ''}${fmt(net)}</b>.`;
  $('modal-reality').classList.remove('hidden');
}

// ---------- Žebříček a živé události ----------
function renderLeaderboard() {
  const list = state.lb[state.lbTab] || [];
  $('leaderboard').innerHTML = list.length
    ? list.map((x) => `<li class="${x.name === state.player?.name ? 'me' : ''}"><span class="n">${esc(x.name)}</span><span>${fmt(x.value)}</span></li>`).join('')
    : '<li class="empty"><span class="n">Zatím nikdo</span></li>';
}
function addFeed(html, cls = '') {
  const li = document.createElement('li'); if (cls) li.className = cls;
  li.innerHTML = `<time>${new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}</time>${html}`;
  $('feed').prepend(li);
  while ($('feed').children.length > 40) $('feed').lastChild.remove();
}
function applyConfig(c) {
  const lineBetValue = state.config ? lineBet() : null;
  state.config = c;
  if (lineBetValue != null) state.lineBetIndex = Math.max(0, c.lineBets.indexOf(lineBetValue));
  fitBet();
  $('control-banner').classList.toggle('hidden', !c.controlEnabled);
  $('announce').classList.toggle('hidden', !c.announcement && !c.maintenance);
  $('announce').textContent = c.maintenance ? 'Hra je v údržbě – hraní je dočasně pozastaveno.' : c.announcement;
  $('max-win').textContent = fmt(c.maxWin);
  $('rtp').textContent = c.rtp;
  buildHelp();
  render();
}
function connectEvents() {
  const es = new EventSource('/api/events');
  const lb = (d) => { state.lb = { credits: d.credits, biggestWin: d.biggestWin }; renderLeaderboard(); };
  es.addEventListener('hello', (e) => { const d = JSON.parse(e.data); lb(d); $('online').textContent = d.online; });
  es.addEventListener('leaderboard', (e) => lb(JSON.parse(e.data)));
  es.addEventListener('online', (e) => { $('online').textContent = JSON.parse(e.data).online; });
  es.addEventListener('join', (e) => addFeed(`<b>${esc(JSON.parse(e.data).name)}</b> si sedl k automatu.`));
  es.addEventListener('feature', (e) => addFeed(`<b>${esc(JSON.parse(e.data).name)}</b> spustil bonusovou hru!`));
  es.addEventListener('bigwin', (e) => { const d = JSON.parse(e.data); addFeed(`<b>${esc(d.name)}</b> vyhrál ${fmt(d.amount)} (${Math.round(d.amount / d.bet)}× sázka${d.fs ? ', free spiny' : ''})`); });
  es.addEventListener('system', (e) => addFeed(`📢 ${esc(JSON.parse(e.data).message)}`, 'sys'));
  es.addEventListener('config', (e) => applyConfig(JSON.parse(e.data)));
}

// ---------- Ovládání ----------
ui.spin.addEventListener('click', () => {
  if (state.auto > 0) { state.auto = 0; render(); setMessage('AUTOMAT ZASTAVEN'); return; }
  if (state.spinning) { quickStop(); return; }
  spin();
});
$('btn-collect').addEventListener('click', () => { stopHighlight(); collect().then(() => setMessage('VÝHRA PŘIPSÁNA')); });
$('btn-gamble').addEventListener('click', () => { stopHighlight(); gambleReset(); $('modal-gamble').classList.remove('hidden'); });
$('btn-auto').addEventListener('click', () => { if (state.auto > 0) { state.auto = 0; render(); return; } $('modal-auto').classList.remove('hidden'); });
document.querySelectorAll('[data-auto]').forEach((b) => b.addEventListener('click', () => {
  $('modal-auto').classList.add('hidden'); state.auto = Number(b.dataset.auto); render();
  if (!state.spinning && !state.busy) spin();
}));
$('btn-lines').addEventListener('click', () => {
  const o = state.config.lineOptions;
  state.lines = o[(o.indexOf(state.lines) + 1) % o.length];
  fitBet(); save(); sfx.click(); stopHighlight(); render(); buildHelp();
});
$('btn-bet-down').addEventListener('click', () => { state.lineBetIndex = Math.max(0, state.lineBetIndex - 1); save(); sfx.click(); render(); buildHelp(); });
$('btn-bet-up').addEventListener('click', () => { state.lineBetIndex++; fitBet(); save(); sfx.click(); render(); buildHelp(); });
$('btn-max').addEventListener('click', () => {
  // nejvyšší sázka, kterou lze s 9 liniemi (nebo méně) dosáhnout
  state.lines = 9; state.lineBetIndex = state.config.lineBets.length - 1; fitBet(); save(); sfx.click(); render(); buildHelp();
});
function save() { localStorage.setItem('pu_bet', JSON.stringify({ lines: state.lines, lineBetIndex: state.lineBetIndex })); }
$('btn-sound').addEventListener('click', () => { state.sound = !state.sound; localStorage.setItem('pu_sound', state.sound ? 'on' : 'off'); $('btn-sound').textContent = state.sound ? '🔊' : '🔇'; });
$('btn-sound').textContent = state.sound ? '🔊' : '🔇';
$('opt-turbo').checked = state.turbo;
$('opt-turbo').addEventListener('change', (e) => { state.turbo = e.target.checked; localStorage.setItem('pu_turbo', state.turbo ? '1' : '0'); });
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('.modal').classList.add('hidden')));
document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
  const id = b.dataset.open; $(id).classList.remove('hidden');
  if (id === 'modal-history') loadHistory();
  if (id === 'modal-limits') { const l = state.player?.limits || {}; const f = $('limits-form'); for (const k of ['lossLimit', 'sessionMinutes', 'maxBet']) f[k].value = l[k] || 0; }
}));
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
  state.lbTab = t.dataset.lb; renderLeaderboard();
}));
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.target.tagName === 'INPUT') return;
  if ([...document.querySelectorAll('.modal')].some((m) => !m.classList.contains('hidden'))) return;
  e.preventDefault(); ui.spin.click();
});
$('limits-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    const r = await api('POST', '/api/limits', { lossLimit: f.lossLimit.value, sessionMinutes: f.sessionMinutes.value, maxBet: f.maxBet.value });
    state.player = r.player; $('limits-msg').textContent = 'Limity uloženy.';
  } catch (err) { $('limits-msg').textContent = err.message; }
});
$('btn-new-session').addEventListener('click', async () => {
  try { setPlayer((await api('POST', '/api/session/new')).player); state.lastReality = Date.now(); setMessage('NOVÉ SEZENÍ ZAHÁJENO'); }
  catch (e) { alert(e.message); }
});
setInterval(renderSession, 30_000);

// ---------- Přihlášení ----------
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault(); $('login-error').textContent = '';
  try {
    const r = await api('POST', '/api/register', { name: $('login-name').value });
    state.token = r.token; localStorage.setItem('pu_token', r.token); enterGame(r.player);
  } catch (err) { $('login-error').textContent = err.message; }
});
function logout() { localStorage.removeItem('pu_token'); state.token = null; state.player = null; $('modal-login').classList.remove('hidden'); }
function setPlayer(p) { state.player = p; state.displayCredits = p.credits; render(); }

function enterGame(p) {
  $('modal-login').classList.add('hidden');
  try { const s = JSON.parse(localStorage.getItem('pu_bet') || '{}'); if (state.config.lineOptions.includes(s.lines)) state.lines = s.lines; if (s.lineBetIndex >= 0) state.lineBetIndex = Math.min(s.lineBetIndex, state.config.lineBets.length - 1); } catch {}
  fitBet();
  setPlayer(p);
  ui.win.textContent = fmt(p.pending);
  renderLeaderboard(); buildHelp();
  if (p.fsPick) { setMessage('VYBER SI MUŠLI'); openShells(); }
  else if (p.fs) { setMessage('POKRAČUJÍ TVÉ FREE SPINY'); setTimeout(spin, 1200); }
  else setMessage(`VÍTEJ, ${p.name.toUpperCase()}! HODNĚ ŠTĚSTÍ`);
}

(async function init() {
  applyConfig(await api('GET', '/api/config'));
  connectEvents();
  if (state.token) { try { enterGame((await api('GET', '/api/me')).player); return; } catch { logout(); } }
  $('modal-login').classList.remove('hidden');
  $('login-name').focus();
})();
