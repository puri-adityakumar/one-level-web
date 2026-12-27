// Boot: settings, engine, world, game, menus, and the fixed-step loop.
// The title card paints first; the heavy world is built on the next tick so the page never looks blank.
import * as THREE from 'three';
import { createEngine } from './core/engine.js';
import { createMaterials } from './world/materials.js';
import { createAudio } from './audio/audio.js';
import { createGame } from './game/game.js';
import { createUI } from './game/ui.js';

const params = new URLSearchParams(location.search);
const testMode = params.has('test');
const canvas = document.getElementById('view');
const DEFAULTS = { sensitivity: 1, volume: 0.8, invert: false, fov: 75, motion: 'full', quality: 'high' };
function load(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v && typeof v === 'object' ? Object.assign({}, fallback, v) : fallback; } catch (e) { return fallback; } }
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ } }
const settings = load('ebb.settings', DEFAULTS);
if (testMode && !params.has('quality')) settings.quality = 'low';

let engine, M, audio, game, ui, audioReady = false;
const boot = {};

// ?quality=<name> forces a level for captures and tests; test mode otherwise uses the light profile
function chosenQuality() { const forced = params.get('quality'); return forced || (testMode ? 'test' : settings.quality); }
function applyQuality(q = chosenQuality()) {
  if (engine.quality !== q) engine.setQuality(q);
  const shadowSize = engine.shadowSize || 0;
  engine.renderer.shadowMap.enabled = shadowSize > 0;
  const moon = game.world.moon;
  if (moon.shadow.map) { moon.shadow.map.dispose(); moon.shadow.map = null; }
  moon.shadow.mapSize.set(Math.max(shadowSize, 16), Math.max(shadowSize, 16));
  if (engine.bloom) engine.bloom.strength = q === 'high' ? 0.62 : 0.5;
}
function applySettings() {
  engine.setFov(settings.fov);
  audio.setMaster(settings.volume); audio.setMuted(settings.volume <= 0.001);
  if (ui.syncSettings) ui.syncSettings();
}
async function ensureAudio() {
  if (audioReady) return;
  try { await audio.start(); audioReady = true; audio.setMaster(settings.volume); } catch (e) { audioReady = false; }
}
const gesture = () => { ensureAudio().then(() => { if (game.state === 'title' || game.state === 'ended') audio.setMusic('title'); }); };
window.addEventListener('pointerdown', gesture, { once: true });
window.addEventListener('keydown', gesture, { once: true });
async function begin() { await ensureAudio(); await audio.resume(); game.startRun(); }
async function restart() { await ensureAudio(); await audio.resume(); game.startRun(); }

function start() {
  const t0 = performance.now();
  engine = createEngine(canvas, { fov: settings.fov, quality: chosenQuality() }); boot.engine = Math.round(performance.now() - t0);
  const tA = performance.now();
  M = createMaterials(); boot.textures = Math.round(performance.now() - tA);
  audio = createAudio();
  const t1 = performance.now();
  game = createGame({ engine, M, settings, audio });
  boot.world = Math.round(performance.now() - t1);
  ui = createUI({
    settings, endings: game.save.endings,
    onBegin: () => begin(), onResume: () => game.resume(), onRestart: () => restart(),
    onQuit: () => game.quitToTitle(), onAgain: () => restart(),
    onSettings: () => { applySettings(); save('ebb.settings', settings); },
  });
  game.setUI(ui);
  applyQuality(); applySettings(); boot.quality = Math.round(performance.now() - t1) - boot.world;
  ui.refreshEndings();
  const loading = document.getElementById('screen-loading');
  loading.classList.remove('show');
  ui.show('title');
  window.__game = game; window.__engine = engine; window.__audio = audio; window.__settings = settings; window.__boot = boot;
  if (testMode) window.__ui = ui;
  if (testMode) window.__testMode = true;
  canvas.addEventListener('click', () => { if (game.state === 'play' && !game.input.locked && !game.input.lockFailed) game.input.requestLock(); });

  requestAnimationFrame(loop);
  // warm shaders while the title is up, without blocking (test mode skips it: software GL compiles slowly)
  if (!testMode) requestAnimationFrame(() => {
    const t = performance.now();
    try {
      const a = engine.renderer.compileAsync(engine.scene, engine.camera), b = engine.renderer.compileAsync(engine.vmScene, engine.camera);
      Promise.all([a, b]).then(() => { boot.compile = Math.round(performance.now() - t); }, () => {});
    } catch (e) { /* compile is an optimisation only */ }
  });
}

// fixed-step simulation, render once per animation frame
const STEP = 1 / 60;
let last = 0, acc = 0, frames = 0, fpsT = 0;
// If the first seconds of play run slowly on this machine, step the graphics down once or twice
// (the saved setting is left alone). Forced or test quality is never changed.
const perf = { ema: 1 / 60, t: 0, level: chosenQuality() };
function autoQuality(dt) {
  if (params.get('quality') || testMode || !game) return;
  perf.ema = perf.ema * 0.95 + dt * 0.05; perf.t += dt;
  if (perf.t < 4 || game.state !== 'play') return;
  if (perf.ema > 0.05) {
    const next = perf.level === 'high' ? 'medium' : perf.level === 'medium' ? 'low' : null;
    perf.t = 0;
    if (next) { perf.level = next; applyQuality(next); game.hud.toast('Graphics lowered for smoother play', 3); }
  }
}
function loop(now) {
  requestAnimationFrame(loop);
  if (!last) last = now;
  let dt = (now - last) / 1000; last = now;
  if (document.hidden) return;
  if (dt > 0.25) dt = 0.25;
  acc += dt * ((testMode && window.__ff) || 1); // the test harness may fast-forward simulated time
  let n = 0;
  while (acc >= STEP && n < 10) { game.step(STEP); acc -= STEP; n++; }
  window.__simSteps = (window.__simSteps || 0) + n;
  if (n === 10) acc = 0;
  if (testMode && window.__noRender) return; // test harness: physics and flow are driven with real keys while software rendering is paused
  engine.render();
  frames++; fpsT += dt; window.__frames = frames;
  autoQuality(dt);
  if (fpsT > 1 && params.has('fps')) { document.getElementById('fps').style.display = 'block'; document.getElementById('fps').textContent = `${(frames / fpsT).toFixed(0)} fps`; frames = 0; fpsT = 0; }
}

window.addEventListener('keydown', (e) => {
  if (!game) return;
  // menu shortcuts that must work while gameplay input is disabled
  if (game.state === 'paused' && (e.code === 'Escape' || e.code === 'Enter')) { if (ui.current === 'pause') game.resume(); else if (ui.current === 'settings') ui.show('pause'); }
  else if (game.state === 'paused' && e.code === 'KeyR') restart();
  else if (game.state === 'ended' && e.code === 'Enter') restart();
  else if (game.state === 'title' && e.code === 'Enter' && ui.current === 'title') begin();
});
document.addEventListener('visibilitychange', () => { if (!audio || !audio.ready) return; if (document.hidden) audio.pause(); else if (game.state === 'play') audio.resume(); });

setTimeout(start, 60);
