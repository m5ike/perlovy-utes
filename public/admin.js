import { renderSymbol } from './symbols.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => (n == null ? '–' : Math.round(n).toLocaleString('cs-CZ'));
const pct = (x, d = 2) => (x == null ? '–' : (100 * x).toFixed(d).replace('.', ',') + ' %');
const time = (t) => new Date(t).toLocaleTimeString('cs-CZ');
const dt = (t) => new Date(t).toLocaleString('cs-CZ');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LINE_COLORS = ['#e8222a', '#1f6fe0', '#1fa64a', '#f08a00', '#9b2fd1', '#00a6b4', '#d4148a', '#6b8e00', '#8a5a00'];

let KEY = sessionStorage.getItem('pu_admin_key') || '';
let META = null, ENGINE = null, PLAYERS = [];
let tab = 'overview', selPlayer = null, selRound = null;

async function api(method, path, body) {
  const res = await fetch(`/admin/api/${path}`, {
    method, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': KEY }, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { showLogin(data.error); throw new Error(data.error); }
  if (!res.ok) throw new Error(data.error || 'Chyba');
  return data;
}

// ---------- Přihlášení ----------
function showLogin(err) { $('app').classList.add('hidden'); $('login').classList.remove('hidden'); $('login-error').textContent = err || ''; }
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault(); KEY = $('key').value.trim();
  try { await start(); sessionStorage.setItem('pu_admin_key', KEY); } catch (err) { $('login-error').textContent = err.message; }
});
$('logout').addEventListener('click', () => { sessionStorage.removeItem('pu_admin_key'); KEY = ''; showLogin(); });

async function start() {
  META = await api('GET', 'meta');
  ENGINE = await api('GET', 'engine');
  $('login').classList.add('hidden'); $('app').classList.remove('hidden');
  initForms();
  show(tab);
}

// ---------- Navigace ----------
document.querySelectorAll('.nav > button[data-tab]').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
function show(t) {
  tab = t;
  document.querySelectorAll('.nav > button[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  document.querySelectorAll('[data-view]').forEach((s) => s.classList.toggle('hidden', s.dataset.view !== t));
  refresh(true);
}
const loaders = {
  overview: loadOverview, control: loadRules, players: loadPlayers, rounds: loadRounds,
  engine: loadEngine, sim: () => {}, rng: loadRng, audit: loadAudit, comms: () => {},
};
const LIVE = new Set(['overview', 'control', 'players', 'rounds', 'audit']);
async function refresh(first) {
  try { if (first || LIVE.has(tab)) await loaders[tab](first); } catch (e) { console.warn(e); }
}
setInterval(() => { if (KEY && !$('app').classList.contains('hidden') && !document.hidden) refresh(false); }, 3000);

function controlPill(enabled) {
  const el = $('control-state');
  el.className = `pill ${enabled ? 'on' : 'off'}`;
  el.textContent = enabled ? '● Řízení výsledků ZAPNUTO' : '○ Řízení výsledků vypnuto';
}

// ---------- Mini mřížka ----------
const IMG = {};
const img = (s) => (IMG[s] ||= renderSymbol(s, 96));
function miniGrid(grid, wins, size = 42) {
  const c = document.createElement('canvas'); c.width = size * 5 * 2; c.height = size * 3 * 2;
  c.style.width = `${size * 5}px`; c.style.height = `${size * 3}px`;
  const x = c.getContext('2d'); x.scale(2, 2);
  x.fillStyle = '#f1e3bf'; x.fillRect(0, 0, size * 5, size * 3);
  const cells = new Set((wins || []).flatMap((w) => w.cells.map(([r, k]) => `${r},${k}`)));
  grid.forEach((col, r) => col.forEach((sym, k) => {
    if (cells.has(`${r},${k}`)) { x.fillStyle = 'rgba(255,190,0,0.65)'; x.fillRect(r * size, k * size, size, size); }
    x.drawImage(img(sym), r * size + 2, k * size + 2, size - 4, size - 4);
  }));
  return c;
}

// ---------- Grafy (SVG, hover) ----------
const tip = $('tooltip');
function showTip(e, html) { tip.innerHTML = html; tip.classList.remove('hidden'); tip.style.left = `${e.clientX + 14}px`; tip.style.top = `${e.clientY + 14}px`; }
function hideTip() { tip.classList.add('hidden'); }
function niceMax(v) { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return Math.ceil(v / p) * p; }

function lineChart(el, points, series) {
  const W = 640, H = 220, L = 52, R = 12, T = 10, B = 26;
  if (!points.length) { el.innerHTML = '<p class="muted">Zatím žádná data – zahraj pár spinů.</p>'; return; }
  const max = niceMax(Math.max(...points.flatMap((p) => series.map((s) => p[s.key]))));
  const t0 = points[0].t, t1 = Math.max(points[points.length - 1].t, t0 + 60000);
  const X = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const Y = (v) => T + (1 - v / max) * (H - T - B);
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Vsazeno a vyplaceno za minutu">`;
  for (let i = 0; i <= 4; i++) { const v = (max / 4) * i, y = Y(v); svg += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="axis" x="${L - 6}" y="${y + 4}" text-anchor="end">${fmt(v)}</text>`; }
  for (let i = 0; i <= 4; i++) { const t = t0 + ((t1 - t0) / 4) * i; svg += `<text class="axis" x="${X(t)}" y="${H - 6}" text-anchor="middle">${new Date(t).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}</text>`; }
  for (const s of series) {
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p[s.key]).toFixed(1)}`).join('');
    svg += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`;
    if (points.length === 1) svg += `<circle cx="${X(points[0].t)}" cy="${Y(points[0][s.key])}" r="4" fill="${s.color}"/>`;
  }
  svg += `<line id="xh" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="#777" stroke-dasharray="3 3" visibility="hidden"/>`;
  svg += `<rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" id="hit"/></svg>`;
  el.innerHTML = svg;
  const s = el.querySelector('svg'), xh = s.querySelector('#xh');
  s.querySelector('#hit').addEventListener('mousemove', (e) => {
    const box = s.getBoundingClientRect();
    const t = t0 + (((e.clientX - box.left) * (W / box.width) - L) / (W - L - R)) * (t1 - t0);
    const p = points.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    xh.setAttribute('x1', X(p.t)); xh.setAttribute('x2', X(p.t)); xh.setAttribute('visibility', 'visible');
    showTip(e, `<b>${new Date(p.t).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}</b><br>${series.map((x) => `<i style="background:${x.color}"></i>${x.label}: ${fmt(p[x.key])}`).join('<br>')}<br>Spinů: ${fmt(p.spins)} · RTP ${p.wagered ? pct(p.won / p.wagered, 1) : '–'}`);
  });
  s.querySelector('#hit').addEventListener('mouseleave', () => { xh.setAttribute('visibility', 'hidden'); hideTip(); });
}

function barChart(el, bars, color = 'var(--s1)') {
  const W = 640, H = 220, L = 52, R = 12, T = 10, B = 40;
  const max = niceMax(Math.max(...bars.map((b) => b.value)));
  const bw = (W - L - R) / bars.length;
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Rozdělení výher">`;
  for (let i = 0; i <= 4; i++) { const v = (max / 4) * i, y = T + (1 - v / max) * (H - T - B); svg += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="axis" x="${L - 6}" y="${y + 4}" text-anchor="end">${v.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} %</text>`; }
  bars.forEach((b, i) => {
    const h = (b.value / max) * (H - T - B), x = L + i * bw + 1, y = H - B - h, w = bw - 2;
    const rr = Math.min(4, h, w / 2);
    if (h > 0.5) svg += `<path data-i="${i}" d="M${x},${H - B}V${y + rr}q0,-${rr} ${rr},-${rr}h${w - 2 * rr}q${rr},0 ${rr},${rr}V${H - B}Z" fill="${color}"/>`;
    svg += `<text class="axis" x="${x + (bw - 2) / 2}" y="${H - B + 14}" text-anchor="middle">${esc(b.label)}</text>`;
    svg += `<rect data-i="${i}" x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent"/>`;
  });
  svg += `<text class="axis" x="${(W + L) / 2}" y="${H - 4}" text-anchor="middle">výhra v kole (× sázka)</text></svg>`;
  el.innerHTML = svg;
  el.querySelectorAll('rect[data-i]').forEach((r) => {
    r.addEventListener('mousemove', (e) => { const b = bars[r.dataset.i]; showTip(e, `<b>${esc(b.label)}× sázka</b><br>${b.value.toFixed(3).replace('.', ',')} % kol (${fmt(b.count)})`); });
    r.addEventListener('mouseleave', hideTip);
  });
}

// ---------- Přehled ----------
async function loadOverview() {
  const o = await api('GET', 'overview');
  controlPill(o.controlEnabled);
  const tiles = [
    ['Online', fmt(o.online), `${fmt(o.activeSessions)} aktivních sezení`],
    ['Hráčů', fmt(o.players), ''],
    ['Vsazeno celkem', fmt(o.totals.wagered), `${fmt(o.totals.spins)} spinů`],
    ['Vyplaceno', fmt(o.totals.won), ''],
    ['GGR (vsazeno − vyplaceno)', fmt(o.totals.ggr), ''],
    ['Skutečné RTP', pct(o.totals.rtp), `profil ${o.settings.profile} %`],
    ['RTP za poslední hodinu', pct(o.lastHour.rtp), `${fmt(o.lastHour.spins)} spinů`],
    ['Hit rate kol', pct(o.hitRate, 1), `${fmt(o.rounds)} kol v paměti`],
    ['Kol s free spiny', fmt(o.fsRounds), ''],
    ['Řízená kola', fmt(o.controlledRounds), `${fmt(o.lastHour.controlled)} za hodinu`],
    ['Aktivní pravidla', fmt(o.activeRules), ''],
    ['Otevřená expozice', fmt(o.exposure), 'nevybrané výhry + FREE BANK'],
  ];
  $('ov-tiles').innerHTML = tiles.map(([l, v, s]) => `<div class="tile"><label>${l}</label><b>${v}</b>${s ? `<small>${s}</small>` : ''}</div>`).join('');
  // Souvislá minutová řada (minuty bez her = 0), jinak by čára spojovala mezery.
  const series = [];
  if (o.metrics.length) {
    const byT = new Map(o.metrics.map((m) => [m.t, m]));
    const end = Math.floor(Date.now() / 60000) * 60000;
    for (let t = Math.max(o.metrics[0].t, end - 119 * 60000); t <= end; t += 60000) series.push(byT.get(t) || { t, spins: 0, wagered: 0, won: 0, controlled: 0 });
  }
  lineChart($('ov-chart'), series, [{ key: 'wagered', label: 'Vsazeno', color: '#338ced' }, { key: 'won', label: 'Vyplaceno', color: '#e76624' }]);
  $('ov-biggest').innerHTML = o.biggest.map((r) => `<tr class="click" data-round="${r.id}"><td>${time(r.at)}</td><td>${esc(r.playerName)}</td><td class="r">${fmt(r.bet)}</td><td class="r">${fmt(r.win)}</td><td class="r">${r.x.toFixed(1)}</td><td>${r.controlled ? '<span class="tag ctrl">řízeno</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Žádná kola</td></tr>';
  $('ov-biggest').querySelectorAll('[data-round]').forEach((tr) => tr.addEventListener('click', () => { selRound = tr.dataset.round; show('rounds'); }));
}

// ---------- Řízení ----------
function playerOptions(sel, withEmpty) {
  const cur = sel.value;
  sel.innerHTML = (withEmpty ? '<option value="">všichni</option>' : '') + PLAYERS.map((p) => `<option value="${p.id}">${esc(p.name)}${p.online ? ' ●' : ''}</option>`).join('');
  if ([...sel.options].some((o) => o.value === cur)) sel.value = cur;
}
async function ensurePlayers() { PLAYERS = (await api('GET', 'players')).players; for (const s of [$('rf-player'), $('pre-player')]) playerOptions(s); playerOptions($('f-player'), true); }

function initForms() {
  const scopes = Object.entries(META.scopes).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('rf-scope').innerHTML = scopes; $('pre-scope').innerHTML = scopes;
  $('rf-type').innerHTML = Object.entries(META.ruleTypes).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('rf-scope').addEventListener('change', () => $('rf-player-wrap').classList.toggle('hidden', $('rf-scope').value !== 'session'));
  $('pre-scope').addEventListener('change', () => $('pre-player-wrap').classList.toggle('hidden', $('pre-scope').value !== 'session'));
  $('rf-type').addEventListener('change', renderParams);
  $('rule-form').addEventListener('input', preview);
  renderParams();

  $('presets').innerHTML = META.presets.map((p) => `<div class="preset"><span>${esc(p.label)}</span><button class="btn small" data-preset="${p.id}">Použít</button></div>`).join('');
  $('presets').querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await api('POST', 'rules/preset', { preset: b.dataset.preset, scope: $('pre-scope').value, playerId: $('pre-player').value });
      b.textContent = '✓'; setTimeout(() => (b.textContent = 'Použít'), 1200); loadRules();
    } catch (e) { alert(e.message); }
  }));

  $('rule-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target; $('rf-error').textContent = '';
    const params = {};
    f.querySelectorAll('[data-param]').forEach((i) => (params[i.dataset.param] = i.value));
    try {
      await api('POST', 'rules', { scope: f.scope.value, playerId: f.playerId.value, type: f.type.value, params, count: f.count.value, window: f.window.value, note: f.note.value });
      f.note.value = ''; loadRules();
    } catch (err) { $('rf-error').textContent = err.message; }
  });
  $('cancel-all').addEventListener('click', async () => { if (confirm('Zrušit všechna aktivní pravidla?')) { await api('POST', 'rules/cancelAll'); loadRules(); } });

  // Engine
  const profs = Object.entries(ENGINE.profiles).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('set-profile').innerHTML = profs; $('sim-profile').innerHTML = profs; $('strip-profile').innerHTML = profs;
  $('sim-linebet').innerHTML = ENGINE.lineBets.map((b) => `<option>${b}</option>`).join('');
  $('settings-form').addEventListener('submit', saveSettings);
  $('strip-profile').addEventListener('change', renderStrips);
  $('sim-form').addEventListener('submit', runSim);
  $('rng-reset').addEventListener('click', async () => { if (confirm('Vynulovat vzorek RNG?')) { await api('POST', 'rng/reset'); loadRng(); } });
  $('audit-filter').addEventListener('change', loadAudit);
  ['f-controlled', 'f-fs', 'f-minx', 'f-player'].forEach((id) => $(id).addEventListener('change', loadRounds));
  $('bc-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', 'broadcast', { message: e.target.message.value }); $('bc-msg').textContent = 'Odesláno.'; e.target.reset(); } catch (err) { $('bc-msg').textContent = err.message; }
  });
}

function renderParams() {
  const t = META.ruleTypes[$('rf-type').value];
  $('rf-params').innerHTML = Object.entries(t.params).map(([k, label]) => {
    if (k === 'symbol') return `<label>${label}<select data-param="symbol">${Object.entries(META.symbols).map(([s, v]) => `<option value="${s}">${esc(v.name)}</option>`).join('')}</select></label>`;
    if (k === 'stops') return `<label>${label}<input data-param="stops" placeholder="např. 0, 12, 5, 33, 20"></label>`;
    if (k === 'line') return `<label>${label}<select data-param="line"><option value="0">libovolná</option>${Array.from({ length: META.lines }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select></label>`;
    if (k === 'spins') return `<label>${label}<select data-param="spins">${t.label.includes('Hodnota') ? '' : '<option value="0">náhodně</option>'}${[5, 10, 15, 20, 25].map((v) => `<option>${v}</option>`).join('')}</select></label>`;
    return `<label>${label}<input data-param="${k}" type="number" step="any"></label>`;
  }).join('') || '<p class="muted">Bez parametrů.</p>';
  const f = $('rule-form');
  if (t.kind === 'steer') { f.count.value = 100; f.window.value = 100; }
  preview();
}
function preview() {
  const f = $('rule-form');
  const t = META.ruleTypes[f.type.value];
  const unit = t.kind === 'spin' || t.kind === 'steer' ? 'spinech' : 'pokusech';
  $('rf-preview').textContent = t.kind === 'steer'
    ? `Engine bude ${f.window.value} spinů držet RTP sezení kolem cíle.`
    : `Engine zajistí ${f.count.value}× „${t.label}“ v příštích ${f.window.value} ${unit} (náhodně rozložené).`;
}

async function loadRules(first) {
  if (first) await ensurePlayers();
  const { rules, controlEnabled } = await api('GET', 'rules');
  controlPill(controlEnabled);
  $('ctrl-notice').innerHTML = controlEnabled
    ? 'Řízení je <b>zapnuté</b>. Hráči vidí banner testovacího režimu a každé řízené kolo je u nich označené a zapsané v auditu.'
    : 'Řízení je <b>vypnuté</b>, takže pravidla se neuplatní. Zapneš ho v sekci Engine (pokud to server povoluje přes ENGINE_CONTROL).';
  $('rules').innerHTML = rules.map((r) => {
    const done = r.count - r.remaining;
    const prog = META.ruleTypes[r.type].kind === 'steer' ? (r.window - r.left) / r.window : done / r.count;
    const st = r.active ? '<span class="tag good">aktivní</span>' : r.endReason?.startsWith('splněno') ? '<span class="tag mut">splněno</span>' : `<span class="tag crit">${esc(r.endReason || 'ukončeno')}</span>`;
    return `<tr><td>${r.id}</td><td>${st}</td><td>${esc(META.scopes[r.scope])}${r.playerName ? `<br><span class="muted">${esc(r.playerName)}</span>` : ''}</td>
      <td>${esc(r.description)}${r.note && r.note !== r.description ? `<br><span class="muted">${esc(r.note)}</span>` : ''}${r.lastError ? `<br><span class="muted">${esc(r.lastError)}</span>` : ''}</td>
      <td>${META.ruleTypes[r.type].kind === 'steer' ? `${r.window - r.left}/${r.window} spinů` : `${done}/${r.count} · okno ${r.window - r.left}/${r.window}`}<div class="bar"><i style="width:${Math.min(100, prog * 100)}%"></i></div></td>
      <td class="r">${r.fired}</td><td class="r">${r.failed}</td><td>${time(r.createdAt)}</td>
      <td>${r.active ? `<button class="btn small" data-cancel="${r.id}">Zrušit</button>` : ''}</td></tr>`;
  }).join('') || '<tr><td colspan="9" class="muted">Žádná pravidla</td></tr>';
  $('rules').querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', async () => { await api('POST', 'rules/cancel', { id: Number(b.dataset.cancel) }); loadRules(); }));
}

// ---------- Hráči ----------
async function loadPlayers() {
  await ensurePlayers();
  $('players').innerHTML = PLAYERS.map((p) => {
    const s = p.session;
    const status = p.blocked ? '<span class="tag crit">blokován</span>' : p.online ? '<span class="tag good">online</span>' : '<span class="tag mut">offline</span>';
    return `<tr class="click ${p.id === selPlayer ? 'sel' : ''}" data-id="${p.id}"><td>${esc(p.name)}${p.inFreeSpins ? ' <span class="tag ctrl">free spiny</span>' : ''}</td><td>${status}</td>
      <td class="r">${fmt(p.credits)}</td><td class="r">${s.durationMin.toFixed(0)}</td><td class="r">${fmt(s.spins)}</td><td class="r">${fmt(s.wagered)}</td><td class="r">${fmt(s.won)}</td>
      <td class="r">${pct(s.rtp, 1)}</td><td class="r">${s.net >= 0 ? '+' : ''}${fmt(s.net)}</td><td class="r">${p.activeRules || ''}</td></tr>`;
  }).join('') || '<tr><td colspan="10" class="muted">Žádní hráči</td></tr>';
  $('players').querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => { selPlayer = tr.dataset.id; loadPlayerDetail(); loadPlayers(); }));
  if (selPlayer && !$('player-detail').contains(document.activeElement)) loadPlayerDetail();
}

async function loadPlayerDetail() {
  const d = await api('GET', `player?id=${selPlayer}`);
  const p = d.player, s = p.session, box = $('player-detail');
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="card-head"><h3>${esc(p.name)} – detail sezení</h3><span class="muted">sezení ${esc(s.id)} · od ${dt(s.startedAt)}</span></div>
    <div class="grid2">
      <div class="kv">
        <span>Kredit</span><b>${fmt(p.credits)}</b><span>Nevybraná výhra</span><b>${fmt(p.pending)}</b>
        <span>Free spiny</span><b>${p.fs ? `${p.fs.left}/${p.fs.total} · bank ${fmt(p.fs.bank)}` : p.fsPick ? 'čeká na výběr mušle' : '–'}</b>
        <span>Poslední sázka</span><b>${p.lines || '–'} linií × ${fmt(p.lineBet)}</b>
        <span>Délka sezení</span><b>${s.durationMin.toFixed(1)} min</b><span>Spinů / kol</span><b>${fmt(s.spins)} / ${fmt(s.rounds)}</b>
        <span>Vsazeno / vyhráno</span><b>${fmt(s.wagered)} / ${fmt(s.won)}</b><span>RTP sezení</span><b>${pct(s.rtp, 1)}</b>
        <span>Bilance sezení</span><b>${s.net >= 0 ? '+' : ''}${fmt(s.net)}</b><span>Řízená kola v sezení</span><b>${fmt(s.controlled)}</b>
        <span>Největší výhra</span><b>${fmt(s.biggestWin)}</b><span>Celkem (lifetime)</span><b>${fmt(p.stats.spins)} spinů · RTP ${pct(p.stats.rtp, 1)}</b>
        <span>Limity hráče</span><b>ztráta ${fmt(p.limits.lossLimit || 0)} · ${p.limits.sessionMinutes || 0} min · max sázka ${fmt(p.limits.maxBet || 0)}</b>
      </div>
      <div>
        <div class="actions">
          <label class="muted">Částka<input id="pa-amount" type="number" value="1000"></label>
          <button class="btn" data-act="credit">Připsat (+/−)</button>
          <button class="btn" data-act="setBalance">Nastavit zůstatek</button>
        </div>
        <div class="actions">
          ${p.blocked ? '<button class="btn" data-act="unblock">Odblokovat</button>' : '<button class="btn danger" data-act="block">Zablokovat</button>'}
          <button class="btn" data-act="resetSession">Nové sezení</button>
          <button class="btn" data-act="collect">Vybrat výhru</button>
          ${p.inFreeSpins ? '<button class="btn" data-act="endFreeSpins">Ukončit free spiny</button>' : ''}
        </div>
        <div class="actions">
          <label class="muted">Předvolba pro toto sezení<select id="pa-preset">${META.presets.map((x) => `<option value="${x.id}">${esc(x.label)}</option>`).join('')}</select></label>
          <button class="btn primary" id="pa-preset-go">Použít</button>
        </div>
        <p class="error" id="pa-err"></p>
      </div>
    </div>
    <h3>Pravidla sezení</h3>
    <table class="t"><tbody>${d.rules.map((r) => `<tr><td>#${r.id}</td><td>${esc(r.description)}</td><td>${r.active ? '<span class="tag good">aktivní</span>' : `<span class="tag mut">${esc(r.endReason)}</span>`}</td><td class="r">${r.fired}/${r.count}</td></tr>`).join('') || '<tr><td class="muted">Žádná</td></tr>'}</tbody></table>
    <h3 style="margin-top:14px">Poslední kola</h3>
    <table class="t"><thead><tr><th>Čas</th><th class="r">Sázka</th><th class="r">Výhra</th><th class="r">×</th><th class="r">FS</th><th></th></tr></thead><tbody>${d.rounds.slice(0, 15).map((r) => `<tr class="click" data-round="${r.id}"><td>${time(r.at)}</td><td class="r">${fmt(r.bet)}</td><td class="r">${fmt(r.win)}</td><td class="r">${r.x.toFixed(1)}</td><td class="r">${r.fsSpins || ''}</td><td>${r.controlled ? '<span class="tag ctrl">řízeno</span>' : ''}</td></tr>`).join('')}</tbody></table>
    <h3 style="margin-top:14px">Předchozí sezení</h3>
    <table class="t"><thead><tr><th>Začátek</th><th class="r">Min</th><th class="r">Spinů</th><th class="r">Vsazeno</th><th class="r">Vyhráno</th></tr></thead><tbody>${d.pastSessions.slice(0, 10).map((x) => `<tr><td>${dt(x.startedAt)}</td><td class="r">${((x.endedAt - x.startedAt) / 60000).toFixed(0)}</td><td class="r">${fmt(x.spins)}</td><td class="r">${fmt(x.wagered)}</td><td class="r">${fmt(x.won)}</td></tr>`).join('') || '<tr><td class="muted" colspan="5">Žádná</td></tr>'}</tbody></table>`;
  box.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
    const act = b.dataset.act;
    if (['block', 'setBalance', 'endFreeSpins'].includes(act) && !confirm(`Opravdu provést „${b.textContent}“?`)) return;
    try { await api('POST', 'player/action', { id: p.id, action: act, amount: $('pa-amount').value }); loadPlayerDetail(); loadPlayers(); }
    catch (e) { $('pa-err').textContent = e.message; }
  }));
  $('pa-preset-go').addEventListener('click', async () => {
    try { await api('POST', 'rules/preset', { preset: $('pa-preset').value, scope: 'session', playerId: p.id }); loadPlayerDetail(); }
    catch (e) { $('pa-err').textContent = e.message; }
  });
  box.querySelectorAll('[data-round]').forEach((tr) => tr.addEventListener('click', () => { selRound = tr.dataset.round; show('rounds'); }));
}

// ---------- Kola ----------
async function loadRounds(first) {
  if (first) await ensurePlayers();
  const q = new URLSearchParams({ limit: 150 });
  if ($('f-controlled').checked) q.set('controlled', '1');
  if ($('f-fs').checked) q.set('fs', '1');
  if ($('f-minx').value) q.set('minX', $('f-minx').value);
  if ($('f-player').value) q.set('player', $('f-player').value);
  const d = await api('GET', `rounds?${q}`);
  $('f-count').textContent = `${fmt(d.total)} kol`;
  $('rounds').innerHTML = d.rounds.map((r) => `<tr class="click ${r.id === selRound ? 'sel' : ''}" data-id="${r.id}"><td>${time(r.at)}</td><td>${esc(r.playerName)}</td><td class="r">${fmt(r.bet)}</td><td>${r.lines}×${fmt(r.lineBet)}</td>
    <td class="r">${fmt(r.win)}</td><td class="r">${r.x.toFixed(1)}</td><td class="r">${r.fsSpins || ''}</td>
    <td>${r.controlled ? '<span class="tag ctrl">řízeno</span>' : ''}${r.capped ? '<span class="tag crit">max</span>' : ''}${r.state === 'open' ? '<span class="tag mut">otevřené</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Žádná kola</td></tr>';
  $('rounds').querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => { selRound = tr.dataset.id; loadRounds(); loadRound(); }));
  if (first && selRound) loadRound();
}
async function loadRound() {
  const { round: r } = await api('GET', `round?id=${encodeURIComponent(selRound)}`);
  const box = $('round-detail');
  box.innerHTML = `<h3>Kolo ${esc(r.id)}</h3>
    <div class="kv"><span>Hráč</span><b>${esc(r.playerName)} (sezení ${esc(r.sessionId)})</b><span>Čas</span><b>${dt(r.startedAt)}${r.endedAt ? ` – ${time(r.endedAt)}` : ' (otevřené)'}</b>
    <span>Profil RTP</span><b>${r.profile} %</b><span>Sázka</span><b>${fmt(r.bet)} = ${r.lines} linií × ${fmt(r.lineBet)}</b>
    <span>Výhra základ / free / celkem</span><b>${fmt(r.baseWin)} / ${fmt(r.fsWin)} / ${fmt(r.win)}</b>
    <span>Kredit před / po</span><b>${fmt(r.balanceBefore)} / ${r.balanceAfter == null ? '…' : fmt(r.balanceAfter)}</b>
    <span>Max. výhra dosažena</span><b>${r.capped ? 'ano' : 'ne'}</b></div>
    ${r.controlled.length ? `<div class="notice" style="margin-top:10px"><b>Řízené kolo</b><br>${r.controlled.map((c) => `${esc(c.phase)}: pravidlo #${c.ruleId} – ${esc(c.description)}${c.attempts ? ` (nalezeno po ${fmt(c.attempts)} pokusech)` : ''}`).join('<br>')}</div>` : ''}
    <div id="rd-spins"></div>
    ${r.shells.length ? `<h3>Mušle</h3>${r.shells.map((s) => `<p>Vybrána ${s.index + 1}. mušle → <b>${s.value}</b> free spinů (obsah: ${s.options.join(', ')})${s.controlled ? ' <span class="tag ctrl">řízeno</span>' : ''}</p>`).join('')}` : ''}
    ${r.gamble.length ? `<h3>Riskování</h3>${r.gamble.map((g) => `<p>${fmt(g.stake)} → ${g.won ? `<b>výhra ${fmt(g.stake * 2)}</b>` : 'prohra'}${g.controlled ? ' <span class="tag ctrl">řízeno</span>' : ''}</p>`).join('')}` : ''}`;
  const sp = box.querySelector('#rd-spins');
  r.spins.slice(0, 40).forEach((s, i) => {
    const w = document.createElement('div'); w.className = 'spin-grid';
    w.append(miniGrid(s.grid, s.wins));
    const lines = s.wins.filter((x) => x.type === 'line').map((x) => `L${x.line + 1} ${x.count}×${META.symbols[x.symbol].short}${x.wild ? ' (W×2)' : ''} = ${fmt(x.amount)}`).join(', ');
    w.insertAdjacentHTML('beforeend', `<div><b>${s.kind === 'base' ? 'Základní spin' : `Free spin ${i}`}</b> · výhra ${fmt(s.win)}${s.controlled ? ' <span class="tag ctrl">řízeno</span>' : ''}<br>stopy [${s.stops.join(', ')}]${lines ? `<br>${esc(lines)}` : ''}</div>`);
    sp.append(w);
  });
  if (r.spins.length > 40) sp.insertAdjacentHTML('beforeend', `<p class="muted">… a dalších ${r.spins.length - 40} spinů</p>`);
}

// ---------- Engine ----------
async function loadEngine() {
  ENGINE = await api('GET', 'engine');
  const s = ENGINE.settings, f = $('settings-form');
  for (const k of ['profile', 'maxTotalBet', 'maxWin', 'gambleMaxSteps', 'realityCheckMin', 'refillCooldownMin', 'announcement']) f[k].value = s[k];
  for (const k of ['gambleEnabled', 'controlEnabled', 'maintenance']) f[k].checked = !!s[k];
  f.controlEnabled.disabled = !ENGINE.controlAllowed;
  controlPill(s.controlEnabled && ENGINE.controlAllowed);
  const prof = ENGINE.profiles[s.profile];
  $('engine-info').innerHTML = `<h3>Detail enginu</h3><div class="kv">
    <span>Hra</span><b>${esc(ENGINE.name)} (${esc(ENGINE.gameId)}) v${ENGINE.version}</b>
    <span>Mřížka</span><b>${ENGINE.reels} válců × ${ENGINE.rows} řady</b>
    <span>Linie</span><b>${ENGINE.lines.length} (aktivní ${ENGINE.lineOptions.join('/')})</b>
    <span>Sázka na linii</span><b>${ENGINE.lineBets.join(', ')}</b>
    <span>Max. sázka / výhra (strop enginu)</span><b>${fmt(ENGINE.limits.maxTotalBet)} / ${fmt(ENGINE.limits.maxWin)}</b>
    <span>Wild</span><b>nahrazuje vše kromě scatteru, výhra ×${ENGINE.wildMult}</b>
    <span>Free spiny</span><b>mušle ${ENGINE.shellValues.join('/')} · výhry ×${ENGINE.freeSpinsMult} · FREE BANK · opakovatelné</b>
    <span>Riskování</span><b>50 %, max. ${ENGINE.gambleMaxSteps}×</b>
    <span>Aktivní profil</span><b>${prof.label} · délky pásů ${prof.lengths.join(', ')}</b>
    <span>Cyklus kombinací</span><b>${fmt(prof.cycle)}</b>
    <span>RNG</span><b>${esc(ENGINE.rng.algorithm)}</b>
    <span>Hledání řízených výsledků</span><b>${esc(ENGINE.rng.search)}</b>
    <span>Řízení výsledků</span><b>${ENGINE.controlAllowed ? (s.controlEnabled ? 'zapnuto' : 'vypnuto') : 'zakázáno serverem (ENGINE_CONTROL=0)'}</b>
    ${prof.sim ? `<span>Poslední simulace</span><b>RTP ${pct(prof.sim.rtp)} ± ${pct(prof.sim.ci95)} (${fmt(prof.sim.spins)} kol)</b>` : ''}
  </div>`;
  $('engine-paytable').innerHTML = `<div class="paytable">${Object.entries(ENGINE.symbols).map(([k, v]) => {
    const c = renderSymbol(k, 92);
    return `<div class="pt" data-sym="${k}"><span class="ph"></span><div><b>${esc(v.name)}</b>${v.wild ? ' <span class="tag ctrl">wild</span>' : ''}${v.scatter ? ' <span class="tag ctrl">scatter</span>' : ''}<br><span class="muted">${Object.entries(v.pays).sort((a, b) => b[0] - a[0]).map(([n, m]) => `${n}× ${fmt(m)}`).join(' · ')}</span></div></div>`;
  }).join('')}</div>`;
  $('engine-paytable').querySelectorAll('.pt').forEach((el) => el.querySelector('.ph').replaceWith(renderSymbolSized(el.dataset.sym)));
  $('engine-lines').innerHTML = '';
  ENGINE.lines.forEach((line, i) => {
    const c = document.createElement('canvas'); c.width = 110; c.height = 70;
    const x = c.getContext('2d'); x.fillStyle = '#2a2a2a'; x.fillRect(0, 0, 110, 70);
    for (let r = 0; r < 5; r++) for (let k = 0; k < 3; k++) { x.fillStyle = line[r] === k ? LINE_COLORS[i] : '#3a3a3a'; x.fillRect(r * 21 + 3, k * 21 + 4, 18, 18); }
    x.fillStyle = '#fff'; x.font = 'bold 12px sans-serif'; x.fillText(String(i + 1), 4, 68);
    $('engine-lines').append(c);
  });
  if (!$('strip-profile').dataset.init) { $('strip-profile').value = s.profile; $('strip-profile').dataset.init = '1'; }
  renderStrips();
}
function renderSymbolSized(sym) { const c = renderSymbol(sym, 92); c.style.width = '46px'; c.style.height = '46px'; c.style.background = '#f1e3bf'; c.style.borderRadius = '6px'; return c; }
function renderStrips() {
  const p = ENGINE.profiles[$('strip-profile').value];
  const syms = Object.keys(ENGINE.symbols);
  $('engine-strips').innerHTML = `
    <table class="t"><thead><tr><th>Symbol</th>${p.counts.map((_, i) => `<th class="r">Válec ${i + 1}</th>`).join('')}</tr></thead><tbody>
    ${syms.map((s) => `<tr><td>${esc(ENGINE.symbols[s].name)}</td>${p.counts.map((c) => `<td class="r">${c[s] || 0}</td>`).join('')}</tr>`).join('')}
    <tr><td><b>Délka pásu</b></td>${p.lengths.map((l) => `<td class="r"><b>${l}</b></td>`).join('')}</tr></tbody></table>
    <div class="strips" style="margin-top:12px">${p.strips.map((st, i) => `<div class="strip"><b>Válec ${i + 1}</b><ol start="0">${st.map((s) => `<li><b>${esc(ENGINE.symbols[s].short)}</b></li>`).join('')}</ol></div>`).join('')}</div>`;
}
async function saveSettings(e) {
  e.preventDefault();
  const f = e.target;
  const body = { profile: f.profile.value, maxTotalBet: Number(f.maxTotalBet.value), maxWin: Number(f.maxWin.value), gambleEnabled: f.gambleEnabled.checked,
    gambleMaxSteps: Number(f.gambleMaxSteps.value), realityCheckMin: Number(f.realityCheckMin.value), refillCooldownMin: Number(f.refillCooldownMin.value),
    maintenance: f.maintenance.checked, announcement: f.announcement.value };
  if (ENGINE.controlAllowed) body.controlEnabled = f.controlEnabled.checked;
  try { await api('POST', 'settings', body); $('settings-msg').textContent = 'Uloženo – hráčům se změna projeví okamžitě.'; loadEngine(); }
  catch (err) { $('settings-msg').textContent = err.message; }
}

// ---------- Simulátor ----------
async function runSim(e) {
  e.preventDefault();
  const f = e.target;
  $('sim-result').innerHTML = '<div class="card"><p class="muted">Simuluji…</p></div>';
  try {
    const r = await api('POST', 'simulate', { profile: f.profile.value, lines: f.lines.value, lineBet: f.lineBet.value, spins: f.spins.value });
    const bars = r.histogram.map((h, i) => ({ label: h.to == null ? `${h.from}+` : i === 0 ? '0' : i === 1 ? '<1' : `${h.from}–${h.to}`, value: (100 * h.count) / r.spins, count: h.count }));
    $('sim-result').innerHTML = `
      <div class="tiles">
        <div class="tile"><label>RTP</label><b>${pct(r.rtp)}</b><small>95% interval ± ${pct(r.ci95)}</small></div>
        <div class="tile"><label>Základní hra</label><b>${pct(r.baseRtp)}</b></div>
        <div class="tile"><label>Free spiny</label><b>${pct(r.fsRtp)}</b></div>
        <div class="tile"><label>Hit rate kol</label><b>${pct(r.hitRate, 1)}</b></div>
        <div class="tile"><label>Free spiny</label><b>1 z ${fmt(r.fsFrequency)}</b><small>průměrně ${r.avgFsSpins.toFixed(1)} spinů</small></div>
        <div class="tile"><label>Volatilita (σ)</label><b>${r.volatility.toFixed(1).replace('.', ',')}</b></div>
        <div class="tile"><label>Max. výhra</label><b>${fmt(r.maxWinX)}×</b><small>${fmt(r.capped)} kol na stropu</small></div>
        <div class="tile"><label>Kol / čas</label><b>${fmt(r.spins)}</b><small>${fmt(r.ms)} ms</small></div>
      </div>
      <div class="grid2">
        <div class="card"><h3>Rozdělení výher v kole (% kol)</h3><div class="chart" id="sim-hist"></div></div>
        <div class="card"><h3>Podíl symbolů na RTP (základní hra)</h3><table class="t"><tbody>${Object.entries(r.bySymbol).sort((a, b) => b[1] - a[1]).map(([s, v]) => `<tr><td>${esc(ENGINE.symbols[s].name)}</td><td class="r">${pct(v)}</td><td style="width:50%"><div class="bar"><i style="width:${(v / Math.max(...Object.values(r.bySymbol))) * 100}%"></i></div></td></tr>`).join('')}</tbody></table></div>
      </div>`;
    barChart($('sim-hist'), bars);
  } catch (err) { $('sim-result').innerHTML = `<div class="card error">${esc(err.message)}</div>`; }
}

// ---------- RNG ----------
async function loadRng() {
  const d = await api('GET', 'rng');
  const entries = Object.entries(d);
  $('rng').innerHTML = entries.length ? entries.map(([profile, reels]) => `<h3>Profil ${profile} %</h3>
    <table class="t"><thead><tr><th>Válec</th><th class="r">Vzorků</th><th class="r">χ²</th><th class="r">df</th><th class="r">p-hodnota</th><th>Hodnocení</th></tr></thead><tbody>
    ${reels.map((r, i) => {
      const small = r.samples < r.counts.length * 5;
      const verdict = small ? '<span class="tag mut">malý vzorek</span>' : r.p < 0.01 ? '<span class="tag crit">⚠ podezřelé</span>' : '<span class="tag good">✓ v pořádku</span>';
      return `<tr><td>${i + 1}</td><td class="r">${fmt(r.samples)}</td><td class="r">${r.chi2.toFixed(1)}</td><td class="r">${r.df}</td><td class="r">${r.p.toFixed(3)}</td><td>${verdict}</td></tr>`;
    }).join('')}</tbody></table>`).join('') : '<p class="muted">Zatím žádné vzorky.</p>';
}

// ---------- Audit ----------
async function loadAudit() {
  const f = $('audit-filter').value;
  const { audit } = await api('GET', `audit${f ? `?action=${encodeURIComponent(f)}` : ''}`);
  $('audit').innerHTML = audit.map((a) => `<tr><td>${dt(a.at)}</td><td>${esc(a.by)}</td><td>${esc(a.action)}</td><td><code>${esc(JSON.stringify(a.data))}</code></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Prázdné</td></tr>';
}

// ---------- Start ----------
if (KEY) start().catch(() => showLogin()); else showLogin();
