import { renderSymbol, drawShell, SYMBOL_IDS } from './symbols.js';

// ---------- Pomocné ----------
const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('cs-CZ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LINE_COLORS = ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#f78c6b', '#b5179e', '#90be6d', '#f9c74f', '#4895ef', '#ff99c8'];

const state = {
  token: localStorage.getItem('pu_token'),
  player: null,
  config: null,
  betIndex: Number(localStorage.getItem('pu_bet') || 0),
  spinning: false,
  busy: false,
  auto: 0,
  sound: localStorage.getItem('pu_sound') !== 'off',
  lbTab: 'credits',
  lb: { credits: [], biggestWin: [] },
  displayCredits: 0,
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

// ---------- Zvuk (WebAudio, generovaný) ----------
let audio = null;
function tone(freq, dur = 0.12, type = 'sine', vol = 0.15, delay = 0) {
  if (!state.sound) return;
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  const t = audio.currentTime + delay;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  stop: () => tone(140, 0.08, 'triangle', 0.18),
  win: () => [523, 659, 784].forEach((f, i) => tone(f, 0.18, 'sine', 0.12, i * 0.08)),
  big: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, 'triangle', 0.12, i * 0.1)),
  scatter: () => tone(880, 0.25, 'sine', 0.12),
  tease: () => tone(330, 0.5, 'sawtooth', 0.04),
  click: () => tone(600, 0.05, 'square', 0.04),
  lose: () => [300, 200].forEach((f, i) => tone(f, 0.2, 'sawtooth', 0.06, i * 0.12)),
};

// ---------- Válce ----------
const canvas = $('reels');
const ctx = canvas.getContext('2d');
const COLS = 5, ROWS = 3, CELL = 150;
const W = COLS * CELL, H = ROWS * CELL;
const DPR = Math.min(window.devicePixelRatio || 1, 2);
canvas.width = W * DPR; canvas.height = H * DPR;
ctx.scale(DPR, DPR);

const IMG = Object.fromEntries(SYMBOL_IDS.map((id) => [id, renderSymbol(id, CELL * DPR)]));
const FILLER = ['RUBY', 'EMERALD', 'SAPPHIRE', 'AMETHYST', 'ANCHOR', 'STAR', 'CHEST', 'CROWN', 'PEARL', 'WILD', 'SCATTER',
  'RUBY', 'EMERALD', 'SAPPHIRE', 'AMETHYST', 'ANCHOR', 'STAR'];
const randSym = () => FILLER[Math.floor(Math.random() * FILLER.length)];

// Každý válec: seq (pole symbolů), pos (plovoucí index horní řady), anim.
const reels = Array.from({ length: COLS }, () => ({ seq: [randSym(), randSym(), randSym()], pos: 0, anim: null, tease: false }));
let grid = reels.map((r) => r.seq.slice(0, 3));
let highlight = null; // { wins, current, cellsAll:Set }

function symAt(reel, idx) {
  if (idx < 0 || idx >= reel.seq.length) { reel.extra ||= {}; return (reel.extra[idx] ||= randSym()); }
  return reel.seq[idx];
}

function drawFrame(now) {
  ctx.clearRect(0, 0, W, H);
  // pozadí válců
  for (let c = 0; c < COLS; c++) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#062238'); g.addColorStop(0.5, '#0b3354'); g.addColorStop(1, '#062238');
    ctx.fillStyle = g; ctx.fillRect(c * CELL, 0, CELL, H);
    if (reels[c].tease) { ctx.fillStyle = `rgba(255,120,190,${0.15 + 0.1 * Math.sin(now / 90)})`; ctx.fillRect(c * CELL, 0, CELL, H); }
  }

  const cur = highlight && highlight.wins[highlight.current];
  const activeCells = cur ? new Set(cur.cells.map(([r, w]) => `${r},${w}`)) : highlight?.cellsAll;

  for (let c = 0; c < COLS; c++) {
    const reel = reels[c];
    const base = Math.floor(reel.pos), frac = reel.pos - base;
    const moving = !!reel.anim;
    ctx.save(); ctx.beginPath(); ctx.rect(c * CELL, 0, CELL, H); ctx.clip();
    for (let k = -1; k <= ROWS; k++) {
      const sym = symAt(reel, base + k);
      const y = (k - frac) * CELL;
      const key = `${c},${k}`;
      const isWin = !moving && activeCells && frac === 0 && activeCells.has(key);
      if (moving) {
        ctx.globalAlpha = 0.85;
        ctx.drawImage(IMG[sym], c * CELL + 8, y - 6, CELL - 16, CELL + 12);
        ctx.globalAlpha = 1;
      } else if (isWin) {
        const p = 1 + 0.06 * Math.sin(now / 120);
        const s = CELL * p, o = (CELL - s) / 2;
        ctx.fillStyle = 'rgba(243,201,105,0.18)'; ctx.fillRect(c * CELL + 4, y + 4, CELL - 8, CELL - 8);
        ctx.drawImage(IMG[sym], c * CELL + o, y + o, s, s);
      } else {
        if (activeCells) ctx.globalAlpha = 0.35;
        ctx.drawImage(IMG[sym], c * CELL, y, CELL, CELL);
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
    // oddělovač
    if (c) { ctx.fillStyle = 'rgba(243,201,105,0.35)'; ctx.fillRect(c * CELL - 1, 0, 2, H); }
  }

  // výherní linie
  if (highlight) {
    const list = cur ? [cur] : highlight.wins;
    for (const w of list) {
      if (w.type === 'line') {
        const line = state.config.lines[w.line];
        ctx.strokeStyle = LINE_COLORS[w.line % LINE_COLORS.length];
        ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 12;
        ctx.beginPath();
        line.forEach((row, reel) => { const x = reel * CELL + CELL / 2, y = row * CELL + CELL / 2; reel ? ctx.lineTo(x, y) : ctx.moveTo(x - CELL / 2, y); });
        ctx.lineTo(W, line[4] * CELL + CELL / 2);
        ctx.stroke(); ctx.shadowBlur = 0;
      }
      ctx.strokeStyle = w.type === 'scatter' ? '#ff8fc0' : LINE_COLORS[(w.line ?? 0) % LINE_COLORS.length];
      ctx.lineWidth = 3;
      for (const [r, row] of w.cells) { ctx.strokeRect(r * CELL + 5, row * CELL + 5, CELL - 10, CELL - 10); }
    }
  }
}

function easeOutBack(t) { const c1 = 0.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }

function tick(now) {
  for (const reel of reels) {
    const a = reel.anim; if (!a) continue;
    const t = Math.min(1, (now - a.start) / a.dur);
    reel.pos = a.from * (1 - easeOutBack(t));
    if (t >= 1) {
      reel.pos = 0; reel.anim = null; reel.tease = false; reel.extra = null;
      reel.seq = reel.seq.slice(0, 3);
      a.done();
    }
  }
  drawFrame(now);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

function animateReels(finalGrid, turbo) {
  const base = turbo ? 8 : 16, step = turbo ? 3 : 5;
  const msPerCell = turbo ? 22 : 32;
  let scatterCount = 0;
  const now = performance.now();
  let extraFrom = Infinity;

  // Napínavé zpomalení: dva bonusové symboly na prvních válcích → další válce se točí déle.
  for (let c = 0; c < COLS; c++) {
    if (scatterCount >= 2 && extraFrom === Infinity) extraFrom = c;
    scatterCount += finalGrid[c].filter((s) => s === 'SCATTER').length;
  }

  return Promise.all(reels.map((reel, c) => new Promise((resolve) => {
    const tease = c >= extraFrom;
    const n = base + c * step + (tease ? 14 + (c - extraFrom) * 10 : 0);
    const visible = reel.seq.slice(0, 3);
    const fill = Array.from({ length: n }, randSym);
    reel.seq = [...finalGrid[c], ...fill, ...visible];
    reel.pos = reel.seq.length - 3;
    reel.extra = null;
    const from = reel.pos;
    setTimeout(() => { if (tease && reel.anim) { reel.tease = true; sfx.tease(); } }, Math.max(0, (n - 10) * msPerCell));
    reel.anim = {
      start: now, dur: from * msPerCell + 260, from,
      done: () => { sfx.stop(); if (finalGrid[c].includes('SCATTER')) sfx.scatter(); resolve(); },
    };
  })));
}

function quickStop() {
  const now = performance.now();
  for (const reel of reels) {
    const a = reel.anim; if (!a) continue;
    // přeskočit dopředu – zbývá ~150 ms
    const t = Math.min(1, (now - a.start) / a.dur);
    if (t < 0.85) { a.dur = 180 / 0.15; a.start = now - a.dur * 0.85; }
  }
}

// ---------- UI ----------
const ui = {
  credits: $('credits'), win: $('win'), bet: $('bet'), msg: $('message'),
  spin: $('btn-spin'), gamble: $('btn-gamble'), collect: $('btn-collect'), auto: $('btn-auto'),
};

const currentBet = () => state.config.bets[state.betIndex];

function setMessage(text) { ui.msg.textContent = text; }

function renderPlayer() {
  const p = state.player; if (!p) return;
  $('player-name').textContent = p.name;
  ui.credits.textContent = fmt(state.displayCredits);
  ui.bet.textContent = fmt(p.freeSpins ? p.freeSpins.bet : currentBet());
  const fs = p.freeSpins;
  $('fs-banner').classList.toggle('hidden', !fs);
  if (fs) {
    $('fs-left').textContent = fs.left; $('fs-total').textContent = fs.total;
    $('fs-won').textContent = fmt(fs.won); $('fs-mult').textContent = state.config.freeSpinsMult;
  }
  const idle = !state.spinning && !state.busy;
  const canGamble = idle && !fs && p.pending > 0 && p.gambleSteps < state.config.gambleMaxSteps && state.auto === 0;
  ui.gamble.disabled = !canGamble;
  ui.collect.disabled = !(idle && p.pending > 0 && !fs);
  $('bet-down').disabled = !idle || !!fs || state.betIndex === 0;
  $('bet-up').disabled = !idle || !!fs || state.betIndex === state.config.bets.length - 1;
  ui.spin.disabled = state.busy || (state.spinning && state.auto === 0 && false);
  ui.spin.textContent = state.auto > 0 ? `STOP ${state.auto}` : (fs ? 'FREE' : 'TOČIT');
  ui.spin.classList.toggle('stop', state.auto > 0);
  ui.auto.classList.toggle('active', state.auto > 0);

  const s = p.stats;
  $('stats').innerHTML = `
    <span>Spinů</span><b>${fmt(s.spins)}</b>
    <span>Vsazeno</span><b>${fmt(s.wagered)}</b>
    <span>Vyhráno</span><b>${fmt(s.won)}</b>
    <span>Největší výhra</span><b>${fmt(s.biggestWin)}</b>
    <span>Tvoje návratnost</span><b>${s.wagered ? ((100 * s.won) / s.wagered).toFixed(1) + ' %' : '–'}</b>`;
}

function setPlayer(p, { syncCredits = true } = {}) {
  state.player = p;
  if (syncCredits) state.displayCredits = p.credits;
  renderPlayer();
}

function countUp(el, from, to, ms = 900) {
  return new Promise((resolve) => {
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / ms);
      el.textContent = fmt(from + (to - from) * (1 - Math.pow(1 - t, 3)));
      t < 1 ? requestAnimationFrame(step) : resolve();
    };
    requestAnimationFrame(step);
  });
}

async function showOverlay(title, amount, ms = 2200) {
  const ov = $('win-overlay');
  $('win-title').textContent = title;
  ov.classList.remove('hidden');
  if (amount != null) { $('win-amount').style.display = ''; await countUp($('win-amount'), 0, amount, Math.min(ms - 400, 1800)); }
  else $('win-amount').style.display = 'none';
  await sleep(amount != null ? 700 : ms);
  ov.classList.add('hidden');
}

let cycleTimer = null;
function startHighlight(wins) {
  stopHighlight();
  if (!wins.length) return;
  const cellsAll = new Set(wins.flatMap((w) => w.cells.map(([r, row]) => `${r},${row}`)));
  highlight = { wins, current: -1, cellsAll };
  const describe = (w) => {
    const name = state.config.symbols[w.symbol].name;
    return w.type === 'scatter' ? `${w.count}× ${name} – ${fmt(w.amount)}` : `Linie ${w.line + 1}: ${w.count}× ${name} – ${fmt(w.amount)}`;
  };
  const total = wins.reduce((a, w) => a + w.amount, 0);
  setMessage(`Výhra ${fmt(total)}${wins.length > 1 ? ` na ${wins.length} liniích` : ''}!`);
  let i = -1;
  cycleTimer = setInterval(() => {
    i = (i + 1) % wins.length;
    highlight.current = i;
    setMessage(describe(wins[i]));
  }, 1300);
}
function stopHighlight() { clearInterval(cycleTimer); cycleTimer = null; highlight = null; }

// ---------- Hra ----------
async function spin() {
  if (state.spinning || state.busy || !state.player) return;
  const p = state.player;
  const bet = p.freeSpins ? p.freeSpins.bet : currentBet();
  if (!p.freeSpins && p.credits + p.pending < bet) {
    state.auto = 0;
    if (p.credits + p.pending < state.config.bets[0]) openRefill();
    else setMessage('Na tuto sázku nemáš dost kreditů – sniž sázku.');
    renderPlayer();
    return;
  }

  state.spinning = true;
  stopHighlight();
  setMessage(p.freeSpins ? 'Free spin…' : 'Válce se točí…');
  // okamžitě ukázat odečet sázky
  if (!p.freeSpins) { state.displayCredits = p.credits + p.pending - bet; ui.win.textContent = '0'; }
  renderPlayer();

  let res;
  try {
    res = await api('POST', '/api/spin', { bet });
  } catch (e) {
    state.spinning = false; state.auto = 0;
    setMessage(e.message);
    if (e.status === 401) logout();
    else { const me = await api('GET', '/api/me').catch(() => null); if (me) setPlayer(me.player); }
    return;
  }

  grid = res.grid;
  await animateReels(res.grid, state.auto > 0 || res.freeSpin);
  state.spinning = false;

  const bigFactor = res.win / res.bet;
  // kredity: během free spinů server výhru už připsal, v základní hře čeká na "Vzít"
  state.player = res.player;
  if (res.win > 0) {
    startHighlight(res.wins);
    if (bigFactor >= 15) {
      sfx.big(); state.busy = true; renderPlayer();
      await showOverlay(bigFactor >= 50 ? 'MEGA VÝHRA' : bigFactor >= 30 ? 'OBROVSKÁ VÝHRA' : 'VELKÁ VÝHRA', res.win);
      state.busy = false;
      if (state.auto > 0 && !res.freeSpin) state.auto = 0;
    } else sfx.win();
    countUp(ui.win, 0, res.freeSpin ? res.player.freeSpins?.won ?? res.fsSummary?.won ?? res.win : res.win, 500);
  } else {
    setMessage(res.player.freeSpins ? 'Free spin bez výhry.' : 'Zkus to znovu.');
  }
  state.displayCredits = res.player.credits;
  renderPlayer();

  if (res.fsEvent === 'start') {
    state.auto = 0; state.busy = true; renderPlayer();
    await sleep(800);
    await showOverlay(`${res.player.freeSpins.total} FREE SPINŮ · ×${state.config.freeSpinsMult}`, null, 2000);
    state.busy = false;
  } else if (res.fsEvent === 'retrigger') {
    state.busy = true; renderPlayer();
    await showOverlay('+10 FREE SPINŮ', null, 1500);
    state.busy = false;
  } else if (res.fsEvent === 'end') {
    state.busy = true; renderPlayer();
    await sleep(600);
    await showOverlay(`Free spiny celkem (${res.fsSummary.total})`, res.fsSummary.won, 2600);
    state.busy = false;
    ui.win.textContent = fmt(res.fsSummary.won);
  }
  renderPlayer();

  // pokračování: free spiny běží automaticky, auto spin dle počtu
  if (state.player.freeSpins) {
    await sleep(res.win > 0 ? 1100 : 450);
    return spin();
  }
  if (state.auto > 0) {
    state.auto--;
    renderPlayer();
    if (state.auto > 0) { await sleep(res.win > 0 ? 1000 : 300); if (state.auto > 0) return spin(); }
  }
}

async function collect() {
  if (!state.player?.pending) return;
  const from = state.displayCredits;
  const r = await api('POST', '/api/collect');
  state.player = r.player;
  sfx.click();
  await countUp(ui.credits, from, r.player.credits, 500);
  state.displayCredits = r.player.credits;
  renderPlayer();
}

// ---------- Gamble ----------
const shellBtns = [...document.querySelectorAll('.shell-btn')];
function gambleReset() {
  shellBtns.forEach((b) => { drawShell(b.querySelector('canvas'), 'closed'); b.disabled = false; });
  const amt = state.player.pending;
  $('gamble-amount').textContent = fmt(amt);
  $('gamble-double').textContent = fmt(amt * 2);
  const left = state.config.gambleMaxSteps - state.player.gambleSteps;
  $('gamble-msg').textContent = `Vyber lasturu (zbývá pokusů: ${left})`;
  $('gamble-msg').className = 'gamble-msg';
}
function openGamble() { stopHighlight(); gambleReset(); $('modal-gamble').classList.remove('hidden'); }
function closeGamble() { $('modal-gamble').classList.add('hidden'); renderPlayer(); }

shellBtns.forEach((btn) => btn.addEventListener('click', async () => {
  shellBtns.forEach((b) => (b.disabled = true));
  const choice = Number(btn.dataset.choice);
  let r;
  try { r = await api('POST', '/api/gamble', { choice }); }
  catch (e) { $('gamble-msg').textContent = e.message; return; }
  shellBtns.forEach((b, i) => drawShell(b.querySelector('canvas'), i === r.pearlAt ? 'pearl' : 'empty'));
  state.player = r.player;
  const msg = $('gamble-msg');
  if (r.won) {
    sfx.win(); msg.textContent = `Perla! Výhra ${fmt(r.amount)}`; msg.className = 'gamble-msg win';
    ui.win.textContent = fmt(r.amount);
    await sleep(1200);
    if (state.player.gambleSteps >= state.config.gambleMaxSteps) { await collect(); closeGamble(); setMessage(`Maximum riskování – připsáno ${fmt(r.amount)}.`); }
    else gambleReset();
  } else {
    sfx.lose(); msg.textContent = 'Prázdná lastura… výhra propadla.'; msg.className = 'gamble-msg lose';
    ui.win.textContent = '0';
    await sleep(1400);
    closeGamble(); setMessage('Smůla. Zkus další spin.');
  }
  renderPlayer();
}));
$('gamble-collect').addEventListener('click', async () => { await collect(); closeGamble(); });

// ---------- Doplnění ----------
function openRefill() {
  const wait = state.player.refillAt - Date.now();
  $('refill-text').textContent = wait > 0
    ? `Doplnění bude k dispozici za ${Math.ceil(wait / 60000)} min.`
    : 'Můžeš si doplnit 5 000 virtuálních kreditů.';
  $('btn-refill').disabled = wait > 0;
  $('modal-refill').classList.remove('hidden');
}
$('btn-refill').addEventListener('click', async () => {
  try { const r = await api('POST', '/api/refill'); setPlayer(r.player); $('modal-refill').classList.add('hidden'); setMessage('Kredity doplněny. Hodně štěstí!'); }
  catch (e) { $('refill-text').textContent = e.message; }
});

// ---------- Výplatní tabulka ----------
function buildHelp() {
  const pt = $('paytable'); pt.innerHTML = '';
  for (const [id, s] of Object.entries(state.config.symbols)) {
    const div = document.createElement('div'); div.className = 'pay';
    const c = renderSymbol(id, 128);
    const tag = s.wild ? 'Wild' : s.scatter ? 'Bonus · × celková sázka' : '';
    const rows = s.pays.map((v, i) => `<tr><td>${5 - (2 - i)}×</td><td>${v}</td></tr>`).reverse().join('');
    div.append(c);
    div.insertAdjacentHTML('beforeend', `<div><div class="pname">${s.name}</div>${tag ? `<div class="ptag">${tag}</div>` : ''}<table>${rows}</table></div>`);
    pt.append(div);
  }
  const ln = $('lines'); ln.innerHTML = '';
  state.config.lines.forEach((line, i) => {
    const c = document.createElement('canvas'); c.width = 100; c.height = 60;
    const x = c.getContext('2d');
    x.fillStyle = '#0b2a45'; x.fillRect(0, 0, 100, 60);
    for (let r = 0; r < 5; r++) for (let k = 0; k < 3; k++) {
      x.fillStyle = line[r] === k ? LINE_COLORS[i] : 'rgba(255,255,255,0.08)';
      x.fillRect(r * 20 + 2, k * 20 + 2, 16, 16);
    }
    x.fillStyle = '#fff'; x.font = 'bold 11px sans-serif'; x.fillText(String(i + 1), 3, 57);
    ln.append(c);
  });
}

// ---------- Žebříček a živý feed ----------
function renderLeaderboard() {
  const list = state.lb[state.lbTab] || [];
  const ol = $('leaderboard');
  ol.innerHTML = list.length
    ? list.map((x) => `<li class="${x.name === state.player?.name ? 'me' : ''}"><span class="n">${escapeHtml(x.name)}</span><span class="v">${fmt(x.value)}</span></li>`).join('')
    : '<li class="empty"><span class="n">Zatím nikdo</span></li>';
}
function escapeHtml(s) { return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function addFeed(html) {
  const li = document.createElement('li');
  li.innerHTML = `<time>${new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}</time>${html}`;
  const feed = $('feed'); feed.prepend(li);
  while (feed.children.length > 40) feed.lastChild.remove();
}

function connectEvents() {
  const es = new EventSource('/api/events');
  const lb = (d) => { state.lb = { credits: d.credits, biggestWin: d.biggestWin }; renderLeaderboard(); };
  es.addEventListener('hello', (e) => { const d = JSON.parse(e.data); lb(d); $('online').textContent = d.online; });
  es.addEventListener('leaderboard', (e) => lb(JSON.parse(e.data)));
  es.addEventListener('online', (e) => { $('online').textContent = JSON.parse(e.data).online; });
  es.addEventListener('join', (e) => addFeed(`<b>${escapeHtml(JSON.parse(e.data).name)}</b> připlul na útes.`));
  es.addEventListener('feature', (e) => addFeed(`<b>${escapeHtml(JSON.parse(e.data).name)}</b> spustil free spiny!`));
  es.addEventListener('bigwin', (e) => {
    const d = JSON.parse(e.data);
    addFeed(`<b>${escapeHtml(d.name)}</b> vyhrál ${fmt(d.amount)} (${Math.round(d.amount / d.bet)}× sázka${d.kind === 'free spiny' ? ', free spiny' : ''})`);
  });
}

// ---------- Ovládání ----------
ui.spin.addEventListener('click', () => {
  if (state.auto > 0) { state.auto = 0; renderPlayer(); setMessage('Automatická hra zastavena.'); return; }
  if (state.spinning) { quickStop(); return; }
  spin();
});
ui.collect.addEventListener('click', () => { stopHighlight(); collect().then(() => setMessage('Výhra připsána.')); });
ui.gamble.addEventListener('click', openGamble);
ui.auto.addEventListener('click', () => {
  if (state.auto > 0) { state.auto = 0; renderPlayer(); return; }
  $('modal-auto').classList.remove('hidden');
});
document.querySelectorAll('[data-auto]').forEach((b) => b.addEventListener('click', () => {
  $('modal-auto').classList.add('hidden');
  state.auto = Number(b.dataset.auto);
  renderPlayer();
  if (!state.spinning && !state.busy) spin();
}));
$('bet-down').addEventListener('click', () => changeBet(-1));
$('bet-up').addEventListener('click', () => changeBet(1));
function changeBet(d) {
  state.betIndex = Math.max(0, Math.min(state.config.bets.length - 1, state.betIndex + d));
  localStorage.setItem('pu_bet', state.betIndex); sfx.click(); renderPlayer();
}
$('btn-help').addEventListener('click', () => $('modal-help').classList.remove('hidden'));
$('btn-sound').addEventListener('click', () => {
  state.sound = !state.sound; localStorage.setItem('pu_sound', state.sound ? 'on' : 'off');
  $('btn-sound').textContent = state.sound ? '🔊' : '🔇';
});
$('btn-sound').textContent = state.sound ? '🔊' : '🔇';
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('.modal').classList.add('hidden')));
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
  state.lbTab = t.dataset.lb; renderLeaderboard();
}));
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.target.tagName === 'INPUT') return;
  if ([...document.querySelectorAll('.modal')].some((m) => !m.classList.contains('hidden'))) return;
  e.preventDefault();
  ui.spin.click();
});

// ---------- Přihlášení ----------
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('login-error').textContent = '';
  try {
    const r = await api('POST', '/api/register', { name: $('login-name').value });
    state.token = r.token; localStorage.setItem('pu_token', r.token);
    enterGame(r.player);
  } catch (err) { $('login-error').textContent = err.message; }
});

function logout() {
  localStorage.removeItem('pu_token'); state.token = null; state.player = null;
  $('modal-login').classList.remove('hidden');
}

function enterGame(player) {
  $('modal-login').classList.add('hidden');
  if (state.betIndex >= state.config.bets.length) state.betIndex = 0;
  setPlayer(player);
  ui.win.textContent = fmt(player.pending);
  setMessage(player.freeSpins ? 'Pokračují tvé free spiny!' : `Vítej, ${player.name}! Hodně štěstí na útesu.`);
  renderLeaderboard();
  if (player.freeSpins) setTimeout(spin, 1200);
}

// ---------- Bubliny ----------
setInterval(() => {
  const b = document.createElement('span'); b.className = 'bubble';
  const size = 4 + Math.random() * 14;
  Object.assign(b.style, { width: `${size}px`, height: `${size}px`, left: `${Math.random() * 100}%`, animationDuration: `${8 + Math.random() * 10}s` });
  b.style.setProperty('--drift', `${(Math.random() - 0.5) * 120}px`);
  $('bubbles').append(b);
  b.addEventListener('animationend', () => b.remove());
}, 700);

// ---------- Start ----------
(async function init() {
  state.config = await api('GET', '/api/config');
  buildHelp();
  connectEvents();
  if (state.token) {
    try { enterGame((await api('GET', '/api/me')).player); return; } catch { logout(); }
  }
  $('modal-login').classList.remove('hidden');
  $('login-name').focus();
})();
