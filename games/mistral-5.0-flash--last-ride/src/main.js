// LAST RIDE — main: renderer, input, game flow, HUD, triggers.
import * as THREE from '../vendor/three.module.js';
import { buildWorld, LAYOUT } from './world.js';
import { createPlayer, PLAYER } from './player.js';
import { GameAudio } from './audio.js';

const params = new URLSearchParams(location.search);
const NO_LOCK = params.has('nolock');

// ---------------------------------------------------------------- renderer
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  document.querySelector('#start .story').innerHTML = '<em>This game needs WebGL.</em><br>Try a desktop browser with hardware acceleration enabled.';
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.08, 220);
scene.add(camera); // so camera children (viewmodel, flashlight) render

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------- world / player / audio
const world = buildWorld(scene, renderer);
const audio = new GameAudio();

// flashlight on the camera
const flashlight = new THREE.SpotLight(0xfff2d8, 16, 42, 0.5, 0.7, 1.6);
flashlight.position.set(0.12, -0.06, 0);
flashlight.target.position.set(0, -0.14, -1);
camera.add(flashlight, flashlight.target);
let flashlightOn = true;

// held-box light (added on pickup)
const heldLight = new THREE.PointLight(0xffc46b, 0, 6, 1.7);
heldLight.position.set(0.3, -0.2, -0.5);
camera.add(heldLight);

const state = {
  mode: 'menu',          // menu | playing | paused | won | respawning
  phase: 'approach',     // approach | escape
  timer: 0,
  falls: 0,
  penalty: 0,
  sincePickup: 0,
  respawnTimer: 0,
  dingArmed: true,
  exitMsgCooldown: 0,
  started: false,
};

const player = createPlayer(camera, world, {
  onJump: () => audio.jump(),
  onLand: (impact, onGroundPlane, fallDist) => {
    audio.land(impact);
    if (onGroundPlane && fallDist > PLAYER.wipeoutFall && state.mode === 'playing') {
      // handled via onWipeout as well; this branch is for sound only
    }
  },
  onStep: () => audio.step(),
  onWipeout: (fallDist) => handleWipeout(fallDist),
});
player.respawn(LAYOUT.SPAWN.x, LAYOUT.SPAWN.y, LAYOUT.SPAWN.z, 0);

// ---------------------------------------------------------------- HUD helpers
const $ = (id) => document.getElementById(id);
const hud = {
  objective: $('objective'), objectiveText: $('objective-text'),
  stats: $('stats'), timer: $('timer'), falls: $('falls'),
  prompt: $('prompt'), message: $('message'), crosshair: $('crosshair'),
  hint: $('hint'), lockhint: $('lockhint'), fade: $('fade'),
};
let messageToken = 0;
function showMessage(text, sub = '', ms = 2600) {
  const token = ++messageToken;
  hud.message.innerHTML = text + (sub ? `<span class="sub">${sub}</span>` : '');
  hud.message.style.opacity = '1';
  setTimeout(() => { if (token === messageToken) hud.message.style.opacity = '0'; }, ms);
}
function setObjective(text) {
  if (hud.objectiveText.textContent !== text) hud.objectiveText.textContent = text;
  hud.objective.style.opacity = '1';
}
function showPrompt(text) {
  if (text) { hud.prompt.textContent = text; hud.prompt.style.opacity = '1'; }
  else hud.prompt.style.opacity = '0';
}
function setFade(v) { hud.fade.style.opacity = String(v); }
function fmtTime(t) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
function setHudVisible(v) {
  for (const el of [hud.objective, hud.stats, hud.crosshair, hud.hint]) {
    el.style.opacity = v ? (el === hud.objective || el === hud.stats ? '1' : el === hud.crosshair ? '1' : '0.75') : '0';
  }
  if (!v) { showPrompt(null); hud.lockhint.style.opacity = '0'; }
}

// ---------------------------------------------------------------- input
const input = {
  forward: false, back: false, left: false, right: false,
  jump: false, sprint: false, interact: false,
  lookLeft: false, lookRight: false, lookUp: false, lookDown: false,
};
const keys = {};
let pointerLocked = false;

window.addEventListener('keydown', (e) => {
  if (e.repeat) { return; }
  keys[e.code] = true;
  switch (e.code) {
    case 'KeyW': input.forward = true; break;
    case 'KeyS': input.back = true; break;
    case 'KeyA': input.left = true; break;
    case 'KeyD': input.right = true; break;
    case 'ShiftLeft': case 'ShiftRight': input.sprint = true; break;
    case 'Space': input.jump = true; e.preventDefault(); break;
    case 'KeyE': input.interact = true; break;
    case 'ArrowLeft': input.lookLeft = true; break;
    case 'ArrowRight': input.lookRight = true; break;
    case 'ArrowUp': input.lookUp = true; e.preventDefault(); break;
    case 'ArrowDown': input.lookDown = true; e.preventDefault(); break;
    case 'KeyF': toggleFlashlight(); break;
    case 'KeyM': audio.setMuted(!audio.muted); showMessage(audio.muted ? 'SOUND OFF' : 'SOUND ON', '', 1200); break;
    case 'KeyP': togglePause(); break;
    case 'KeyR': if (state.mode !== 'menu') restartGame(); break;
    case 'Enter': if (state.mode === 'menu') startGame(); break;
  }
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  switch (e.code) {
    case 'KeyW': input.forward = false; break;
    case 'KeyS': input.back = false; break;
    case 'KeyA': input.left = false; break;
    case 'KeyD': input.right = false; break;
    case 'ShiftLeft': case 'ShiftRight': input.sprint = false; break;
    case 'ArrowLeft': input.lookLeft = false; break;
    case 'ArrowRight': input.lookRight = false; break;
    case 'ArrowUp': input.lookUp = false; break;
    case 'ArrowDown': input.lookDown = false; break;
  }
});

function toggleFlashlight() {
  flashlightOn = !flashlightOn;
  flashlight.intensity = flashlightOn ? 16 : 0;
}

// mouse look (pointer lock)
renderer.domElement.addEventListener('click', () => {
  if (state.mode === 'playing' && !pointerLocked && !NO_LOCK) requestLock();
});
document.addEventListener('mousemove', (e) => {
  if (pointerLocked && state.mode === 'playing') player.look(e.movementX || 0, e.movementY || 0);
});
function requestLock() {
  try {
    const p = renderer.domElement.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* keyboard look still works */ }
}
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === renderer.domElement;
  if (!pointerLocked && state.mode === 'playing' && !NO_LOCK) togglePause(true);
});
document.addEventListener('pointerlockerror', () => { pointerLocked = false; });

// ---------------------------------------------------------------- flow
function startGame() {
  if (state.mode !== 'menu') return;
  audio.init();
  audio.uiClick();
  $('start').classList.remove('show');
  state.mode = 'playing';
  state.started = true;
  state.timer = 0;
  setHudVisible(true);
  setObjective('Climb the maintenance stairs behind the wheel. The music box waits in the top gondola.');
  world.setMarker(-5.5, 1.7, 4.6, true);
  showMessage('GET IN. TAKE IT. GET OUT.', 'The stairs are behind the wheel.', 3200);
  if (!NO_LOCK) requestLock();
}

function togglePause(force) {
  if (state.mode === 'playing') {
    state.mode = 'paused';
    $('pause').classList.add('show');
    if (document.pointerLockElement) document.exitPointerLock();
  } else if (state.mode === 'paused' && !force) {
    state.mode = 'playing';
    $('pause').classList.remove('show');
    audio.init();
    if (!NO_LOCK) requestLock();
  }
}

function restartGame() {
  audio.uiClick();
  audio.stopMelody();
  audio.setWheelSpeed(0);
  world.reset();
  // box back on its pedestal (world.reset re-parents); remove viewmodel state
  if (world.boxMesh.parent === camera) world.gondolas[0].group.add(world.boxMesh);
  setViewmodelMode(false);
  world.boxMesh.position.set(0, world.boxBaseY, 0);
  world.boxMesh.rotation.set(0, 0, 0);
  world.boxMesh.scale.set(1, 1, 1);
  heldLight.intensity = 0;
  player.respawn(LAYOUT.SPAWN.x, LAYOUT.SPAWN.y, LAYOUT.SPAWN.z, 0);
  player.enabled = true;
  state.phase = 'approach';
  state.timer = 0; state.falls = 0; state.penalty = 0; state.sincePickup = 0;
  state.dingArmed = true; state.exitMsgCooldown = 0;
  state.mode = 'playing';
  for (const id of ['start', 'pause', 'win']) $(id).classList.remove('show');
  setFade(0);
  setHudVisible(true);
  setObjective('Climb the maintenance stairs behind the wheel. The music box waits in the top gondola.');
  world.setMarker(-5.5, 1.7, 4.6, true);
  showMessage('GET IN. TAKE IT. GET OUT.', '', 2200);
  if (!NO_LOCK && !pointerLocked) requestLock();
}

const viewmodelMats = new Map();
function setViewmodelMode(on) {
  world.boxMesh.traverse((o) => {
    if (!o.isMesh) return;
    if (on) {
      if (!viewmodelMats.has(o)) viewmodelMats.set(o, o.material);
      const c = o.material && o.material.color ? o.material.color : new THREE.Color(0xffffff);
      o.material = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(0.85) });
    } else if (viewmodelMats.has(o)) {
      o.material = viewmodelMats.get(o);
    }
  });
}

function doPickup() {
  if (world.boxTaken) return;
  world.takeBox();
  audio.pickup();
  // viewmodel: attach the box to the camera, unlit so it never blows out
  setViewmodelMode(true);
  camera.add(world.boxMesh);
  world.boxMesh.position.set(0.32, -0.30, -0.62);
  world.boxMesh.rotation.set(0.12, -0.5, 0.05);
  world.boxMesh.scale.set(0.5, 0.5, 0.5);
  heldLight.intensity = 1.2;
  // the carnival wakes up
  state.phase = 'escape';
  state.sincePickup = 0;
  world.setLightsOn();
  world.collapseScaffold();
  world.dropChain();
  audio.startMelody();
  setTimeout(() => audio.collapse(), 350);
  setTimeout(() => audio.chainDrop(), 220);
  setObjective('The wheel is turning! Ride a gondola and jump to the MAINTENANCE catwalk on the right.');
  world.setMarker(11.9, 8.7, 0, true);
  showMessage('THE WHEEL IS AWAKE', 'Ride it. Jump to the catwalk. Get to the EXIT.', 3400);
  showPrompt(null);
  input.interact = false;
}

function handleWipeout(fallDist) {
  if (state.mode !== 'playing') return;
  state.falls++;
  const escape = state.phase === 'escape';
  if (escape) state.penalty += 5;
  audio.wipeout();
  state.mode = 'respawning';
  state.respawnTimer = 1.0;
  player.enabled = false;
  setFade(1);
  showPrompt(null);
  if (escape) showMessage('WHOPS!  +5s', 'Back on the wheel.', 1600);
  else showMessage('YOU FELL', 'Back to the midway.', 1600);
}

function doRespawn() {
  if (state.phase === 'escape') {
    // topmost gondola right now
    let best = world.gondolas[0];
    for (const g of world.gondolas) if (g.floorY > best.floorY) best = g;
    player.respawn(best.cx, best.floorY + 0.02, best.cz, player.yaw);
  } else {
    player.respawn(LAYOUT.SPAWN.x, LAYOUT.SPAWN.y, LAYOUT.SPAWN.z, 0);
  }
  player.enabled = true;
  state.mode = 'playing';
  setFade(0);
}

function gradeFor(t) {
  if (t < 90) return 'S';
  if (t < 150) return 'A';
  if (t < 240) return 'B';
  if (t < 360) return 'C';
  return 'D';
}

function winGame() {
  if (state.mode !== 'playing') return;
  state.mode = 'won';
  player.enabled = false;
  showPrompt(null);
  if (document.pointerLockElement) document.exitPointerLock();
  audio.win();
  audio.stopMelody();
  const total = state.timer + state.penalty;
  const grade = gradeFor(total);
  let best = null;
  try {
    const prev = parseFloat(localStorage.getItem('lastride.best') || '0');
    if (!prev || total < prev) { localStorage.setItem('lastride.best', String(total)); best = total; }
    else best = prev;
  } catch (e) { best = total; }
  $('win-time').textContent = fmtTime(total) + (state.penalty ? `  (+${state.penalty}s)` : '');
  $('win-falls').textContent = String(state.falls);
  $('win-grade').textContent = grade;
  $('win-best').textContent = fmtTime(best);
  $('win').classList.add('show');
  setHudVisible(false);
  world.setMarker(0, 0, 0, false);
}

$('start-btn').addEventListener('click', startGame);
$('resume-btn').addEventListener('click', () => togglePause(false));
$('again-btn').addEventListener('click', restartGame);

// ---------------------------------------------------------------- per-frame game logic
const boxPos = new THREE.Vector3();
const toBox = new THREE.Vector3();
const fwd = new THREE.Vector3();

function updateGame(dt) {
  // timers
  if (state.mode === 'playing') state.timer += dt;
  if (state.phase === 'escape') state.sincePickup += dt;
  state.exitMsgCooldown = Math.max(0, state.exitMsgCooldown - dt);

  world.update(dt, { phase: state.phase, sincePickup: state.sincePickup });
  audio.setWheelSpeed(world.wheelSpeed);
  audio.creakTick(world.lastAbsDelta, world.wheelSpeed);

  if (state.mode === 'respawning') {
    state.respawnTimer -= dt;
    if (state.respawnTimer <= 0) doRespawn();
    return;
  }
  if (state.mode !== 'playing') return;

  player.update(dt, input);
  if (state.mode !== 'playing') return; // a wipeout may have triggered mid-update

  // held box bob
  if (world.boxTaken && world.boxMesh.parent === camera) {
    world.boxMesh.position.y = -0.30 + Math.sin(player.walkPhase * 0.5) * 0.012;
  }

  // ---- pickup interaction
  if (state.phase === 'approach' && !world.boxTaken) {
    world.boxWorldPos(boxPos);
    toBox.copy(boxPos).sub(camera.position);
    const dist = toBox.length();
    const horiz = Math.hypot(toBox.x, toBox.z);
    player.getForward(fwd);
    const dot = horiz > 0.001 ? (toBox.x * fwd.x + toBox.z * fwd.z) / horiz : 1;
    if (dist < 2.2 && (dot > 0.1 || dist < 1.2)) {
      showPrompt('E — Take the music box');
      if (input.interact) doPickup();
    } else {
      showPrompt(null);
    }
  } else {
    showPrompt(null);
  }
  input.interact = false;

  // ---- exit trigger
  const t = world.exitTrigger;
  const px = player.pos.x, py = player.pos.y, pz = player.pos.z;
  const inExit = px > t.minX && px < t.maxX && pz > t.minZ && pz < t.maxZ && py > t.minY && py < t.maxY;
  if (inExit) {
    if (state.phase === 'escape') winGame();
    else if (state.exitMsgCooldown <= 0) {
      state.exitMsgCooldown = 4;
      showMessage('NOT WITHOUT THE BOX.', 'The top gondola. Up the stairs.', 2000);
    }
  }
  if (state.mode !== 'playing') return; // winGame may have just ended the run

  // ---- ding cue when the ridden gondola nears the catwalk pass
  if (state.phase === 'escape') {
    let g = null;
    if (player.groundRef && player.groundRef.gondola !== undefined) g = world.gondolas[player.groundRef.gondola];
    if (g) {
      const a = g.baseAngle + world.phi;
      const raw = Math.atan2(Math.sin(a - LAYOUT.PASS_ANGLE), Math.cos(a - LAYOUT.PASS_ANGLE));
      const dist = Math.abs(raw);
      if (dist < 0.5 && state.dingArmed) { state.dingArmed = false; audio.ding(); }
      if (dist > 0.9) state.dingArmed = true;
    }
  }

  // ---- objective marker + text
  if (state.phase === 'approach') {
    if (player.pos.y < 12.5) {
      world.setMarker(-5.5, 1.7, 4.6, true);
    } else {
      world.boxWorldPos(boxPos);
      world.setMarker(boxPos.x, boxPos.y + 0.8, boxPos.z, true);
    }
  } else {
    const onCatwalk = player.pos.y > 6.4 && player.pos.y < 7.8 && player.pos.x > 10.2;
    if (onCatwalk) {
      world.setMarker(LAYOUT.EXIT_GATE.x, 3.4, LAYOUT.EXIT_GATE.z, true);
      setObjective('Down the ladder — run through the EXIT gate!');
    } else {
      world.setMarker(11.9, 8.7, 0, true);
      setObjective('Ride the wheel. Jump to the MAINTENANCE catwalk on the right, then reach the EXIT.');
    }
  }

  // ---- HUD
  hud.timer.textContent = fmtTime(state.timer + state.penalty);
  hud.falls.textContent = state.falls ? `falls: ${state.falls}` : '';
  hud.lockhint.style.opacity = (!pointerLocked && !NO_LOCK) ? '1' : '0';
}

// ---------------------------------------------------------------- menu camera
let menuAngle = 0;
function updateMenuCamera(dt) {
  menuAngle += dt * 0.05;
  const r = 30;
  camera.position.set(Math.sin(menuAngle) * r, 7.5, Math.cos(menuAngle) * r + 4);
  camera.lookAt(0, 12.5, 0);
}

// ---------------------------------------------------------------- main loop
let lastTime = performance.now();
let fpsFrames = 0, fpsTime = 0, fpsValue = 0;
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 1) { fpsValue = fpsFrames / fpsTime; fpsFrames = 0; fpsTime = 0; }
  if (state.mode === 'menu') {
    world.update(dt, { phase: 'approach', sincePickup: 0 });
    updateMenuCamera(dt);
  } else if (state.mode === 'paused') {
    // frozen; still render
  } else if (state.mode === 'won') {
    world.update(dt, { phase: state.phase, sincePickup: state.sincePickup });
    audio.setWheelSpeed(world.wheelSpeed);
  } else {
    updateGame(dt);
  }
  renderer.render(scene, camera);
}
frame();

// ---------------------------------------------------------------- debug / test API
window.__LR = {
  getState() {
    return {
      mode: state.mode, phase: state.phase,
      timer: state.timer, penalty: state.penalty, falls: state.falls,
      pos: { x: player.pos.x, y: player.pos.y, z: player.pos.z },
      vel: { x: player.vel.x, y: player.vel.y, z: player.vel.z },
      yaw: player.yaw, pitch: player.pitch,
      onGround: player.onGround, climbing: !!player.climbing,
      groundGondola: player.groundRef && player.groundRef.gondola !== undefined ? player.groundRef.gondola : null,
      wheelPhi: world.phi, wheelSpeed: world.wheelSpeed,
      boxTaken: world.boxTaken, lightsOn: world.lightsOn,
      gondolas: world.gondolas.map(g => ({ i: g.index, cx: +g.cx.toFixed(3), floorY: +g.floorY.toFixed(3) })),
      marker: { x: world.marker.position.x, y: world.marker.position.y, z: world.marker.position.z, visible: world.marker.visible },
      boxPos: world.boxTaken ? null : world.boxWorldPos(new THREE.Vector3()).toArray().map(v => +v.toFixed(3)),
      passAngle: LAYOUT.PASS_ANGLE,
      ladders: world.ladders.map(l => ({ minX: l.minX, maxX: l.maxX, minZ: l.minZ, maxZ: l.maxZ, bottom: l.bottom, top: l.top })),
      staticsCount: world.statics.length,
      pointerLocked,
      fps: +fpsValue.toFixed(1),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    };
  },
  teleport(x, y, z, yaw) {
    player.respawn(x, y, z, yaw === undefined ? player.yaw : yaw);
  },
  setYaw(y) { player.yaw = y; },
  look(dx, dy) { player.look(dx, dy); },
  audio, flashlight,
  world, player, state, LAYOUT,
};
