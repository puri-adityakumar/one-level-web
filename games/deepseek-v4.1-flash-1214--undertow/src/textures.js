// Every texture in the game is painted procedurally on <canvas> at load time.
// No external image assets are shipped.
import * as THREE from '../vendor/three.module.min.js';
import { mulberry32, clamp, lerp } from './utils.js';

function makeValueNoise(seed, period = 64) {
  const rnd = mulberry32(seed);
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  const at = (x, y) => g[(((y % period) + period) % period) * period + (((x % period) + period) % period)];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  };
}

function fbm(seed) {
  const n1 = makeValueNoise(seed, 8), n2 = makeValueNoise(seed + 11, 16), n3 = makeValueNoise(seed + 29, 32), n4 = makeValueNoise(seed + 53, 64);
  return (x, y) => n1(x * 8, y * 8) * 0.5 + n2(x * 16 + 3, y * 16 + 7) * 0.27 + n3(x * 32 + 5, y * 32 + 1) * 0.15 + n4(x * 64 + 2, y * 64 + 9) * 0.08;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function toTexture(canvas, { repeat = true, srgb = true, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

function rgb(r, g, b, a = 1) { return `rgba(${r | 0},${g | 0},${b | 0},${a})`; }

// ---------------------------------------------------------------- rock
function paintRock(size, seed, palette) {
  const c = makeCanvas(size, size), ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const f = fbm(seed), f2 = fbm(seed + 101), f3 = fbm(seed + 211);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const n = f(u, v);
      const strata = 0.5 + 0.5 * Math.sin((v * 14 + n * 5.5 + f2(u, v) * 2.2) * Math.PI);
      const ridge = 1 - Math.abs(f2(u * 1.3, v * 1.3) * 2 - 1);
      let k = clamp(0.18 + n * 0.72 + (strata - 0.5) * 0.14, 0, 1);
      if (ridge > 0.8) k -= (ridge - 0.8) * 1.9;         // dark cracks
      const speck = f3(u, v);
      if (speck > 0.78) k += (speck - 0.78) * 0.9;        // mineral flecks
      k = clamp(k, 0, 1);
      const i = (y * size + x) * 4;
      img.data[i] = lerp(palette[0][0], palette[1][0], k) + (speck > 0.86 ? 22 : 0);
      img.data[i + 1] = lerp(palette[0][1], palette[1][1], k) + (speck > 0.86 ? 26 : 0);
      img.data[i + 2] = lerp(palette[0][2], palette[1][2], k) + (speck > 0.86 ? 26 : 0);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { canvas: c, ctx };
}

function rockTexture(size, seed, palette) {
  return toTexture(paintRock(size, seed, palette).canvas);
}

// ---------------------------------------------------------------- carved ashlar
function carvedTexture(size, seed, palette) {
  const { canvas: c, ctx } = paintRock(size, seed, palette);
  const rows = 4, cols = 2;
  const rh = size / rows, cw = size / cols;
  // Slight per-block tone shifts.
  const rnd = mulberry32(seed + 7);
  for (let r = 0; r < rows; r++) {
    for (let k = -1; k <= cols; k++) {
      const off = r % 2 ? cw * 0.5 : 0;
      const x = k * cw + off, y = r * rh;
      ctx.fillStyle = `rgba(${rnd() > 0.5 ? '190,220,235' : '4,10,16'},${(rnd() * 0.11).toFixed(3)})`;
      ctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);
    }
  }
  // Mortar grooves (wobbly) + bevel highlight.
  ctx.lineCap = 'round';
  for (let r = 0; r <= rows; r++) {
    const y = r * rh;
    ctx.strokeStyle = 'rgba(3,7,12,0.78)'; ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 8) ctx.lineTo(x, y + Math.sin(x * 0.11 + r * 2.1) * 1.4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(150,190,210,0.16)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, y + 3); ctx.lineTo(size, y + 3); ctx.stroke();
  }
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? cw * 0.5 : 0;
    for (let k = 0; k <= cols; k++) {
      const x = ((k * cw + off) % size + size) % size;
      ctx.strokeStyle = 'rgba(3,7,12,0.7)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, r * rh + 2); ctx.lineTo(x + (rnd() - 0.5) * 3, (r + 1) * rh - 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(150,190,210,0.12)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + 3, r * rh + 3); ctx.lineTo(x + 3, (r + 1) * rh - 3); ctx.stroke();
    }
  }
  return toTexture(c);
}

// ---------------------------------------------------------------- floor tiles
function tileTexture(size, seed, palette) {
  const { canvas: c, ctx } = paintRock(size, seed, palette);
  const n = 2, s = size / n;
  const rnd = mulberry32(seed + 3);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    ctx.fillStyle = `rgba(${rnd() > 0.5 ? '200,225,240' : '0,5,10'},${(rnd() * 0.1).toFixed(3)})`;
    ctx.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
  }
  ctx.strokeStyle = 'rgba(2,6,10,0.8)'; ctx.lineWidth = 4;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * s); ctx.lineTo(size, i * s); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(160,205,225,0.14)'; ctx.lineWidth = 1.5;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath(); ctx.moveTo(i * s + 4, 0); ctx.lineTo(i * s + 4, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * s + 4); ctx.lineTo(size, i * s + 4); ctx.stroke();
  }
  return toTexture(c);
}

// ---------------------------------------------------------------- metal / wood
function goldTexture(size = 128) {
  const c = makeCanvas(size, size), ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const f = fbm(31);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const n = f(x / size, y / size) + 0.18 * Math.sin(y * 0.9 + x * 0.13) * 0.2;
    const k = clamp(0.35 + n * 0.75, 0, 1);
    const i = (y * size + x) * 4;
    img.data[i] = lerp(120, 248, k); img.data[i + 1] = lerp(80, 196, k); img.data[i + 2] = lerp(26, 92, k); img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c);
}

function woodTexture(size = 128, seed = 77) {
  const c = makeCanvas(size, size), ctx = c.getContext('2d');
  const rnd = mulberry32(seed);
  ctx.fillStyle = '#3a2a1e'; ctx.fillRect(0, 0, size, size);
  const planks = 4, pw = size / planks;
  for (let p = 0; p < planks; p++) {
    const base = 46 + rnd() * 28;
    ctx.fillStyle = rgb(base, base * 0.72, base * 0.5); ctx.fillRect(p * pw + 1, 0, pw - 2, size);
    for (let k = 0; k < 16; k++) {
      ctx.strokeStyle = `rgba(${rnd() > 0.5 ? '20,12,6' : '120,88,56'},${0.12 + rnd() * 0.16})`;
      ctx.lineWidth = 0.8 + rnd() * 1.4;
      const x = p * pw + 3 + rnd() * (pw - 6);
      ctx.beginPath(); ctx.moveTo(x, 0);
      for (let y = 0; y <= size; y += 16) ctx.lineTo(x + Math.sin(y * 0.07 + k) * 2.2, y);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(p * pw, 0, 2, size);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(p * pw + 2, 0, 1, size);
  }
  return toTexture(c);
}

// ---------------------------------------------------------------- glowing sprites / runes
function radialTexture(size, stops) {
  const c = makeCanvas(size, size), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  return toTexture(c, { repeat: false, srgb: true });
}

function flameSprite() {
  const c = makeCanvas(64, 96), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 64, 2, 32, 58, 40);
  g.addColorStop(0, 'rgba(255,250,220,1)');
  g.addColorStop(0.25, 'rgba(255,205,110,0.95)');
  g.addColorStop(0.55, 'rgba(255,120,40,0.55)');
  g.addColorStop(1, 'rgba(255,60,0,0)');
  ctx.save(); ctx.translate(32, 48); ctx.scale(0.78, 1.35); ctx.translate(-32, -48);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 96); ctx.restore();
  return toTexture(c, { repeat: false, srgb: true });
}

function drawGlyph(ctx, x, y, s, rnd) {
  // Angular rune built from 3-5 strokes inside an s x s box.
  ctx.beginPath();
  const strokes = 3 + Math.floor(rnd() * 3);
  let px = x + (rnd() > 0.5 ? 0 : s), py = y;
  ctx.moveTo(px, py);
  for (let i = 0; i < strokes; i++) {
    const nodes = [x, x + s * 0.5, x + s];
    const ys = [y, y + s * 0.5, y + s];
    px = rnd() > 0.35 ? nodes[Math.floor(rnd() * 3)] : px;
    py = rnd() > 0.35 ? ys[Math.floor(rnd() * 3)] : py;
    ctx.lineTo(px, py);
  }
  ctx.stroke();
}

function runeCircleTexture(size = 512, seed = 5) {
  const c = makeCanvas(size, size), ctx = c.getContext('2d');
  const rnd = mulberry32(seed);
  const cx = size / 2, cy = size / 2;
  ctx.strokeStyle = '#bff6ff'; ctx.fillStyle = '#bff6ff';
  ctx.shadowColor = '#5fe4ff'; ctx.shadowBlur = 10;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [r, lw] of [[0.47, 5], [0.43, 2], [0.3, 3], [0.27, 1.5], [0.14, 2.5]]) {
    ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(cx, cy, size * r, 0, Math.PI * 2); ctx.stroke();
  }
  // Ticks between rings.
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r0 = size * 0.435, r1 = size * (i % 3 === 0 ? 0.39 : 0.41);
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke();
  }
  // Glyph ring.
  ctx.lineWidth = 3.5;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.1;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * size * 0.355, cy + Math.sin(a) * size * 0.355);
    ctx.rotate(a + Math.PI / 2);
    drawGlyph(ctx, -size * 0.03, -size * 0.04, size * 0.06, rnd);
    ctx.restore();
  }
  // Centre crescent + wave.
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(cx, cy, size * 0.115, 0.35, Math.PI * 1.65); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx + size * 0.035, cy - size * 0.01, size * 0.085, 0.5, Math.PI * 1.5); ctx.stroke();
  for (let w = 0; w < 3; w++) {
    ctx.lineWidth = 3; ctx.beginPath();
    const yy = cy + size * 0.08 + w * 2;
    for (let k = 0; k <= 20; k++) {
      const xx = cx - size * 0.09 + (k / 20) * size * 0.18;
      ctx.lineTo(xx, yy + Math.sin(k * 0.9 + w * 1.2) * 2.5);
    }
    ctx.stroke();
  }
  return toTexture(c, { repeat: false, srgb: true });
}

function glyphStripTexture(seed = 9) {
  const w = 512, h = 64, c = makeCanvas(w, h), ctx = c.getContext('2d');
  const rnd = mulberry32(seed);
  ctx.strokeStyle = '#c8f8ff'; ctx.shadowColor = '#5fe4ff'; ctx.shadowBlur = 6;
  ctx.lineWidth = 3.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let i = 0; i < 12; i++) drawGlyph(ctx, 18 + i * 41, 16, 30, rnd);
  return toTexture(c, { repeat: true, srgb: true });
}

function muralTexture(size = 512) {
  const c = makeCanvas(size, size), ctx = c.getContext('2d');
  const rnd = mulberry32(88);
  ctx.strokeStyle = '#9fe8f4'; ctx.fillStyle = '#9fe8f4'; ctx.shadowColor = '#3fc9e8'; ctx.shadowBlur = 12;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const cx = size / 2, cy = size / 2;
  // Stylised tide-god face: brows of waves, almond eyes, spiral cheeks, jagged maw.
  ctx.lineWidth = 10;
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, x = cx + sgn * (40 + t * 170), y = cy - 90 - Math.sin(t * Math.PI * 3) * 22 - sgn * 0;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // Eye.
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.ellipse(cx + sgn * 115, cy - 42, 54, 24, sgn * 0.12, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx + sgn * 110, cy - 42, 13, 0, Math.PI * 2); ctx.fill();
    // Cheek spiral.
    ctx.lineWidth = 6; ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const a = (i / 60) * Math.PI * 4.6, r = 5 + (i / 60) * 42;
      const x = cx + sgn * 150 + Math.cos(a) * r * sgn, y = cy + 50 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Nose bridge.
  ctx.lineWidth = 9; ctx.beginPath();
  ctx.moveTo(cx - 12, cy - 95); ctx.lineTo(cx, cy + 5); ctx.lineTo(cx + 20, cy - 8); ctx.lineTo(cx + 26, cy + 24); ctx.stroke();
  // Jagged mouth.
  ctx.lineWidth = 10; ctx.beginPath();
  ctx.moveTo(cx - 150, cy + 128);
  for (let i = 0; i <= 10; i++) ctx.lineTo(cx - 150 + i * 30, cy + 128 + (i % 2 ? 32 : -12));
  ctx.lineTo(cx + 150, cy + 122); ctx.stroke();
  // Wave curls around the face.
  ctx.lineWidth = 5;
  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * Math.PI * 2, r = size * 0.44;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.86;
    ctx.beginPath(); ctx.arc(x, y, 12 + rnd() * 9, a + 0.4, a + 3.6); ctx.stroke();
  }
  return toTexture(c, { repeat: false, srgb: true });
}

function dialTexture(size = 256) {
  const c = makeCanvas(size, size), ctx = c.getContext('2d');
  const cx = size / 2, cy = size / 2;
  ctx.strokeStyle = '#d8b46a'; ctx.fillStyle = '#d8b46a';
  ctx.fillStyle = 'rgba(10,22,34,0.92)'; ctx.beginPath(); ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#d8b46a'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, size * 0.37, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, size * 0.2, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r0 = size * (i % 3 === 0 ? 0.35 : 0.385), r1 = size * 0.44;
    ctx.lineWidth = i % 3 === 0 ? 4 : 2;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke();
  }
  // crescent at top
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(cx, cy - size * 0.285, size * 0.055, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(10,22,34,1)';
  ctx.beginPath(); ctx.arc(cx + size * 0.025, cy - size * 0.295, size * 0.048, 0, Math.PI * 2); ctx.fill();
  // wave glyphs
  ctx.strokeStyle = '#7fe6f4'; ctx.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    ctx.beginPath();
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      const x = cx + Math.cos(a) * size * (0.22 + t * 0.1) - Math.sin(a) * Math.sin(t * Math.PI * 2) * 5;
      const y = cy + Math.sin(a) * size * (0.22 + t * 0.1) + Math.cos(a) * Math.sin(t * Math.PI * 2) * 5;
      if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return toTexture(c, { repeat: false, srgb: true });
}

function bannerTexture() {
  const w = 128, h = 256, c = makeCanvas(w, h), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  // Tattered crimson banner.
  ctx.beginPath();
  ctx.moveTo(6, 0); ctx.lineTo(w - 6, 0); ctx.lineTo(w - 8, 214);
  ctx.lineTo(w - 22, 190); ctx.lineTo(w - 36, 238); ctx.lineTo(64, 204); ctx.lineTo(42, 244);
  ctx.lineTo(24, 194); ctx.lineTo(8, 220); ctx.closePath();
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#5a1520'); g.addColorStop(0.6, '#7d1f2a'); g.addColorStop(1, '#42101a');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(214,168,84,0.85)'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(12, 6); ctx.lineTo(w - 12, 6); ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(64, 96, 34, 0.2, Math.PI * 1.7); ctx.stroke();
  ctx.beginPath(); ctx.arc(70, 96, 24, -0.4, Math.PI * 1.4); ctx.stroke();
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    for (let k = 0; k <= 12; k++) ctx.lineTo(30 + k * 6, 124 + i * 9 + Math.sin(k * 0.9 + i) * 3);
    ctx.stroke();
  }
  const t = toTexture(c, { repeat: false, srgb: true });
  return t;
}

export function makeTextures() {
  const T = {};
  T.rock = rockTexture(256, 3, [[52, 70, 92], [162, 188, 212]]);
  T.rockDark = rockTexture(256, 17, [[34, 48, 68], [126, 154, 180]]);
  T.rockWarm = rockTexture(256, 23, [[56, 54, 60], [184, 176, 164]]);
  T.carved = carvedTexture(256, 12, [[62, 82, 106], [178, 200, 220]]);
  T.tile = tileTexture(256, 41, [[52, 74, 98], [166, 192, 214]]);
  T.gold = goldTexture(128);
  T.wood = woodTexture(128);
  T.glow = radialTexture(128, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.65)'], [0.6, 'rgba(255,255,255,0.16)'], [1, 'rgba(255,255,255,0)']]);
  T.flame = flameSprite();
  T.runeCircle = runeCircleTexture(512, 5);
  T.glyphStrip = glyphStripTexture(9);
  T.mural = muralTexture(512);
  T.dial = dialTexture(256);
  T.banner = bannerTexture();
  T.ring = radialTexture(64, [[0, 'rgba(255,255,255,0)'], [0.55, 'rgba(255,255,255,0)'], [0.78, 'rgba(255,255,255,0.9)'], [0.9, 'rgba(255,255,255,0.25)'], [1, 'rgba(255,255,255,0)']]);
  return T;
}
