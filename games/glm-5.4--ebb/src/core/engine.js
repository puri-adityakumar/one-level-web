// Renderer, post-processing, quality levels, and the numeric "frame audit" tools
// that let a sightless author read a frame as data.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const QUALITY = {
  high: { shadows: 2048, bloom: true, pixelRatio: 2, samples: 4, spotShadows: true },
  medium: { shadows: 1024, bloom: true, pixelRatio: 1, samples: 0, spotShadows: false },
  low: { shadows: 0, bloom: false, pixelRatio: 0.75, samples: 0, spotShadows: false },
  test: { shadows: 0, bloom: false, pixelRatio: 0.5, samples: 0, spotShadows: false },
};

// Category → one-character symbol for the coverage map.
export const CATS = {
  sky: '.', water: '~', floor: '_', wall: '#', column: 'C', arch: 'n', ceiling: '=',
  door: 'D', gate: 'G', pearl: 'o', stand: 'j', glyph: 'g', torch: 't', bell: 'B',
  rock: 'R', beach: ',', stair: 's', prop: 'p', grate: 'i', vm: 'V', misc: '?', moon: 'M', particles: '*',
};
const CAT_IDS = new Map(Object.keys(CATS).map((k, i) => [k, i + 1]));
const idColor = (id) => ((id * 97) % 251) | (((id * 181) % 241) << 8) | (((id * 59) % 239) << 16);

export function createEngine(canvas, { fov = 75, quality = 'high' } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const vmScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.06, 900);
  scene.add(camera);
  vmScene.add(camera);
  const resizeListeners = [];

  const engine = {
    renderer, scene, vmScene, camera, quality: 'high', bloom: null, composer: null, exposure: 1, time: 0,
    onResize: (fn) => resizeListeners.push(fn),
    setFov: (f) => { camera.fov = f; camera.updateProjectionMatrix(); },
    setExposure: (e) => { engine.exposure = e; renderer.toneMappingExposure = e; },
    setQuality(q) {
      if (!QUALITY[q]) q = 'medium';
      engine.quality = q;
      const Q = QUALITY[q];
      engine.Q = Q;
      const oldBloom = engine.bloom;
      if (engine.composer) { engine.composer.dispose?.(); engine.composer = null; }
      engine.bloom = oldBloom;
      if (Q.bloom) {
        const size = renderer.getDrawingBufferSize(new THREE.Vector2());
        const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: Q.samples });
        const composer = new EffectComposer(renderer, target);
        const rp = new RenderPass(scene, camera);
        const vm = new RenderPass(vmScene, camera);
        vm.clear = false; vm.clearDepth = true;
        composer.addPass(rp); composer.addPass(vm);
        if (oldBloom) composer.addPass(oldBloom); else { engine.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.55, 0.6, 0.9); composer.addPass(engine.bloom); }
        composer.addPass(new OutputPass());
        engine.composer = composer;
      }
      engine.shadowSize = Q.shadows;
      resize();
    },
    resize,
    render() {
      if (engine.composer) { engine.composer.render(); engine.lastInfo = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; }
      else {
        renderer.render(scene, camera);
        engine.lastInfo = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
        const auto = renderer.autoClear;
        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(vmScene, camera);
        renderer.autoClear = auto;
      }
    },
    // Read the current frame (must be called right after render()).
    grabLuma(cols = 96, rows = 40) {
      const gl = renderer.getContext();
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const out = new Float32Array(cols * rows);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x0 = Math.floor((c / cols) * w), x1 = Math.max(x0 + 1, Math.floor(((c + 1) / cols) * w));
          const y0 = Math.floor(((rows - 1 - r) / rows) * h), y1 = Math.max(y0 + 1, Math.floor(((rows - r) / rows) * h));
          let s = 0, n = 0;
          for (let y = y0; y < y1; y += Math.max(1, (y1 - y0) >> 3)) for (let x = x0; x < x1; x += Math.max(1, (x1 - x0) >> 3)) {
            const i = (y * w + x) * 4;
            const R = px[i] / 255, G = px[i + 1] / 255, B = px[i + 2] / 255;
            s += 0.2126 * R + 0.7152 * G + 0.0722 * B; n++;
          }
          out[r * cols + c] = s / n;
        }
      }
      engine._pixels = { px, w, h };
      return out;
    },
    // Render the scene with flat category colours and return a coarse map of what is on screen.
    audit(cols = 96, rows = 40, { hide = ['particles'], vm = true } = {}) {
      const sw = cols * 2, sh = rows * 2;
      const target = new THREE.WebGLRenderTarget(sw, sh);
      const mats = new Map();
      const restore = [];
      const swap = (root) => {
        root.traverse((o) => {
          if (!o.isMesh) { if (o.visible && (o.isSprite || o.isPoints || o.isLine)) { restore.push([o, null, o.visible, , null]); o.visible = false; } return; }
          const cat = o.userData.cat || 'misc';
          const side = o.material && o.material.side !== undefined ? o.material.side : 0;
          const key = cat + '|' + side;
          let m = mats.get(key);
          if (!m) { const v = idColor(CAT_IDS.get(cat) || 99); m = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, THREE.LinearSRGBColorSpace), fog: false, toneMapped: false }); m.userData.id = CAT_IDS.get(cat) || 99; m.side = side; mats.set(key, m); }
          if (hide.includes(cat)) { restore.push([o, null, o.visible, , null]); o.visible = false; }
          else { restore.push([o, o.material, o.visible, o.instanceColor || null, o.morphTargetInfluences]); o.material = m; o.castShadow = false; o.receiveShadow = false; o.instanceColor = null; o.morphTargetInfluences = null; }
        });
      };
      const prevFog = scene.fog;
      scene.fog = null;
      swap(scene);
      if (vm) { swap(vmScene); }
      const prevOverride = scene.overrideMaterial;
      const prevShadow = renderer.shadowMap.enabled;
      renderer.shadowMap.enabled = false;
      const prevTarget = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.render(scene, camera);
      if (vm) { const ac = renderer.autoClear; renderer.autoClear = false; renderer.render(vmScene, camera); renderer.autoClear = ac; }
      const px = new Uint8Array(sw * sh * 4);
      renderer.readRenderTargetPixels(target, 0, 0, sw, sh, px);
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.enabled = prevShadow;
      scene.overrideMaterial = prevOverride;
      for (const r of restore) { const [o, m, v] = r; if (m !== null) o.material = m; o.visible = v; if (r.length > 3) { o.instanceColor = r[3]; o.morphTargetInfluences = r[4]; } }
      scene.fog = prevFog;
      const lookup = new Map();
      for (const [cat, id] of CAT_IDS) { const v = idColor(id); lookup.set((((v >> 16) & 255) << 16) | (((v >> 8) & 255) << 8) | (v & 255), cat); }
      const map = [];
      const counts = {};
      for (let r = 0; r < rows; r++) {
        let line = '';
        for (let c = 0; c < cols; c++) {
          const tally = {};
          let best = 'sky', bestN = 0;
          for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
            const x = c * 2 + dx, y = (rows - 1 - r) * 2 + dy;
            const i = (y * sw + x) * 4;
            const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
            const cat = lookup.get(key) || 'sky';
            tally[cat] = (tally[cat] || 0) + 1;
            if (tally[cat] > bestN) { bestN = tally[cat]; best = cat; }
          }
          counts[best] = (counts[best] || 0) + 1;
          line += CATS[best] || '?';
        }
        map.push(line);
      }
      target.dispose();
      for (const m of mats.values()) m.dispose();
      return { map, counts };
    },
  };

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, engine.Q.pixelRatio);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    if (engine.composer) { engine.composer.setPixelRatio(pr); engine.composer.setSize(w, h); }
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    for (const fn of resizeListeners) fn(w, h, pr);
  }
  window.addEventListener('resize', resize);
  engine.setQuality(quality in QUALITY ? quality : 'high');
  return engine;
}

// Format helpers used by the test harness.
export const lumaRamp = ' .:-=+*#%@';
export function lumaMap(luma, cols, rows) {
  const lines = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      const v = Math.min(0.999, Math.max(0, luma[r * cols + c]));
      line += lumaRamp[Math.floor(v * lumaRamp.length)];
    }
    lines.push(line);
  }
  return lines;
}
export function lumaStats(luma) {
  const a = Array.from(luma).sort((x, y) => x - y);
  const n = a.length;
  const mean = a.reduce((s, v) => s + v, 0) / n;
  let black = 0, clip = 0, mid = 0;
  for (const v of a) { if (v < 0.02) black++; if (v > 0.97) clip++; if (v > 0.08 && v < 0.9) mid++; }
  return { mean: +mean.toFixed(3), p10: +a[Math.floor(n * 0.1)].toFixed(3), p50: +a[Math.floor(n * 0.5)].toFixed(3), p90: +a[Math.floor(n * 0.9)].toFixed(3), p99: +a[Math.floor(n * 0.99)].toFixed(3), max: +a[n - 1].toFixed(3), black: +(black / n).toFixed(3), clip: +(clip / n).toFixed(4), usable: +(mid / n).toFixed(3) };
}
