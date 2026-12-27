// Materials for every surface. Real textures come from textures.js; until a generator exists
// (or if one fails) a plain procedural fallback keeps the game running.
// Every stone material understands the water: below the surface it absorbs light by depth
// and receives moving caustics, so "underwater" is a property of the surfaces, not a tint.
import * as THREE from 'three';
import * as TX from './textures.js';

const has = (name) => typeof TX[name] === 'function';
function trio(name, arg) {
  if (!has(name)) return { map: null, normalMap: null, roughnessMap: null };
  try { const r = TX[name](arg); return r; } catch (e) { console.warn('texture fallback for', name, e && e.message); return { map: null, normalMap: null, roughnessMap: null }; }
}
function single(name, arg) {
  if (!has(name)) return null;
  try { return TX[name](arg); } catch (e) { console.warn('texture fallback for', name, e && e.message); return null; }
}

function canvasTex(size, draw, { srgb = true, repeat = true } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d');
  draw(ctx, size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 8;
  return t;
}
function fbmFill(ctx, size, base, amp, seed = 1) {
  const img = ctx.createImageData(size, size);
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const layers = [8, 16, 32, 64, 128].map((n) => { const g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = rnd(); return { n, g }; });
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0, a = 1, tot = 0;
    for (const L of layers) {
      const fx = (x / size) * L.n, fy = (y / size) * L.n;
      const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      const g = (i, j) => L.g[((i + L.n) % L.n) * L.n + ((j + L.n) % L.n)];
      const val = (g(ix, iy) * (1 - tx) + g(ix + 1, iy) * tx) * (1 - ty) + (g(ix, iy + 1) * (1 - tx) + g(ix + 1, iy + 1) * tx) * ty;
      v += val * a; tot += a; a *= 0.55;
    }
    v /= tot;
    const i = (y * size + x) * 4;
    img.data[i] = base[0] + (v - 0.5) * amp[0]; img.data[i + 1] = base[1] + (v - 0.5) * amp[1]; img.data[i + 2] = base[2] + (v - 0.5) * amp[2]; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
function normalFrom(canvas, strength = 2) {
  const size = canvas.width;
  const src = canvas.getContext('2d').getImageData(0, 0, size, size).data;
  const out = new Uint8Array(size * size * 4);
  const h = (x, y) => { x = (x + size) % size; y = (y + size) % size; const i = (y * size + x) * 4; return (src[i] + src[i + 1] + src[i + 2]) / 765; };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (h(x + 1, y) - h(x - 1, y)) * strength, dy = (h(x, y + 1) - h(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * size + x) * 4;
    out[i] = (-dx / l * 0.5 + 0.5) * 255; out[i + 1] = (dy / l * 0.5 + 0.5) * 255; out[i + 2] = (1 / l * 0.5 + 0.5) * 255; out[i + 3] = 255;
  }
  const t = new THREE.DataTexture(out, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; t.colorSpace = THREE.NoColorSpace;
  return t;
}
function fallbackStone(base, amp, seed) {
  const map = canvasTex(256, (ctx, s) => fbmFill(ctx, s, base, amp, seed));
  const rough = canvasTex(256, (ctx, s) => fbmFill(ctx, s, [220, 220, 220], [60, 60, 60], seed + 3), { srgb: false });
  return { map, normalMap: normalFrom(map.image, 1.5), roughnessMap: rough };
}

export function createMaterials() {
  const M = {};
  const wall = has('stoneWall') ? trio('stoneWall') : fallbackStone([128, 122, 110], [70, 70, 70], 7);
  const column = has('columnStone') ? trio('columnStone') : fallbackStone([140, 134, 120], [60, 60, 60], 9);
  const floor = has('flagstones') ? trio('flagstones') : fallbackStone([104, 100, 92], [70, 70, 70], 11);
  const rock = has('rock') ? trio('rock') : fallbackStone([84, 90, 98], [80, 80, 80], 13);
  const shingle = has('shingle') ? trio('shingle') : fallbackStone([96, 98, 100], [90, 90, 90], 15);
  const wood = has('wood') ? trio('wood') : fallbackStone([70, 52, 38], [50, 50, 50], 17);
  const iron = has('iron') ? trio('iron') : fallbackStone([48, 46, 44], [40, 40, 40], 19);
  const bronze = has('bronze') ? trio('bronze') : fallbackStone([150, 118, 60], [60, 60, 60], 21);
  const plaster = has('plaster') ? trio('plaster') : fallbackStone([168, 162, 150], [50, 50, 50], 23);

  const shared = {
    uWaterY: { value: -100 }, uTime: { value: 0 }, uCaustics: { value: null }, uAbsorb: { value: new THREE.Vector3(0.17, 0.085, 0.05) },
    uCausticStrength: { value: 0.9 },
  };
  function wet(mat, { caustics = true, absorb = true } = {}) {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          vec4 wp4 = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp4 = instanceMatrix * wp4;
          #endif
          vWorldPos = (modelMatrix * wp4).xyz;`);
      let frag = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPos;
          uniform float uWaterY, uTime, uCausticStrength; uniform sampler2D uCaustics; uniform vec3 uAbsorb;`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          float sub = smoothstep(uWaterY + 0.02, uWaterY - 0.22, vWorldPos.y);
          ${absorb ? 'diffuseColor.rgb *= mix(vec3(1.0), exp(-uAbsorb * max(0.0, uWaterY - vWorldPos.y)), sub);' : ''}`);
      if (caustics) {
        frag = frag.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          if (sub > 0.001) {
            float ca = texture2D(uCaustics, vWorldPos.xz * 0.19 + vec2(uTime * 0.021, uTime * 0.013)).r
                    * texture2D(uCaustics, vWorldPos.xz * 0.14 - vec2(uTime * 0.017, -uTime * 0.024)).g;
            float facing = clamp(normal.y * 0.8 + 0.2, 0.0, 1.0);
            float decay = exp(-0.18 * max(0.0, uWaterY - vWorldPos.y));
            reflectedLight.indirectDiffuse += diffuseColor.rgb * ca * uCausticStrength * sub * facing * 2.2 * decay;
          }`);
      }
      shader.fragmentShader = frag;
    };
    mat.customProgramCacheKey = () => 'wet' + (caustics ? 'c' : '') + (absorb ? 'a' : '');
    return mat;
  }
  const std = (t, extra = {}) => new THREE.MeshStandardMaterial({ map: t.map || null, normalMap: t.normalMap || null, roughnessMap: t.roughnessMap || null, roughness: 1, metalness: 0, ...extra });
  const rep = (t, rx, ry = rx) => { if (t.map) { t.map.repeat.set(rx, ry); } if (t.normalMap) t.normalMap.repeat.set(rx, ry); if (t.roughnessMap) t.roughnessMap.repeat.set(rx, ry); };

  M.wall = wet(std(wall));
  M.column = wet(std(column));
  M.floor = wet(std(floor));
  M.rock = wet(std(rock, { color: 0xaeb4bc }));
  M.terrain = wet(std(rock, { vertexColors: true, color: 0xffffff }));
  M.shore = wet(std(shingle, { color: 0xb8bcc4 }));
  M.wood = wet(std(wood));
  M.iron = wet(std(iron, { color: 0x9a9a9a, metalness: 0.6, roughness: 0.7 }));
  M.bronze = wet(std(bronze, { metalness: 0.9, roughness: 0.45, color: 0xd8b878 }));
  M.plaster = wet(std(plaster));
  M.darkStone = wet(std(wall, { color: 0x6a6660 }));

  M.noise = single('noiseRGBA') || (() => {
    const n = 128, d = new Uint8Array(n * n * 4); let s = 12345; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < d.length; i++) d[i] = rnd() * 255;
    const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
  })();
  M.caustics = single('caustics') || (() => {
    const n = 128, d = new Uint8Array(n * n * 4); let s = 777; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * n + x) * 4; const v = Math.pow(Math.abs(Math.sin(x * 0.7 + Math.sin(y * 0.9)) * Math.cos(y * 0.6 + Math.sin(x * 0.5))), 4); d[i] = d[i + 1] = v * 255; d[i + 2] = v * 255; d[i + 3] = 255; }
    const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; t.colorSpace = THREE.NoColorSpace; return t;
  })();
  shared.uCaustics.value = M.caustics;

  M.soft = single('softSprite') || canvasTex(64, (ctx, s) => { const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, s, s); }, { repeat: false });
  M.flame = single('flameSprite') || canvasTex(64, (ctx, s) => { const g = ctx.createRadialGradient(s / 2, s * 0.62, 0, s / 2, s * 0.62, s * 0.42); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, s, s); }, { repeat: false });
  M.bubble = single('bubbleSprite') || canvasTex(32, (ctx, s) => { ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.38, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(s * 0.38, s * 0.38, s * 0.12, 0, Math.PI * 2); ctx.fill(); }, { repeat: false });
  M.glyphAtlas = single('glyphAtlas') || (() => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const ctx = c.getContext('2d'); ctx.strokeStyle = ctx.fillStyle = '#fff'; ctx.lineWidth = 20; ctx.lineCap = ctx.lineJoin = 'round';
    const cell = (i, fn) => { const x = (i % 4) * 256 + 128, y = Math.floor(i / 4) * 256 + 128; ctx.save(); ctx.translate(x, y); fn(); ctx.restore(); };
    cell(0, () => { ctx.beginPath(); ctx.moveTo(-90, 0); ctx.bezierCurveTo(-45, -40, 0, 40, 45, -40, 90, 0); ctx.stroke(); });
    cell(1, () => { ctx.beginPath(); ctx.arc(0, 0, 80, 0.6, Math.PI * 2 - 0.6); ctx.stroke(); });
    cell(2, () => { ctx.beginPath(); for (let a = 0; a < Math.PI * 5; a += 0.1) ctx.lineTo(Math.cos(a) * a * 5, Math.sin(a) * a * 5); ctx.stroke(); });
    cell(3, () => { for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(-70, k * 50 + 30); ctx.lineTo(0, k * 50 - 20); ctx.lineTo(70, k * 50 + 30); ctx.stroke(); } });
    cell(4, () => { for (let r = 30; r <= 90; r += 30) { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); } });
    cell(5, () => { ctx.beginPath(); ctx.arc(0, 0, 80, 0.4, Math.PI * 2 - 0.4); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, 16, 0, 7); ctx.fill(); });
    cell(6, () => { ctx.beginPath(); ctx.ellipse(0, 0, 95, 55, 0, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, 24, 0, 7); ctx.fill(); });
    cell(7, () => { ctx.beginPath(); ctx.moveTo(-40, -95); ctx.lineTo(-40, 95); ctx.moveTo(40, -95); ctx.lineTo(40, 95); for (let k = -1; k <= 1; k++) { ctx.moveTo(-40, k * 50); ctx.lineTo(40, k * 50); } ctx.stroke(); });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  });
  M.GLYPH_UV = TX.GLYPH_UV || {
    tide: [0, 1, 0.25, 0.5], moon: [0.25, 1, 0.5, 0.5], spiral: [0.5, 1, 0.75, 0.5], chevron: [0.75, 1, 1, 0.5],
    ripple: [0, 0.5, 0.25, 0], gate: [0.25, 0.5, 0.5, 0], eye: [0.5, 0.5, 0.75, 0], ladder: [0.75, 0.5, 1, 0],
  };
  M.wet = wet;
  M.shared = shared;
  M.tex = { wall, column, floor, rock, shingle, wood, iron, bronze, plaster };
  return M;
}
