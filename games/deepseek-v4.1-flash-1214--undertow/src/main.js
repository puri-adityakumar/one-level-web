// UNDERTOW — entry point: boot, state machine, input, camera, HUD glue and the run loop.
import * as THREE from '../vendor/three.module.min.js';
import { buildWorld, MOON_DIR } from './world.js';
import { makeTextures } from './textures.js';
import { WaterSystem, TIDE } from './water.js';
import { Player, PLAYER } from './player.js';
import { FX } from './fx.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';
import { clamp, damp, lerp, fmtTime, angleDelta, segmentAABB } from './utils.js';

const params = new URLSearchParams(location.search);
const DEV = params.has('dev');
const LOWRES = params.has('lowres');
const NO_RENDER = DEV && params.has('norender');   // QA/autopilot mode: simulate at full speed, draw only on demand
const SENS = 0.00205;
const STORE_KEY = 'undertow.best.v1';
const STORE_SETTINGS = 'undertow.settings.v1';

// ------------------------------------------------------------------ boot: renderer, scene, systems
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOWRES, powerPreference: 'high-performance', alpha: false, stencil: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LOWRES ? 0.6 : 1.6));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.shadowMap.enabled = !LOWRES;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x081a2b, 0.008);
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 760);
camera.rotation.order = 'YXZ';

const T = makeTextures();
const world = buildWorld(scene, T);
world.allowShadows = !LOWRES;
if (LOWRES) { world.moonLight.castShadow = false; }
const water = new WaterSystem(scene, MOON_DIR);
const fx = new FX(scene);
const audio = new AudioEngine();
const ui = new UI();
const player = new Player();

// Player-held lantern light (world light, separate from the viewmodel).
const handLight = new THREE.PointLight(0xffb46a, 20, 14, 1.7);
scene.add(handLight);

// ------------------------------------------------------------------ viewmodel (separate scene so it never clips walls)
const vmScene = new THREE.Scene();
const vmCam = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.01, 10);
vmScene.add(new THREE.AmbientLight(0xa9c4da, 0.85));
const vmKey = new THREE.PointLight(0xffe8c8, 2.6, 8, 1.6); vmKey.position.set(0.55, 0.65, 0.4); vmScene.add(vmKey);
const vmRim = new THREE.PointLight(0x7fdcff, 1.6, 8, 1.6); vmRim.position.set(-0.8, -0.1, -0.3); vmScene.add(vmRim);
const vmRoot = new THREE.Group(); vmScene.add(vmRoot);

const vm = (() => {
  const leather = new THREE.MeshStandardMaterial({ color: 0x33261e, roughness: 0.94, metalness: 0.02 });
  const brass = new THREE.MeshStandardMaterial({ map: T.gold, color: 0xd9ad62, roughness: 0.36, metalness: 0.88 });
  const glass = new THREE.MeshBasicMaterial({ color: 0xffd58e, toneMapped: false, fog: false });
  const ember = new THREE.MeshBasicMaterial({ color: 0xff9a4a, toneMapped: false, fog: false });

  // --- Lantern ---
  const lantern = new THREE.Group();
  lantern.position.set(0.37, -0.285, -0.74);
  lantern.rotation.set(-0.42, -0.52, 0.06);
  lantern.scale.setScalar(0.44);
  vmRoot.add(lantern);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 14), glass);
  core.position.y = 0.0; core.scale.set(1, 1.15, 1); lantern.add(core);
  const inner = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), ember); inner.position.y = 0.01; lantern.add(inner);
  const glowMat = new THREE.SpriteMaterial({ map: T.glow, color: 0xffbf70, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false });
  const glow = new THREE.Sprite(glowMat); glow.scale.set(0.9, 0.9, 1); glow.position.set(0, 0.0, 0.02); lantern.add(glow);
  // Top cap (tapered roof), chimney, base and foot.
  {
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.13, 0.085, 12), brass); roof.position.y = 0.165; lantern.add(roof);
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.05, 10), brass); chimney.position.y = 0.23; lantern.add(chimney);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.095, 0.045, 12), brass); base.position.y = -0.145; lantern.add(base);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.035, 12), brass); foot.position.y = -0.185; lantern.add(foot);
  }
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.26, 6), brass);
    bar.position.set(Math.cos(a) * 0.115, 0.0, Math.sin(a) * 0.115); lantern.add(bar);
  }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.012, 6, 18, Math.PI), brass);
  handle.position.y = 0.265; lantern.add(handle);
  // Hand gripping the handle + forearm receding toward the lower right.
  const hand = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), leather);
  hand.scale.set(1.1, 0.8, 1.2); hand.position.set(0.02, 0.3, 0.03); lantern.add(hand);
  for (let i = 0; i < 3; i++) {
    const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.045, 4, 8), leather);
    finger.position.set(-0.04 + i * 0.038, 0.285, 0.07); finger.rotation.set(0.4, 0, 0.2); lantern.add(finger);
  }
  {
    const dir = new THREE.Vector3(0.34, -0.42, 0.56).normalize();
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.095, 0.78, 10), leather);
    forearm.position.set(0.02 + dir.x * 0.39, 0.3 + dir.y * 0.39, 0.03 + dir.z * 0.39);
    forearm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().negate());
    lantern.add(forearm);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.015, 6, 14), brass);
    cuff.position.set(0.02 + dir.x * 0.16, 0.3 + dir.y * 0.16, 0.03 + dir.z * 0.16);
    cuff.quaternion.copy(forearm.quaternion); cuff.rotateX(Math.PI / 2);
    lantern.add(cuff);
  }

  // --- Held Moon Pearl ---
  const pearlVm = new THREE.Group();
  pearlVm.position.set(0.36, -0.27, -0.68);
  pearlVm.rotation.set(-0.16, -0.4, 0.05);
  pearlVm.scale.setScalar(0.56);
  pearlVm.visible = false;
  vmRoot.add(pearlVm);
  const pearlMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vP = mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      varying vec3 vN; varying vec3 vP; uniform float uTime;
      void main(){
        vec3 n = normalize(vN); vec3 v = normalize(-vP);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 2.0);
        float sw = sin(n.x*7.0 + uTime*1.1) * sin(n.y*8.0 - uTime*0.8) * sin(n.z*6.0 + uTime*0.6);
        vec3 a = vec3(1.0, 0.96, 0.99), b = vec3(1.0, 0.62, 0.88), c = vec3(0.55, 0.9, 1.0);
        vec3 col = mix(a, b, 0.5 + 0.5*sw); col = mix(col, c, fres*0.6);
        col += vec3(1.0, 0.92, 0.98) * pow(max(dot(n, normalize(vec3(0.3,0.85,0.4))), 0.0), 18.0) * 1.7;
        gl_FragColor = vec4(col * 1.15, 1.0);
      }`,
  });
  const pCore = new THREE.Mesh(new THREE.SphereGeometry(0.1, 26, 20), pearlMat);
  pearlVm.add(pCore);
  const pGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow, color: 0xffc6ee, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false }));
  pGlow.scale.set(0.95, 0.95, 1); pearlVm.add(pGlow);
  const pGlow2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow, color: 0x9fe6ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false }));
  pGlow2.scale.set(1.7, 1.7, 1); pearlVm.add(pGlow2);
  const pRing = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.008, 6, 30), brass);
  pRing.rotation.x = 1.15; pearlVm.add(pRing);
  const pRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.006, 6, 30), brass);
  pRing2.rotation.x = -0.6; pRing2.rotation.y = 0.5; pearlVm.add(pRing2);
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), leather);
  palm.scale.set(1.35, 0.7, 1.15); palm.position.set(0.0, -0.13, 0.07); pearlVm.add(palm);
  for (let i = 0; i < 3; i++) {
    const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.07, 4, 8), leather);
    finger.position.set((i - 1) * 0.055, -0.085, -0.02 - Math.abs(i - 1) * 0.02); finger.rotation.x = 1.0; pearlVm.add(finger);
  }
  const forearm2 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.56, 10), leather);
  forearm2.position.set(0.13, -0.4, 0.44); forearm2.rotation.set(-0.9, 0.22, -0.45); pearlVm.add(forearm2);
  const motes = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow, color: i % 2 ? 0xaef0ff : 0xffc2ea, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false }));
    m.scale.set(0.09, 0.09, 1); pearlVm.add(m); motes.push(m);
  }
  return { lantern, pearlVm, pCore, pRing, pRing2, motes, glowMat, pGlow, pGlow2, pearlMat, pearlGlowA: 0.75, pearlGlowB: 0.35 };
})();

// ------------------------------------------------------------------ persistent settings / records
function loadJSON(key, fallback) { try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : fallback; } catch { return fallback; } }
function saveJSON(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* private mode */ } }

const savedSettings = loadJSON(STORE_SETTINGS, {});
const G = {
  state: 'title',           // title | playing | escape | victory
  paused: false,
  hasPearl: false,
  escapeTime: 0,
  shards: 0,
  cpIndex: -1,
  checkpoint: null,
  fade: null,
  pickup: null,
  rockfallAt: null,
  shake: 0,
  victoryT: 0,
  victoryShown: false,
  pendingVictory: null,
  best: loadJSON(STORE_KEY, null),
  settings: { muted: !!savedSettings.muted, reducedMotion: !!savedSettings.reducedMotion },
  autopilot: null,
  locked: false,
  lockFailed: false,
  camSnap: true,
  timeScale: 1,
  godBreath: false,
  victoryCam: { fromPos: new THREE.Vector3(), fromQuat: new THREE.Quaternion(), fromFov: 72 },
  heartbeatT: 0,
  zone: '',
  frameCount: 0,
};
player.reducedMotion = G.settings.reducedMotion;
audio.muted = G.settings.muted;
ui.setMuteLabel(G.settings.muted);
ui.setMotionLabel(G.settings.reducedMotion);
ui.setTitleBest(G.best);
ui.setShards(0, world.shards.length);

let simTime = 0, titleTime = 0, lastNow = performance.now();
const keyState = new Set();
const drag = { active: false, x: 0, y: 0 };
const vmSway = { x: 0, y: 0, tx: 0, ty: 0 };
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpV3 = new THREE.Vector3(), tmpColor = new THREE.Color();
let currentPrompt = null;
let handLightColor = new THREE.Color(0xffb46a);
const FOG = { color: new THREE.Color(0x081a2b), density: 0.008 };
const fogTargets = {
  outsideCalm: { c: new THREE.Color(0x081a2b), d: 0.0072 },
  outsideStorm: { c: new THREE.Color(0x061420), d: 0.0085 },
  insideCalm: { c: new THREE.Color(0x07131f), d: 0.0105 },
  insideStorm: { c: new THREE.Color(0x04101a), d: 0.0150 },
  under: { c: new THREE.Color(0x07304a), d: 0.080 },
};
let wasUnderwater = false;
let lastWind = -1;

// ------------------------------------------------------------------ input
function isRunActive() { return G.state === 'playing' || G.state === 'escape'; }

window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
  if (e.repeat) return;
  keyState.add(code);

  if (code === 'Enter') {
    if (G.state === 'title') { e.preventDefault(); startRun(); return; }
    if (G.state === 'victory' && G.victoryShown) { e.preventDefault(); restartRun(); return; }
    if (G.paused) { resumeGame(); return; }
  }
  if (code === 'KeyM') { toggleMute(); return; }
  if (code === 'Escape') {
    if (isRunActive() && !G.fade) {
      if (G.paused) resumeGame();
      else if (document.pointerLockElement !== canvas) pauseGame(true);
    }
    return;
  }
  if (code === 'KeyR' && G.paused) { restartRun(); return; }
  if (!isRunActive() || G.paused || G.fade) return;
  if (code === 'Space') { player.queueJump(); }
  if (code === 'KeyE') { tryInteract(); }
});
window.addEventListener('keyup', (e) => { keyState.delete(e.code); });
window.addEventListener('blur', () => {
  keyState.clear(); drag.active = false;
  if (isRunActive() && !G.paused && !G.fade) pauseGame(true);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && isRunActive() && !G.paused && !G.fade) pauseGame(true);
});

document.addEventListener('mousemove', (e) => {
  if (!isRunActive() || G.paused || G.fade) return;
  if (document.pointerLockElement === canvas) {
    const dx = e.movementX || 0, dy = e.movementY || 0;
    if (Math.abs(dx) > 400 || Math.abs(dy) > 400) return; // discard browser lock glitches
    player.look(dx, dy, SENS);
    vmSway.tx = clamp(vmSway.tx - dx * 0.0011, -0.1, 0.1);
    vmSway.ty = clamp(vmSway.ty + dy * 0.0011, -0.08, 0.08);
  } else if (drag.active) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    player.look(dx, dy, SENS * 1.5);
  }
});
canvas.addEventListener('mousedown', (e) => {
  if (!isRunActive() || G.paused || G.fade) return;
  if (document.pointerLockElement !== canvas) { drag.active = true; drag.x = e.clientX; drag.y = e.clientY; }
});
window.addEventListener('mouseup', () => { drag.active = false; });

function requestLock() {
  if (params.has('nolock')) { G.lockFailed = true; return; }
  if (!canvas.requestPointerLock) { G.lockFailed = true; return; }
  try {
    const p = canvas.requestPointerLock();
    if (p && typeof p.catch === 'function') p.catch(() => onLockFail());
  } catch (err) { onLockFail(); }
}
function onLockFail() {
  if (G.lockFailed) return;
  G.lockFailed = true;
  if (isRunActive()) ui.toast('Mouse not captured', 'Drag to look · or turn with ← →', '', 3600);
}
document.addEventListener('pointerlockchange', () => {
  const nowLocked = document.pointerLockElement === canvas;
  const was = G.locked;
  G.locked = nowLocked;
  if (nowLocked) { G.lockFailed = false; return; }
  if (was && isRunActive() && !G.paused && !G.fade) pauseGame(true);
});
document.addEventListener('pointerlockerror', () => onLockFail());

// button wiring
const on = (id, fn) => { const el = document.getElementById(id); if (el) { el.addEventListener('click', (e) => { e.preventDefault(); audio.uiClick(); fn(); }); el.addEventListener('mouseenter', () => audio.uiHover()); } };
on('btn-start', () => startRun());
on('btn-resume', () => resumeGame());
on('btn-restart', () => restartRun());
on('btn-quit', () => toTitle());
on('btn-again', () => restartRun());
on('btn-title2', () => toTitle());
on('btn-mute', () => toggleMute());
on('btn-motion', () => toggleMotion());

function toggleMute() {
  G.settings.muted = !G.settings.muted;
  audio.init();
  audio.setMuted(G.settings.muted);
  ui.setMuteLabel(G.settings.muted);
  saveJSON(STORE_SETTINGS, G.settings);
}
function toggleMotion() {
  G.settings.reducedMotion = !G.settings.reducedMotion;
  player.reducedMotion = G.settings.reducedMotion;
  ui.setMotionLabel(G.settings.reducedMotion);
  saveJSON(STORE_SETTINGS, G.settings);
}

// ------------------------------------------------------------------ run flow
function resetRunState() {
  G.state = 'playing'; G.paused = false; G.hasPearl = false; G.escapeTime = 0; G.shards = 0;
  G.cpIndex = -1; G.checkpoint = null; G.fade = null; G.pickup = null; G.rockfallAt = null;
  G.shake = 0; G.victoryT = 0; G.victoryShown = false; G.pendingVictory = null; G.autopilot = null;
  G.heartbeatT = 0; G.camSnap = true;
  world.resetDynamic(); water.reset(); fx.reset();
  const s = world.info.start;
  player.teleport(s.x, s.y, s.z, s.yaw, s.pitch);
  player.reducedMotion = G.settings.reducedMotion;
  player.breath = PLAYER.breathMax;
  audio.setProgress(0); audio.setMode('calm'); audio.setSubmerged(false); audio.setPaused(false);
  ui.setObjective('The Heist', 'Take the Moon Pearl from the altar.');
  ui.setShards(0, world.shards.length); ui.setTimer(0); ui.setTide(0, 999, false); ui.setPrompt(null);
  ui.setBreath(1, false, false); ui.setHurt(0); ui.setUnderwater(false); ui.setControlsHint(false);
  ui.hideToast(); ui.setHurt(0); ui.showVictory(false); ui.showPause(false); ui.showTitle(false); ui.showHUD(true);
  ui.fade(false, '', true);
  keyState.clear(); drag.active = false;
  vmSway.x = vmSway.y = vmSway.tx = vmSway.ty = 0;
  G.zone = '';
  handLightColor.set(0xffb46a);
}

function startRun() {
  if (G.state !== 'title') return;
  audio.init();
  resetRunState();
  G.state = 'playing';
  ui.fade(true, '', true);
  requestAnimationFrame(() => ui.fade(false, '', false));
  requestLock();
  setTimeout(() => {
    if (G.state === 'playing' && G.escapeTime === 0) ui.toast('The Moon Shrine', 'Descend. Take the pearl. Do not linger.', '', 3800);
  }, 900);
}

function restartRun() {
  audio.init();
  resetRunState();
  ui.flash(0.35);
  requestLock();
  setTimeout(() => {
    if (G.state === 'playing' && G.escapeTime === 0) ui.toast('Run again', 'Take the Moon Pearl. Outrun the tide.', '', 2600);
  }, 700);
}

function toTitle() {
  G.state = 'title'; G.paused = false; G.fade = null; G.pickup = null; G.autopilot = null; G.rockfallAt = null;
  world.resetDynamic(); water.reset(); fx.reset();
  const s = world.info.start; player.teleport(s.x, s.y, s.z, s.yaw, s.pitch);
  ui.showHUD(false); ui.showPause(false); ui.showVictory(false); ui.showTitle(true);
  ui.setPrompt(null); ui.hideToast(); ui.fade(false, '', true); ui.setHurt(0); ui.setUnderwater(false);
  audio.setMode('calm'); audio.setPaused(false); audio.setSubmerged(false);
  ui.setTitleBest(G.best);
  keyState.clear(); drag.active = false;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function pauseGame(show) {
  if (!isRunActive() || G.fade) return;
  G.paused = true; keyState.clear(); drag.active = false;
  ui.showPause(true);
  audio.setPaused(true);
  ui.setPrompt(null);
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}
function resumeGame() {
  if (!G.paused) return;
  G.paused = false;
  ui.showPause(false);
  audio.init();
  audio.setPaused(false);
  requestLock();
  lastNow = performance.now();
}

function computeRank(time, shards) {
  const eff = time + (world.shards.length - shards) * 6;
  if (eff <= 66) return 'Tidewalker';
  if (eff <= 86) return 'Moon Thief';
  if (eff <= 115) return 'Castaway';
  return 'Barnacle';
}

function startEscape(instant = false) {
  G.state = 'escape'; G.hasPearl = true; G.escapeTime = 0;
  G.cpIndex = 0; G.checkpoint = world.checkpoints[0];
  world.pearl.taken = true;
  water.startRise();
  world.applyTheftMood();
  audio.startTide(); audio.setMode('escape');
  G.shake = 0.85;
  G.rockfallAt = instant ? 0.05 : 0.38;
  ui.setObjective('Escape', 'The tide is turning — climb to the cliff beacon and light it.', true);
  ui.setTide(0, TIDE.riseTime, true);
  ui.setControlsHint(false);
  if (!instant) {
    ui.flash(0.8);
    ui.toast('The tide is turning', 'Climb — light the cliff beacon', 'warn', 3600);
    fx.sparkleBurst(world.pearl.home.x, world.pearl.home.y, world.pearl.home.z, [[1, 0.88, 0.96], [0.6, 0.9, 1], [1, 1, 1]], 60, 4.2, 1.5, 0.22);
    fx.surgeBurst(0, -5.82, 28.0); fx.surgeBurst(-6.5, -5.82, 34.5); fx.surgeBurst(0, -5.82, 38.0);
  }
}

function takePearl() {
  if (G.state !== 'playing') return;
  G.pickup = { t: 0, from: world.pearl.group.position.clone() };
  audio.pickupPearl();
  startEscape(false);
}

function lightBeacon() {
  if (G.state !== 'escape') return;
  G.state = 'victory'; G.victoryT = 0; G.rockfallAt = null;
  world.beacon.lit = true;
  audio.igniteBeacon(); audio.setMode('victory');
  fx.sparkleBurst(world.beacon.pos.x, world.beacon.pos.y + 0.4, world.beacon.pos.z, [[1, 0.82, 0.45], [1, 0.6, 0.25], [1, 0.96, 0.8]], 80, 6.5, 1.9, 0.26);
  fx.splash(0, 0, 0, false);
  G.shake = 0.45;
  ui.setPrompt(null); ui.hideToast(); ui.showHUD(false);
  // camera snapshot for cinematic blend
  G.victoryCam.fromPos.copy(camera.position); G.victoryCam.fromQuat.copy(camera.quaternion); G.victoryCam.fromFov = camera.fov;
  const time = G.escapeTime;
  const prev = G.best;
  const newRecord = !prev || time < prev.time;
  const shardNames = world.shards.filter((s) => s.collected).map((s) => s.label);
  const rank = computeRank(time, G.shards);
  if (newRecord) { G.best = { time, shards: G.shards, rank }; saveJSON(STORE_KEY, G.best); }
  G.pendingVictory = {
    time, shards: G.shards, totalShards: world.shards.length, shardNames, rank,
    best: G.best ? G.best.time : time, newRecord, previousBest: prev ? prev.time : null,
  };
  keyState.clear(); drag.active = false; G.autopilot = null;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function startRespawn(kind) {
  if (G.fade) return;
  const cp = G.checkpoint || world.checkpoints[0];
  G.fade = { t: 0, phase: 'out', kind, cp };
  currentPrompt = null; ui.setPrompt(null);
  audio.drown();
  ui.fade(true, kind === 'fell' ? 'The dark takes you…' : 'The tide takes you…');
}
function updateFade(dt) {
  const f = G.fade; if (!f) return;
  f.t += dt;
  if (f.phase === 'out' && f.t >= 0.85) {
    const r = f.cp.respawn;
    player.teleport(r.x, r.y, r.z, r.yaw ?? Math.PI, r.pitch ?? 0);
    player.breath = PLAYER.breathMax;
    water.recedeTo(f.cp.safeTide);
    audio.respawn();
    ui.fade(false, '');
    f.phase = 'in';
    f.t = 0;
    ui.toast('The tide spits you back', `Checkpoint — ${f.cp.name}`, '', 2400);
  } else if (f.phase === 'in' && f.t >= 0.55) {
    G.fade = null;
  }
}

function collectShard(s) {
  s.collected = true; s.group.visible = false;
  G.shards++;
  ui.setShards(G.shards, world.shards.length);
  audio.shard();
  fx.sparkleBurst(s.pos.x, s.pos.y, s.pos.z, [[0.6, 0.95, 1], [1, 1, 1], [1, 0.8, 0.95]], 34, 2.8, 1.2, 0.17);
  ui.toast('Driftglass Shard', `${s.label} · ${G.shards} / ${world.shards.length}`, 'good', 2300);
}

// ------------------------------------------------------------------ interaction
function hasLineOfSight(from, to) {
  const cols = world.colliders;
  for (let i = 0; i < cols.length; i++) {
    const t = segmentAABB(from, to, cols[i], 0.02);
    if (t > 0.02 && t < 0.96) return false;
  }
  return true;
}
function updateInteraction() {
  let prompt = null;
  if (!G.paused && !G.fade && !G.pickup && isRunActive()) {
    const eye = camera.position;
    const f = player.forwardVec(tmpV);
    if (G.state === 'playing') {
      const target = world.pearl.group.position;
      const dir = tmpV2.copy(target).sub(eye);
      const dist = dir.length();
      dir.normalize();
      if (dist < world.info.pearl.interactRange && f.dot(dir) > 0.35 && hasLineOfSight(eye, target)) prompt = 'Take the Moon Pearl';
    } else if (G.state === 'escape') {
      const b = world.info.beacon;
      const dx = player.pos.x - b.threshold.x, dz = player.pos.z - b.threshold.z;
      const horiz = Math.hypot(dx, dz);
      const dir = tmpV2.copy(b.pos).sub(eye);
      const dist = dir.length(); dir.normalize();
      if (horiz < b.radius && Math.abs(player.pos.y - 12.0) < 1.3 && f.dot(dir) > 0.05) prompt = 'Light the Beacon';
    }
  }
  if (prompt !== currentPrompt) { currentPrompt = prompt; ui.setPrompt(prompt, !!prompt); }
}
function tryInteract() {
  if (!isRunActive() || G.paused || G.fade || G.pickup) return;
  if (G.state === 'playing' && currentPrompt === 'Take the Moon Pearl') { takePearl(); return; }
  if (G.state === 'escape' && currentPrompt === 'Light the Beacon') { lightBeacon(); return; }
  // Re-evaluate in case interaction was requested between frames.
  updateInteraction();
  if (G.state === 'playing' && currentPrompt === 'Take the Moon Pearl') takePearl();
  else if (G.state === 'escape' && currentPrompt === 'Light the Beacon') lightBeacon();
  else audio.denied();
}

// ------------------------------------------------------------------ collisions list
function activeColliders() {
  const list = world.colliders.slice();
  for (const c of world.rockfallColliders) if (c.enabled) list.push(c);
  return list;
}

// ------------------------------------------------------------------ keyboard + autopilot intent
function keyboardIntent() {
  return {
    forward: keyState.has('KeyW') || keyState.has('ArrowUp'),
    back: keyState.has('KeyS') || keyState.has('ArrowDown'),
    left: keyState.has('KeyA'),
    right: keyState.has('KeyD'),
    sprint: keyState.has('ShiftLeft') || keyState.has('ShiftRight'),
    jumpHeld: keyState.has('Space'),
    downHeld: keyState.has('KeyC') || keyState.has('ControlLeft') || keyState.has('ControlRight'),
  };
}

function startAutopilot(waypoints, onDone) {
  G.autopilot = { waypoints, i: 0, t: 0, waitT: 0, jumped: false, stuck: 0, done: false, failed: null, onDone, startedAt: simTime, log: [] };
}
function updateAutopilot(dt) {
  const A = G.autopilot;
  const intent = { forward: false, back: false, left: false, right: false, sprint: false, jumpHeld: false, downHeld: false };
  if (!A || A.done) return intent;
  const wp = A.waypoints[A.i];
  if (!wp) { A.done = true; if (A.onDone) A.onDone(A); return intent; }
  A.t += dt;
  if (wp.act === 'wait') {
    A.waitT += dt;
    if (A.waitT >= (wp.t ?? 0.3)) { A.i++; A.waitT = 0; A.t = 0; }
    return intent;
  }
  if (wp.act === 'interact') {
    if (!A.didAct) { updateInteraction(); tryInteract(); A.didAct = true; A.waitT = 0; }
    A.waitT += dt;
    if (A.waitT > (wp.t ?? 0.35)) { A.i++; A.didAct = false; A.waitT = 0; A.t = 0; }
    return intent;
  }
  const eye = player.eyePos(tmpV3);
  const aimY = wp.y + (wp.aimY ?? (player.swimming ? 1.0 : 1.2));
  const dx = wp.x - eye.x, dz = wp.z - eye.z;
  const dyAim = aimY - eye.y;
  const desiredYaw = Math.atan2(-dx, -dz);
  const hd = Math.hypot(dx, dz);
  const desiredPitch = wp.pitch !== undefined ? wp.pitch : clamp(Math.atan2(dyAim, Math.max(0.25, hd)), -1.05, 1.05);
  const dyaw = angleDelta(player.yaw, desiredYaw);
  const yawRate = wp.turnRate ?? 7.5;
  player.yaw += clamp(dyaw, -yawRate * dt, yawRate * dt);
  player.pitch += clamp(desiredPitch - player.pitch, -5.5 * dt, 5.5 * dt);
  if (Math.abs(dyaw) < (wp.faceTol ?? 0.85)) intent.forward = true;
  intent.sprint = wp.walk ? false : (wp.sprint !== undefined ? wp.sprint : true);
  if (A.jumped && !player.onGround) intent.jumpHeld = true;   // hold jump for full height
  if (wp.swimUp) intent.jumpHeld = true;
  if (wp.swimDown) intent.downHeld = true;
  if (wp.back) { intent.forward = false; intent.back = true; }
  // Movement also available via strafe for fine approach.
  const diffX = wp.x - player.pos.x, diffZ = wp.z - player.pos.z;
  const diffY = wp.y - player.pos.y;
  const horiz = Math.hypot(diffX, diffZ);
  // Jump triggers.
  if (player.onGround || player.coyote > 0) {
    if ((wp.jump || wp.gapJump) && !A.jumped) {
      const dist = wp.jumpDist ?? 1.35;
      const needRise = diffY > 0.35;
      if ((needRise && horiz < dist) || (wp.gapJump && horiz < (wp.jumpDist ?? 0.9))) {
        player.queueJump(); A.jumped = true;
      }
    }
  }
  // Reach test (feet position).
  const reach = wp.r ?? 0.55;
  const dyTol = wp.dy ?? 1.1;
  if (horiz < reach && Math.abs(diffY) < dyTol) {
    A.i++; A.t = 0; A.jumped = false; A.stuck = 0; A.waitT = 0; A.didAct = false;
    A.lastX = undefined; A.lastZ = undefined;
    if (A.i >= A.waypoints.length) { A.done = true; A.finishedAt = simTime; if (A.onDone) A.onDone(A); }
    return intent;
  }
  // Stuck detection: hop or report.
  if (A.t > 0.8) {
    const moved = Math.hypot(player.pos.x - (A.lastX ?? player.pos.x), player.pos.z - (A.lastZ ?? player.pos.z));
    A.lastX = player.pos.x; A.lastZ = player.pos.z;
    if (moved < 0.22 && (player.onGround || player.swimming) && wp.noAutoJump !== true) {
      A.stuck++;
      if (A.stuck >= 2) { player.queueJump(); A.stuck = 0; if (A.t > 4) A.stuckLog = (A.stuckLog || 0) + 1; }
    } else if (moved > 0.4) A.stuck = 0;
  }
  if (A.t > (wp.timeout ?? 22)) {
    A.done = true; A.failed = { index: A.i, wp, pos: player.pos.toArray(), yaw: player.yaw, pitch: player.pitch };
    console.warn('[autopilot] stuck at waypoint', A.i, JSON.stringify(wp), player.pos.toArray());
    if (A.onDone) A.onDone(A);
  }
  return intent;
}

// ------------------------------------------------------------------ camera & environment
function updateCamera(dt) {
  if (G.state === 'title') {
    const t = titleTime;
    camera.position.set(0.75 + Math.sin(t * 0.09) * 1.2, 2.25 + Math.sin(t * 0.13) * 0.16, -12.4 + Math.cos(t * 0.07) * 0.45);
    tmpV.set(-0.5 + Math.sin(t * 0.05) * 0.5, 3.0, 8.0);
    camera.lookAt(tmpV);
    camera.fov = 64; camera.updateProjectionMatrix();
    G.camSnap = true;
    return;
  }
  if (G.state === 'victory') {
    const v = G.victoryT;
    const k = clamp(v / 2.2, 0, 1), e = k * k * (3 - 2 * k);
    // Wide shot from the south-east corner of the terrace: beacon at centre, moon upper-left, sea beyond the parapet.
    const drift = Math.max(0, v - 1.0);
    const tx = 2.6 + Math.sin(drift * 0.15) * 0.25, ty = 15.2 + Math.sin(drift * 0.2) * 0.15, tz = 88.45 - drift * 0.06;
    tmpV.set(tx, ty, tz);
    const targetX = 2.0, targetY = 15.45 + Math.sin(drift * 0.13) * 0.1, targetZ = 93.0;
    if (k < 1) {
      camera.position.lerpVectors(G.victoryCam.fromPos, tmpV, e);
      camera.position.y += Math.sin(Math.PI * e) * 2.8; // arc up and over the beacon and stones
      const look = tmpV2.set(targetX, targetY, targetZ);
      tmpV3.copy(G.victoryCam.fromPos).add(player.forwardVec(new THREE.Vector3()).multiplyScalar(10));
      tmpV3.lerp(look, e);
      camera.lookAt(tmpV3);
      camera.fov = lerp(G.victoryCam.fromFov, 68, e);
    } else {
      camera.position.copy(tmpV);
      camera.lookAt(targetX, targetY, targetZ);
      camera.fov = 68;
    }
    camera.updateProjectionMatrix();
    return;
  }
  // First person.
  const eye = player.eyePos(tmpV2);
  camera.position.copy(eye);
  if (!player.reducedMotion && player.state !== 'frozen') {
    const bob = Math.abs(Math.sin(player.bobTime)) * 0.036 * player.bobAmp * (player.onGround ? 1 : 0.25);
    const swayX = Math.cos(player.bobTime) * 0.022 * player.bobAmp * (player.onGround ? 1 : 0.2);
    camera.position.y += bob;
    camera.position.x += swayX * Math.cos(player.yaw);
    camera.position.z -= swayX * Math.sin(player.yaw);
  }
  // Camera roll: slight strafe lean + underwater drift.
  let rollTarget = 0;
  if (!player.reducedMotion) {
    const strafe = (keyState.has('KeyD') ? 1 : 0) - (keyState.has('KeyA') ? 1 : 0);
    rollTarget = -strafe * 0.012;
    if (player.swimming) rollTarget += Math.sin(simTime * 1.1) * 0.012;
  }
  player.camRoll = damp(player.camRoll, rollTarget, 6, dt);
  const sh = G.shake * (player.reducedMotion ? 0.25 : 1);
  const sx = Math.sin(simTime * 53.1) * 0.012 * sh + Math.sin(simTime * 31.7) * 0.006 * sh;
  const sy = Math.cos(simTime * 47.3) * 0.012 * sh + Math.sin(simTime * 27.1) * 0.006 * sh;
  const sr = Math.sin(simTime * 39.7) * 0.01 * sh;
  camera.rotation.set(player.pitch + sx, player.yaw + sy, player.camRoll + sr);
  camera.position.x += Math.sin(simTime * 61.0) * 0.025 * sh;
  camera.position.y += Math.cos(simTime * 57.0) * 0.025 * sh;
  // FOV kicks.
  const moving = Math.hypot(player.vel.x, player.vel.z) > 2.0;
  const sprinting = keyState.has('ShiftLeft') || keyState.has('ShiftRight') || (G.autopilot && !G.autopilot.done && G.autopilot.waypoints[G.autopilot.i]?.sprint !== false && G.autopilot.waypoints[G.autopilot.i]?.walk !== true);
  let fovTarget = 72;
  if (player.swimming) fovTarget = 74;
  else if (sprinting && moving) fovTarget = 78;
  if (G.camSnap) { camera.fov = fovTarget; G.camSnap = false; } else camera.fov = damp(camera.fov, fovTarget, 5, dt);
  camera.updateProjectionMatrix();
}

function updateEnvironment(dt) {
  // Where are we?
  const p = camera.position;
  const outside = p.z < 6.2 || p.z > 87.5;
  let zone = 'shrine';
  if (p.z < 6.2) zone = 'causeway';
  else if (p.z < 18) zone = 'corridor';
  else if (p.z < 40) zone = 'vault';
  else if (p.z < 43) zone = 'well';
  else if (p.z < 63) zone = 'gallery';
  else if (p.z < 79) zone = 'cistern';
  else if (p.z < 86.5) zone = 'spillway';
  else zone = 'terrace';
  const storm = (G.state === 'escape' || G.state === 'victory');
  const wl = water.levelAt(p.x, p.z);
  const under = p.y < wl - 0.02 && (p.y < wl + 0.2);
  if (under !== wasUnderwater) {
    wasUnderwater = under;
    audio.setSubmerged(under);
    ui.setUnderwater(under);
  }
  // Fog blend.
  let target;
  if (under) target = fogTargets.under;
  else if (outside) target = storm ? fogTargets.outsideStorm : fogTargets.outsideCalm;
  else target = storm ? fogTargets.insideStorm : fogTargets.insideCalm;
  const k = 1 - Math.exp(-dt * 1.6);
  FOG.color.lerp(target.c, k);
  FOG.density = lerp(FOG.density, target.d, k);
  scene.fog.color.copy(FOG.color);
  scene.fog.density = FOG.density;
  // Wind: stronger on the terrace / causeway, none in the deep shrine.
  let windT = 0;
  if (zone === 'terrace') windT = 0.24; else if (zone === 'causeway') windT = 0.085; else if (zone === 'spillway') windT = 0.07;
  if (Math.abs(windT - lastWind) > 0.015) { lastWind = windT; audio.setWind(windT); }

  // Hand light (lantern -> pearl).
  const eye = p;
  player.forwardVec(tmpV);
  const rightX = Math.cos(player.yaw), rightZ = -Math.sin(player.yaw);
  const lift = player.swimming ? 0.05 : 0.0;
  handLight.position.set(
    eye.x + tmpV.x * 0.45 + rightX * 0.25,
    eye.y + tmpV.y * 0.45 - 0.22 + lift,
    eye.z + tmpV.z * 0.45 + rightZ * 0.25
  );
  let targetColor = G.hasPearl ? 0xbfe6ff : 0xffb46a;
  let targetInt = 0;
  if (isRunActive()) targetInt = G.hasPearl ? 27 : 19;
  else if (G.state === 'victory') targetInt = 0.0;
  if (G.fade) targetInt *= clamp(1 - G.fade.t * 2.5, 0.1, 1);
  handLightColor.lerp(tmpColor.setHex(targetColor), 1 - Math.exp(-dt * 2.5));
  handLight.color.copy(handLightColor);
  handLight.intensity = damp(handLight.intensity, targetInt, 4, dt);
  handLight.intensity *= 0.92 + 0.08 * Math.sin(simTime * 11.3) + 0.04 * Math.sin(simTime * 23.1);
}

// ------------------------------------------------------------------ viewmodel animation
function updateViewmodel(dt) {
  const showVm = (G.state === 'playing' || G.state === 'escape') && !G.paused;
  vm.lantern.visible = showVm && !G.hasPearl;
  vm.pearlVm.visible = showVm && G.hasPearl;
  if (!showVm) return;
  vm.pearlMat.uniforms.uTime.value = simTime;
  // sway
  vmSway.tx = damp(vmSway.tx, 0, 7, dt); vmSway.ty = damp(vmSway.ty, 0, 7, dt);
  vmSway.x = damp(vmSway.x, vmSway.tx, 12, dt); vmSway.y = damp(vmSway.y, vmSway.ty, 12, dt);
  const bobX = Math.cos(player.bobTime) * 0.014 * player.bobAmp;
  const bobY = Math.abs(Math.sin(player.bobTime)) * 0.02 * player.bobAmp;
  const swimBob = player.swimming ? 0.03 : 0;
  const swayX = vmSway.x * 1.3 + Math.sin(simTime * 1.3) * 0.004;
  const swayY = vmSway.y * 1.3 + Math.sin(simTime * 1.7 + 1.0) * 0.004 + swimBob * Math.sin(simTime * 1.6);
  vmRoot.position.set(bobX + swayX, -bobY + swayY - (player.swimming ? 0.03 : 0), 0);
  vmRoot.rotation.z = swayX * 0.8 - (player.camRoll || 0) * 0.8;
  vmRoot.rotation.x = swayY * 0.7;
  if (vm.lantern.visible) {
    vm.lantern.rotation.z = 0.08 + Math.sin(simTime * 1.9) * 0.03 + swayX * 0.5;
    vm.glowing = 0.68 + 0.1 * Math.sin(simTime * 9.1) + 0.05 * Math.sin(simTime * 17.3);
    vm.glowMat.opacity = vm.glowing;
  }
  if (vm.pearlVm.visible) {
    vm.pearlVm.position.y = -0.27 + Math.sin(simTime * 1.8) * 0.012;
    vm.pearlVm.rotation.z = Math.sin(simTime * 1.1) * 0.04 + swayX * 0.6;
    vm.pRing.rotation.z = simTime * 0.7; vm.pRing2.rotation.z = -simTime * 0.5; vm.pRing2.rotation.y = 0.5 + simTime * 0.3;
    vm.motes.forEach((m, i) => {
      const a = simTime * (1.1 + i * 0.17) + i * 1.9;
      m.position.set(Math.cos(a) * 0.2, Math.sin(a * 0.9 + i) * 0.11, Math.sin(a) * 0.16);
    });
    vm.pGlow.material.opacity = 0.46 + 0.1 * Math.sin(simTime * 3.1);
    vm.pGlow2.material.opacity = 0.2 + 0.06 * Math.sin(simTime * 2.3 + 1);
  }
}

// ------------------------------------------------------------------ per-frame gameplay update
function processPlayerEvents() {
  for (const ev of player.events) {
    if (ev.type === 'step') { audio.footstep(ev.depth, ev.sprint); }
    else if (ev.type === 'jump') { audio.jump(ev.water); }
    else if (ev.type === 'land') { audio.land(ev.speed); }
    else if (ev.type === 'splash') { audio.splash(ev.big); if (ev.x !== undefined) fx.splash(ev.x, ev.y, ev.z, ev.big); }
    else if (ev.type === 'swim') { audio.swim(); if (player.swimming) fx.steam(player.pos.x, water.levelAt(player.pos.x, player.pos.z) + 0.05, player.pos.z, 1, [0.55, 0.8, 0.95]); }
    else if (ev.type === 'drown') { if (!G.godBreath) startRespawn('drown'); }
    else if (ev.type === 'fell') { startRespawn('fell'); }
  }
}

function updateRun(dt) {
  const cols = activeColliders();
  // Fade & respawn.
  if (G.fade) {
    updateFade(dt);
    // Keep the world moving; no player control during the fade.
    if (G.fade) { updateInteraction(); return; }
  }
  // Arrow-key turning (keyboard fallback & accessibility).
  const turn = (keyState.has('ArrowLeft') ? 1 : 0) - (keyState.has('ArrowRight') ? 1 : 0);
  if (turn !== 0) player.yaw += turn * 2.1 * dt;

  // Substep physics for stability at low frame rates.
  const n = Math.max(1, Math.min(8, Math.ceil(dt / (1 / 90))));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    let intent = keyboardIntent();
    if (G.autopilot && !G.autopilot.done) {
      const ai = updateAutopilot(h);
      intent = { forward: intent.forward || ai.forward, back: intent.back || ai.back, left: intent.left || ai.left, right: intent.right || ai.right, sprint: intent.sprint || ai.sprint, jumpHeld: intent.jumpHeld || ai.jumpHeld, downHeld: intent.downHeld || ai.downHeld };
    }
    player.update(h, intent, cols, water);
    processPlayerEvents();
    if (G.fade) break;
  }

  // shards can be collected at any time — before or after the theft
  if (isRunActive() && !G.fade) {
    const cx = player.pos.x, cy = player.pos.y + 0.9, cz = player.pos.z;
    for (const s of world.shards) {
      if (s.collected) continue;
      const d = Math.hypot(s.pos.x - cx, s.pos.y - cy, s.pos.z - cz);
      if (d < 1.5) collectShard(s);
    }
  }
  if (G.state === 'escape') {
    if (!G.fade) G.escapeTime += dt;
    // checkpoints (in order)
    const nextCp = world.checkpoints[G.cpIndex + 1];
    if (nextCp) {
      const p = player.pos;
      if (p.x > nextCp.x - nextCp.hx && p.x < nextCp.x + nextCp.hx &&
          p.y + 0.9 > nextCp.y - nextCp.hy && p.y + 0.9 < nextCp.y + nextCp.hy &&
          p.z > nextCp.z - nextCp.hz && p.z < nextCp.z + nextCp.hz) {
        G.cpIndex++; G.checkpoint = nextCp;
        audio.checkpoint();
        if (nextCp.id === 'cistern-top') {
          // Scripted third act: as the thief reaches the ledge, the sea surges up the spillway behind them.
          water.surgeTo(6.3, 1.35);
          audio.surge();
          G.shake = Math.max(G.shake, 0.5);
          fx.surgeBurst(-1.4, 5.45, 80.4); fx.surgeBurst(-1.4, 5.45, 83.0); fx.splash(-1.4, 6.3, 82.0, true);
          ui.toast('The sea surges up the spillway', `Checkpoint — ${nextCp.name}`, 'warn', 2800);
        } else {
          ui.toast('Checkpoint', nextCp.name, 'good', 2200);
        }
        if (nextCp.id === 'terrace') G.shake = Math.max(G.shake, 0.2);
      }
    }
  }

  // Pearl pickup flight.
  if (G.pickup) {
    const k = G.pickup.t = Math.min(1, G.pickup.t + dt / 0.62);
    const e = k * k * (3 - 2 * k);
    player.forwardVec(tmpV);
    const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    const eye = camera.position;
    tmpV2.set(eye.x + tmpV.x * 0.52 + rx * 0.2, eye.y + tmpV.y * 0.52 - 0.26, eye.z + tmpV.z * 0.52 + rz * 0.2);
    world.pearl.group.position.lerpVectors(G.pickup.from, tmpV2, e);
    world.pearl.group.scale.setScalar(lerp(1, 0.3, e));
    if (k >= 1) {
      world.pearl.group.visible = false;
      if (world.pearl.light) world.pearl.light.visible = false;
      G.pickup = null;
    }
  }
  // Rockfall scheduling + animation.
  if (G.rockfallAt !== null) {
    G.rockfallAt -= dt;
    if (G.rockfallAt <= 0) {
      G.rockfallAt = null;
      world.triggerRockfall();
      fx.rockfallDust(0, -2.0, 10.6);
      audio.rockfall();
      G.shake = Math.max(G.shake, 0.55);
    }
  }
  const R = world.rockfall;
  if (R.fallT >= 0 && !R.landed) {
    R.fallT += dt;
    const tt = clamp(R.fallT / 0.6, 0, 1);
    R.group.position.y = 5.0 * (1 - tt * tt);
    if (tt >= 1) {
      R.landed = true; R.group.position.y = 0;
      for (const c of world.rockfallColliders) c.enabled = true;
      fx.rockfallDust(0, -2.2, 10.6);
      audio.land(10);
      G.shake = Math.max(G.shake, 0.6);
    }
  }
  updateInteraction();
}

function updateVictory(dt) {
  G.victoryT += dt;
  if (!G.victoryShown && G.victoryT > 3.3) {
    G.victoryShown = true;
    ui.showVictoryScreen(G.pendingVictory);
    ui.setTitleBest(G.best);
  }
  // victory screen buttons are focusable/tabbable
}

// ------------------------------------------------------------------ HUD & audio per-frame
function updateHud(dt) {
  if (G.state === 'escape') {
    ui.setTimer(G.escapeTime);
    const prog = water.progress();
    const rate = (TIDE.max - TIDE.innerLow) / TIDE.riseTime;
    const toPeak = Math.max(0, (TIDE.max - water.innerLevel) / rate);
    ui.setTide(prog, toPeak, true);
  } else if (G.state === 'playing') {
    ui.setTimer(0);
  }
  const ratio = player.breath / PLAYER.breathMax;
  const low = ratio < 0.32;
  const showBreath = (player.submerged || ratio < 0.995) && isRunActive() && !G.fade;
  ui.setBreath(ratio, showBreath, low);
  if (isRunActive()) ui.setControlsHint(player.swimming);
  // Low-breath vignette + heartbeat.
  let hurt = 0;
  if (player.submerged) hurt = clamp((0.45 - ratio) / 0.45, 0, 1) * 0.9;
  if (G.fade && G.fade.kind === 'drown') hurt = Math.max(hurt, clamp(G.fade.t * 1.6, 0, 1));
  ui.setHurt(hurt);
  if (G.state === 'escape' && !G.fade) {
    if (ratio < 0.34 || (player.submerged && ratio < 0.6)) {
      G.heartbeatT -= dt;
      if (G.heartbeatT <= 0) { G.heartbeatT = 0.55 + ratio * 0.9; audio.heartbeat(0.55 + (1 - ratio) * 0.5); }
    } else G.heartbeatT = 0;
  }
  // Surf/ambient progress for audio.
  if (G.state === 'escape') audio.setProgress(water.progress());
  audio.update(dt, simTime);
}

// ------------------------------------------------------------------ render
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  vmCam.aspect = w / h; vmCam.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

function draw() {
  renderer.clear();
  renderer.render(scene, camera);
  if ((G.state === 'playing' || G.state === 'escape') && !G.paused && !G.fade) {
    renderer.clearDepth();
    renderer.render(vmScene, vmCam);
  } else if (G.state === 'victory' && G.victoryT < 1.6) {
    renderer.clearDepth();
    renderer.render(vmScene, vmCam);
  }
}
function render() {
  if (NO_RENDER) return;
  draw();
}

// ------------------------------------------------------------------ main loop
let fpsAcc = 0, fpsN = 0, fpsValue = 0;
function frame(now) {
  requestAnimationFrame(frame);
  G.frameCount++; G.lastDt = 0;
  const raw = Math.max(0, (now - lastNow) / 1000);
  lastNow = now;
  const dtReal = Math.min(0.1, raw);
  G.lastDt = raw;
  if (raw > 0.001) { fpsAcc += 1 / raw; fpsN++; if (fpsN >= 30) { fpsValue = fpsAcc / fpsN; fpsAcc = 0; fpsN = 0; } }
  const dt = dtReal * G.timeScale;

  if (G.paused) {
    // Frozen simulation; still allow the title/pause UI to breathe.
    updateCamera(0);
    render();
    return;
  }

  if (G.state === 'title') {
    titleTime += dt; simTime += dt;
    updateCamera(dt);
    water.update(dt, simTime, camera.position);
    world.update(dt, camera.position, { escape: false, tideProgress: 0 });
    updateEnvironment(dt);
    fx.update(dt, { camPos: camera.position, player, water, world, state: { escape: false }, dtReal });
    updateHudTitle(dt);
    render();
    return;
  }

  if (G.state === 'victory') {
    simTime += dt;
    updateVictory(dt);
    updateCamera(dt);
    water.update(dt, simTime, camera.position);
    world.update(dt, camera.position, { escape: true, tideProgress: water.progress() });
    updateEnvironment(dt);
    fx.update(dt, { camPos: camera.position, player, water, world, state: { escape: true, victory: true }, dtReal });
    updateHud(dt);
    render();
    return;
  }

  // playing / escape
  simTime += dt;
  G.shake = Math.max(0, G.shake - dt * 1.5);
  water.update(dt, simTime, camera.position);
  if (!G.paused) updateRun(dt);
  updateCamera(dt);
  world.update(dt, camera.position, { escape: G.state === 'escape', tideProgress: water.progress() });
  updateEnvironment(dt);
  fx.update(dt, { camPos: camera.position, player, water, world, state: { escape: G.state === 'escape' || G.state === 'victory', victory: G.state === 'victory' }, dtReal });
  updateViewmodel(dt);
  updateHud(dt);
  if (G.state === 'victory') {
    // lightBeacon may have switched state during updateRun; snapshot camera handled there.
  }
  render();
}

function updateHudTitle(dt) {
  // Title ambient audio breathes even without input.
  audio.update(dt, simTime);
}

// ------------------------------------------------------------------ dev / QA hooks
function teleportSpot(name, opts = {}) {
  const s = world.info.spots[name];
  if (!s) return false;
  player.teleport(s.x, s.y, s.z, s.yaw, s.pitch);
  if (s.pitch === undefined) player.pitch = 0;
  G.camSnap = true;
  return true;
}
function devEscape(opts = {}) {
  // Dev shortcut: enter the escape state without the pickup cinematic.
  resetRunState();
  startEscape(true);
  world.pearl.group.visible = false;
  if (world.pearl.light) world.pearl.light.visible = false;
  for (const c of world.rockfallColliders) c.enabled = true;
  world.rockfall.group.visible = true; world.rockfall.fallT = 1; world.rockfall.landed = true; world.rockfall.group.position.y = 0;
  G.rockfallAt = null;
  const p = opts.tide ?? 0;
  water.innerLevel = lerp(TIDE.innerLow, TIDE.max, clamp(p, 0, 1));
  const prog = water.progress();
  water.outerLevel = lerp(TIDE.outerLow, TIDE.max, prog);
  water.rising = true;
  if (opts.tideTime !== undefined) { water.innerLevel = lerp(TIDE.innerLow, TIDE.max, clamp(opts.tideTime / TIDE.riseTime, 0, 1)); water.outerLevel = lerp(TIDE.outerLow, TIDE.max, (water.innerLevel - TIDE.innerLow) / (TIDE.max - TIDE.innerLow)); }
  G.escapeTime = opts.time ?? (water.progress() * TIDE.riseTime);
  if (opts.cp !== undefined) { G.cpIndex = opts.cp; G.checkpoint = world.checkpoints[opts.cp]; }
  if (opts.shards !== undefined) {
    for (let i = 0; i < Math.min(opts.shards, world.shards.length); i++) { world.shards[i].collected = true; world.shards[i].group.visible = false; }
    G.shards = opts.shards; ui.setShards(G.shards, world.shards.length);
  }
  if (opts.spot) teleportSpot(opts.spot, opts);
}

window.__game = {
  G, player, world, water, fx, audio, ui, camera, PLAYER, TIDE, T, renderer, scene, THREE,
  startRun, restartRun, toTitle, pauseGame, resumeGame, takePearl, lightBeacon, tryInteract,
  teleportSpot, devEscape, startAutopilot,
  stopAutopilot() { if (G.autopilot) G.autopilot.done = true; },
  colliders: activeColliders,
  info() {
    return {
      state: G.state, paused: G.paused, pos: player.pos.toArray(), vel: player.vel.toArray(), yaw: player.yaw, pitch: player.pitch,
      onGround: player.onGround, swimming: player.swimming, submerged: player.submerged, breath: player.breath,
      water: water.innerLevel, outerWater: water.outerLevel, progress: water.progress(), time: G.escapeTime, shards: G.shards,
      cp: G.cpIndex, prompt: currentPrompt, hasPearl: G.hasPearl, fade: !!G.fade, fps: fpsValue, autopilot: G.autopilot ? { i: G.autopilot.i, done: G.autopilot.done, failed: G.autopilot.failed, n: G.autopilot.waypoints.length } : null,
      victoryShown: G.victoryShown, locked: document.pointerLockElement === canvas, lockFailed: G.lockFailed, frameCount: G.frameCount, lastDt: G.lastDt,
    };
  },
  setTimeScale(x) { G.timeScale = x; },
  setGod(on) { G.godBreath = !!on; },
  renderOnce() { updateCamera(0); updateEnvironment(0.016); draw(); },
  titleTime: 0,
};

// ------------------------------------------------------------------ go
resetRunState();
G.state = 'title';
ui.showHUD(false); ui.showTitle(true); ui.setTitleBest(G.best);
if (DEV) {
  // Optional boot shortcuts (used only by the capture/QA tooling).
  const spot = params.get('spot');
  if (spot) {
    if (params.get('title') !== '1') {
      resetRunState();
      if (params.get('escape') === '1') {
        devEscape({ tide: parseFloat(params.get('tide') || '0'), spot, cp: params.get('cp') !== null ? parseInt(params.get('cp')) : 0, time: parseFloat(params.get('time') || '0') });
      } else teleportSpot(spot);
    }
  }
  if (params.get('mute') === '1') { G.settings.muted = true; audio.muted = true; ui.setMuteLabel(true); }
}
titleTime = 0;
renderer.compile(scene, camera);
frame(performance.now());
setTimeout(() => ui.doneLoading(), 150);
