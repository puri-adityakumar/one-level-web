#!/usr/bin/env node
// EBB texture pack test.
// Bundles src/world/textures.js with esbuild (in memory, IIFE), runs it in headless Chromium
// (software WebGL), checks the numeric quality gates, prints a stats table and writes a
// labelled contact sheet (textures-sheet.png) next to this file.
// Run from anywhere:  node test/textures.test.cjs      exit code 0 = every check passed.
const { chromium } = require('playwright');
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const GAME = path.resolve(__dirname, '..');
const SHEET = path.join(__dirname, 'textures-sheet.png');
const LIMIT = { totalMs: 3000, seam: 1.6, normalMean: 0.05, normalLen: 0.01 };

function bundle() {
  const r = esbuild.buildSync({
    stdin: { contents: "export * as THREE from 'three';\nexport * from './src/world/textures.js';\n", resolveDir: GAME, loader: 'js' },
    bundle: true, format: 'iife', globalName: 'EBBTEX', write: false, minify: false, logLevel: 'warning',
  });
  return r.outputFiles[0].text;
}

// ---------------------------------------------------------------- in-page helpers
function install() {
  const T = EBBTEX, THREE = EBBTEX.THREE;
  const luma = (d, i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  const toCanvas = (img) => {
    if (img instanceof HTMLCanvasElement) return img;
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    return c;
  };
  const data = (tex) => { const c = toCanvas(tex.image); return c.getContext('2d').getImageData(0, 0, c.width, c.height); };
  const chan = (img, kind) => {
    const d = img.data, n = img.width * img.height, out = new Float32Array(n);
    for (let i = 0; i < n; i++) { const j = i * 4; out[i] = kind === 'alpha' ? d[j + 3] / 255 : kind === 'g' ? d[j + 1] / 255 : kind === 'r' ? d[j] / 255 : luma(d, j) / 255; }
    return out;
  };
  const meanRGB = (img) => { const d = img.data, n = img.width * img.height, r = [0, 0, 0]; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) r[k] += d[i * 4 + k]; return r.map((v) => v / n / 255); };
  function field(v, w, h) {
    const n = w * h; let s = 0, s2 = 0, mn = Infinity, mx = -Infinity;
    for (let i = 0; i < n; i++) { const x = v[i]; s += x; s2 += x * x; if (x < mn) mn = x; if (x > mx) mx = x; }
    const mean = s / n;
    let nc = 0, sc = 0, scS = 0, nr = 0, sr = 0, srS = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const a = v[y * w + x];
      if (x < w - 1) { sc += Math.abs(v[y * w + x + 1] - a); nc++; } else scS += Math.abs(v[y * w] - a);
      if (y < h - 1) { sr += Math.abs(v[(y + 1) * w + x] - a); nr++; } else srS += Math.abs(v[x] - a);
    }
    const sorted = Float32Array.from(v).sort();
    // seam error = mean |last column - first column| / mean |neighbouring columns| (same for rows). The
    // denominator has a floor of one 8-bit step: on a field that is flat in that direction (e.g. the
    // slope along vertical wood grain) the ratio would otherwise be quantisation noise / noise.
    return { mean, sd: Math.sqrt(Math.max(0, s2 / n - mean * mean)), min: mn, max: mx, seamCol: (scS / h) / Math.max(sc / nc, 1 / 255), seamRow: (srS / w) / Math.max(sr / nr, 1 / 255), sorted };
  }
  function normalStats(img) {
    const d = img.data, n = img.width * img.height, w = img.width, h = img.height;
    const nx = new Float32Array(n), ny = new Float32Array(n);
    let x = 0, y = 0, z = 0, len = 0, bad = 0, tilt = 0, tmax = 0;
    for (let i = 0; i < n; i++) {
      const a = d[i * 4] / 127.5 - 1, b = d[i * 4 + 1] / 127.5 - 1, c = d[i * 4 + 2] / 127.5 - 1;
      nx[i] = a; ny[i] = b; x += a; y += b; z += c;
      const l = Math.hypot(a, b, c);
      if (!isFinite(l) || c <= 0) bad++;
      len += l;
      const t = Math.atan2(Math.hypot(a, b), Math.max(1e-6, c)) * 180 / Math.PI; tilt += t; if (t > tmax) tmax = t;
    }
    const fx = field(nx, w, h), fy = field(ny, w, h);
    return { mean: [x / n, y / n, z / n], len: len / n, bad, tilt: tilt / n, tiltMax: tmax, seamCol: Math.max(fx.seamCol, fy.seamCol), seamRow: Math.max(fx.seamRow, fy.seamRow), nx, ny };
  }
  function flags(tex, { srgb = false, mips = true } = {}) {
    return {
      wrap: tex.wrapS === THREE.RepeatWrapping && tex.wrapT === THREE.RepeatWrapping,
      aniso: tex.anisotropy === 8,
      mag: tex.magFilter === THREE.LinearFilter,
      min: tex.minFilter === (mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter),
      mips: tex.generateMipmaps === mips,
      color: tex.colorSpace === (srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace),
      flipY: tex.isCanvasTexture ? tex.flipY === true : tex.flipY === false,
    };
  }
  const r3 = (v) => Math.round(v * 1000) / 1000;
  window.__TX = { T, THREE, luma, toCanvas, data, chan, meanRGB, field, normalStats, flags, r3 };
}

const MATERIALS = ['stoneWall', 'columnStone', 'flagstones', 'rock', 'shingle', 'wood', 'iron', 'bronze', 'plaster'];

// --------------------------------------------------------------- phase 1: timing
function timeGenerateAll() {
  const t0 = performance.now(); const all = EBBTEX.generateAll(); const ms = performance.now() - t0;
  return { ms, keys: Object.keys(all) };
}
function timeEach() {
  const T = EBBTEX, out = {};
  const t = (k, f) => { const a = performance.now(); f(); out[k] = Math.round(performance.now() - a); };
  t('stoneWall', () => T.stoneWall()); t('columnStone', () => T.columnStone()); t('flagstones', () => T.flagstones()); t('rock', () => T.rock());
  t('shingle', () => T.shingle()); t('wood', () => T.wood()); t('iron', () => T.iron()); t('bronze', () => T.bronze()); t('plaster', () => T.plaster());
  t('glyphAtlas', () => T.glyphAtlas()); t('caustics', () => T.caustics()); t('noiseRGBA', () => T.noiseRGBA());
  t('softSprite', () => T.softSprite()); t('flameSprite', () => T.flameSprite()); t('bubbleSprite', () => T.bubbleSprite()); t('foam', () => T.foam());
  return out;
}

// ---------------------------------------------------------------- phase 2: stats
function collectStats(MATERIALS) {
  const { T, THREE, luma, data, chan, meanRGB, field, normalStats, flags } = window.__TX;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const out = { materials: {}, singles: {} };
  for (const name of MATERIALS) {
    const m = T[name](), img = data(m.map), n = img.width;
    const lum = chan(img), f = field(lum, n, n);
    const nor = normalStats(data(m.normalMap));
    const roughImg = data(m.roughnessMap), rough = field(chan(roughImg, 'g'), n, n);
    const s = {
      size: n,
      lum: r3(f.mean), sd: r3(f.sd), rgb: meanRGB(img).map(r3), min: r3(f.min), max: r3(f.max),
      seamCol: r3(f.seamCol), seamRow: r3(f.seamRow),
      mortarLum: r3(meanOf(f.sorted.slice(0, Math.floor(0.03 * f.sorted.length)))),
      normal: { mean: nor.mean.map((v) => Math.round(v * 10000) / 10000), len: r3(nor.len), bad: nor.bad, tilt: r3(nor.tilt), tiltMax: r3(nor.tiltMax), seamCol: r3(nor.seamCol), seamRow: r3(nor.seamRow) },
      rough: { min: r3(rough.min), max: r3(rough.max), mean: r3(rough.mean) },
      flags: { map: flags(m.map, { srgb: true }), normalMap: flags(m.normalMap), roughnessMap: flags(m.roughnessMap) },
      hasAO: !!m.aoMap,
    };
    if (m.aoMap) s.flags.aoMap = flags(m.aoMap);
    out.materials[name] = s;
  }
  function meanOf(arr) { let s = 0; for (const v of arr) s += v; return s / arr.length; }

  // --- stone wall specifics: mortar, moss scaling, damp = less rough
  {
    const d0 = data(T.stoneWall({ moss: 0 }).map), d1 = data(T.stoneWall().map), d2 = data(T.stoneWall({ moss: 1 }).map);
    const cov = (img) => { const d = img.data; let c = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 1] > d[i] * 1.03 && d[i + 1] - d[i + 2] > 8) c++; return c / (d.length / 4); };
    out.moss = { cov0: r3(cov(d0)), cov035: r3(cov(d1)), cov1: r3(cov(d2)) };
    const m = T.stoneWall(), img = data(m.map), ro = chan(data(m.roughnessMap), 'g'), lum = chan(img);
    // damp stains = block faces (not mortar) with lowered roughness; compare with dry faces
    let dN = 0, dL = 0, drN = 0, drL = 0;
    for (let i = 0; i < ro.length; i++) {
      if (ro[i] < 0.78 && lum[i] > 0.36) { dN++; dL += lum[i]; } else if (ro[i] > 0.84 && lum[i] > 0.42) { drN++; drL += lum[i]; }
    }
    out.damp = { coverage: r3(dN / ro.length), dampLum: r3(dL / dN), dryLum: r3(drL / drN) };
    // --- normal orientation from the joints themselves. Upper block's lower flank: block 3 px above, joint 3 px below -> ny < 0 (points down);
    //     lower block's upper flank -> ny > 0 (points up). Right block's left flank -> nx < 0 (points -X), left block's right flank -> nx > 0.
    const nor = normalStats(data(m.normalMap)), n = img.width, dd = img.data;
    const L = (x, y) => luma(dd, (((y + n) % n) * n + ((x + n) % n)) * 4) / 255;
    let top = 0, topN = 0, bottom = 0, botN = 0, left = 0, leftN = 0, right = 0, rightN = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x;
      const up = L(x, y - 3), dn = L(x, y + 3), lf = L(x - 3, y), rt = L(x + 3, y);
      if (up > 0.44 && dn < 0.36) { top += nor.ny[i]; topN++; }          // upper block, lower flank
      if (dn > 0.44 && up < 0.36) { bottom += nor.ny[i]; botN++; }        // lower block, upper flank
      if (rt > 0.44 && lf < 0.36) { left += nor.nx[i]; leftN++; }         // right block, left flank
      if (lf > 0.44 && rt < 0.36) { right += nor.nx[i]; rightN++; }       // left block, right flank
    }
    out.orientation = { upperBlockLowerFlank_ny: r3(top / topN), lowerBlockUpperFlank_ny: r3(bottom / botN), rightBlockLeftFlank_nx: r3(left / leftN), leftBlockRightFlank_nx: r3(right / rightN), samples: topN + botN + leftN + rightN };
    // --- shingle: domes bright, gaps dark: nx must anti-correlate with the x gradient of luma, ny correlate with the y (down) gradient
    const sh = T.shingle(), sd = data(sh.map).data, sn = normalStats(data(sh.normalMap)), m2 = sh.map.image.width;
    let cxy = 0, cyx = 0, num = 0;
    for (let y = 1; y < m2 - 1; y++) for (let x = 1; x < m2 - 1; x++) { const i = y * m2 + x;
      cxy += sn.nx[i] * (luma(sd, (y * m2 + x + 1) * 4) - luma(sd, (y * m2 + x - 1) * 4)); cyx += sn.ny[i] * (luma(sd, ((y + 1) * m2 + x) * 4) - luma(sd, ((y - 1) * m2 + x) * 4)); num++; }
    out.shingleCorr = { nx_vs_dLumdx: r3(cxy / num), ny_vs_dLumdyDown: r3(cyx / num) };
    // --- flagstones: puddle patches have roughness ~0.45 and are darker than dry stone
    const fl = T.flagstones(), fro = chan(data(fl.roughnessMap), 'g'), flum = chan(data(fl.map));
    let wet = 0, wetL = 0, dryL = 0, dry = 0;
    for (let i = 0; i < fro.length; i++) { if (fro[i] < 0.6) { wet++; wetL += flum[i]; } else if (fro[i] > 0.8) { dry++; dryL += flum[i]; } }
    out.puddles = { coverage: r3(wet / fro.length), wetLum: r3(wetL / wet), dryLum: r3(dryL / dry) };
    // --- cache
    out.cache = {
      same: T.stoneWall() === T.stoneWall() && T.stoneWall() === T.stoneWall({}) && T.glyphAtlas() === T.glyphAtlas(),
      different: T.stoneWall() !== T.stoneWall({ seed: 12 }) && T.stoneWall() !== T.stoneWall({ moss: 0.5 }),
      all: (() => { const all = T.generateAll(); return MATERIALS.every((k) => all[k] === T[k]()) && all.caustics === T.caustics() && all.noiseRGBA === T.noiseRGBA() && all.glyphAtlas === T.glyphAtlas() && all.GLYPH_UV === T.GLYPH_UV; })(),
      keys: Object.keys(T.generateAll()),
    };
  }

  // --- glyph atlas (canvas) + a real WebGL render of every GLYPH_UV cell
  {
    const atlas = T.glyphAtlas(), img = data(atlas), d = img.data;
    const cells = [];
    for (let row = 0; row < 2; row++) for (let col = 0; col < 4; col++) {
      let cov = 0, marginMax = 0, rgbMin = 255, centre = 0;
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
        const j = ((row * 256 + y) * 1024 + col * 256 + x) * 4, a = d[j + 3];
        if (a > 8) { cov++; rgbMin = Math.min(rgbMin, d[j], d[j + 1], d[j + 2]); }
        if (x < 30 || x >= 226 || y < 30 || y >= 226) marginMax = Math.max(marginMax, a);
      }
      centre = d[((row * 256 + 128) * 1024 + col * 256 + 128) * 4 + 3];
      cells.push({ col, row, coverage: r3(cov / 65536), marginMax, rgbMin, centreAlpha: centre });
    }
    out.glyphCells = cells; out.glyphSize = [atlas.image.width, atlas.image.height];
    out.glyphFlags = flags(atlas, { srgb: true });
  }

  // --- caustics
  {
    const c = T.caustics(), img = data(c), v = chan(img, 'r'), f = field(v, img.width, img.height);
    out.caustics = { size: img.width, mean: r3(f.mean), sd: r3(f.sd), min: r3(f.min), max: r3(f.max), seamCol: r3(f.seamCol), seamRow: r3(f.seamRow), flags: flags(c, { mips: true }), isData: c.isDataTexture };
  }
  // --- noiseRGBA: 4 independent uniform channels
  {
    const nz = T.noiseRGBA(), d = nz.image.data, n = d.length / 4, ch = [[], [], [], []];
    for (let i = 0; i < d.length; i++) ch[i % 4].push(d[i] / 255);
    const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const corr = (a, b) => { const ma = mean(a), mb = mean(b); let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; sab += x * y; saa += x * x; sbb += y * y; } return sab / Math.sqrt(saa * sbb); };
    const std = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) * (v - m)))); };
    out.noise = { size: nz.image.width, means: ch.map((a) => r3(mean(a))), stds: ch.map(std).map(r3), corr01: r3(corr(ch[0], ch[1])), corr02: r3(corr(ch[0], ch[2])), corr03: r3(corr(ch[0], ch[3])), corr12: r3(corr(ch[1], ch[2])), flags: flags(nz, { mips: false }), isData: nz.isDataTexture };
  }
  // --- sprites
  {
    const alpha = (tex) => { const img = data(tex); return { img, v: chan(img, 'alpha') }; };
    const rgbWhite = (img) => { const d = img.data; let mn = 255; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 8) mn = Math.min(mn, d[i], d[i + 1], d[i + 2]); return mn; };
    // soft sprite: centre 1, corners 0, monotone along radii
    {
      const { img, v } = alpha(T.softSprite()), n = img.width, c = (n - 1) / 2, rad = [];
      let mono = true, minStep = 0;
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a); let prev = Infinity;
        for (let t = 0; t <= n * 0.7; t += 0.5) { const x = c + dx * t, y = c + dy * t; if (x < 0 || y < 0 || x > n - 1 || y > n - 1) break; const val = v[Math.round(y) * n + Math.round(x)]; if (val > prev + 1 / 255 + 1e-6) mono = false; prev = val; }
      }
      const f = field(v, n, n);
      out.soft = { size: n, centre: v[Math.floor(c) * n + Math.floor(c)], corner: v[0], corner2: v[n - 1], monotone: mono, mean: r3(f.mean), rgbMin: rgbWhite(img), flags: flags(T.softSprite(), { srgb: true }) };
    }
    // flame: teardrop, wider at the bottom, pointed at the top, centroid below centre
    {
      const { img, v } = alpha(T.flameSprite()), n = img.width;
      const widthAt = (t) => { const y = Math.floor(t * n); let a = -1, b = -1; for (let x = 0; x < n; x++) if (v[y * n + x] > 0.5) { if (a < 0) a = x; b = x; } return b < 0 ? 0 : b - a + 1; };
      let sx = 0, sy = 0, cnt = 0, topRow = -1, bottomRow = -1;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (v[y * n + x] > 0.5) { sx += x; sy += y; cnt++; if (topRow < 0) topRow = y; bottomRow = y; }
      out.flame = { size: n, widthTopThird: widthAt(0.25), widthBottomThird: widthAt(0.8), centroidY: r3(sy / cnt / n), topRow, bottomRow, centreColumnAtTop: (() => { for (let x = 0; x < n; x++) if (v[topRow * n + x] > 0.5) return x; return -1; })(), rgbMin: rgbWhite(img), flags: flags(T.flameSprite(), { srgb: true }) };
    }
    // bubble: a continuous ring at its design radius (16 directions), faint interior, highlight upper-left
    {
      const { img, v } = alpha(T.bubbleSprite()), n = img.width, c = n / 2, R = n * 0.42;
      let ringMin = 1, hi = [0, 0], hiV = 0;
      for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; ringMin = Math.min(ringMin, v[Math.round(c + R * Math.sin(a)) * n + Math.round(c + R * Math.cos(a))]); }
      for (let y = 0; y < c; y++) for (let x = 0; x < c; x++) { const val = v[y * n + x]; if (val > hiV) { hiV = val; hi = [x, y]; } }
      out.bubble = { size: n, ringMinAlpha: r3(ringMin), centreAlpha: r3(v[Math.floor(c) * n + Math.floor(c)]), cornerAlpha: v[0], highlight: hi.map((v2) => r3(v2 / n)), highlightAlpha: r3(hiV), rgbMin: rgbWhite(img), flags: flags(T.bubbleSprite(), { srgb: true }) };
    }
    // foam: white RGB, mask in alpha, tileable
    {
      const { img, v } = alpha(T.foam()), f = field(v, img.width, img.height);
      out.foam = { size: img.width, meanAlpha: r3(f.mean), min: r3(f.min), max: r3(f.max), seamCol: r3(f.seamCol), seamRow: r3(f.seamRow), rgbMin: rgbWhite(img), flags: flags(T.foam(), { srgb: true }) };
    }
  }
  return out;
}

// ------------------------------------------- phase 2b: GLYPH_UV rendered for real (WebGL)
// Runs LAST: in this single-process headless shell the browser dies if another page is opened
// after a WebGL context has existed, so everything else is done before this.
function glyphGLTest() {
  const { T, THREE, r3 } = window.__TX;
  const atlas = T.glyphAtlas();
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
  const S = 64, rt = new THREE.WebGLRenderTarget(S, S, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType });
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 10); cam.position.z = 1;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false }));
  scene.add(plane);
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0);
  const ref = document.createElement('canvas'); ref.width = ref.height = S;
  const rctx = ref.getContext('2d');
  const buf = new Uint8Array(S * S * 4), out = {};
  for (const [name, rect] of Object.entries(T.GLYPH_UV)) {
    // the documented usage: a clone of the atlas (shared canvas, own uv transform), repeat + offset from the rect
    const [u0, vTop, u1, vBottom] = rect;
    const tex = atlas.clone(); tex.repeat.set(u1 - u0, vTop - vBottom); tex.offset.set(u0, vBottom);
    plane.material.map = tex; plane.material.needsUpdate = true;
    renderer.clear(); renderer.render(scene, cam);
    renderer.readRenderTargetPixels(rt, 0, 0, S, S, buf);
    const col = Math.round(u0 * 4), row = Math.round((1 - vTop) * 2);
    rctx.clearRect(0, 0, S, S); rctx.drawImage(atlas.image, col * 256, row * 256, 256, 256, 0, 0, S, S);
    const rd = rctx.getImageData(0, 0, S, S).data;
    let err = 0;
    for (let i = 0; i < S * S; i++) err += (buf[i * 4 + 3] / 255 - rd[i * 4 + 3] / 255) ** 2;
    // normalised correlations (render vs canvas cell): upright and vertically flipped.
    // The render target's row 0 is the bottom, so "upright" pairs GL row (S-1-y) with canvas row y.
    const corrOf = (flip) => { let sab = 0, saa = 0, sbb = 0; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const g = buf[((flip ? y : S - 1 - y) * S + x) * 4 + 3] / 255, rf = rd[(y * S + x) * 4 + 3] / 255; sab += g * rf; saa += g * g; sbb += rf * rf; } return sab / Math.sqrt(saa * sbb + 1e-9); };
    out[name] = { upright: r3(corrOf(false)), flipped: r3(corrOf(true)), rmseUpright: r3(Math.sqrt(err / (S * S))) };
  }
  renderer.dispose();
  return out;
}

// ------------------------------------------------------------- phase 3: contact sheet
function makeSheet(MATERIALS) {
  const { T, toCanvas } = window.__TX, C = 128, G = 6, LH = 20, HH = 26;
  const cols = ['albedo (map)', 'normal (+Y up)', 'roughness', 'ao', 'map tiled 2x2'];
  const rows = [];
  for (const name of MATERIALS) { const m = T[name](); rows.push({ name, imgs: [m.map, m.normalMap, m.roughnessMap, m.aoMap || null, m.map], tile: 4, dark: false }); }
  rows.push({ name: 'glyphAtlas (alpha over dark)', imgs: [T.glyphAtlas()], dark: true, wide: true });
  rows.push({ name: 'caustics (data, additive) | tiled 2x2', imgs: [T.caustics(), T.caustics()], tiles: [1, 4], dark: true });
  rows.push({ name: 'foam (alpha over dark) | tiled 2x2', imgs: [T.foam(), T.foam()], tiles: [1, 4], dark: true });
  rows.push({ name: 'softSprite / flameSprite / bubbleSprite (alpha over dark)', imgs: [T.softSprite(), T.flameSprite(), T.bubbleSprite()], dark: true });
  rows.push({ name: 'noiseRGBA', imgs: [T.noiseRGBA()], dark: false });
  const W = cols.length * (C + G) + G + 4, H = HH + rows.length * (C + LH + G) + G;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d');
  ctx.fillStyle = '#202326'; ctx.fillRect(0, 0, W, H);
  ctx.font = '13px sans-serif'; ctx.fillStyle = '#e8e8e8'; ctx.textBaseline = 'middle';
  ctx.fillText('EBB procedural textures - contact sheet (128 px per tile; last column repeats the albedo 2x2 to show the seams)', G, HH / 2 + 2);
  ctx.font = '11px sans-serif'; ctx.fillStyle = '#9aa0a6';
  cols.forEach((t, i) => ctx.fillText(t, G + i * (C + G) + 4, HH - 7));
  rows.forEach((row, ri) => {
    const y0 = HH + ri * (C + LH + G) + LH;
    ctx.font = '12px sans-serif'; ctx.fillStyle = '#e8e8e8'; ctx.fillText(row.name, G, y0 - LH / 2);
    row.imgs.forEach((tex, ci) => {
      if (!tex) return;
      const x0 = G + ci * (C + G), img = toCanvas(tex.image);
      ctx.fillStyle = row.dark ? '#141c26' : '#000'; ctx.fillRect(x0, y0, C, C);
      if (row.wide) { ctx.drawImage(img, 0, 0, img.width, img.height, x0, y0 + C / 4, C, C / 2); return; }
      const tiles = row.tiles ? row.tiles[ci] : row.tile;
      if (tiles === 4) { const s = C / 2; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) ctx.drawImage(img, x0 + i * s, y0 + j * s, s, s); }
      else ctx.drawImage(img, x0, y0, C, C);
    });
  });
  return c.toDataURL('image/png');
}

// ----------------------------------------------------------------------- checks
function buildChecks(stats, times, total) {
  const fails = [], info = [];
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  const flagMsg = (name, slot, f) => Object.keys(f).filter((k) => !f[k]).map((k) => `${name}.${slot}.${k}`);
  check(total < LIMIT.totalMs, `generateAll() took ${total.toFixed(0)} ms (limit ${LIMIT.totalMs})`);
  const stoneFamily = ['stoneWall', 'columnStone', 'flagstones'];
  for (const [name, s] of Object.entries(stats.materials)) {
    check(s.seamCol < LIMIT.seam && s.seamRow < LIMIT.seam, `${name}.map seam col/row ${s.seamCol}/${s.seamRow} >= ${LIMIT.seam}`);
    check(s.normal.seamCol < LIMIT.seam && s.normal.seamRow < LIMIT.seam, `${name}.normalMap seam col/row ${s.normal.seamCol}/${s.normal.seamRow} >= ${LIMIT.seam}`);
    check(s.min > 0.02 && s.max < 0.98, `${name}.map has pure black/white (${s.min}..${s.max})`);
    const d = Math.hypot(s.normal.mean[0], s.normal.mean[1], s.normal.mean[2] - 1);
    check(d < LIMIT.normalMean, `${name}.normalMap mean ${s.normal.mean} is ${d.toFixed(3)} from (0,0,1)`);
    check(Math.abs(s.normal.len - 1) < LIMIT.normalLen, `${name}.normalMap mean length ${s.normal.len}`);
    check(s.normal.bad === 0, `${name}.normalMap has ${s.normal.bad} invalid pixels`);
    for (const [slot, f] of Object.entries(s.flags)) check(Object.values(f).every(Boolean), flagMsg(name, slot, f).join(','));
    if (stoneFamily.includes(name)) check(s.lum >= 0.42 && s.lum <= 0.58, `${name}.map mean sRGB luminance ${s.lum} outside 0.42..0.58`);
  }
  const w = stats.materials.stoneWall, col = stats.materials.columnStone, rock = stats.materials.rock, fl = stats.materials.flagstones;
  check(w.mortarLum >= 0.22 && w.mortarLum <= 0.36, `stoneWall mortar luminance ${w.mortarLum} outside 0.22..0.36`);
  check(w.rough.min >= 0.71 && w.rough.max <= 0.96, `stoneWall roughness range ${w.rough.min}..${w.rough.max}`);
  check(stats.damp.coverage > 0.02 && stats.damp.dampLum < stats.damp.dryLum - 0.02, `damp stains (roughness < 0.78) should be darker than dry faces: ${JSON.stringify(stats.damp)}`);
  check(stats.moss.cov0 < 0.005 && stats.moss.cov035 > 0.03 && stats.moss.cov1 > 0.15 && stats.moss.cov0 < stats.moss.cov035 && stats.moss.cov035 < stats.moss.cov1, `moss coverage does not scale with moss: ${JSON.stringify(stats.moss)}`);
  check(col.normal.tilt < w.normal.tilt, `columnStone (${col.normal.tilt} deg) is not smoother than stoneWall (${w.normal.tilt} deg)`);
  check(rock.normal.tilt > w.normal.tilt + 0.5, `rock normal (${rock.normal.tilt} deg) is not stronger than stoneWall (${w.normal.tilt} deg)`);
  check(fl.rough.min <= 0.47 && fl.rough.min >= 0.43, `flagstones puddle roughness ${fl.rough.min} not ~0.45`);
  check(stats.puddles.coverage > 0.03 && stats.puddles.coverage < 0.5 && stats.puddles.wetLum < stats.puddles.dryLum - 0.03, `flagstones puddles: ${JSON.stringify(stats.puddles)}`);
  // orientation: upper block's lower flank points down (ny<0), lower block's upper flank points up (ny>0); right block's left flank -X, left block's right flank +X
  const o = stats.orientation;
  check(o.samples > 2000 && o.upperBlockLowerFlank_ny < -0.08 && o.lowerBlockUpperFlank_ny > 0.08 && o.rightBlockLeftFlank_nx < -0.08 && o.leftBlockRightFlank_nx > 0.08, `normal orientation on joints: ${JSON.stringify(o)}`);
  const sc = stats.shingleCorr;
  check(sc.nx_vs_dLumdx < -0.0005 && sc.ny_vs_dLumdyDown > 0.0005, `shingle normal/albedo correlation: ${JSON.stringify(sc)}`);
  check(stats.cache.same && stats.cache.different && stats.cache.all, `cache: ${JSON.stringify(stats.cache)}`);
  // glyphs
  check(stats.glyphSize[0] === 1024 && stats.glyphSize[1] === 512, `glyph atlas size ${stats.glyphSize}`);
  for (const c of stats.glyphCells) {
    check(c.coverage >= 0.10 && c.coverage <= 0.35, `glyph cell (${c.col},${c.row}) coverage ${c.coverage} outside 10..35 %`);
    check(c.marginMax === 0, `glyph cell (${c.col},${c.row}) margin not empty (max alpha ${c.marginMax})`);
    check(c.rgbMin >= 250, `glyph cell (${c.col},${c.row}) is not white (min RGB ${c.rgbMin})`);
  }
  check(Object.values(stats.glyphFlags).every(Boolean), flagMsg('glyphAtlas', 'flags', stats.glyphFlags).join(','));
  for (const [name, g] of Object.entries(stats.glyphGL)) {
    check(g.upright > 0.9, `glyph ${name}: rendered GLYPH_UV cell does not match the canvas cell upright (corr ${g.upright})`);
    // cells that are asymmetric top-to-bottom must render differently when flipped; the symmetric ones should not
    const minGap = { tide: 0.3, chevron: 0.3, spiral: 0.2, gate: 0.05, moon: 0.01 }[name];
    if (minGap !== undefined) check(g.upright - g.flipped > minGap, `glyph ${name}: not distinguishable from a vertical flip (upright ${g.upright}, flipped ${g.flipped}, expected gap > ${minGap})`);
    else check(Math.abs(g.upright - g.flipped) < 0.1, `glyph ${name} should be symmetric top-to-bottom (upright ${g.upright}, flipped ${g.flipped})`);
  }
  // caustics / noise / sprites / foam
  const ca = stats.caustics;
  check(ca.mean >= 0.15 && ca.mean <= 0.35, `caustics mean ${ca.mean} outside 0.15..0.35`);
  check(ca.min >= 0 && ca.max > 0.98 && ca.max <= 1, `caustics range ${ca.min}..${ca.max}`);
  check(ca.seamCol < LIMIT.seam && ca.seamRow < LIMIT.seam, `caustics seam ${ca.seamCol}/${ca.seamRow}`);
  check(Object.values(ca.flags).every(Boolean) && ca.isData, flagMsg('caustics', 'flags', ca.flags).join(','));
  const nz = stats.noise;
  nz.means.forEach((m, i) => check(Math.abs(m - 0.5) < 0.02 && Math.abs(nz.stds[i] - 0.2887) < 0.015, `noiseRGBA channel ${i}: mean ${m} std ${nz.stds[i]}`));
  check([nz.corr01, nz.corr02, nz.corr03, nz.corr12].every((v) => Math.abs(v) < 0.02), `noiseRGBA channels correlated: ${[nz.corr01, nz.corr02, nz.corr03, nz.corr12]}`);
  check(Object.values(nz.flags).every(Boolean) && nz.isData, flagMsg('noiseRGBA', 'flags', nz.flags).join(','));
  const so = stats.soft;
  check(so.centre >= 0.999 && so.corner === 0 && so.corner2 === 0 && so.monotone, `softSprite: centre ${so.centre} corner ${so.corner} monotone ${so.monotone}`);
  check(Object.values(so.flags).every(Boolean), flagMsg('softSprite', 'flags', so.flags).join(','));
  const fs2 = stats.flame;
  check(fs2.widthBottomThird > fs2.widthTopThird * 1.8 && fs2.widthTopThird > 0 && fs2.centroidY > 0.55 && fs2.topRow < fs2.size * 0.2 && fs2.bottomRow > fs2.size * 0.85 && Math.abs(fs2.centreColumnAtTop - fs2.size / 2) <= 2, `flameSprite: ${JSON.stringify(fs2)}`);
  check(Object.values(fs2.flags).every(Boolean), flagMsg('flameSprite', 'flags', fs2.flags).join(','));
  const bu = stats.bubble;
  check(bu.ringMinAlpha > 0.5 && bu.centreAlpha < 0.2 && bu.cornerAlpha === 0 && bu.highlight[0] < 0.35 && bu.highlight[1] < 0.35 && bu.highlightAlpha > 0.95, `bubbleSprite: ${JSON.stringify(bu)}`);
  check(Object.values(bu.flags).every(Boolean), flagMsg('bubbleSprite', 'flags', bu.flags).join(','));
  const fo = stats.foam;
  check(fo.meanAlpha > 0.15 && fo.meanAlpha < 0.5 && fo.rgbMin >= 250 && fo.seamCol < LIMIT.seam && fo.seamRow < LIMIT.seam, `foam: ${JSON.stringify(fo)}`);
  check(Object.values(fo.flags).every(Boolean), flagMsg('foam', 'flags', fo.flags).join(','));
  for (const [name, ms] of Object.entries(times)) check(ms < 1500, `${name} took ${ms} ms`);
  return { fails, info };
}

// ------------------------------------------------------------------------ table
function table(stats, times, total) {
  const f = (v, d = 3) => (typeof v === 'number' ? v.toFixed(d) : String(v));
  const lines = [];
  lines.push(['texture', 'size', 'lum', 'sd', 'mean R,G,B', 'min', 'max', 'seam col', 'seam row', 'normal mean x,y,z', 'len', 'tilt deg', 'rough min..max', 'ms'].join(' | '));
  for (const [name, s] of Object.entries(stats.materials)) {
    lines.push([name, s.size, f(s.lum), f(s.sd), s.rgb.map((v) => v.toFixed(2)).join(','), f(s.min), f(s.max), f(s.seamCol, 2), f(s.seamRow, 2), s.normal.mean.map((v) => v.toFixed(3)).join(','), f(s.normal.len), `${f(s.normal.tilt, 1)} (max ${f(s.normal.tiltMax, 0)})`, `${f(s.rough.min, 2)}..${f(s.rough.max, 2)}`, times[name]].join(' | '));
  }
  const g = stats.caustics;
  lines.push(['caustics', g.size, f(g.mean), f(g.sd), 'gray', f(g.min), f(g.max), f(g.seamCol, 2), f(g.seamRow, 2), '-', '-', '-', '-', times.caustics].join(' | '));
  const fo = stats.foam;
  lines.push(['foam (alpha)', fo.size, f(fo.meanAlpha), '-', 'white', f(fo.min), f(fo.max), f(fo.seamCol, 2), f(fo.seamRow, 2), '-', '-', '-', '-', times.foam].join(' | '));
  lines.push(['softSprite (alpha)', stats.soft.size, f(stats.soft.mean), '-', 'white', 'centre ' + stats.soft.centre, 'corner ' + stats.soft.corner, '-', 'monotone ' + stats.soft.monotone, '-', '-', '-', '-', times.softSprite].join(' | '));
  lines.push(['flameSprite (alpha)', stats.flame.size, '-', '-', 'white', `top w ${stats.flame.widthTopThird}`, `bottom w ${stats.flame.widthBottomThird}`, '-', `centroid y ${stats.flame.centroidY}`, '-', '-', '-', '-', times.flameSprite].join(' | '));
  lines.push(['bubbleSprite (alpha)', stats.bubble.size, '-', '-', 'white', `centre ${stats.bubble.centreAlpha}`, `ring ${stats.bubble.ringMinAlpha}`, '-', `highlight ${stats.bubble.highlightAlpha}`, '-', '-', '-', '-', times.bubbleSprite].join(' | '));
  lines.push(['noiseRGBA', stats.noise.size, stats.noise.means.map((v) => v.toFixed(3)).join(' '), stats.noise.stds.map((v) => v.toFixed(3)).join(' '), '4 ch', 0, 1, '-', '-', '-', '-', '-', '-', times.noiseRGBA].join(' | '));
  lines.push(['glyphAtlas', '1024x512', stats.glyphCells.map((c) => c.coverage.toFixed(3)).join(' '), '-', 'white', 'alpha', 'alpha', '-', '-', '-', '-', '-', '-', times.glyphAtlas].join(' | '));
  return lines.map((l) => '| ' + l + ' |').join('\n');
}

// watchdog: a stuck browser must fail the test, not hang it
const watchdog = setTimeout(() => { console.error('textures.test.cjs: timed out after 150 s'); process.exit(2); }, 150000);

(async () => {
  const code = bundle();
  let gen;
  const browser = await chromium.launch({ args: ['--no-zygote', '--single-process', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => { consoleErrors.push('pageerror: ' + e.message); });
  // One page for everything, reloaded for a fresh module state; WebGL only in the last phase.
  const fresh = async () => { await page.goto('about:blank'); await page.addScriptTag({ content: code }); };
  // generateAll() on fresh modules. Other processes on this machine can slow the browser several-fold
  // for a while (the same work has measured 1.2-2.7 s), so the limit is judged on the fastest of
  // RUNS fresh runs and every run is printed below.
  const RUNS = 3, genRuns = [];
  for (let k = 0; k < RUNS; k++) {
    await fresh();
    const g = await page.evaluate(timeGenerateAll);
    genRuns.push(g.ms);
    if (k === 0) gen = g;
  }
  gen.ms = Math.min(...genRuns);
  console.log(`[phase] generateAll() on ${RUNS} fresh modules: ${genRuns.map((m) => m.toFixed(0) + ' ms').join(', ')}`);
  await fresh();
  const times = await page.evaluate(timeEach);
  console.log(`[phase] per-texture generation on a fresh module: ${Object.values(times).reduce((a, b) => a + b, 0)} ms total`);
  await fresh();
  await page.evaluate(install);
  const stats = await page.evaluate(collectStats, MATERIALS);
  console.log('[phase] statistics collected');
  const sheetData = await page.evaluate(makeSheet, MATERIALS);
  fs.writeFileSync(SHEET, Buffer.from(sheetData.split(',')[1], 'base64'));
  console.log(`[phase] contact sheet written (${(fs.statSync(SHEET).size / 1024).toFixed(0)} KB)`);
  stats.glyphGL = await page.evaluate(glyphGLTest);
  console.log('[phase] GLYPH_UV cells rendered with WebGL and compared with the canvas');
  await browser.close();
  clearTimeout(watchdog);

  const res = buildChecks(stats, times, gen.ms);
  const benign = /willReadFrequently|GPU stall due to ReadPixels|GL Driver Message/;
  const relevant = consoleErrors.filter((t) => !benign.test(t));
  if (relevant.length) res.fails.push('console errors: ' + relevant.slice(0, 5).join(' / '));
  console.log(`generateAll(): ${gen.ms.toFixed(0)} ms (limit ${LIMIT.totalMs} ms), ${gen.keys.length} entries: ${gen.keys.join(', ')}`);
  console.log(`per-texture (fresh module): ${Object.entries(times).map(([k, v]) => `${k} ${v} ms`).join(', ')}`);
  console.log(`\n${table(stats, times, gen.ms)}\n`);
  console.log('stoneWall: mortar luminance (darkest 3 %) ' + stats.materials.stoneWall.mortarLum + '; damp stains (roughness < 0.78, coverage ' + stats.damp.coverage + ') luminance ' + stats.damp.dampLum + ' < dry faces ' + stats.damp.dryLum + '; moss coverage (green pixels) moss=0/0.35/1: ' + [stats.moss.cov0, stats.moss.cov035, stats.moss.cov1].join(' / '));
  console.log('normal orientation on stoneWall joints (mean ny / nx): upper block lower flank ' + stats.orientation.upperBlockLowerFlank_ny + ' (down), lower block upper flank ' + stats.orientation.lowerBlockUpperFlank_ny + ' (up); right block left flank nx ' + stats.orientation.rightBlockLeftFlank_nx + ' (-X), left block right flank nx ' + stats.orientation.leftBlockRightFlank_nx + ' (+X); samples ' + stats.orientation.samples);
  console.log('shingle normal vs albedo gradient: nx*dL/dx ' + stats.shingleCorr.nx_vs_dLumdx + ' (<0), ny*dL/dyDown ' + stats.shingleCorr.ny_vs_dLumdyDown + ' (>0)');
  console.log('flagstones puddles: coverage ' + stats.puddles.coverage + ', wet luminance ' + stats.puddles.wetLum + ' < dry ' + stats.puddles.dryLum);
  console.log('glyph cells (col,row) coverage / centre alpha / GL render corr upright vs flipped: ' + stats.glyphCells.map((c, i) => { const g = Object.values(stats.glyphGL)[i]; return `(${c.col},${c.row}) ${c.coverage} / ${c.centreAlpha} / ${g.upright} vs ${g.flipped}`; }).join('; '));
  console.log('bubbleSprite: ' + JSON.stringify(stats.bubble) + '\nflameSprite: ' + JSON.stringify(stats.flame) + '\nsoftSprite: ' + JSON.stringify({ centre: stats.soft.centre, corner: stats.soft.corner, monotone: stats.soft.monotone, mean: stats.soft.mean }));
  console.log(`contact sheet: ${SHEET} (${(fs.statSync(SHEET).size / 1024).toFixed(0)} KB)`);
  if (res.fails.length === 0) { console.log(`\nALL CHECKS PASSED (${Object.keys(stats.materials).length} materials + 7 singles; generateAll ${gen.ms.toFixed(0)} ms)`); }
  else { console.log(`\nFAILED (${res.fails.length}):\n - ${res.fails.join('\n - ')}`); process.exitCode = 1; }
})().catch((e) => {
  // fail at once: an unclosed browser would keep Node alive and look like a hang
  console.error('textures.test.cjs crashed:', (e && e.stack) || e);
  process.exit(1);
});
