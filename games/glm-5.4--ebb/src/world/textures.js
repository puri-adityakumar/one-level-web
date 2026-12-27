// EBB — procedural texture pack (three.js r0.188).
// Everything is generated at runtime on 2D canvases / typed arrays: no image files, no
// libraries besides three.js. Every repeating texture is tileable (lattice value noise
// with modulo wrap + shapes rasterised with wrapped indices) and every function is
// cached (same args -> same texture object). API docs, conventions and measured
// statistics: test/TEXTURES.md.
import * as THREE from 'three';

/* ------------------------------------------------------------------ basics */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function smoothstep(e0, e1, x) { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function linearToSrgb(c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }

// Seeded PRNG (mulberry32): every texture is a pure function of its seed.
function mulberry32(seed) {
  let a = ((seed >>> 0) ^ 0x9e3779b9) >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------- periodic value noise --
 * Lattice value noise with quintic interpolation. The lattice has `px` x `py`
 * cells and wraps with modulo, so a field sampled over the tile is periodic
 * (seamless) as long as the pixel -> lattice scale is px/size.
 */
const latticeCache = new Map();
function lattice(seed, px, py) {
  const key = seed * 1000003 + px * 1009 + py;
  let lat = latticeCache.get(key);
  if (lat === undefined) {
    const rng = mulberry32(seed * 7919 + px * 131 + py * 17 + 1);
    lat = new Float32Array(px * py);
    for (let i = 0; i < lat.length; i++) lat[i] = rng();
    latticeCache.set(key, lat);
  }
  return lat;
}

// Adds one octave (centred on 0, amplitude `amp`) into dst (res x res): quintic-interpolated
// lattice values at every pixel, i.e. classic value noise. The lattice index is advanced
// incrementally (px/res is a dyadic rational, so there is no drift): no floor/mod per sample.
function addOctave(dst, res, lat, px, py, amp) {
  const sx = px / res, sy = py / res;
  for (let y = 0; y < res; y++) {
    const fy = y * sy, yi = Math.floor(fy), v = fy - yi;
    const vv = v * v * v * (v * (v * 6 - 15) + 10);
    const y1 = yi + 1 === py ? 0 : yi + 1, r0 = yi * px, r1 = y1 * px, o = y * res;
    let fx = 0, xi = 0, u = 0;
    for (let x = 0; x < res; x++) {
      const x1 = xi + 1 === px ? 0 : xi + 1;
      const a = lat[r0 + xi], b = lat[r0 + x1], c = lat[r1 + xi], d = lat[r1 + x1];
      const ab = a + (b - a) * u;
      dst[o + x] += amp * (ab + ((c + (d - c) * u) - ab) * vv - 0.5);
      fx += sx;
      if (fx >= 1) { fx -= 1; xi++; if (xi === px) xi = 0; }
      u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    }
  }
}

// Scratch buffers: the per-texture Float32Array fields (1 MB each at 512) are recycled between
// generators. A taken buffer has no guaranteed contents: clear it unless every element is written.
const bufferPool = new Map();
function takeField(size) {
  const key = size * size, free = bufferPool.get(key);
  const buf = free && free.pop();
  return buf || new Float32Array(key);
}
function dropFields(...arrays) {
  for (const a of arrays) {
    let free = bufferPool.get(a.length);
    if (!free) { free = []; bufferPool.set(a.length, free); }
    free.push(a);
  }
}

// Pixel grain: white noise blended with a 4-px lattice (nearest lookup), evaluated inline in the
// per-pixel loops (no extra pass). `grng` is a dedicated PRNG consumed in raster order, `glat` a
// (size/4)^2 lattice. Periodic by nature.
const grainAt = (grng, glat, m, x, y) => 0.5 + 0.62 * (grng() - 0.5) + 0.42 * (glat[(y >> 2) * m + (x >> 2)] - 0.5);
const grainSource = (size, seed) => { const m = size >> 2; return { grng: mulberry32(seed * 77 + 3), glat: lattice(seed + 1, m, m), m }; };

// Fractional Brownian motion, several fields in one call: specs = [[cx, cy, octaves, seed], ...].
// Each is `oct` octaves of periodic value noise (gain 0.5) normalized to [0,1] (mean 0.5,
// std ~0.12). Octaves up to ~0.19*size cells are evaluated at half resolution and bilinearly
// upsampled (still > 2.6 samples per lattice cell, and they are smooth); only finer octaves run
// at full resolution. All fields of a group share one upsampling pass.
function fbmGroup(size, specs) {
  const hs = size >> 1, lim = Math.floor(size * 0.19), F = specs.length;
  const outs = [], lows = [], lowAmp = new Float64Array(F), hiAmp = new Float64Array(F);
  for (let f = 0; f < F; f++) { outs.push(takeField(size).fill(0)); lows.push(takeField(hs).fill(0)); }
  for (let f = 0; f < F; f++) {
    const sp = specs[f];
    let amp = 1;
    for (let j = 0; j < sp[2]; j++) {
      const px = sp[0] << j, py = sp[1] << j, lat = lattice(sp[3] + j * 1013, px, py);
      if (px <= lim && py <= lim) { addOctave(lows[f], hs, lat, px, py, amp); lowAmp[f] += amp; }
      else { addOctave(outs[f], size, lat, px, py, amp); hiAmp[f] += amp; }
      amp *= 0.5;
    }
  }
  // bilinear upsample x2 (periodic) for every field that has low octaves; sample k of the half
  // grid covers full pixels 2k and 2k+1. One pass: the indices are shared by all fields, and each
  // field is normalized to [0,1] in the same step (no extra pass).
  const inv = [];
  for (let f = 0; f < F; f++) inv.push(1 / (lowAmp[f] + hiAmp[f]));
  const use = [];
  for (let f = 0; f < F; f++) if (lowAmp[f] > 0) use.push(f);
  if (use.length) {
    const xi0 = new Int32Array(size), xi1 = new Int32Array(size), tx = new Float32Array(size);
    for (let x = 0; x < size; x++) {
      const fx = (x - 0.5) * 0.5, xi = Math.floor(fx);
      tx[x] = fx - xi; xi0[x] = (xi + hs) % hs; xi1[x] = (xi0[x] + 1) % hs;
    }
    for (let y = 0; y < size; y++) {
      const fy = (y - 0.5) * 0.5, yi = Math.floor(fy), ty = fy - yi, yi0 = (yi + hs) % hs, yi1 = (yi0 + 1) % hs;
      const r0 = yi0 * hs, r1 = yi1 * hs, o = y * size;
      for (let x = 0; x < size; x++) {
        const i0 = r0 + xi0[x], i1 = r0 + xi1[x], j0 = r1 + xi0[x], j1 = r1 + xi1[x], t = tx[x], k = o + x;
        for (let u = 0; u < use.length; u++) {
          const f = use[u], lo = lows[f], a = lo[i0], b = lo[i1], c = lo[j0], d = lo[j1], ab = a + (b - a) * t;
          const out = outs[f];
          out[k] = (out[k] + (ab + ((c + (d - c) * t) - ab) * ty)) * inv[f] + 0.5;
        }
      }
    }
  }
  for (let f = 0; f < F; f++) {
    if (lowAmp[f] > 0) continue;               // already normalized above
    const out = outs[f], v = inv[f];
    for (let i = 0; i < out.length; i++) out[i] = out[i] * v + 0.5;
  }
  dropFields(...lows);
  return outs;
}
const fbmField = (size, cx, cy, oct, seed) => fbmGroup(size, [[cx, cy, oct, seed]])[0];

// 1D periodic value noise (for strata bands).
function vnoise1(t, arr, n) {
  let i = Math.floor(t); const f = t - i;
  i = ((i % n) + n) % n; const i1 = i + 1 === n ? 0 : i + 1;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  return arr[i] + (arr[i1] - arr[i]) * u;
}

/* ----------------------------------------------- Voronoi (jittered grid) --
 * Periodic jittered-grid Voronoi: F1/F2 distances in pixels plus the index of
 * the nearest site. Optional domain warp makes the cell borders wavy.
 */
function voronoiField(size, cells, jitter, seed, warpX, warpY, warpAmp, skip) {
  const rng = mulberry32(seed * 911 + 13);
  const sites = new Float32Array(cells * cells * 3);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const k = (j * cells + i) * 3;
      sites[k] = (i + 0.5 + (rng() - 0.5) * jitter) * size / cells;
      sites[k + 1] = (j + 0.5 + (rng() - 0.5) * jitter) * size / cells;
      sites[k + 2] = rng();
    }
  }
  const n = size * size, F1 = takeField(size), F2 = takeField(size), id = new Int32Array(n);
  const cs = size / cells;
  // Per grid cell: the 9 candidate site copies (absolute positions, some outside the tile)
  // and each one's cell index. The pattern is periodic, so the (warped) sample point is
  // wrapped into the tile first and never needs modulo inside the inner loop.
  const cand = new Float32Array(cells * cells * 18), candCell = new Int32Array(cells * cells * 9);
  for (let cj = 0; cj < cells; cj++) {
    for (let ci = 0; ci < cells; ci++) {
      let k = 0;
      for (let dj = -1; dj <= 1; dj++) {
        const jj = cj + dj, wj = ((jj % cells) + cells) % cells, oy = (jj - wj) / cells * size;
        for (let di = -1; di <= 1; di++, k++) {
          const ii = ci + di, wi = ((ii % cells) + cells) % cells, s = (wj * cells + wi) * 3;
          cand[(cj * cells + ci) * 18 + k * 2] = sites[s] + (ii - wi) / cells * size;
          cand[(cj * cells + ci) * 18 + k * 2 + 1] = sites[s + 1] + oy;
          candCell[(cj * cells + ci) * 9 + k] = wj * cells + wi;
        }
      }
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (skip && skip[i]) { F1[i] = 1e9; F2[i] = 1e9 + 1; continue; }     // not evaluated: "far from any border"
      const px = warpX ? (((x + (warpX[i] - 0.5) * 2 * warpAmp) % size) + size) % size : x;
      const py = warpY ? (((y + (warpY[i] - 0.5) * 2 * warpAmp) % size) + size) % size : y;
      const base = ((py / cs | 0) * cells + (px / cs | 0)) * 18, base9 = base / 2;
      let f1 = 1e12, f2 = 1e12, best = 0;
      for (let k = 0; k < 9; k++) {
        const dx = cand[base + k * 2] - px, dy = cand[base + k * 2 + 1] - py;
        const d2 = dx * dx + dy * dy;
        if (d2 < f1) { f2 = f1; f1 = d2; best = k; } else if (d2 < f2) { f2 = d2; }
      }
      F1[i] = Math.sqrt(f1); F2[i] = Math.sqrt(f2); id[i] = candCell[base9 + best];
    }
  }
  return { F1, F2, id, sites };
}

/* ------------------------------------------------------ height -> normal --
 * Sobel gradient of a periodic height field, encoded as an OpenGL-convention
 * tangent-space normal (three.js default, +Y up):
 *   n = normalize( -dh/dx * s, +dh/dyDown * s, 1 )
 * so the left flank of a bump points -X, its top flank points +Y, and a bump lit
 * from the upper-left brightens on its upper-left side.
 */
function normalFromHeight(size, h, strength, scaleMask) {
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y === 0 ? size - 1 : y - 1) * size, yc = y * size, yp = (y === size - 1 ? 0 : y + 1) * size;
    for (let x = 0; x < size; x++) {
      const xm = x === 0 ? size - 1 : x - 1, xp = x === size - 1 ? 0 : x + 1;
      const gx = ((h[yc + xp] * 2 + h[ym + xp] + h[yp + xp]) - (h[yc + xm] * 2 + h[ym + xm] + h[yp + xm])) * 0.125;
      const gy = ((h[yp + xm] + h[yp + x] * 2 + h[yp + xp]) - (h[ym + xm] + h[ym + x] * 2 + h[ym + xp])) * 0.125;
      const s = strength * (scaleMask ? scaleMask[y * size + x] : 1);
      const nx = -gx * s, ny = gy * s;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const k = (yc + x) * 4;
      out[k] = (nx * inv * 0.5 + 0.5) * 255;
      out[k + 1] = (ny * inv * 0.5 + 0.5) * 255;
      out[k + 2] = (inv * 0.5 + 0.5) * 255;
      out[k + 3] = 255;
    }
  }
  return out;
}

/* -------------------------------------------------------- canvases/textures */
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function rgbaToCanvas(size, rgba) {
  const c = makeCanvas(size, size);
  c.getContext('2d').putImageData(new ImageData(rgba, size, size), 0, 0);   // rgba is a Uint8ClampedArray: no copy
  return c;
}
function finishTexture(tex, srgb) {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
}
const colorTexture = (canvas) => finishTexture(new THREE.CanvasTexture(canvas), true);
const dataTexture = (canvas) => finishTexture(new THREE.CanvasTexture(canvas), false);

// Tiled material: { map, normalMap, roughnessMap, aoMap? }. Roughness lives in G
// (three.js reads G), AO in R (three.js reads R; channel 0 = default uv).
function buildMaterial(size, g) {
  const out = {
    map: colorTexture(rgbaToCanvas(size, g.map)),
    normalMap: dataTexture(rgbaToCanvas(size, g.normal)),
    roughnessMap: dataTexture(rgbaToCanvas(size, g.rough)),
  };
  if (g.ao) { out.aoMap = dataTexture(rgbaToCanvas(size, g.ao)); out.aoMap.channel = 0; }
  return out;
}

const cache = new Map();
function memo(key, make) {
  let v = cache.get(key);
  if (v === undefined) { v = make(); cache.set(key, v); }
  return v;
}

/* ----------------------------------------------------------- palettes ---- */
// Per-block colour: linear albedo tone +/- `amount`, plus a warm/cool hue drift,
// converted back to sRGB (tone variation is physically in linear light).
function blockColor(rng, base, amount) {
  const tone = 1 - amount + rng() * 2 * amount;
  const warm = (rng() - 0.5) * 0.18;
  const hue = [1 + warm, 1 + warm * 0.25, 1 - warm * 1.3];
  return base.map((c, k) => clamp(linearToSrgb(c * tone * hue[k]), 0, 1));
}
const srgb3 = (r, g, b) => [r, g, b].map(srgbToLinear);
const BASE_STONE = srgb3(0.55, 0.52, 0.47);   // warm-grey limestone
const BASE_FLAG = srgb3(0.52, 0.51, 0.47);    // grey flagstone
const BASE_WOOD = srgb3(0.36, 0.26, 0.17);    // old dark oak
const MORTAR = [0.34, 0.32, 0.29];             // sRGB lime mortar (luma ~0.32)

/* ------------------------------------------------------------ stoneWall -- */
// Ashlar masonry: 4–5 courses per tile, 1–2 blocks per course with staggered
// vertical joints, recessed dark mortar, per-block tone (+/-12 %), chipped
// edges, fine grain, damp staining near joints, moss/barnacles in the crevices.
function genStoneWall(size, seed, moss) {
  const n = size * size, rng = mulberry32(seed * 31337 + 7);

  // Courses: jittered heights that sum to exactly `size` (keeps the tile periodic).
  // The tile boundary is placed in the MIDDLE of the first course (offset `off`), so
  // no joint lies on the tile edge and the seam crosses plain block faces.
  const nRows = rng() < 0.5 ? 4 : 5;
  const weights = []; let wsum = 0;
  for (let i = 0; i < nRows; i++) { const w = 0.78 + rng() * 0.44; weights.push(w); wsum += w; }
  const cum = [0]; let acc = 0;
  for (let i = 0; i < nRows; i++) { acc += weights[i]; cum.push(i === nRows - 1 ? size : Math.round((acc / wsum) * size)); }
  const off = Math.round(cum[1] * 0.5);
  const rowOf = new Int32Array(size), dyTab = new Float32Array(size);
  let r = 0;
  for (let y = 0; y < size; y++) {
    while (y >= cum[r + 1]) r++;
    rowOf[y] = r; dyTab[y] = Math.min(y - cum[r], cum[r + 1] - y);
  }
  // Vertical joints, staggered left/right between courses, always inside the tile.
  // A "single block" course carries a hidden tight joint (hairline, same block).
  const rows = [];
  let side = rng() < 0.5 ? 0 : 1;
  for (let r = 0; r < nRows; r++) {
    const single = rng() < 0.3;
    const xj = (side === 0 ? 0.26 + rng() * 0.18 : 0.56 + rng() * 0.18) * size; side ^= 1;
    const c0 = blockColor(rng, BASE_STONE, 0.12);
    rows.push({ y0: cum[r], y1: cum[r + 1], xj, hidden: single, col: [c0, single ? c0 : blockColor(rng, BASE_STONE, 0.12)] });
  }

  // smooth fields, one shared upsampling pass: joint wobble, edge chipping, broad weathering,
  // damp stains, moss patches, moss hue variation
  const [wob, chipN, weather, stainN, mossN, mossHue, barn] = fbmGroup(size, [[5, 4, 2, seed + 1], [28, 28, 2, seed + 2], [3, 3, 4, seed + 4], [4, 4, 3, seed + 5], [6, 6, 3, seed + 6], [30, 30, 2, seed + 7], [40, 40, 1, seed + 8]]);   // barn: barnacle speckles
  const grain = grainSource(size, seed + 3);          // fine grain (inline)

  // Sparse chips: discs centred on joints (eroded corners / broken edges).
  const chipMask = takeField(size).fill(0);
  const twoRows = rows.filter((R) => !R.hidden);
  const nChips = 10 + Math.floor(rng() * 8);
  for (let c = 0; c < nChips; c++) {
    let cx, cy;
    if (twoRows.length && rng() < 0.45) {
      const R = twoRows[Math.floor(rng() * twoRows.length)];
      cx = R.xj; cy = lerp(R.y0, R.y1, 0.25 + rng() * 0.5) + off; if (cy >= size) cy -= size;
    } else {
      cx = rng() * size; cy = cum[Math.floor(rng() * nRows)] + off; if (cy >= size) cy -= size;
    }
    const rad = size * (0.012 + rng() * 0.022), depth = 0.45 + rng() * 0.45, ext = Math.ceil(rad + 2);
    for (let py = Math.floor(cy) - ext; py <= cy + ext; py++) {
      const yi = ((py % size) + size) % size;
      for (let px = Math.floor(cx) - ext; px <= cx + ext; px++) {
        const xi = ((px % size) + size) % size, idx = yi * size + xi;
        const v = (1 - smoothstep(rad - 2.5, rad + 0.5, Math.hypot(px - cx, py - cy))) * depth;
        if (v > chipMask[idx]) chipMask[idx] = v;
      }
    }
  }

  const map = new Uint8ClampedArray(n * 4), rough = new Uint8ClampedArray(n * 4), ao = new Uint8ClampedArray(n * 4);
  const h = takeField(size);
  const jw = size * 0.0068, wobAmp = size * 0.012, chipAmp = size * 0.006;
  const th = 0.74 - 0.56 * moss, mossGate = smoothstep(0, 0.05, moss);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const w0 = (wob[i] - 0.5) * 2 * wobAmp;
      let ty = (((y + w0) | 0) % size + size) % size - off; if (ty < 0) ty += size;
      const R = rows[rowOf[ty]], dy = dyTab[ty];
      let d = dy, blk = 0, hair = 0;
      if (R.xj >= 0) {
        let s = x + w0 - R.xj; s -= Math.round(s / size) * size;
        if (R.hidden) hair = 1 - smoothstep(0.4, 1.4, Math.abs(s));
        else { d = Math.min(Math.abs(s), dy); blk = s > 0 ? 1 : 0; }
      }
      const chip = (chipN[i] - 0.5) * 2 * chipAmp;
      const m = smoothstep(-1.0, 1.6, d + chip - jw);   // 1 = block face, 0 = joint
      const chipM = chipMask[i];
      const g = grainAt(grain.grng, grain.glat, grain.m, x, y), wf = weather[i];

      // moss / barnacles in the crevices
      let mossM = 0;
      if (mossGate > 0) mossM = smoothstep(th, th + 0.09, mossN[i]) * clamp(1 - d / (size * 0.11), 0, 1) * mossGate;

      // height: block face ~1, mortar ~0.12, chips recessed, moss slightly raised
      let hv = lerp(0.12 + 0.06 * g, 1 + 0.05 * (g - 0.5) * 2 + 0.06 * (wf - 0.5) * 2, m) - chipM * 0.5 * m + mossM * 0.05 - hair * 0.06;
      if (hv < 0) hv = 0;
      h[i] = hv;

      // albedo: damp staining darkens the stone next to joints (not the mortar itself)
      const s0 = clamp(1 - d / (size * 0.14), 0, 1);                    // damp staining fades with distance from joints
      const stain = s0 * Math.sqrt(s0) * smoothstep(0.42, 0.68, stainN[i]);
      const damp = 1 - 0.22 * stain * (0.15 + 0.85 * m);
      const ts = (0.93 + 0.14 * wf) * (0.96 + 0.08 * (g - 0.5)), tm = 0.8 + 0.4 * g;
      const col = R.col[blk], fresh = chipM * 0.06 * m, hairK = 1 - 0.35 * hair * (0.6 + 0.4 * g);
      let cr = (lerp(MORTAR[0] * tm, col[0] * ts, m) + fresh) * damp * hairK;
      let cg = (lerp(MORTAR[1] * tm, col[1] * ts, m) + fresh) * damp * hairK;
      let cb = (lerp(MORTAR[2] * tm, col[2] * ts, m) + fresh) * damp * hairK;
      if (mossM > 0) {
        const mh = mossHue[i], k = mossM * 0.92, sp = 0.9 + 0.2 * (g - 0.5);
        cr = lerp(cr, lerp(0.30, 0.45, mh) * sp, k); cg = lerp(cg, lerp(0.37, 0.48, mh) * sp, k); cb = lerp(cb, lerp(0.23, 0.40, mh) * sp, k);
        if (barn[i] > 0.84) { const b = mossM * 0.85; cr = lerp(cr, 0.64, b); cg = lerp(cg, 0.65, b); cb = lerp(cb, 0.61, b); }
      }
      const k4 = i * 4;
      map[k4] = cr * 255; map[k4 + 1] = cg * 255; map[k4 + 2] = cb * 255; map[k4 + 3] = 255;

      // roughness: 0.72 (damp) .. 0.95 (mortar, moss)
      let ro = lerp(0.95, 0.86 + 0.09 * (wf - 0.5) * 2 + 0.05 * (g - 0.5) * 2, m);
      ro = lerp(ro, 0.72, stain * m);
      ro = clamp(lerp(ro, 0.95, mossM), 0.72, 0.95);
      rough[k4] = rough[k4 + 1] = rough[k4 + 2] = ro * 255; rough[k4 + 3] = 255;

      // ambient occlusion: dark in joints and chips
      const a = (0.55 + 0.45 * smoothstep(0, size * 0.045, d)) * (1 - 0.12 * chipM);
      ao[k4] = ao[k4 + 1] = ao[k4 + 2] = a * 255; ao[k4 + 3] = 255;
    }
  }
  const normal = normalFromHeight(size, h, 2.2);
  dropFields(wob, chipN, weather, stainN, mossN, mossHue, barn, chipMask, h);
  return { map, normal, rough, ao };
}

/* ---------------------------------------------------------- columnStone -- */
// Column drums: one horizontal joint every third of the tile, subtle vertical
// weathering streaks, same limestone family as stoneWall but smoother and with
// far less moss (only right at the joints).
function genColumnStone(size, seed) {
  const n = size * size, rng = mulberry32(seed * 31337 + 7);
  const w = [0.9 + rng() * 0.2, 0.9 + rng() * 0.2, 0.9 + rng() * 0.2], sw = w[0] + w[1] + w[2];
  const b1 = Math.round(w[0] / sw * size), b2 = Math.round((w[0] + w[1]) / sw * size);
  const bounds = [0, b1, b2, size];
  const off = Math.round(b1 * 0.5);   // tile boundary = middle of a drum (no joint on the seam)
  const tones = [blockColor(rng, BASE_STONE, 0.10), blockColor(rng, BASE_STONE, 0.10), blockColor(rng, BASE_STONE, 0.10)];
  const rowOf = new Int32Array(size), dyTab = new Float32Array(size);
  let r = 0;
  for (let y = 0; y < size; y++) { while (y >= bounds[r + 1]) r++; rowOf[y] = r; dyTab[y] = Math.min(y - bounds[r], bounds[r + 1] - y); }

  const [wob, chipN, weather, streak, mossN] = fbmGroup(size, [[4, 3, 2, seed + 1], [28, 28, 2, seed + 2], [3, 3, 4, seed + 4], [24, 2, 3, seed + 5], [8, 8, 2, seed + 6]]);   // streak: long in y, fine in x
  const grain = grainSource(size, seed + 3);

  const map = new Uint8ClampedArray(n * 4), rough = new Uint8ClampedArray(n * 4), ao = new Uint8ClampedArray(n * 4);
  const h = takeField(size);
  const jw = size * 0.006, wobAmp = size * 0.008, chipAmp = size * 0.004;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      let yp = (((y + (wob[i] - 0.5) * 2 * wobAmp) | 0) % size + size) % size - off; if (yp < 0) yp += size;
      const d = dyTab[yp], col = tones[rowOf[yp]];
      const m = smoothstep(-0.8, 1.6, d + (chipN[i] - 0.5) * 2 * chipAmp - jw);
      const g = grainAt(grain.grng, grain.glat, grain.m, x, y), wf = weather[i], st = smoothstep(0.58, 0.78, streak[i]);
      const mossM = smoothstep(0.62, 0.72, mossN[i]) * clamp(1 - d / (size * 0.05), 0, 1) * 0.9;
      h[i] = lerp(0.2 + 0.05 * g, 1 + 0.025 * (g - 0.5) * 2 + 0.03 * (wf - 0.5) * 2, m) + mossM * 0.03;
      const ts = (0.93 + 0.14 * wf) * (0.97 + 0.06 * (g - 0.5)) * (1 - 0.16 * st), tm = 0.8 + 0.4 * g;
      let cr = lerp(MORTAR[0] * tm, col[0] * ts, m), cg = lerp(MORTAR[1] * tm, col[1] * ts, m), cb = lerp(MORTAR[2] * tm, col[2] * ts, m);
      const k = mossM * 0.9;
      cr = lerp(cr, 0.36, k); cg = lerp(cg, 0.43, k); cb = lerp(cb, 0.30, k);
      const k4 = i * 4;
      map[k4] = cr * 255; map[k4 + 1] = cg * 255; map[k4 + 2] = cb * 255; map[k4 + 3] = 255;
      const ro = clamp(lerp(lerp(0.9, 0.8 + 0.08 * (wf - 0.5) * 2 + 0.03 * (g - 0.5) * 2, m), 0.95, mossM), 0.6, 0.95);
      rough[k4] = rough[k4 + 1] = rough[k4 + 2] = ro * 255; rough[k4 + 3] = 255;
      const a = 0.6 + 0.4 * smoothstep(0, size * 0.03, d);
      ao[k4] = ao[k4 + 1] = ao[k4 + 2] = a * 255; ao[k4 + 3] = 255;
    }
  }
  const normal = normalFromHeight(size, h, 1.5);
  dropFields(wob, chipN, weather, streak, mossN, h);
  return { map, normal, rough, ao };
}

/* ------------------------------------------------------------- flagstones -- */
// Irregular polygonal stones (jittered 3x3 Voronoi, domain-warped), dark narrow
// gaps, worn dished tops, wet puddle patches (darker, roughness 0.45, flatter).
function genFlagstones(size, seed) {
  const n = size * size, rng = mulberry32(seed * 31337 + 7);
  const [warpX, warpY, worn, puddleN] = fbmGroup(size, [[3, 3, 3, seed + 1], [3, 3, 3, seed + 2], [5, 5, 3, seed + 3], [3, 3, 3, seed + 5]]);
  const vor = voronoiField(size, 3, 0.9, seed, warpX, warpY, size * 0.07);
  const cols = []; for (let k = 0; k < 9; k++) cols.push(blockColor(rng, BASE_FLAG, 0.10));
  const grain = grainSource(size, seed + 4);
  const GAP = [0.20, 0.19, 0.17];
  const map = new Uint8ClampedArray(n * 4), rough = new Uint8ClampedArray(n * 4), ao = new Uint8ClampedArray(n * 4);
  const h = takeField(size), scale = takeField(size);
  const gw = size * 0.008;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const edge = vor.F2[i] - vor.F1[i];            // ~2x distance to the nearest border
      const m = smoothstep(gw - 0.8, gw + 1.8, edge); // 1 = stone top, 0 = gap
      const pn = puddleN[i], puddle = smoothstep(0.57, 0.66, pn), rim = smoothstep(0.5, 0.57, pn) * (1 - puddle);
      const col = cols[vor.id[i]], w = worn[i], g = grainAt(grain.grng, grain.glat, grain.m, x, y);
      const dish = clamp(1 - vor.F1[i] / (size * 0.3), 0, 1);
      const hv = lerp(0.2 + 0.05 * g, 1 - 0.1 * dish + 0.06 * (w - 0.5) * 2 + 0.03 * (g - 0.5) * 2, m);
      h[i] = lerp(hv, 0.9, puddle * 0.85);           // water fills the gaps
      const ts = (0.9 + 0.2 * w) * (0.96 + 0.08 * (g - 0.5)) * (1 + 0.06 * dish), tm = 0.8 + 0.4 * g;
      const wet = (1 - 0.3 * puddle) * (1 - 0.12 * rim);
      const k4 = i * 4;
      map[k4] = lerp(GAP[0] * tm, col[0] * ts, m) * wet * 255;
      map[k4 + 1] = lerp(GAP[1] * tm, col[1] * ts, m) * wet * 255;
      map[k4 + 2] = lerp(GAP[2] * tm, col[2] * ts, m) * wet * 255;
      map[k4 + 3] = 255;
      const ro = lerp(lerp(0.9, 0.84 + 0.08 * (w - 0.5) * 2, m), 0.45, puddle);
      rough[k4] = rough[k4 + 1] = rough[k4 + 2] = ro * 255; rough[k4 + 3] = 255;
      const a = lerp(0.5 + 0.5 * smoothstep(0, size * 0.05, edge), 1, puddle * 0.8);
      ao[k4] = ao[k4 + 1] = ao[k4 + 2] = a * 255; ao[k4 + 3] = 255;
      scale[i] = 1 - 0.75 * puddle;
  }
  }
  const normal = normalFromHeight(size, h, 2.6, scale);
  dropFields(warpX, warpY, worn, puddleN, vor.F1, vor.F2, h, scale);
  return { map, normal, rough, ao };
}

/* ------------------------------------------------------------------ rock -- */
// Slate blue-gray cliff rock: fbm mottling, warped horizontal strata, sparse
// Voronoi cracks, darker crevices (height-driven AO), stronger normal map.
function genRock(size, seed) {
  const [mott, fine, warp, crackMask] = fbmGroup(size, [[4, 4, 5, seed + 1], [32, 32, 2, seed + 2], [3, 3, 3, seed + 3], [3, 3, 3, seed + 4]]);
  // cracks only exist where the mask passes, so the Voronoi is only evaluated there (skip array)
  const skip = takeField(size);
  for (let i = 0; i < skip.length; i++) skip[i] = crackMask[i] < 0.4 ? 1 : 0;
  const vor = voronoiField(size, 3, 0.95, seed, warp, warp, size * 0.06, skip);
  const bands = 14, bvals = lattice(seed + 7, bands, 1);
  const n = size * size, map = new Uint8ClampedArray(n * 4), rough = new Uint8ClampedArray(n * 4), ao = new Uint8ClampedArray(n * 4);
  const h = takeField(size);
  const BASE = [0.40, 0.43, 0.48]; // sRGB slate blue-gray
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // strata: horizontal bands, warped by fbm, with a gentle periodic dip (no seam)
      const b = vnoise1(y * bands / size + (warp[i] - 0.5) * 1.6 + Math.sin(x / size * TAU) * 0.5, bvals, bands);
      const mo = mott[i], fi = fine[i];
      const edge = (vor.F2[i] - vor.F1[i]) / size;
      const crack = Math.exp(-(edge * edge) / (0.016 * 0.016)) * smoothstep(0.46, 0.58, crackMask[i]);
      const layer = Math.floor(b * 6) / 6;           // stepped slate layers, one tone per layer
      const fac = Math.floor(fi * 4) / 4;            // small faceted fracture planes
      const hv = clamp(0.5 + 0.22 * (mo - 0.5) * 2 + 0.12 * (fi - 0.5) * 2 + 0.16 * (layer - 0.5) * 2 + 0.14 * (fac - 0.5) * 2 - 0.5 * crack, 0, 1);
      h[i] = hv;
      const shade = 0.6 + 0.4 * smoothstep(0.1, 0.7, hv);
      const seam = 1 - smoothstep(0.0, 0.09, b * 6 - layer * 6);   // thin dark parting between layers
      const tone = (0.85 + 0.3 * mo) * (0.82 + 0.36 * layer) * (1 - 0.25 * seam) * (0.95 + 0.1 * (fi - 0.5)) * shade * (1 - 0.55 * crack);
      const k4 = i * 4;
      map[k4] = BASE[0] * tone * 255; map[k4 + 1] = BASE[1] * tone * 255; map[k4 + 2] = BASE[2] * tone * 255; map[k4 + 3] = 255;
      const ro = clamp(0.82 + 0.1 * (mo - 0.5) * 2 + 0.08 * crack, 0.6, 0.98);
      rough[k4] = rough[k4 + 1] = rough[k4 + 2] = ro * 255; rough[k4 + 3] = 255;
      const a = 0.45 + 0.55 * smoothstep(0.1, 0.75, hv);
      ao[k4] = ao[k4 + 1] = ao[k4 + 2] = a * 255; ao[k4 + 3] = 255;
    }
  }
  const normal = normalFromHeight(size, h, 5.0);
  dropFields(mott, fine, warp, crackMask, skip, vor.F1, vor.F2, h);
  return { map, normal, rough, ao };
}

/* --------------------------------------------------------------- shingle -- */
// Beach pebbles: two passes of ellipses (hundreds) rasterised as domes into a
// height field (wrapped indices), gray-blue tones, a darker wet band variation.
function genShingle(size, seed) {
  const n = size * size, rng = mulberry32(seed * 31337 + 7);
  const h = takeField(size).fill(0), cr = takeField(size).fill(0.14), cg = takeField(size).fill(0.14), cb = takeField(size).fill(0.15);
  function pebble(cx, cy, a, b, rot, hmax, col) {
    const cs = Math.cos(rot), sn = Math.sin(rot), ext = Math.ceil(a) + 1;
    for (let v = -ext; v <= ext; v++) {
      for (let u = -ext; u <= ext; u++) {
        const rr = (u * u) / (a * a) + (v * v) / (b * b);
        if (rr >= 1) continue;
        const xi = (Math.round(cx + u * cs - v * sn) % size + size) % size, yi = (Math.round(cy + u * sn + v * cs) % size + size) % size;
        const idx = yi * size + xi, z = hmax * Math.sqrt(1 - rr);
        if (z > h[idx]) { h[idx] = z; cr[idx] = col[0]; cg[idx] = col[1]; cb[idx] = col[2]; }
      }
    }
  }
  function pebbleColor(dark) {
    const l = (0.28 + rng() * 0.36) * dark, hue = rng();
    // gray-blue with a few warmer (brown-gray) stones: hue 0 = coolest, 1 = warmest
    return [clamp(l * (0.9 + hue * 0.18), 0, 1), clamp(l * (0.98 + hue * 0.03), 0, 1), clamp(l * (1.14 - hue * 0.2), 0, 1)];
  }
  // pass 1: large pebbles on a jittered grid
  const c1 = 20, cell = size / c1;
  for (let j = 0; j < c1; j++) {
    for (let i = 0; i < c1; i++) {
      const cx = (i + 0.5 + (rng() - 0.5) * 0.9) * cell, cy = (j + 0.5 + (rng() - 0.5) * 0.9) * cell;
      const a = cell * (0.44 + rng() * 0.12);
      pebble(cx, cy, a, a * (0.62 + rng() * 0.38), rng() * Math.PI, 0.6 + rng() * 0.4, pebbleColor(1));
    }
  }
  // pass 2: small pebbles filling the gaps
  const c2 = 40, cell2 = size / c2;
  for (let j = 0; j < c2; j++) {
    for (let i = 0; i < c2; i++) {
      const cx = (i + 0.5 + (rng() - 0.5) * 0.9) * cell2, cy = (j + 0.5 + (rng() - 0.5) * 0.9) * cell2;
      if (h[(Math.round(cy) % size) * size + (Math.round(cx) % size)] > 0.12) continue;
      const a = cell2 * (0.26 + rng() * 0.14);
      pebble(cx, cy, a, a * (0.65 + rng() * 0.35), rng() * Math.PI, 0.25 + rng() * 0.25, pebbleColor(0.85));
    }
  }
  const wet = fbmField(size, 3, 2, 3, seed + 1), grain = grainSource(size, seed + 2);
  const map = new Uint8ClampedArray(n * 4), rough = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const wetM = smoothstep(0.5, 0.62, wet[i]), g = grainAt(grain.grng, grain.glat, grain.m, x, y), k4 = i * 4;
      const sp = 0.93 + 0.14 * (g - 0.5), dk = 1 - 0.32 * wetM, bg = (0.8 + 0.4 * g) * dk;
      if (h[i] > 0.03) {
        map[k4] = cr[i] * sp * dk * 255; map[k4 + 1] = cg[i] * sp * dk * 255; map[k4 + 2] = cb[i] * sp * dk * 255;
        rough[k4] = rough[k4 + 1] = rough[k4 + 2] = lerp(0.75 + 0.12 * (g - 0.5), 0.42, wetM) * 255;
      } else {
        map[k4] = 0.14 * bg * 255; map[k4 + 1] = 0.14 * bg * 255; map[k4 + 2] = 0.15 * bg * 255;
        rough[k4] = rough[k4 + 1] = rough[k4 + 2] = lerp(0.9, 0.55, wetM) * 255;
      }
      map[k4 + 3] = 255; rough[k4 + 3] = 255;
    }
  }
  const normal = normalFromHeight(size, h, 3.0);
  dropFields(h, cr, cg, cb, wet);
  return { map, normal, rough };
}

/* ------------------------------------------------------------------ wood -- */
// Old dark oak: 4–6 vertical planks (dark gaps), wavy vertical grain lines,
// fine fibre, iron nail heads with a rust halo; normal + roughness.
function genWood(size, seed) {
  const n = size * size, rng = mulberry32(seed * 31337 + 7);
  // Planks: widths that sum to exactly `size`; the tile boundary runs through the MIDDLE of
  // the first plank (offset `off`) so no gap lies on the seam (grain is continuous there).
  const nP = 4 + Math.floor(rng() * 3), ws = []; let sw = 0;
  for (let i = 0; i < nP; i++) { const w = 0.8 + rng() * 0.4; ws.push(w); sw += w; }
  const cum = [0]; let acc = 0;
  for (let i = 0; i < nP; i++) { acc += ws[i]; cum.push(i === nP - 1 ? size : Math.round((acc / sw) * size)); }
  const off = Math.round(cum[1] * 0.5);
  const rowPlank = new Int32Array(size), rowDx = new Float32Array(size), tones = [];
  let p = 0;
  for (let x = 0; x < size; x++) { while (x >= cum[p + 1]) p++; rowPlank[x] = p; rowDx[x] = Math.min(x - cum[p], cum[p + 1] - 1 - x); }
  for (let i = 0; i < nP; i++) tones.push(blockColor(rng, BASE_WOOD, 0.12));
  // per-column tables in tile coordinates (x -> shifted row coordinate)
  const plankOf = new Int32Array(size), dxTab = new Float32Array(size);
  for (let x = 0; x < size; x++) { const t = (x - off + size) % size; plankOf[x] = rowPlank[t]; dxTab[x] = rowDx[t]; }

  // nail heads: two per plank (near top and bottom), dome + highlight + rust halo
  const nailZ = takeField(size).fill(0), nailHi = takeField(size).fill(0), halo = takeField(size).fill(0);
  const nr = size * 0.0125;
  const plankCentre = (i) => (cum[i] + cum[i + 1]) * 0.5 + off;   // plank centre line, tile coordinates
  for (let i = 0; i < nP; i++) {
    for (const yt of [0.09 + rng() * 0.05, 0.86 + rng() * 0.05]) {
      const cx = ((plankCentre(i) + (rng() - 0.5) * (cum[i + 1] - cum[i]) * 0.3) % size + size) % size, cy = yt * size;
      const ext = Math.ceil(nr * 1.6);
      for (let py = Math.floor(cy - ext); py <= cy + ext; py++) {
        const yi = ((py % size) + size) % size;
        for (let px = Math.floor(cx - ext); px <= cx + ext; px++) {
          const xi = ((px % size) + size) % size;
          const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy) / nr, idx = yi * size + xi;
          if (d < 1) nailZ[idx] = Math.max(nailZ[idx], 1 - d * d);
          const dh = Math.hypot(px + 0.5 - cx + nr * 0.35, py + 0.5 - cy + nr * 0.35) / (nr * 0.4);
          if (dh < 1) nailHi[idx] = Math.max(nailHi[idx], 1 - dh * dh);
          if (d < 1.7) halo[idx] = Math.max(halo[idx], smoothstep(1.7, 1.0, d) * (d > 0.95 ? 1 : smoothstep(0.8, 1.0, d)));
        }
      }
    }
  }

  const [warp, fiber, chipN] = fbmGroup(size, [[3, 3, 3, seed + 1], [96, 6, 2, seed + 2], [24, 24, 2, seed + 3]]);
  const gJit = lattice(seed + 9, 18, 1), gTone = lattice(seed + 10, 9, 1);   // 1D: grain line jitter / per-line tone
  // per-column grain terms (depend on x and the plank only)
  const colPhase = new Float32Array(size), colJit = new Float32Array(size), colTone = new Float32Array(size);
  for (let x = 0; x < size; x++) {
    const p2 = plankOf[x], u = x / size + p2 * 0.37;
    colPhase[x] = x * 46 / size + p2 * 0.37; colJit[x] = vnoise1(u * 18, gJit, 18) * 0.3; colTone[x] = 0.6 + 0.8 * vnoise1(u * 9, gTone, 9);
  }
  const map = new Uint8ClampedArray(n * 4), rough = new Uint8ClampedArray(n * 4), h = takeField(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x, p2 = plankOf[x], col = tones[p2];
      const m = smoothstep(1.2, 2.8, dxTab[x] + (chipN[i] - 0.5) * 3);        // 1 = plank face, 0 = gap
      // grain: vertical lines, spacing jittered by 1D noise, each line with its own tone
      const ring = Math.sin(TAU * (colPhase[x] + (warp[i] - 0.5) * 1.4 + colJit[x]));
      const g = Math.pow(0.5 + 0.5 * ring, 2.0) * colTone[x], fb = fiber[i];   // g: 0 on dark grain lines
      const nz = nailZ[i], nh = nailHi[i], ha = halo[i];
      let cr = lerp(0.07, col[0] * (0.74 + 0.26 * g) * (0.94 + 0.12 * (fb - 0.5)), m);
      let cg = lerp(0.07, col[1] * (0.74 + 0.26 * g) * (0.94 + 0.12 * (fb - 0.5)), m);
      let cb = lerp(0.07, col[2] * (0.74 + 0.26 * g) * (0.94 + 0.12 * (fb - 0.5)), m);
      cr = lerp(cr, 0.33 * (0.8 + 0.4 * fb), ha * 0.6); cg = lerp(cg, 0.20 * (0.8 + 0.4 * fb), ha * 0.6); cb = lerp(cb, 0.12 * (0.8 + 0.4 * fb), ha * 0.6);
      if (nz > 0) {
        const head = 0.8 + 0.4 * fb;
        cr = lerp(cr, 0.17 * head, clamp(nz * 3, 0, 1)); cg = lerp(cg, 0.16 * head, clamp(nz * 3, 0, 1)); cb = lerp(cb, 0.15 * head, clamp(nz * 3, 0, 1));
        cr = lerp(cr, 0.50, nh); cg = lerp(cg, 0.48, nh); cb = lerp(cb, 0.45, nh);
      }
      h[i] = m * (1 + 0.05 * (g - 0.5) * 2 + 0.03 * (fb - 0.5) * 2) + nz * 0.35;
      const k4 = i * 4;
      map[k4] = cr * 255; map[k4 + 1] = cg * 255; map[k4 + 2] = cb * 255; map[k4 + 3] = 255;
      let ro = lerp(0.95, 0.7 + 0.14 * (1 - g) + 0.08 * (fb - 0.5), m);
      ro = lerp(ro, 0.9, ha); ro = lerp(ro, 0.55, clamp(nz * 3, 0, 1));
      rough[k4] = rough[k4 + 1] = rough[k4 + 2] = ro * 255; rough[k4 + 3] = 255;
    }
  }
  const normal = normalFromHeight(size, h, 2.0);
  dropFields(nailZ, nailHi, halo, warp, fiber, chipN, h);
  return { map, normal, rough };
}

/* ------------------------------------------------------------------ iron -- */
// Dark rusted iron: fbm mottling, rust patches, fine pitting (Voronoi points),
// pits darker and recessed; roughness low on bare iron, high on rust and pits.
function genIron(size, seed) {
  const [mott, rustN, fine] = fbmGroup(size, [[4, 4, 4, seed + 1], [3, 3, 4, seed + 2], [16, 16, 3, seed + 3]]);
  const vor = voronoiField(size, 12, 1.0, seed, null, null, 0);
  const n = size * size, map = new Uint8ClampedArray(n * 4), rough = new Uint8ClampedArray(n * 4), h = takeField(size);
  for (let i = 0; i < n; i++) {
    const rust = smoothstep(0.5, 0.66, rustN[i]), mo = mott[i], fi = fine[i];
    const k3 = vor.id[i] * 3;
    const pit = (1 - smoothstep(1.4, 2.8, vor.F1[i])) * (0.4 + 0.6 * vor.sites[k3 + 2]) * (0.35 + 0.65 * rust);
    const k4 = i * 4, dark = 1 - 0.5 * pit;
    map[k4] = lerp(0.19 * (0.85 + 0.3 * mo), 0.43 * (0.8 + 0.4 * fi), rust) * dark * 255;
    map[k4 + 1] = lerp(0.20 * (0.85 + 0.3 * mo), 0.22 * (0.8 + 0.4 * fi), rust) * dark * 255;
    map[k4 + 2] = lerp(0.21 * (0.85 + 0.3 * mo), 0.12 * (0.8 + 0.4 * fi), rust) * dark * 255;
    map[k4 + 3] = 255;
    const ro = lerp(lerp(0.5 + 0.12 * (mo - 0.5) * 2, 0.9 + 0.08 * (fi - 0.5) * 2, rust), 0.95, pit);
    rough[k4] = rough[k4 + 1] = rough[k4 + 2] = clamp(ro, 0.3, 0.98) * 255; rough[k4 + 3] = 255;
    h[i] = 0.6 + 0.1 * (mo - 0.5) * 2 + 0.06 * (fi - 0.5) * 2 + 0.08 * rust - 0.9 * pit;
  }
  const normal = normalFromHeight(size, h, 3.5);
  dropFields(mott, rustN, fine, vor.F1, vor.F2, h);
  return { map, normal, rough };
}

/* ---------------------------------------------------------------- bronze -- */
// Tarnished bronze: polished gold-bronze on high spots, darker tarnish elsewhere,
// green verdigris patina in the crevices of a fbm relief; roughness 0.3–0.85.
function genBronze(size, seed) {
  const [hN, polish, patN, fine] = fbmGroup(size, [[5, 5, 4, seed + 1], [3, 3, 3, seed + 2], [3, 3, 3, seed + 3], [24, 24, 2, seed + 4]]);
  const vor = voronoiField(size, 7, 0.9, seed + 5, null, null, 0);   // hammered dimples (bell cast)
  const cellR = size / 7 * 0.8;
  const n = size * size, map = new Uint8ClampedArray(n * 4), rough = new Uint8ClampedArray(n * 4), h = takeField(size);
  for (let i = 0; i < n; i++) {
    const q = vor.F1[i] / cellR, dome = q < 1 ? 1 - q * q : 0;        // 1 at the dome centre, 0 between domes
    const crev = smoothstep(0.5, 0.32, hN[i]), po = polish[i], fi = fine[i];
    // verdigris sits in the low areas: fbm crevices and the seams between hammer dimples
    const patina = clamp(smoothstep(0.55, 0.7, patN[i]) * (0.35 + 0.65 * crev) * (1.25 - 0.5 * dome) * 1.4, 0, 1);
    const tarn = smoothstep(0.6, 0.4, po) * (1 - 0.6 * dome);        // dome centres stay polished
    const k4 = i * 4;
    let cr = lerp(0.62 * (0.8 + 0.4 * po), 0.42 * (0.9 + 0.2 * fi), tarn), cg = lerp(0.47 * (0.8 + 0.4 * po), 0.33 * (0.9 + 0.2 * fi), tarn), cb = lerp(0.24 * (0.8 + 0.4 * po), 0.18 * (0.9 + 0.2 * fi), tarn);
    cr = lerp(cr, 0.33 * (0.85 + 0.3 * fi), patina); cg = lerp(cg, 0.52 * (0.85 + 0.3 * fi), patina); cb = lerp(cb, 0.42 * (0.85 + 0.3 * fi), patina);
    map[k4] = cr * 255; map[k4 + 1] = cg * 255; map[k4 + 2] = cb * 255; map[k4 + 3] = 255;
    const ro = lerp(lerp(0.32, 0.55, tarn) + 0.05 * (fi - 0.5), 0.85, patina);
    rough[k4] = rough[k4 + 1] = rough[k4 + 2] = clamp(ro, 0.2, 0.95) * 255; rough[k4 + 3] = 255;
    h[i] = 0.35 * hN[i] + 0.04 * (fi - 0.5) * 2 + 0.45 * dome - 0.08 * patina;
  }
  const normal = normalFromHeight(size, h, 3.0);
  dropFields(hN, polish, patN, fine, vor.F1, vor.F2, h);
  return { map, normal, rough };
}

/* --------------------------------------------------------------- plaster -- */
// Old pale lime plaster: fbm mottling, hairline cracks (warped Voronoi borders,
// thin, only where a mask passes), yellow-brown water stains with darker rims.
function genPlaster(size, seed) {
  const [mott, fine, warp, crackMask, stainN] = fbmGroup(size, [[4, 4, 5, seed + 1], [32, 32, 2, seed + 2], [3, 3, 3, seed + 3], [2, 2, 2, seed + 4], [3, 3, 3, seed + 5]]);
  // hairline cracks only where the mask passes: skip the Voronoi elsewhere
  const skip = takeField(size);
  for (let i = 0; i < skip.length; i++) skip[i] = crackMask[i] < 0.48 ? 1 : 0;
  const vor = voronoiField(size, 3, 0.9, seed, warp, warp, size * 0.05, skip);
  const n = size * size, map = new Uint8ClampedArray(n * 4), rough = new Uint8ClampedArray(n * 4), h = takeField(size);
  for (let i = 0; i < n; i++) {
    const edge = (vor.F2[i] - vor.F1[i]) / size;
    const crack = (1 - smoothstep(0.0012, 0.0032, edge)) * smoothstep(0.5, 0.62, crackMask[i]);
    const st = stainN[i], stainIn = smoothstep(0.56, 0.7, st), rim = smoothstep(0.5, 0.55, st) * (1 - smoothstep(0.55, 0.6, st));
    const k4 = i * 4;
    let cr = 0.74 * (0.92 + 0.16 * mott[i]) * (0.97 + 0.06 * (fine[i] - 0.5));
    let cg = 0.72 * (0.92 + 0.16 * mott[i]) * (0.97 + 0.06 * (fine[i] - 0.5));
    let cb = 0.67 * (0.92 + 0.16 * mott[i]) * (0.97 + 0.06 * (fine[i] - 0.5));
    cr = lerp(cr, 0.66, stainIn * 0.6); cg = lerp(cg, 0.60, stainIn * 0.6); cb = lerp(cb, 0.47, stainIn * 0.6);
    const rimK = 1 - 0.15 * rim, ck = 1 - 0.45 * crack;
    map[k4] = cr * rimK * ck * 255; map[k4 + 1] = cg * rimK * ck * 255; map[k4 + 2] = cb * rimK * ck * 255; map[k4 + 3] = 255;
    const ro = clamp(0.88 + 0.06 * (mott[i] - 0.5) * 2 - 0.08 * stainIn + 0.07 * crack, 0.6, 0.98);
    rough[k4] = rough[k4 + 1] = rough[k4 + 2] = ro * 255; rough[k4 + 3] = 255;
    h[i] = 0.5 + 0.12 * (mott[i] - 0.5) * 2 + 0.04 * (fine[i] - 0.5) * 2 - 0.3 * crack;
  }
  const normal = normalFromHeight(size, h, 1.6);
  dropFields(mott, fine, warp, crackMask, stainN, skip, vor.F1, vor.F2, h);
  return { map, normal, rough };
}

/* ------------------------------------------------------------- glyphAtlas -- */
// Cell (col,row), row counted from the TOP of the canvas, is the pixel rect
// [col*256, row*256, 256, 256]. three.js uploads canvas textures with flipY=true
// (canvas top row -> v=1). GLYPH_UV[name] = [u0, vTop, u1, vBottom]: the cell's
// top-left (u0, vTop) and bottom-right (u1, vBottom) corners in three.js UV space
// (v up), i.e. u: col/4 .. (col+1)/4 and v: 1-row/2 (top) .. 1-(row+1)/2 (bottom).
// For a PlaneGeometry with default UVs use a CLONE of the atlas texture with
// repeat.set(u1-u0, vTop-vBottom) and offset.set(u0, vBottom).
export const GLYPH_UV = {
  tide: [0, 1, 0.25, 0.5], moon: [0.25, 1, 0.5, 0.5], spiral: [0.5, 1, 0.75, 0.5], chevron: [0.75, 1, 1, 0.5],
  ripple: [0, 0.5, 0.25, 0], gate: [0.25, 0.5, 0.5, 0], eye: [0.5, 0.5, 0.75, 0], ladder: [0.75, 0.5, 1, 0],
};
function genGlyphAtlas() {
  const W = 1024, H = 512, cell = 256;
  const c = makeCanvas(W, H), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.lineWidth = 20;
  const at = (col, row, rot = 0) => { ctx.save(); ctx.translate(col * cell + cell / 2, row * cell + cell / 2); if (rot) ctx.rotate(rot); };
  const done = () => ctx.restore();

  // (0,0) tide-line: long wavy line, three short dashes below
  at(0, 0); ctx.beginPath();
  for (let x = -84; x <= 84; x += 4) { const y = -20 + Math.sin((x / 84) * Math.PI * 2.5) * 12; if (x === -84) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
  ctx.stroke();
  ctx.beginPath();
  for (const xc of [-54, 0, 54]) { ctx.moveTo(xc - 22, 50); ctx.lineTo(xc + 22, 50); }
  ctx.stroke(); done();

  // (1,0) crescent moon: outer arc + offset inner arc, horns to the upper right
  at(1, 0, -0.7);
  { const R = 80, r = 61, d = 29, hx = (R * R - r * r + d * d) / (2 * d), hy = Math.sqrt(R * R - hx * hx);
    const a1 = Math.atan2(hy, hx), a2 = Math.atan2(hy, hx - d);
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.arc(0, 0, R, a1, TAU - a1, false); ctx.arc(d, 0, r, TAU - a2, a2, false); ctx.closePath(); ctx.fill(); }
  done();

  // (2,0) spiral, 2.5 turns
  at(2, 0); ctx.beginPath();
  { const turns = 2.5, a = 80 / (turns * TAU);
    for (let t = 0; t <= turns * TAU + 1e-6; t += 0.05) { const rr = a * t + 4, x = rr * Math.cos(t), y = rr * Math.sin(t); if (t === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); } }
  ctx.stroke(); done();

  // (3,0) chevron stack pointing up
  at(3, 0); ctx.beginPath();
  for (const yc of [-52, 0, 52]) { ctx.moveTo(-70, yc + 26); ctx.lineTo(0, yc - 26); ctx.lineTo(70, yc + 26); }
  ctx.stroke(); done();

  // (0,1) ripple: three concentric circles
  at(0, 1); ctx.lineWidth = 18;
  for (const rr of [26, 54, 82]) { ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke(); }
  done();

  // (1,1) moon gate: ring with a notch at the top and a dot at the centre
  at(1, 1); ctx.lineCap = 'butt'; ctx.lineWidth = 22;
  ctx.beginPath(); ctx.arc(0, 0, 66, -Math.PI / 2 + 0.55, -Math.PI / 2 - 0.55 + TAU, false); ctx.stroke();
  ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, 20, 0, TAU); ctx.fill(); done();

  // (2,1) open eye with round pupil
  at(2, 1); ctx.lineWidth = 18;
  ctx.beginPath(); ctx.moveTo(-86, 0); ctx.quadraticCurveTo(0, -92, 86, 0); ctx.quadraticCurveTo(0, 92, -86, 0); ctx.stroke();
  ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(0, 0, 32, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.fill(); done();

  // (3,1) ladder: two verticals, four rungs
  at(3, 1); ctx.lineWidth = 20; ctx.beginPath();
  ctx.moveTo(-42, -82); ctx.lineTo(-42, 82); ctx.moveTo(42, -82); ctx.lineTo(42, 82);
  for (const yr of [-58, -19, 19, 58]) { ctx.moveTo(-42, yr); ctx.lineTo(42, yr); }
  ctx.stroke(); done();

  return c;
}

/* --------------------------------------------------------------- caustics -- */
// Tileable grayscale caustic net: thin bright Voronoi cell walls (two scales),
// softly blurred, normalized so the brightest wall is 1 (mean ~0.25).
function genCaustics(size, seed) {
  const n = size * size;
  const v1 = voronoiField(size, 5, 0.85, seed, null, null, 0), v2 = voronoiField(size, 8, 0.9, seed + 1, null, null, 0);
  const mod = fbmField(size, 4, 4, 3, seed + 2);
  let buf = takeField(size);
  dropFields(v1.F1, v1.F2, v2.F1, v2.F2, mod);
  for (let i = 0; i < n; i++) {
    const e1 = (v1.F2[i] - v1.F1[i]) / size, e2 = (v2.F2[i] - v2.F1[i]) / size;
    const w1 = Math.exp(-(e1 * e1) / (2 * 0.014 * 0.014)), w2 = 0.85 * Math.exp(-(e2 * e2) / (2 * 0.011 * 0.011));
    buf[i] = Math.max(w1, w2) * (0.65 + 0.7 * mod[i]) + 0.35 * w1 * w2;
  }
  // separable periodic blur [1,2,1]/4, three passes (sigma ~1.2 px)
  const tmp = takeField(size);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) tmp[y * size + x] = (buf[y * size + (x === 0 ? size - 1 : x - 1)] + 2 * buf[y * size + x] + buf[y * size + (x === size - 1 ? 0 : x + 1)]) * 0.25;
    for (let y = 0; y < size; y++) { const ym = (y === 0 ? size - 1 : y - 1) * size, yp = (y === size - 1 ? 0 : y + 1) * size, yc = y * size; for (let x = 0; x < size; x++) buf[yc + x] = (tmp[ym + x] + 2 * tmp[yc + x] + tmp[yp + x]) * 0.25; }
  }
  let max = 0; for (let i = 0; i < n; i++) if (buf[i] > max) max = buf[i];
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { const v = Math.round(buf[i] / max * 255); data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v; data[i * 4 + 3] = 255; }
  dropFields(buf, tmp);
  return data;
}

/* ---------------------------------------------------------------- sprites -- */
function spriteCanvas(size, alpha) {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255; data[i * 4 + 3] = clamp(alpha[i], 0, 1) * 255; }
  const c = makeCanvas(size, size);
  c.getContext('2d').putImageData(new ImageData(data, size, size), 0, 0);
  return c;
}

/* -------------------------------------------------------------- foam ----- */
// Lacy foam: ridges of an fbm (thin webs) masked by blotches; mask in alpha, white RGB.
function genFoam(size, seed) {
  const [laceN, blotch, fineN] = fbmGroup(size, [[6, 6, 4, seed + 1], [3, 3, 3, seed + 2], [12, 12, 2, seed + 3]]);
  const a = takeField(size);
  for (let i = 0; i < a.length; i++) {
    const ridge = 1 - Math.abs(2 * laceN[i] - 1);
    const web = smoothstep(0.80, 0.96, ridge), fleck = smoothstep(0.58, 0.74, fineN[i]) * 0.7;
    a[i] = clamp((web + fleck * web) * smoothstep(0.3, 0.46, blotch[i]), 0, 1);
  }
  const canvas = spriteCanvas(size, a);
  dropFields(laceN, blotch, fineN, a);
  return canvas;
}

/* ------------------------------------------------------------ exported API */
const arg = (opts, k, d) => (opts && opts[k] !== undefined ? opts[k] : d);

export function stoneWall(opts) {
  const size = arg(opts, 'size', 512), seed = arg(opts, 'seed', 11), moss = clamp(arg(opts, 'moss', 0.35), 0, 1);
  return memo(`stoneWall|${size}|${seed}|${moss}`, () => buildMaterial(size, genStoneWall(size, seed, moss)));
}
export function columnStone(opts) {
  const size = arg(opts, 'size', 512), seed = arg(opts, 'seed', 23);
  return memo(`columnStone|${size}|${seed}`, () => buildMaterial(size, genColumnStone(size, seed)));
}
export function flagstones(opts) {
  const size = arg(opts, 'size', 512), seed = arg(opts, 'seed', 31);
  return memo(`flagstones|${size}|${seed}`, () => buildMaterial(size, genFlagstones(size, seed)));
}
export function rock(opts) {
  const size = arg(opts, 'size', 512), seed = arg(opts, 'seed', 41);
  return memo(`rock|${size}|${seed}`, () => buildMaterial(size, genRock(size, seed)));
}
export function shingle(opts) {
  const size = arg(opts, 'size', 512), seed = arg(opts, 'seed', 51);
  return memo(`shingle|${size}|${seed}`, () => buildMaterial(size, genShingle(size, seed)));
}
export function wood(opts) {
  const size = arg(opts, 'size', 512), seed = arg(opts, 'seed', 61);
  return memo(`wood|${size}|${seed}`, () => buildMaterial(size, genWood(size, seed)));
}
export function iron(opts) {
  const size = arg(opts, 'size', 256), seed = arg(opts, 'seed', 71);
  return memo(`iron|${size}|${seed}`, () => buildMaterial(size, genIron(size, seed)));
}
export function bronze(opts) {
  const size = arg(opts, 'size', 256), seed = arg(opts, 'seed', 81);
  return memo(`bronze|${size}|${seed}`, () => buildMaterial(size, genBronze(size, seed)));
}
export function plaster(opts) {
  const size = arg(opts, 'size', 512), seed = arg(opts, 'seed', 91);
  return memo(`plaster|${size}|${seed}`, () => buildMaterial(size, genPlaster(size, seed)));
}

export function glyphAtlas() {
  return memo('glyphAtlas', () => colorTexture(genGlyphAtlas()));
}

// Caustics: DataTexture, mipmapped (minFilter mipmap-linear, magFilter linear).
export function caustics(opts) {
  const size = arg(opts, 'size', 256), seed = arg(opts, 'seed', 101);
  return memo(`caustics|${size}|${seed}`, () => {
    const tex = new THREE.DataTexture(genCaustics(size, seed), size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  });
}

// Four independent uniform random channels. LinearFilter, no mipmaps.
export function noiseRGBA(opts) {
  const size = arg(opts, 'size', 256), seed = arg(opts, 'seed', 111);
  return memo(`noiseRGBA|${size}|${seed}`, () => {
    const rng = mulberry32(seed * 101 + 5), data = new Uint8Array(size * size * 4);
    for (let i = 0; i < data.length; i++) data[i] = rng() * 256;
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  });
}

// Radial falloff: alpha = 1 - smoothstep(0,1,r), r = distance / (size/2).
export function softSprite(opts) {
  const size = arg(opts, 'size', 128);
  return memo(`softSprite|${size}`, () => {
    const a = new Float32Array(size * size), c = (size - 1) / 2;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) a[y * size + x] = 1 - smoothstep(0, 1, Math.hypot(x - c, y - c) / (size / 2));
    return colorTexture(spriteCanvas(size, a));
  });
}

// Vertical teardrop (pointed top, round bulb at the bottom), bright core fading
// to transparent edges; drawn upright, displayed upright (flipY = true).
export function flameSprite(opts) {
  const size = arg(opts, 'size', 128);
  return memo(`flameSprite|${size}`, () => {
    const a = new Float32Array(size * size), W = 0.46, tb = 0.74, tt = 0.05, tbot = 0.96;
    for (let y = 0; y < size; y++) {
      const t = (y + 0.5) / size;
      let w = 0;
      if (t < tb) { const k = (tb - t) / (tb - tt); if (k < 1) w = W * Math.pow(1 - k, 0.8); }
      else { const k = (t - tb) / (tbot - tb); if (k < 1) w = W * Math.sqrt(1 - k * k); }
      for (let x = 0; x < size; x++) {
        if (w <= 1e-4) continue;
        const q = Math.abs(x + 0.5 - size / 2) / (size / 2) / w;
        if (q >= 1) continue;
        a[y * size + x] = smoothstep(1, 0.55, q) * (1 - 0.35 * q * q - 0.2 * t);
      }
    }
    return colorTexture(spriteCanvas(size, a));
  });
}

// Ring with a highlight: thin rim (brighter upper-left), faint interior, a
// small bright highlight dot at the upper left.
export function bubbleSprite(opts) {
  const size = arg(opts, 'size', 64);
  return memo(`bubbleSprite|${size}`, () => {
    const a = new Float32Array(size * size), c = size / 2, R = size * 0.42;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy);
      const ring = smoothstep(2.6, 1.0, Math.abs(d - R)) * (0.62 + 0.3 * clamp(-(dx + dy) / (d * 1.4142 + 1e-6), 0, 1));
      const hi = smoothstep(size * 0.11, size * 0.05, Math.hypot(dx + R * 0.42, dy + R * 0.42));
      a[y * size + x] = clamp(ring + hi * 0.95 + (d < R ? 0.07 : 0), 0, 1);
    }
    return colorTexture(spriteCanvas(size, a));
  });
}

// Lacy foam mask: white RGB, mask in alpha. Transparent map / alpha source.
export function foam(opts) {
  const size = arg(opts, 'size', 256), seed = arg(opts, 'seed', 121);
  return memo(`foam|${size}|${seed}`, () => colorTexture(genFoam(size, seed)));
}

// Everything, generated once (warm-up). Uses the same cache as the single calls.
export function generateAll() {
  return {
    stoneWall: stoneWall(), columnStone: columnStone(), flagstones: flagstones(), rock: rock(),
    shingle: shingle(), wood: wood(), iron: iron(), bronze: bronze(), plaster: plaster(),
    glyphAtlas: glyphAtlas(), GLYPH_UV, caustics: caustics(), noiseRGBA: noiseRGBA(),
    softSprite: softSprite(), flameSprite: flameSprite(), bubbleSprite: bubbleSprite(), foam: foam(),
  };
}
