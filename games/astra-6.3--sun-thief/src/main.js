import * as T from 'three'
import { world } from './world.js'
import { fox } from './fox.js'
import { route, seals, gates, needed, glideY } from './course.js'
import {
  Art,
  shadow,
  uni,
  smooth,
  clamp,
  mix,
  PI,
  TAU,
  sin,
  cos,
  abs,
  min,
  max,
  rand,
  atan2,
} from './art.js'
import { unlock, muted, mute, suspend, music, fx } from './audio.js'
const $ = (id) => document.getElementById(id),
  show = (id, yes = true) => ($(id).hidden = !yes)
$('view').addEventListener('webglcontextcreationerror', () => {
  $('loading').textContent = 'Sun Thief needs WebGL 2. Enable graphics acceleration and reload.'
})
const renderer = new T.WebGLRenderer({
  canvas: $('view'),
  antialias: true,
  alpha: false,
  powerPreference: 'high-performance',
})
const scene = new T.Scene(),
  cam = new T.PerspectiveCamera(58, 1, 0.085, 510)
let low = false,
  slowFrames = 0
function resize() {
  cam.aspect = innerWidth / innerHeight
  cam.updateProjectionMatrix()
  renderer.setPixelRatio(
    min(devicePixelRatio, 1.65, Math.sqrt((low ? 265000 : 2400000) / innerWidth / innerHeight)),
  )
  renderer.setSize(innerWidth, innerHeight, false)
}
resize()
window.addEventListener('resize', resize)
const { sun, exit, cheap, full } = world(scene),
  hero = fox(scene),
  blob = shadow(scene, 0, 0, 0, 2, 1.1)
const marker = new Art().ring(0xfff883, 0, 0, 0, 0.6, 0.053, 24, PI / 2).mesh(scene, 'BRIGHT')
const inputs = new Set(),
  dt = 1 / 120,
  rad = 0.31
let mode = 'intro',
  paused = false,
  t = 0,
  elapsed = 0,
  clock = 0,
  fall = 0,
  save = 0,
  top = 0,
  count = 0,
  won = 0,
  attempts = 0,
  falls = 0,
  phase = 0,
  popTime = 0,
  split = 0,
  rush = false
let x,
  y,
  s,
  vx,
  vy,
  vs,
  yaw,
  ground,
  jumps,
  coyote,
  buffer,
  spring,
  camY,
  camX,
  baseY,
  camS,
  spinX,
  spinS,
  spinY,
  spinYaw,
  prevFlap
const down = (c, k) => inputs.has(c) || inputs.has(k),
  axisX = () => +down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft'),
  axisY = () => +down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown')
const approach = (a, b, k) => mix(a, b, 1 - Math.exp(-k * dt))
const angle = (a, b, k) => a + atan2(sin(b - a), cos(b - a)) * (1 - Math.exp(-k * dt))
function timeText(sec) {
  const tenth = Math.floor(sec * 10)
  return Math.floor(tenth / 600) + ':' + ((tenth % 600) / 10).toFixed(1).padStart(4, '0')
}
const signedSealHeight = (d) => (d < 0 ? d : Math.max(0, d - 2.6) * 0.5)
let lastHint
function hint(html) {
  if (lastHint === html) return
  lastHint = html
  show('hint', !!html)
  $('hint').innerHTML = html
}
function pop(txt, dur = 1.16) {
  popTime = dur
  $('pop').innerText = txt
  show('pop', dur > 0)
}
function toggleMode(m) {
  mode = m
  elapsed = 0
  inputs.clear()
  hint('')
  pop('', 0)
  document.body.classList.toggle('intro', m === 'intro')
  show('home', m === 'intro')
  show('hud', m !== 'intro')
  show('pauseButton', m !== 'intro')
  show('overlay', false)
  show('tools')
  $('objIcon').setAttribute('href', m === 'climb' ? '#sun' : '#ring')
  $('bar').innerHTML = ''
}
function score() {
  $('score').innerText = count + ' / ' + seals.length
}
function placePlayer(p) {
  x = p.x
  s = p.s
  y = p.y
  vx = vy = vs = yaw = 0
  ground = p
  jumps = 0
  coyote = 0.1
  buffer = 0
  fall = 0
  spring = false
  prevFlap = 0
  camX = x
  camY = baseY = y
  camS = s
}
function reset(intro = false) {
  placePlayer(route[0])
  save = top = clock = attempts = falls = count = won = 0
  phase = 0
  toggleMode(intro ? 'intro' : 'climb')
  if (intro) yaw = PI - 0.45
  for (let p of seals) p.taken = false
  for (let p of gates) p.result = 0
  score()
  $('goal').innerText = 'Steal the sun'
  uni.flare.value = uni.night.value = 0
  flush()
}
function escape() {
  toggleMode('turn')
  spinX = x
  spinS = s
  spinY = y
  spinYaw = yaw
  split = clock
  fx('take')
  burst(0, 31, -190, 46, 1)
  uni.flare.value = 1
  $('goal').innerText = 'Sun stolen'
}
function ready() {
  toggleMode('ready')
  clock = split
  x = 0
  s = 190
  y = glideY(s)
  vx = vy = 0
  vs = 0
  yaw = PI
  rush = false
  camX = x
  camY = y
  camS = s
  won = 0
  attempts++
  for (let p of gates) p.result = 0
  updateGates()
  hint(
    '<span><kbd>W S</kbd> Rise / Dive</span> <span><kbd>A D</kbd> Steer</span> <span><kbd>Enter</kbd> <b>Launch</b></span>',
  )
}
function updateGates() {
  $('bar').innerHTML = gates
    .map((g) => '<i class="' + (g.result > 0 ? 'got' : g.result < 0 ? 'lost' : '') + '"></i>')
    .join('')
  $('goal').innerText =
    won >= needed ? 'Gate open · ' + won + ' / 9' : 'Light ' + needed + ' rings · ' + won + ' / ' + needed
}
function launch() {
  toggleMode('flight')
  updateGates()
  fx('go')
}
function overlay(title, line, desc, action, stats = '') {
  show('overlay')
  show('tools', false)
  show('hud', false)
  show('hint', false)
  show('pop', false)
  $('heading').innerText = title
  $('overline').innerText = line
  $('description').innerHTML = desc
  $('again').innerHTML = action + ' <kbd>Enter ↵</kbd>'
  $('results').innerHTML = stats
  show('restart', paused || mode === 'lost')
}
const stat = (name, val) => '<div><small>' + name + '</small>' + val + '</div>'
function finish(win) {
  toggleMode(win ? 'won' : 'lost')
  if (!win) {
    fx('lose')
    overlay(
      'Gate sealed',
      'Flight failed',
      'You lit ' +
        won +
        ' of ' +
        gates.length +
        ' rings. Fly through ' +
        needed +
        ' to open the gate.<br>Use W to climb and S to dive.',
      'Retry flight',
    )
    return
  }
  fx('win')
  let flawless = falls === 0 && attempts === 1,
    perfect = flawless && count === seals.length && won === 9
  let best, newBest
  try {
    const prev = +localStorage.getItem('sunThiefBest')
    newBest = !prev || clock < prev
    best = newBest ? clock : prev
    localStorage.setItem('sunThiefBest', best)
  } catch {}
  overlay(
    'Escaped!',
    perfect ? 'Perfect heist' : flawless ? 'Clean getaway' : 'Sun recovered',
    (perfect
      ? 'Every seal. Every ring. One clean run.'
      : 'For a perfect heist, collect every seal and ring in one clean run.') +
      (best ? '<br>' + (newBest ? 'New best time!' : 'Best &nbsp;' + timeText(best)) : ''),
    'Play again',
    stat('Time', timeText(clock)) +
      stat('Seals', count + ' / ' + seals.length) +
      stat('Rings', won + ' / 9'),
  )
}
function pause() {
  if (['won', 'lost', 'intro'].includes(mode) || paused) return
  inputs.clear()
  paused = true
  buffer = 0
  suspend()
  overlay(
    'Paused',
    'Sun Thief',
    mode === 'climb'
      ? 'WASD or arrows to move &nbsp;·&nbsp; Hold Space to double jump<br>Reach the sun at the highest shrine.'
      : 'Fly through five rings to unlock the gate.<br>W / S rise and dive &nbsp;·&nbsp; A / D steer &nbsp;·&nbsp; Space to rush',
    'Resume',
  )
}
function act() {
  unlock()
  if (paused) {
    paused = false
    show('overlay', false)
    show('tools')
    show('hud')
    show('hint', !!lastHint)
    show('pop', popTime > 0)
    return
  }
  if (mode === 'intro' || mode === 'won') {
    reset()
    fx('save')
  } else if (mode === 'lost') {
    ready()
  } else if (mode === 'ready') launch()
}
function soundToggle() {
  mute()
  $('audioIcon').setAttribute('href', muted ? '#mute' : '#audio')
  $('audioButton').setAttribute('aria-label', (muted ? 'Unmute' : 'Mute') + ' (M)')
  if (paused) suspend()
}
$('audioButton').onclick = soundToggle
$('pauseButton').onclick = pause
$('start').onclick = $('again').onclick = act
$('restart').onclick = () => {
  paused = false
  unlock()
  reset()
}
document.addEventListener('click', (e) => e.target.closest('button')?.blur())
const playKeys = [
  'KeyW',
  'ArrowUp',
  'KeyS',
  'ArrowDown',
  'KeyA',
  'ArrowLeft',
  'KeyD',
  'ArrowRight',
  'Space',
]
window.addEventListener('keydown', (e) => {
  let c = e.code,
    play = playKeys.includes(c)
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (document.activeElement.tagName === 'BUTTON' && (c === 'Enter' || c === 'Space')) return
  if (play || c === 'Enter' || c === 'Escape') e.preventDefault()
  if (e.repeat) return
  if (c === 'KeyM') {
    soundToggle()
    return
  }
  if (c === 'Escape' || c === 'KeyP') {
    paused ? act() : pause()
    return
  }
  if (paused || mode === 'lost' || mode === 'won') {
    if (c === 'Enter') act()
    return
  }
  if (mode === 'turn' || mode === 'return') return
  if ((mode === 'intro' || mode === 'ready') && (play || c === 'Enter')) act()
  if (play) {
    inputs.add(c)
    if (c === 'Space' && mode === 'climb' && !fall) buffer = 0.135
  }
})
window.addEventListener('keyup', (e) => {
  inputs.delete(e.code)
  if (e.code === 'Space') spring = false
})
window.addEventListener('blur', pause)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
})
function contact(p, X, S, r = rad) {
  return abs(p.x - X) <= p.w / 2 + r && abs(p.s - S) <= p.d / 2 + r
}
function climb() {
  if (fall > 0) {
    y += vy * dt
    vy -= 21 * dt
    fall -= dt
    if (fall <= 0) {
      inputs.clear()
      placePlayer(route[save])
      pop(save ? 'Back at the shrine' : 'Try again', 0.86)
    }
    return
  }
  clock += dt
  let dx = axisX(),
    ds = axisY(),
    l = max(1, Math.hypot(dx, ds))
  vx = approach(vx, (dx * 9.8) / l, ground ? 23 : 14)
  vs = approach(vs, (ds * 9.8) / l, ground ? 23 : 14)
  if (dx || ds) yaw = angle(yaw, atan2(-dx, ds), 17)
  phase += dt * Math.hypot(vx, vs) * 1.52
  if (ground && Math.floor(phase / PI) !== prevFlap) {
    prevFlap = Math.floor(phase / PI)
    fx('step')
  }
  if (spring && inputs.has('Space') && vy < 1.08 && jumps === 1) buffer = 0.07
  if (buffer > 0 && (coyote > 0 || jumps < 2)) {
    if (!ground && coyote <= 0) jumps = max(1, jumps)
    fx('jump', jumps)
    burst(x, y + 0.15, -s, jumps ? 17 : 7, jumps ? 1 : 0)
    vy = 10.95
    ground = null
    coyote = 0
    jumps++
    buffer = 0
    spring = jumps === 1 && inputs.has('Space')
  }
  buffer -= dt
  coyote -= dt
  x += vx * dt
  s = max(-6.7, s + vs * dt)
  const lastY = y
  vy -= 27 * dt
  y += vy * dt
  let on = ground
  ground = null
  if (vy <= 0) {
    for (let p of route)
      if (lastY >= p.y - 0.001 && y <= p.y && contact(p, x, s)) {
        if (!on) {
          fx('land')
          burst(x, p.y + 0.108, -s, 7, 0)
        }
        ground = p
        vy = 0
        y = p.y
        coyote = 0.105
        jumps = 0
        top = max(top, p.i)
        if (p.save && save < p.i) {
          save = p.i
          fx('save')
          pop('Checkpoint')
          burst(x, y + 1, -s, 23, 1)
        }
        break
      }
  }
  if (!ground && coyote <= 0 && jumps === 0) jumps = 1
  for (let p of seals)
    if (!p.taken && Math.hypot(x - p.x - p.coin, signedSealHeight(y - p.y), s - p.s) < 1.45) {
      p.taken = true
      count++
      score()
      fx('coin')
      burst(p.x + p.coin, p.y + 1.2, -p.s, 15, 1)
    }
  if (y < max(-4, baseY - 5.1)) {
    fall = 0.47
    falls++
    fx('fall')
    buffer = 0
  }
  if (Math.hypot(x, s - 190) < 2.77 && y >= 27.96) {
    escape()
    return
  }
  if (ground) baseY = ground.y
  camY = approach(camY, baseY + 0.73 * max(-1.4, y - baseY), ground ? 10 : 6.6)
  camX = approach(camX, x * 0.91, 9)
  camS = approach(camS, s, 16)
  hint(
    top < 2
      ? '<span><kbd>W A S D</kbd> Move</span><span><kbd>Space</kbd> Jump</span><span>Hold for <b>double jump</b></span>'
      : top <= 3 && s < 35
        ? '<b>Wide gap</b> &nbsp; Hold Space or jump again in midair'
        : s > 178
          ? 'Touch the sun'
          : '',
  )
}
function flight() {
  clock += dt
  let dx = axisX(),
    dy = axisY()
  rush = inputs.has('Space')
  vx = approach(vx, dx * 10.5, 10.7)
  vy = approach(vy, dy * 9.8, 10.7)
  vs = approach(vs, rush ? 18 : 10.4, 4.7)
  x = clamp(x - vx * dt, -13, 13)
  s -= vs * dt
  y = glideY(s) + clamp(y - glideY(s + vs * dt) + vy * dt, -7, 8)
  camX = approach(camX, x, 8)
  camY = approach(camY, y, 9)
  camS = s
  for (let g of gates) {
    if (!g.result && s <= g.s) {
      if (Math.hypot(x + g.x, y - glideY(g.s) - g.h) < 3.22) {
        g.result = 1
        won++
        fx('ring', won)
        burst(x, y, -s, 25, 1)
        uni.flare.value = 0.128
        if (won === needed) pop('Gate open!')
        if (won === 9) pop('Perfect flight!')
      } else {
        g.result = -1
        fx('miss')
      }
      updateGates()
    }
  }
  hint(
    s > 148
      ? '<span><kbd>W</kbd> Rise &nbsp; <kbd>S</kbd> Dive</span><span><kbd>A D</kbd> Steer</span><span><kbd>Space</kbd> Rush</span>'
      : '',
  )
  if (s < 14) {
    if (won < needed) {
      finish(false)
      return
    }
    spinX = x
    spinY = y
    toggleMode('return')
    fx('go')
  }
}
function tick() {
  t += dt
  elapsed += dt
  uni.time.value = t
  if (popTime > 0) {
    popTime -= dt
    if (popTime <= 0) show('pop', false)
  }
  uni.flare.value = approach(uni.flare.value, 0, 3.4)
  if (mode === 'climb') climb()
  else if (mode === 'turn') {
    let f = smooth(elapsed / 1.97)
    uni.night.value = smooth(elapsed / 1.23)
    x = mix(spinX, 0, f)
    s = mix(spinS, 190, f)
    y = mix(spinY, glideY(190), f) + sin(PI * f) * 3
    yaw = spinYaw + atan2(sin(PI - spinYaw), cos(PI - spinYaw)) * f
    if (elapsed > 2.12) ready()
  } else if (mode === 'flight') flight()
  else if (mode === 'return') {
    let f = smooth(elapsed / 1.25)
    x = mix(spinX, 0, f)
    y = mix(spinY, 3.46, f)
    s = 14 - 14 * elapsed
    camX = approach(camX, x, 6)
    camY = approach(camY, y, 6)
    camS = max(s, 6)
    if (elapsed > 1.4) finish(true)
  }
}
const sparks = [],
  leaves = []
const flake = new Art().ball(0xffd65a, 0, 0, 0, 0.71, 1, 0.5).mesh(null, 'BRIGHT'),
  mist = new Art().ball(0xfff4ce, 0, 0, 0, 1, 0.78, 1).mesh(null, 'BRIGHT')
const speck = new Art()
  .quad(0xffe989, [0, 1, 0], [0.53, 0, 0], [0, -1, 0], [-0.53, 0, 0])
  .mesh(null, 'BRIGHT')
const leaf = new Art().quad(0xe3491b, [0, 1, 0], [0.65, 0, 0], [0, -1, 0], [-0.65, 0, 0]).mesh(null)
const flecks = [speck, leaf].map((shape) => {
  const batch = new T.InstancedMesh(shape.geometry, shape.material, 155)
  batch.frustumCulled = false
  scene.add(batch)
  return batch
})
const particleDummy = new T.Object3D()
let sparkID = 0
function flush() {
  for (let k of sparks) k.o.visible = false
}
function burst(x, y, z, n, type) {
  for (let i = 0; i < n; i++) {
    let o = (type ? flake : mist).clone(),
      id = sparkID++ % 110
    if (sparks[id]) scene.remove(sparks[id].o)
    let speed = rand(1, 5),
      a = rand(0, TAU)
    scene.add(o)
    o.position.set(x, y, z)
    sparks[id] = {
      o,
      speed,
      dx: cos(a) * speed,
      dy: rand(0.4, type ? 5 : 1.6),
      dz: sin(a) * speed,
      start: t,
      duration: rand(0.28, type ? 0.83 : 0.43),
      x,
      y,
      z,
      type,
    }
  }
}
for (let i = 0; i < 150; i++) {
  leaves.push({
    size: rand(0.041, 0.139),
    x: rand(-21, 21),
    y: rand(0, 17),
    d: rand(0, 52),
    k: rand(0.5, 2),
    kind: i % 3 ? 1 : 0,
  })
}
function particles() {
  for (let k of sparks) {
    let age = t - k.start,
      f = age / k.duration,
      o = k.o
    if (!o.visible) continue
    o.visible = f < 1
    o.position.set(k.x + age * k.dx, k.y + k.dy * age - 3.6 * age * age, k.z + k.dz * age)
    o.rotation.set(age * 5, k.dx, age * 7)
    o.scale.setScalar(max(0.001, (k.type ? 0.14 : 0.22) * (1 - f)))
  }
  const night = uni.night.value > 0.5,
    o = particleDummy
  for (let batch of flecks) batch.count = 0
  for (let { x, y, d, k, size, kind } of leaves) {
    const batch = flecks[night ? 0 : kind]
    const depth = night ? -s - 7 + ((d + 7 + s) % 52) : -s + 7 - ((d + 7 - (s % 52) + 52) % 52)
    o.position.set(
      ((x + 22 + t * k * 1.32) % 43) - 21,
      ((y + 17 - ((t * k) % 17)) % 17) - 3 + s * 0.15,
      depth,
    )
    if (night && rush && mode === 'flight') {
      o.rotation.set(-1.42, 0, 0)
      o.scale.set(0.032, k * 0.54, 0.035)
    } else {
      o.rotation.set(t * k, cos(t * k) * PI, d + t * k)
      o.scale.setScalar(night ? size * 0.66 : size)
    }
    o.updateMatrix()
    batch.setMatrixAt(batch.count++, o.matrix)
  }
  for (let batch of flecks) batch.instanceMatrix.needsUpdate = true
}
// A pair of tapered ribbons sample the actual moving wing tips in world space.
const trails = hero.wings.map((wing, i) => {
  const geo = new T.BufferGeometry(),
    pos = new T.BufferAttribute(new Float32Array(14 * 6), 3)
  geo.setAttribute('position', pos)
  const idx = []
  for (let n = 0; n < 26; n += 2) idx.push(n, n + 1, n + 2, n + 2, n + 1, n + 3)
  geo.setIndex(idx)
  const strip = new T.Mesh(
    geo,
    new T.MeshBasicMaterial({
      color: 0xffed76,
      side: T.DoubleSide,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  strip.frustumCulled = false
  scene.add(strip)
  return { wing, strip, pos, path: [], sign: i * 2 - 1 }
})
function contrails() {
  for (const { wing, strip, pos, path, sign } of trails) {
    if (mode !== 'flight' && mode !== 'return') {
      strip.visible = false
      path.length = 0
      continue
    }
    const p = wing.localToWorld(new T.Vector3(sign * 3.18, 0.368, -0.165))
    path.unshift({ p, t })
    while (path.length > 14 || t - path.at(-1).t > 0.34) path.pop()
    strip.visible = path.length > 1
    for (let i = 0; i < path.length; i++) {
      const { x, y, z } = path[i].p
      const h = (rush ? 0.104 : 0.056) * (1 - i / path.length)
      pos.setXYZ(2 * i, x - h, y, z)
      pos.setXYZ(2 * i + 1, x + h, y, z)
    }
    strip.geometry.setDrawRange(0, (path.length - 1) * 6)
    pos.needsUpdate = true
  }
}
function draw() {
  let intro = mode === 'intro',
    walk = mode === 'climb',
    turn = mode === 'turn',
    night = uni.night.value
  let f = turn ? smooth(elapsed / 1.97) : night
  let fly = turn ? smooth((elapsed - 0.61) / 0.94) : night
  hero.root.position.set(x, y + (mode === 'ready' ? 0.15 * sin(t * 3) : 0), -s)
  hero.root.rotation.y = yaw
  let run = walk && ground ? clamp(Math.hypot(vx, vs) / 9.8) : 0
  hero.pose(
    t,
    phase,
    run,
    walk && !ground ? 1 : fly,
    fly,
    mode === 'flight' ? vx / 10.5 : 0,
    mode === 'flight' ? vy / 10 : 0,
    night > 0.16,
    intro,
  )
  hero.root.visible = mode !== 'won'
  const p = route.find((p) => contact(p, x, s, 0) && y >= p.y - 0.1)
  blob.visible = !!p && night < 0.47
  marker.visible = blob.visible && !ground && y > p.y + 0.25
  if (marker.visible) marker.position.set(x, p.y + 0.114, -s)
  if (blob.visible) {
    blob.position.set(x, p.y + 0.093, -s)
    blob.scale.set(1.94 + 0.16 * (y - p.y), 1.19 + 0.08 * (y - p.y), 1)
  }
  sun.visible = night < 0.9
  sun.scale.setScalar(1 - smooth(night * 1.3))
  sun.rotation.z = t * 0.36
  sun.position.y = 31 + 0.24 * sin(t * 2)
  exit.visible = won >= needed
  full.visible = !low
  cheap.visible = low
  for (let p of route) {
    const distant = low && p.s - s > 27
    p.near.visible = !distant
    p.far.visible = distant
    let k = p.i === 0 ? 0 : smooth(night * 1.2)
    p.g.position.y = p.y - k * (28 + cos(p.i) * 5)
    p.g.rotation.z = k * sin(p.i) * 1.26
    p.g.visible = k < 1
    if (p.arch) p.arch.visible = (p.i === 0 && night > 0.4) || s < p.s + (p.i === 0 ? 6.7 : 2.4)
    if (p.seal) {
      p.coinShadow.visible = p.seal.visible = !p.taken && (!low || p.s - s < 50)
      p.seal.rotation.y = sin(t * 2.28 + p.i) * 1.29
      p.seal.position.y = 1.21 + 0.16 * sin(t * 3.37 + p.i)
    }
  }
  const target = gates.find((g) => !g.result)
  for (let g of gates) {
    g.lock.visible = g === target && Math.hypot(x + g.x, y - glideY(s) - g.h) < 3.22
    g.g.visible = night > 0.5 && s - g.s > -2 && s - g.s < 113
    if (g.g.visible) {
      g.g.rotation.z = t * 0.31
      g.g.scale.setScalar(
        smooth((night - 0.5) * 2) * smooth((113 - s + g.s) / 16) * (g.result ? 1 + (g.s - s) * 0.93 : 1),
      )
    }
  }
  let vfov = 58
  if (intro) {
    cam.position.set(-0.24 + sin(t * 0.32) * 0.24, 2.26 + 0.052 * sin(t * 0.74), 5.04)
    cam.rotation.set(-0.122, 0.152, 0, 'YXZ')
    vfov = 47
  } else if (walk) {
    cam.position.set(camX, camY + 4.51, -camS + 7.85)
    cam.rotation.set(-0.261, 0, 0, 'YXZ')
  } else if (turn) {
    cam.position.set(x + sin(f * PI) * 8.65, y + mix(4.51, 5.74, f), -s + cos(f * PI) * mix(7.85, 10.66, f))
    cam.lookAt(x, y + mix(2.41, 2.71, f), -s)
  } else {
    cam.position.set(camX, camY + 5.74, -camS - 10.66)
    cam.rotation.set(-0.276, PI, mode === 'flight' ? (-0.03 * vx) / 10.5 : 0, 'YXZ')
    vfov += clamp((vs - 10) / 8) * 8
  }
  cam.fov = vfov + clamp(1.27 - cam.aspect, 0, 0.7) * 23
  cam.updateProjectionMatrix()
  particles()
  contrails()
  $('timer').textContent = timeText(clock)
  renderer.render(scene, cam)
}
let last = 0,
  delta = 0
function frame(ms) {
  let d = clamp((ms - last) / 1000, 0, 0.1)
  last = ms
  if (!paused) {
    if (!low && d > 0.068) slowFrames++
    else if (d < 0.04) slowFrames = max(0, slowFrames - 1)
    if (!low && slowFrames >= 6 && mode !== 'intro') {
      low = true
      resize()
    }
    delta += d
    while (delta >= dt) {
      tick()
      delta -= dt
    }
    music(mode === 'flight', rush)
    draw()
  }
  requestAnimationFrame(frame)
}
reset(true)
draw()
show('loading', false)
requestAnimationFrame(frame)
