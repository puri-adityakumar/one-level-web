import * as T from 'three';
import { makeSub, makeShrine } from './hero.js';
import { makeReef, makeForeground } from './reef.js';
import { makeCourse, ocean, halo } from './world.js';
import { Dive, LENGTH, MAX_CHARGE } from './dive.js';
import { Score } from './audio.js';
import { effects } from './effects.js';

const $ = (id) => document.getElementById(id),
  { sin, cos, PI } = Math;
const canvas = $('view'),
  renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
const scene = new T.Scene(),
  cam = new T.PerspectiveCamera(58, 1, 0.15, 135),
  score = new Score();
const sub = makeSub(),
  shrine = makeShrine(),
  fx = effects(scene);
scene.add(sub.root, shrine.root);
shrine.root.position.set(0, -2, -LENGTH);
const shine = halo(shrine.root, 11, 0xffaed1, 0.46);
const pearlLight = new T.PointLight(0xffc7d9, 17, 9);
shrine.root.add(pearlLight);
const dive = new Dive(onEvent);
const frameReef = makeForeground(scene),
  waters = ocean(scene),
  reef = makeReef(scene, LENGTH),
  course = makeCourse(scene, dive.gates, LENGTH);
const keys = new Set(),
  cameraTarget = new T.Vector3(),
  point = new T.Vector3();
let title = true,
  paused = false,
  muted = false,
  clock = 0,
  last = 0,
  popup = 0,
  hit = 0,
  flash = 0,
  started = false;
let best = 0,
  frameCost = 0,
  slow = false;
try {
  best = Number(localStorage.getItem('pearlrush-best')) || 0;
} catch {}
function resize() {
  cam.aspect = innerWidth / innerHeight;
  renderer.setPixelRatio(
    Math.min(
      devicePixelRatio,
      1.65,
      Math.sqrt((slow && !title ? 420000 : 2100000) / (innerWidth * innerHeight)),
    ),
  );
  renderer.setSize(innerWidth, innerHeight, false);
  cam.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
const icon = (id) => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
const button = (id, fn) =>
  $(id).addEventListener('click', () => {
    $(id).blur();
    score.unlock();
    fn();
  });
const playing = () => !title && dive.mode !== 'win' && dive.mode !== 'loss';
function updateUI() {
  const mode = title ? 'title' : dive.mode;
  document.body.dataset.mode = mode;
  $('menu').hidden = !title;
  $('hold').hidden = !playing() || paused;
  $('fullscreen').hidden = playing() && !paused;
  $('hud').hidden = !playing() || paused || mode === 'turn';
  $('overlay').hidden = !paused && mode !== 'win' && mode !== 'loss';
  $('record').textContent = best ? 'Best score  ' + best.toLocaleString() : '';
  if (title) return;
  const back = dive.back;
  $('hp').innerHTML = back
    ? [0, 1, 2]
        .map((i) => '<svg class="' + (i >= dive.hp ? 'spent' : '') + '"><use href="#heart"/></svg>')
        .join('')
    : '';
  $('count').textContent = dive.count;
  $('nodes').innerHTML = dive.gates
    .map(
      (g) =>
        '<b style="left:' +
        (back ? 1 + g.z / LENGTH : -g.z / LENGTH) * 100 +
        '%" class="' +
        (g.passed === null ? '' : g.passed ? 'got' : 'miss') +
        '"></b>',
    )
    .join('');
  $('throttle').innerHTML = '<kbd>Space</kbd> ' + (back ? 'Slow time' : 'Boost');
  document.querySelector('.meter').hidden = !back;
  $('hint').innerHTML = back ? 'Shells refill slow time' : '<kbd>WASD</kbd> Steer to collect shells';
  if ($('overlay').hidden) return;
  const win = mode === 'win',
    loss = mode === 'loss';
  $('overlay').querySelector('h2').textContent = paused
    ? 'Paused'
    : win
      ? 'Pearl secured!'
      : 'Hull breached!';
  $('primary').innerHTML = paused
    ? icon('play') + 'Resume'
    : icon('retry') + (loss ? 'Retry escape' : 'Dive again');
  $('again').hidden = win;
  if (paused) {
    $('recap').innerHTML =
      (back
        ? 'Steer through the rings. Hold <b>Space</b> to slow time.'
        : 'Steer with <b>WASD</b> or the <b>arrow keys</b>. Hold <b>Space</b> to boost.') +
      '<br>Each shell adds 125 points. Finish fast for a time bonus.';
  } else if (win) {
    const pts = dive.count * 125 + 250 * dive.hp + Math.max(0, Math.round((60 - dive.elapsed) * 50));
    const record = pts > best;
    best = Math.max(best, pts);
    try {
      localStorage.setItem('pearlrush-best', best);
    } catch {}
    $('recap').innerHTML =
      '<b>' +
      pts.toLocaleString() +
      ' points</b> &nbsp; · &nbsp; ' +
      (record ? 'New best!' : 'Best ' + best.toLocaleString()) +
      '<br>' +
      dive.count +
      '/16 shells &nbsp; · &nbsp; ' +
      dive.elapsed.toFixed(1) +
      's &nbsp; · &nbsp; ' +
      dive.hp +
      '/3 hull';
  } else
    $('recap').innerHTML =
      'Avoid the red tide. Hold <b>Space</b> to slow time.<br>Retry from the pearl with full hull.';
}
function reset(menu = false, retry = false) {
  title = menu;
  resize();
  paused = false;
  keys.clear();
  score.pause(false);
  dive.reset(retry);
  score.phase(menu ? 'title' : dive.mode);
  hit = flash = popup = 0;
  if (!menu) score.fx('start');
  fx.clear();
  updateUI();
}
function togglePause() {
  if (!playing()) return;
  paused = !paused;
  keys.clear();
  score.pause(paused);
  started = true;
  updateUI();
}
function toggleSound() {
  muted = !muted;
  score.mute(muted);
  $('mute').innerHTML = icon(muted ? 'off' : 'sound');
  $('mute').setAttribute('aria-label', muted ? 'Enable sound' : 'Mute sound');
  if (!muted) score.fx('click');
}
function full() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen().catch(() => {});
}
function enter() {
  if (title) reset();
  else if (paused) togglePause();
  else if (!playing()) reset(false, dive.mode === 'loss');
  else dive.collect();
}
button('start', enter);
button('hold', togglePause);
button('primary', enter);
button('again', () => reset());
button('home', () => reset(true));
button('mute', toggleSound);
button('fullscreen', full);
if (!document.fullscreenEnabled) $('fullscreen').style.display = 'none';
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.tagName === 'BUTTON' && ['Enter', 'Space'].includes(e.code)) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.code))
    e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  score.unlock();
  switch (e.code) {
    case 'KeyE':
      if (!paused && !title) dive.collect();
      break;
    case 'Enter':
      enter();
      break;
    case 'Space':
      if (title) enter();
      else if (!paused && playing() && dive.mode === 'dive') score.fx('boost');
      break;
    case 'Escape':
    case 'KeyP':
      togglePause();
      break;
    case 'KeyM':
      toggleSound();
      break;
    case 'KeyF':
      full();
      break;
    case 'KeyR':
      if (!title) reset();
      break;
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
function blur() {
  keys.clear();
  if (!paused && playing()) togglePause();
}
addEventListener('blur', blur);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) blur();
});
const pressed = (a, b) => Number(keys.has(a) || keys.has(b));
const message = (txt, color = '#ffea79') => {
  $('popup').textContent = txt;
  $('popup').style.color = color;
  popup = 0.78;
};
function onEvent(name) {
  if (name === 'coin') {
    score.fx(dive.combo > 1 ? 'perfect' : 'coin');
    fx.burst(sub.root.position, 0xffb712);
    message(dive.combo > 1 ? dive.combo + ' in a row!' : '+1 shell');
  }
  if (name === 'hit') {
    hit = 0.58;
    score.fx('hit');
    fx.burst(sub.root.position, 0xff413c);
    message('Hull hit!', '#ffa99d');
  }
  if (name === 'clear' && dive.back) score.fx('coin');
  if (['turn', 'escape', 'win', 'loss'].includes(name)) {
    score.phase(name);
    if (name !== 'escape') keys.clear();
    popup = 0;
    if (name === 'turn') {
      score.fx('pearl');
      flash = 0.72;
      fx.burst(shrine.root.position, 0xffa4de, 2.25);
    }
    if (name === 'escape') score.fx('warning');
    if (name === 'win') fx.burst(sub.root.position, 0xffda5a, 2.4);
  }
  updateUI();
}
function callout(title, caption) {
  $('callout').hidden = !title;
  if (title) {
    $('callout').firstElementChild.textContent = title;
    $('callout').lastElementChild.textContent = caption;
  }
}
function hud() {
  const { mode, x, y, z, back, shift, t, charge } = dive;
  const dist = back ? -z : LENGTH + z;
  const danger = hit > 0 ? hit / 0.58 : 0;
  $('impact').style.cssText =
    flash > 0
      ? 'opacity:' + flash + ';background:white'
      : 'opacity:' +
        (danger || (back ? shift * 0.65 : shift * 0.22)) +
        ';background:radial-gradient(ellipse at center,transparent 42%,' +
        (danger ? '#ff224ecd' : '#47fffed1') +
        ')';
  if (!playing() || paused) {
    callout();
    return;
  }
  if (mode === 'turn') {
    if (t > 0.6) callout('Riptide!', 'Stay inside the rings  •  Hold Space to slow time');
    else callout();
    return;
  }
  const atPearl = !back && dive.near;
  $('speed').hidden = $('hint').hidden = atPearl;
  if (atPearl) {
    const direction = [
      Math.abs(y + 2) > 1 ? (y > -2 ? 'down' : 'up') : '',
      Math.abs(x) > 1 ? (x > 0 ? 'left' : 'right') : '',
    ]
      .filter(Boolean)
      .join(' and ');
    callout(
      dive.aligned ? 'Moon Pearl' : 'Line up',
      dive.aligned ? 'Press E to take it' : 'Steer ' + direction + ' toward the pearl',
    );
  } else callout();
  $('destination').textContent =
    dive.near && !back
      ? 'At the shrine'
      : (back ? 'Escape' : 'Moon Pearl') + '  ·  ' + Math.ceil(dist) + ' m';
  $('progress').style.width = 100 * (back ? 1 + z / LENGTH : -z / (LENGTH - 6)) + '%';
  $('fill').style.width = (charge / MAX_CHARGE) * 100 + '%';
  $('popup').style.opacity = Math.min(1, popup * 5);
  $('popup').style.top = 19 + popup * 6 + '%';
  const target = dive.next();
  point.set(x, y, target?.z ?? -LENGTH).project(cam);
  $('aim').hidden = (!target && (back || dive.near)) || Math.abs(point.x) > 0.96 || Math.abs(point.y) > 0.93;
  $('aim').style.left = 50 + 50 * point.x + '%';
  $('aim').style.top = 50 - 50 * point.y + '%';
  const offset = target ? Math.hypot(target.x - x, target.y - y) : Infinity;
  $('aim').className = offset < 1.94 ? 'perfect' : offset < (target?.r || 0) - 0.48 ? 'lined' : '';
}
function render(dt) {
  const { mode, x, y, z, vx, vy, t, back, shift } = dive;
  const turn = mode === 'turn',
    out = back ? -1 : 1;
  const power = title ? 0.12 : turn ? 0.28 : back ? 1 - shift * 0.66 : dive.near ? 0.1 : 0.55 + shift * 0.45;
  const bob = sin(clock * 2) * 0.066;
  sub.root.scale.setScalar(1);
  if (title) {
    const aspect = cam.aspect;
    cam.fov = 49;
    cam.position.set(0, 1.12, 6.3);
    cameraTarget.set(0, 0.68, -12);
    sub.root.position.set(1.41 * Math.min(1.9, aspect), 1.02 + 0.12 * sin(clock * 1.67), 0.15);
    sub.root.scale.setScalar(Math.min(1.225, aspect * 0.74));
    sub.root.rotation.set(
      -0.12 + 0.042 * sin(clock * 1.8),
      2.18 + 0.087 * sin(clock * 0.64),
      0.21 + 0.07 * sin(clock * 1.37),
      'YXZ',
    );
  } else {
    const ease = turn ? T.MathUtils.smoothstep(t, 0.12, 2.14) : back ? 1 : 0;
    const angle = ease * PI,
      side = cos(angle),
      rise = sin(angle);
    const kick = hit * 0.44 * sin(clock * 69);
    const start = back ? 0 : 1 - T.MathUtils.smoothstep(t, 0, 0.95);
    const gap = 9.25 + start * 2.1 - rise * 3;
    cam.fov = 58 + (back ? 5 - shift * 9 : shift * 7) + rise * 5;
    cam.position.set(0.7 * x + gap * rise + kick, 0.68 * y + 3.29 + rise * 1.2 + kick, z + gap * side);
    cameraTarget.set(0.7 * x - 16 * rise, 0.68 * y - 0.95, z - 16 * side);
    sub.root.position.set(x, y + bob, z);
    sub.root.rotation.set(
      0.032 * vy + 0.03 * sin(clock * 2),
      angle - 0.036 * vx * out,
      -0.044 * vx * out + kick,
      'YXZ',
    );
  }
  if (!title) {
    const dock =
      (1 - T.MathUtils.smoothstep(z + LENGTH, 6, 25)) *
      (turn ? 1 - T.MathUtils.smoothstep(t, 0, 0.72) : back ? 0 : 1);
    if (dock) {
      cam.position.lerp(point.set(x * 0.5 - 6.1, 3.6 + y * 0.54, z + 6.7), dock);
      cameraTarget.lerp(point.set(x * 0.34, y * 0.24 - 1.12, z - 3.1), dock);
    }
  }
  cam.lookAt(cameraTarget);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  sub.update(clock, dt, power, back);
  const alarm = turn ? T.MathUtils.smoothstep(t, 0, 1) : back ? 1 : 0;
  waters(cam, clock, alarm);
  frameReef(title, clock, cam.aspect);
  reef(clock, z, back, dt, sub.root.position);
  course(clock, z, back, shift, title);
  shrine.root.visible = z < -220 && (!back || (turn && t < 1.24));
  if (shrine.root.visible) {
    shrine.update(clock, dt, back);
    shine.visible = pearlLight.visible = !back;
  }
  fx.render(dt, sub.root, cam, title, power, paused || !playing());
  hud();
  score.update(dt, power, back ? 1 - dive.hp / 4 : 0);
  renderer.render(scene, cam);
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(Math.max(0, (now - last) * 0.001), 0.1);
  last = now;
  if (paused && !started) return;
  started = false;
  if (!slow && !title && !paused && dive.t > 1.1) {
    frameCost = dt > 0.047 ? frameCost + 1 : Math.max(0, frameCost - 1);
    if (frameCost >= 10) {
      slow = true;
      resize();
    }
  }
  if (!paused) {
    clock += dt;
    hit = Math.max(0, hit - dt);
    flash = Math.max(0, flash - dt);
    popup = Math.max(0, popup - dt);
    if (playing()) {
      const input = {
        x: pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft'),
        y: pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown'),
        boost: keys.has('Space'),
      };
      let n = Math.max(1, Math.ceil(dt * 120));
      for (let j = 0; j < n; j++) dive.step(dt / n, input);
    }
  }
  render(dt);
}
addEventListener('resize', () => {
  started = true;
});
reset(true);
render(0);
$('loading').hidden = true;
document.querySelector('nav').hidden = false;
requestAnimationFrame(frame);
