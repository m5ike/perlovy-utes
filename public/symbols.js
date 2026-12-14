// Procedurálně kreslené symboly (žádné externí obrázky).
// Každý symbol se vykreslí jednou do offscreen canvasu a pak se jen kopíruje.

const TAU = Math.PI * 2;

function pearl(ctx, x, y, r, c1, c2, c3) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  g.addColorStop(0, c1); g.addColorStop(0.45, c2); g.addColorStop(1, c3);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  // lesk
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(x - r * 0.35, y - r * 0.42, r * 0.22, r * 0.13, -0.6, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath(); ctx.arc(x + r * 0.35, y + r * 0.4, r * 0.12, 0, TAU); ctx.fill();
}

function label(ctx, s, text, color, stroke) {
  ctx.font = `900 ${s * 0.17}px "Avenir Next", system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = s * 0.04; ctx.strokeStyle = stroke; ctx.lineJoin = 'round';
  ctx.strokeText(text, s / 2, s * 0.84);
  ctx.fillStyle = color; ctx.fillText(text, s / 2, s * 0.84);
}

function glow(ctx, s, color) {
  const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.05, s / 2, s / 2, s * 0.5);
  g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
}

function gem(ctx, s, sides, rot, base, light, dark) {
  const cx = s / 2, cy = s * 0.5, R = s * 0.34, r = R * 0.55;
  const pts = (rad) => Array.from({ length: sides }, (_, i) => {
    const a = rot + (i / sides) * TAU;
    return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad];
  });
  const outer = pts(R), inner = pts(r);
  // fazety
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    ctx.beginPath();
    ctx.moveTo(...outer[i]); ctx.lineTo(...outer[j]); ctx.lineTo(...inner[j]); ctx.lineTo(...inner[i]); ctx.closePath();
    const t = (Math.sin(rot + (i / sides) * TAU - 1) + 1) / 2;
    ctx.fillStyle = t > 0.6 ? light : t > 0.3 ? base : dark;
    ctx.fill();
  }
  ctx.beginPath(); inner.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.closePath();
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, light); g.addColorStop(1, base);
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = s * 0.012;
  ctx.beginPath(); outer.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.closePath(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.beginPath(); ctx.arc(cx - r * 0.35, cy - r * 0.4, s * 0.025, 0, TAU); ctx.fill();
}

const DRAW = {
  WILD(ctx, s) {
    glow(ctx, s, 'rgba(255,210,90,0.55)');
    // paprsky
    ctx.save(); ctx.translate(s / 2, s * 0.44);
    ctx.fillStyle = 'rgba(255,230,150,0.35)';
    for (let i = 0; i < 12; i++) { ctx.rotate(TAU / 12); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(s * 0.05, -s * 0.42); ctx.lineTo(-s * 0.05, -s * 0.42); ctx.fill(); }
    ctx.restore();
    pearl(ctx, s / 2, s * 0.44, s * 0.27, '#fff8dc', '#f3c969', '#8a5a10');
    label(ctx, s, 'WILD', '#fff3c4', '#6b3f00');
  },
  SCATTER(ctx, s) {
    glow(ctx, s, 'rgba(255,120,190,0.4)');
    const cx = s / 2, cy = s * 0.62, R = s * 0.4;
    // spodní miska
    ctx.fillStyle = '#f3b8cf';
    ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.95, R * 0.35, 0, 0, Math.PI); ctx.fill();
    // vějíř
    const ribs = 9;
    for (let i = 0; i < ribs; i++) {
      const a0 = Math.PI + (i / ribs) * Math.PI, a1 = Math.PI + ((i + 1) / ribs) * Math.PI;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a0, a1); ctx.closePath();
      const g = ctx.createLinearGradient(cx, cy - R, cx, cy);
      g.addColorStop(0, i % 2 ? '#ffd7e6' : '#ffc0d8'); g.addColorStop(1, '#d9708f');
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = '#a84466'; ctx.lineWidth = s * 0.01; ctx.stroke();
    }
    pearl(ctx, cx, cy - s * 0.02, s * 0.11, '#ffffff', '#f6e4ee', '#b89aae');
    label(ctx, s, 'BONUS', '#ffe0ee', '#7a1f45');
  },
  PEARL(ctx, s) {
    glow(ctx, s, 'rgba(120,160,255,0.35)');
    pearl(ctx, s / 2, s * 0.5, s * 0.32, '#e8f0ff', '#3a4459', '#05070c');
    // duhový nádech
    ctx.globalCompositeOperation = 'overlay';
    const g = ctx.createLinearGradient(s * 0.2, s * 0.2, s * 0.8, s * 0.8);
    g.addColorStop(0, 'rgba(255,80,200,0.5)'); g.addColorStop(0.5, 'rgba(80,255,200,0.35)'); g.addColorStop(1, 'rgba(80,120,255,0.5)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s / 2, s * 0.5, s * 0.32, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  },
  CROWN(ctx, s) {
    glow(ctx, s, 'rgba(255,200,80,0.3)');
    const g = ctx.createLinearGradient(0, s * 0.25, 0, s * 0.75);
    g.addColorStop(0, '#fff0b0'); g.addColorStop(0.5, '#f0b93a'); g.addColorStop(1, '#8a5a10');
    ctx.fillStyle = g; ctx.strokeStyle = '#5c3a05'; ctx.lineWidth = s * 0.02; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(s * 0.18, s * 0.72); ctx.lineTo(s * 0.14, s * 0.32); ctx.lineTo(s * 0.33, s * 0.5);
    ctx.lineTo(s * 0.5, s * 0.22); ctx.lineTo(s * 0.67, s * 0.5); ctx.lineTo(s * 0.86, s * 0.32);
    ctx.lineTo(s * 0.82, s * 0.72); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#8a5a10'; ctx.fillRect(s * 0.18, s * 0.64, s * 0.64, s * 0.08);
    [[0.14, 0.3], [0.5, 0.2], [0.86, 0.3]].forEach(([x, y]) => pearl(ctx, s * x, s * y, s * 0.055, '#fff', '#e8eef5', '#8e9aa8'));
    [[0.32, 0.68, '#e0245e'], [0.5, 0.68, '#2bb673'], [0.68, 0.68, '#2a7de1']].forEach(([x, y, c]) => {
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(s * x, s * y, s * 0.035, 0, TAU); ctx.fill();
    });
  },
  CHEST(ctx, s) {
    glow(ctx, s, 'rgba(255,190,90,0.25)');
    const x = s * 0.16, w = s * 0.68;
    // víko
    const lid = ctx.createLinearGradient(0, s * 0.2, 0, s * 0.45);
    lid.addColorStop(0, '#a5682f'); lid.addColorStop(1, '#5e3414');
    ctx.fillStyle = lid; ctx.beginPath();
    ctx.moveTo(x, s * 0.46); ctx.quadraticCurveTo(s / 2, s * 0.12, x + w, s * 0.46); ctx.closePath(); ctx.fill();
    // perly vykukující
    [[0.33, 0.46], [0.45, 0.42], [0.57, 0.44], [0.68, 0.47]].forEach(([px, py]) => pearl(ctx, s * px, s * py, s * 0.05, '#fff', '#eef', '#8b96a6'));
    // tělo
    const body = ctx.createLinearGradient(0, s * 0.46, 0, s * 0.8);
    body.addColorStop(0, '#8b5224'); body.addColorStop(1, '#4a2810');
    ctx.fillStyle = body; ctx.fillRect(x, s * 0.47, w, s * 0.33);
    ctx.fillStyle = '#e8b54a';
    ctx.fillRect(x, s * 0.47, w, s * 0.04); ctx.fillRect(x, s * 0.76, w, s * 0.04);
    ctx.fillRect(x + w * 0.12, s * 0.47, s * 0.04, s * 0.33); ctx.fillRect(x + w * 0.82, s * 0.47, s * 0.04, s * 0.33);
    ctx.fillRect(s / 2 - s * 0.05, s * 0.55, s * 0.1, s * 0.12);
    ctx.fillStyle = '#3b2008'; ctx.fillRect(s / 2 - s * 0.012, s * 0.59, s * 0.024, s * 0.05);
  },
  STAR(ctx, s) {
    glow(ctx, s, 'rgba(255,140,60,0.3)');
    const cx = s / 2, cy = s * 0.52, R = s * 0.38, r = s * 0.16;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, rad = i % 2 ? r : R;
      const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath();
    const g = ctx.createRadialGradient(cx, cy, s * 0.02, cx, cy, R);
    g.addColorStop(0, '#ffd08a'); g.addColorStop(0.6, '#ff8a3c'); g.addColorStop(1, '#c2410c');
    ctx.fillStyle = g; ctx.lineJoin = 'round'; ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = s * 0.025;
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,240,210,0.85)';
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * TAU) / 5;
      for (let k = 1; k <= 3; k++) { ctx.beginPath(); ctx.arc(cx + Math.cos(a) * R * 0.22 * k, cy + Math.sin(a) * R * 0.22 * k, s * 0.014, 0, TAU); ctx.fill(); }
    }
  },
  ANCHOR(ctx, s) {
    glow(ctx, s, 'rgba(140,200,255,0.25)');
    const g = ctx.createLinearGradient(s * 0.2, 0, s * 0.8, 0);
    g.addColorStop(0, '#7f93a8'); g.addColorStop(0.5, '#e6eef6'); g.addColorStop(1, '#5d7186');
    ctx.strokeStyle = g; ctx.lineCap = 'round'; ctx.lineWidth = s * 0.07;
    ctx.beginPath(); ctx.arc(s / 2, s * 0.2, s * 0.07, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(s / 2, s * 0.27); ctx.lineTo(s / 2, s * 0.8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(s * 0.32, s * 0.36); ctx.lineTo(s * 0.68, s * 0.36); ctx.stroke();
    ctx.beginPath(); ctx.arc(s / 2, s * 0.52, s * 0.28, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    ctx.fillStyle = '#e6eef6';
    [[0.24, 0.62, -1], [0.76, 0.62, 1]].forEach(([x, y, d]) => {
      ctx.beginPath(); ctx.moveTo(s * x, s * (y - 0.1)); ctx.lineTo(s * (x - d * 0.07), s * (y + 0.02)); ctx.lineTo(s * (x + d * 0.07), s * (y - 0.03)); ctx.fill();
    });
  },
  RUBY: (ctx, s) => { glow(ctx, s, 'rgba(255,60,90,0.25)'); gem(ctx, s, 6, Math.PI / 6, '#d0103a', '#ff7a95', '#6e0019'); },
  EMERALD: (ctx, s) => { glow(ctx, s, 'rgba(60,255,150,0.2)'); gem(ctx, s, 8, Math.PI / 8, '#119a55', '#7dffb6', '#03451f'); },
  SAPPHIRE: (ctx, s) => { glow(ctx, s, 'rgba(60,140,255,0.25)'); gem(ctx, s, 5, -Math.PI / 2, '#1d5fd6', '#86b6ff', '#0a2466'); },
  AMETHYST: (ctx, s) => { glow(ctx, s, 'rgba(190,90,255,0.25)'); gem(ctx, s, 4, 0, '#8b2fd0', '#d8a6ff', '#3b0b63'); },
};

export const SYMBOL_IDS = Object.keys(DRAW);

export function renderSymbol(id, size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  DRAW[id](c.getContext('2d'), size);
  return c;
}

export function drawShell(canvas, state /* 'closed' | 'pearl' | 'empty' */) {
  const ctx = canvas.getContext('2d'), s = canvas.width;
  ctx.clearRect(0, 0, s, s);
  const cx = s / 2, cy = s * 0.6, R = s * 0.4;
  if (state !== 'closed') {
    ctx.fillStyle = '#d58aa5';
    ctx.beginPath(); ctx.ellipse(cx, cy, R, R * 0.38, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#7a2b48';
    ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.75, R * 0.24, 0, 0, TAU); ctx.fill();
    if (state === 'pearl') pearl(ctx, cx, cy - s * 0.04, s * 0.12, '#fff', '#f2eef8', '#9b8fb0');
    // víko nahoře
    ctx.save(); ctx.translate(cx, cy - R * 0.55); ctx.scale(1, 0.55);
  } else {
    ctx.save(); ctx.translate(cx, cy); ctx.scale(1, 0.9);
  }
  const ribs = 9;
  for (let i = 0; i < ribs; i++) {
    const a0 = Math.PI + (i / ribs) * Math.PI, a1 = Math.PI + ((i + 1) / ribs) * Math.PI;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a0, a1); ctx.closePath();
    ctx.fillStyle = i % 2 ? '#ffd7e6' : '#ffbfd6'; ctx.fill();
    ctx.strokeStyle = '#a84466'; ctx.lineWidth = s * 0.012; ctx.stroke();
  }
  ctx.restore();
  if (state === 'closed') {
    ctx.fillStyle = '#e79ab6';
    ctx.beginPath(); ctx.ellipse(cx, cy, R * 0.98, R * 0.18, 0, 0, Math.PI); ctx.fill();
  }
}
