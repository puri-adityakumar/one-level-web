// Two layers of plucked strings, tuned bells, breath and a pulse for the flight.
let ctx,
  master,
  noise,
  wind,
  beat = 0,
  next = 0
export let muted = false
export function unlock() {
  if (!window.AudioContext) return
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 0.33
    master.connect(ctx.destination)
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    let wave = noise.getChannelData(0)
    for (let i = 0; i < wave.length; i++) wave[i] = Math.random() * 2 - 1
    let src = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter()
    wind = ctx.createGain()
    wind.gain.value = 0.06
    filter.frequency.value = 480
    src.buffer = noise
    src.loop = true
    src.connect(filter).connect(wind).connect(master)
    src.start()
  }
  ctx.resume().catch(() => {})
}
export function mute() {
  muted = !muted
  unlock()
  master?.gain.setTargetAtTime(muted ? 0 : 0.33, ctx.currentTime, 0.025)
}
export function suspend() {
  ctx?.suspend()
}
function tone(f, t, len, vol, w = 'sine', to = f) {
  let o = ctx.createOscillator(),
    g = ctx.createGain()
  o.type = w
  o.frequency.setValueAtTime(f, t)
  o.frequency.exponentialRampToValueAtTime(to, t + len * 0.74)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(vol, t + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  o.connect(g).connect(master)
  o.start(t)
  o.stop(t + len + 0.05)
}
function whoosh(t, len, loud, f) {
  let o = ctx.createBufferSource(),
    g = ctx.createGain(),
    bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.setValueAtTime(f, t)
  bp.frequency.exponentialRampToValueAtTime(f * 0.22, t + len)
  o.buffer = noise
  g.gain.setValueAtTime(0.001, t)
  g.gain.linearRampToValueAtTime(loud, t + len * 0.14)
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  o.connect(bp).connect(g).connect(master)
  o.start(t)
  o.stop(t + len + 0.02)
}
function bell(f, t, g) {
  tone(f, t, 1.42, g)
  tone(f * 2, t, 0.53, g * 0.38)
  tone(f * 3.012, t, 0.28, g * 0.18)
}
export function fx(name, i = 0) {
  if (!ctx) return
  let t = ctx.currentTime
  const chord = (a, k = 0.084) => a.forEach((n, j) => bell(n, t + j * k, 0.28))
  switch (name) {
    case 'jump':
      whoosh(t, 0.32, 0.43, 2350)
      tone(i ? 430 : 240, t, 0.24, 0.11, 'sine', i ? 970 : 481)
      break
    case 'land':
      whoosh(t, 0.19, 0.51, 830)
      tone(127, t, 0.15, 0.22, 'sine', 53)
      break
    case 'step':
      whoosh(t, 0.104, 0.27, 1310)
      break
    case 'coin':
      chord([988, 1480])
      break
    case 'save':
      chord([587, 740, 880, 1175])
      break
    case 'fall':
      tone(387, t, 0.63, 0.18, 'triangle', 69)
      whoosh(t, 0.9, 0.37, 2100)
      break
    case 'take':
      whoosh(t, 1.96, 1.3, 3600)
      tone(59, t, 2.5, 0.57, 'sine', 32)
      chord([587, 880, 1175, 1480, 1760, 2349])
      break
    case 'go':
      whoosh(t, 1.1, 0.94, 3100)
      chord([440, 660, 880])
      break
    case 'ring': {
      let f = [440, 494, 587, 660, 740, 880, 988, 1175, 1320][i - 1]
      chord([f, f * 1.5])
      whoosh(t, 0.42, 0.56, 2900)
      break
    }
    case 'miss':
      tone(185, t, 0.33, 0.17, 'triangle', 131)
      break
    case 'lose':
      chord([440, 370, 330, 247], 0.22)
      break
    case 'win':
      chord([440, 587, 740, 880, 1175, 1480, 1760], 0.133)
      break
  }
}
const notes = [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.26, 739.99, 880]
const song = [
  5, -1, 4, 3, -1, 1, -1, -1, 0, 1, 3, -1, 4, -1, -1, -1, 5, -1, 6, 7, -1, 6, 3, -1, 4, 3, 1, -1, 0, -1, -1,
  -1,
]
export function music(flying, rush) {
  if (!ctx || ctx.state !== 'running') return
  wind.gain.setTargetAtTime(flying ? (rush ? 0.51 : 0.24) : 0.077, ctx.currentTime, 0.38)
  if (next < ctx.currentTime) next = ctx.currentTime + 0.018
  while (next < ctx.currentTime + 0.16) {
    let n = song[beat % 32],
      b = [0, 3, 4, 1][Math.floor(beat / 8) % 4],
      root = notes[b]
    if (beat % 4 === 0) tone(root / 4, next, 1.45, 0.18, 'triangle')
    if (beat % 2 === 0) tone((root / 2) * (beat % 4 ? 1.5 : 1), next, 1, 0.075)
    if (n !== -1) {
      tone(notes[n], next, 0.91, 0.09, 'triangle')
      tone(notes[n] * 2, next + 0.018, 0.32, 0.037)
    }
    if (flying) {
      if (beat % 2 === 0) tone(122, next, 0.26, 0.29, 'sine', 42)
      else whoosh(next, 0.12, 0.14, 6500)
      if (beat % 4 === 2) whoosh(next, 0.18, 0.24, 2200)
    }
    beat++
    next += flying ? 0.163 : 0.234
  }
}
