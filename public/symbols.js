// Retro symboly ve stylu staré herny – kreslené procedurálně (žádné obrázky).
const TAU = Math.PI * 2;

function pearl(ctx, x, y, r, c1, c2, c3) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  g.addColorStop(0, c1); g.addColorStop(0.45, c2); g.addColorStop(1, c3);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.beginPath(); ctx.ellipse(x - r * 0.35, y - r * 0.42, r * 0.22, r * 0.12, -0.6, 0, TAU); ctx.fill();
}

// Tištěný vzhled: tlustý obrys + posunutý stín (jako staré polepy válců).
function bevelText(ctx, s, text, fill, edge, size, y = 0.52, font = 'Georgia, "Times New Roman", serif') {
  ctx.font = `900 ${size}px ${font}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillText(text, s / 2 + s * 0.025, s * y + s * 0.03);
  ctx.lineWidth = s * 0.06; ctx.strokeStyle = edge; ctx.strokeText(text, s / 2, s * y);
  const g = ctx.createLinearGradient(0, s * (y - 0.2), 0, s * (y + 0.2));
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.18, fill); g.addColorStop(1, shade(fill));
  ctx.fillStyle = g; ctx.fillText(text, s / 2, s * y);
}
function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.round(v * 0.55));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function card(ctx, s, text, fill, edge, critter) {
  critter?.(ctx, s);
  bevelText(ctx, s, text, fill, edge, text.length > 1 ? s * 0.5 : s * 0.62, 0.5);
}

// Drobní mořští tvorové za písmeny (silueta).
const critters = {
  bubbles(ctx, s, c) { ctx.fillStyle = c; [[0.22, 0.25, 0.05], [0.8, 0.3, 0.04], [0.75, 0.78, 0.06], [0.2, 0.8, 0.035]].forEach(([x, y, r]) => { ctx.beginPath(); ctx.arc(s * x, s * y, s * r, 0, TAU); ctx.fill(); }); },
  waves(ctx, s, c) { ctx.strokeStyle = c; ctx.lineWidth = s * 0.03; for (let k = 0; k < 2; k++) { ctx.beginPath(); for (let x = 0; x <= 1; x += 0.05) ctx.lineTo(s * (0.1 + x * 0.8), s * (0.82 + k * 0.07) + Math.sin(x * 12) * s * 0.02); ctx.stroke(); } },
};

const DRAW = {
  WILD(ctx, s) {
    // černá perla s nápisem WILD na zlatém medailonu
    ctx.fillStyle = '#5a1010'; ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.46, 0, TAU); ctx.fill();
    const ring = ctx.createLinearGradient(0, 0, s, s); ring.addColorStop(0, '#fff1b0'); ring.addColorStop(0.5, '#d49a2a'); ring.addColorStop(1, '#7a4a08');
    ctx.strokeStyle = ring; ctx.lineWidth = s * 0.06; ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.43, 0, TAU); ctx.stroke();
    pearl(ctx, s / 2, s * 0.44, s * 0.27, '#d9e2f0', '#2d3445', '#000');
    ctx.globalCompositeOperation = 'overlay';
    const g = ctx.createLinearGradient(s * 0.25, s * 0.2, s * 0.75, s * 0.7);
    g.addColorStop(0, 'rgba(255,60,200,0.6)'); g.addColorStop(0.5, 'rgba(60,255,200,0.4)'); g.addColorStop(1, 'rgba(60,120,255,0.6)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s / 2, s * 0.44, s * 0.27, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    bevelText(ctx, s, 'WILD', '#ffd34d', '#3b1500', s * 0.22, 0.78, '"Arial Black", Impact, sans-serif');
  },
  SCATTER(ctx, s) {
    const cx = s / 2, cy = s * 0.6, R = s * 0.4;
    ctx.fillStyle = '#e9a7bd'; ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.95, R * 0.36, 0, 0, Math.PI); ctx.fill();
    for (let i = 0; i < 9; i++) {
      const a0 = Math.PI + (i / 9) * Math.PI, a1 = Math.PI + ((i + 1) / 9) * Math.PI;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a1); ctx.closePath();
      const g = ctx.createLinearGradient(cx, cy - R, cx, cy); g.addColorStop(0, i % 2 ? '#ffe6ef' : '#ffd0e0'); g.addColorStop(1, '#c76a89');
      ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#8c2f50'; ctx.lineWidth = s * 0.012; ctx.stroke();
    }
    pearl(ctx, cx, cy - s * 0.03, s * 0.12, '#cfd6e6', '#252b39', '#000');
    bevelText(ctx, s, 'BONUS', '#ff6aa8', '#3d0018', s * 0.17, 0.86, '"Arial Black", Impact, sans-serif');
  },
  WHEEL(ctx, s) {
    const cx = s / 2, cy = s / 2, R = s * 0.3;
    ctx.save(); ctx.translate(cx, cy);
    ctx.strokeStyle = '#6b3a12'; ctx.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      ctx.rotate(TAU / 8);
      ctx.lineWidth = s * 0.05; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -R * 1.45); ctx.stroke();
      ctx.fillStyle = '#a8662a'; ctx.beginPath(); ctx.ellipse(0, -R * 1.42, s * 0.04, s * 0.06, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
    const g = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.2, cx, cy, R * 1.1);
    g.addColorStop(0, '#d79a55'); g.addColorStop(1, '#6b3a12');
    ctx.strokeStyle = g; ctx.lineWidth = s * 0.09; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#f2c14e'; ctx.beginPath(); ctx.arc(cx, cy, s * 0.07, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#7a4a08'; ctx.lineWidth = s * 0.015; ctx.stroke();
  },
  ACE: (ctx, s) => card(ctx, s, 'A', '#e0342b', '#2a0503', (c, z) => critters.bubbles(c, z, 'rgba(255,120,100,0.25)')),
  KING: (ctx, s) => card(ctx, s, 'K', '#2f7de1', '#03163a', (c, z) => critters.waves(c, z, 'rgba(120,180,255,0.3)')),
  QUEEN: (ctx, s) => card(ctx, s, 'Q', '#9b3fd1', '#1d0630', (c, z) => critters.bubbles(c, z, 'rgba(210,150,255,0.25)')),
  JACK: (ctx, s) => card(ctx, s, 'J', '#e8a21c', '#2f1800', (c, z) => critters.waves(c, z, 'rgba(255,210,120,0.3)')),
  TEN: (ctx, s) => card(ctx, s, '10', '#2fae5a', '#03250f', (c, z) => critters.bubbles(c, z, 'rgba(120,255,160,0.22)')),
  NINE: (ctx, s) => card(ctx, s, '9', '#e05a9a', '#2e0518', (c, z) => critters.waves(c, z, 'rgba(255,140,190,0.3)')),
};

export const SYMBOL_IDS = Object.keys(DRAW);

export function renderSymbol(id, size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  DRAW[id](c.getContext('2d'), size);
  return c;
}

export function drawShell(canvas, state, label) {
  const ctx = canvas.getContext('2d'), s = canvas.width;
  ctx.clearRect(0, 0, s, s);
  const cx = s / 2, cy = s * 0.62, R = s * 0.4;
  if (state !== 'closed') {
    ctx.fillStyle = '#d58aa5'; ctx.beginPath(); ctx.ellipse(cx, cy, R, R * 0.38, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#5c1d36'; ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.75, R * 0.24, 0, 0, TAU); ctx.fill();
    if (state === 'pearl') pearl(ctx, cx, cy - s * 0.04, s * 0.12, '#cfd6e6', '#252b39', '#000');
    ctx.save(); ctx.translate(cx, cy - R * 0.6); ctx.scale(1, 0.5);
  } else { ctx.save(); ctx.translate(cx, cy); ctx.scale(1, 0.9); }
  for (let i = 0; i < 9; i++) {
    const a0 = Math.PI + (i / 9) * Math.PI, a1 = Math.PI + ((i + 1) / 9) * Math.PI;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a0, a1); ctx.closePath();
    ctx.fillStyle = i % 2 ? '#ffe0eb' : '#ffc6da'; ctx.fill();
    ctx.strokeStyle = '#8c2f50'; ctx.lineWidth = s * 0.012; ctx.stroke();
  }
  ctx.restore();
  if (state === 'closed') { ctx.fillStyle = '#e79ab6'; ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.98, R * 0.18, 0, 0, Math.PI); ctx.fill(); }
  if (label) {
    ctx.font = `900 ${s * 0.2}px "Arial Black", Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = s * 0.04; ctx.strokeStyle = '#2a0010'; ctx.strokeText(label, cx, s * 0.3);
    ctx.fillStyle = '#ffd34d'; ctx.fillText(label, cx, s * 0.3);
  }
}
