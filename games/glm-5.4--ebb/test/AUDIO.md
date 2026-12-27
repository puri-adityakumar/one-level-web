# EBB audio engine — API and measured levels

`src/audio/audio.js` is one ES module with no imports and no audio files: every sound is
synthesised with the Web Audio API. `test/audio.test.cjs` renders it in headless Chromium with
`OfflineAudioContext(2, 48000·s, 48000)` and checks the result as data.

```
node test/audio.test.cjs                           # all 9 sections, about 3 min; exit code 0 = all pass
AUDIO_TEST_SECTIONS=2,7 node test/audio.test.cjs   # only sections 2 and 7
```

It needs Playwright with Chromium. esbuild is used when it is installed (after `npm install`);
without it the test wraps the module in a script itself, which is exact because the file has no
imports and one export. If the browser is closed during a run (for example by other heavy tests
sharing the machine), the test starts over with a fresh browser rather than reporting a result.

Status of the last full run: **102 / 102 checks pass.** The tables below are from that run
(seeded RNG, so they reproduce).

## API

```js
import { createAudio } from './audio/audio.js';
const audio = createAudio();                      // { context = null, rng = Math.random }
```

`context`: give an `AudioContext`/`OfflineAudioContext` to use it; otherwise one is created
inside `start()`. `rng` replaces `Math.random` everywhere (tests use it for reproducible renders).
Constructing never throws, even when `window.AudioContext` does not exist.

| Member | Behaviour |
|---|---|
| `audio.ctx` | The context, or `null` until `start()` creates/receives one. |
| `audio.ready` | `true` once the graph is built. Stays `false` if Web Audio is unavailable. |
| `async audio.start()` | Call from a user gesture. Creates the context, builds the graph, resumes it. Idempotent, never throws, and resolves within about 1.6 s even if the browser keeps the context suspended. |
| `audio.pause()` / `audio.resume()` | Pause ramps the master to 0 over 0.1 s and suspends the context; `resume()` restarts it and ramps back over 0.2 s (returns a promise). Safe to call repeatedly. Events are dropped while paused. |
| `audio.setMaster(v)` | 0..1, 50 ms ramp. |
| `audio.setMuted(bool)` | 30 ms ramp. |
| `audio.setBus(name, v)` | `'sfx'`, `'ambience'` or `'music'`, 0..1, 50 ms ramp. A bus at 0 is silent including its reverb. |
| `audio.setListener(pos, forward, up)` | Three `{x,y,z}` objects in metres on three.js axes (Y up). `forward` is the view direction. |
| `audio.setEnvironment(name)` | `'outside'` (default), `'chapel'` or `'siphon'`. Cross-fades reverb and ambience bed over 1.5 s. |
| `audio.setUnderwater(bool)` | Master low-pass 20 kHz → 420 Hz (0.15 s in, 0.3 s out), ambience × 0.45, starts/stops a bubble/breath loop. Independent of the environment. |
| `audio.event(name, opts)` | One-shot. `opts = { pos, vol = 1, pitch = 1, pan }`. Returns `true` if a voice was created, `false` if it was dropped. |
| `audio.loop(name, opts)` | Sustained sound. `opts = { pos, vol = 1 }`. Returns a handle. |
| `audio.setFlood(level01)` | 0..1 adaptive flood layer (roar + heartbeat-like pulse). |
| `audio.setTension(t01)` | 0..1: ducks the music bus to 40 % and raises a high shimmer on the sfx bus. |
| `audio.setMusic(theme)` | `'none'` (default), `'title'`, `'explore'`, `'flood'`, `'endingA'`, `'endingB'`, `'endingC'`. |
| `audio.stopAll(fadeSeconds = 0.5)` | Stops loops, one-shots, music, flood, tension and the underwater loop; resets flood/tension/music/underwater to their defaults. The ambience bed comes back after the fade. Use on restart. |

**Loop handle**: `{ setPos(pos), setVol(v, seconds = 0.05), setParam(key, v), stop(fadeSeconds = 0.3) }`.
Every method is safe on a stopped handle and on the no-op handle that `loop()` returns before
`start()`. `setParam` keys per loop:

| loop | bus | character | `setParam` keys |
|---|---|---|---|
| `torch` | sfx | sparse crackle ticks over a low flame body | `crackle` 0..2 (tick density) |
| `waterLap` | sfx | gentle lapping with irregular swells | `rate` 0.1..4 |
| `floodRoar` | ambience | the `setFlood` roar as a manual loop | `level` 0..1 |
| `windLoop` | ambience | band-passed wind with a wandering centre | `gust` 0..2 |
| `seaLoop` | ambience | distant surf | `swell` 0..2 |
| `dripLoop` | ambience | seeping-water bed with random drips around the listener | `rate` 0.1..4 |
| `breathLoop` | ambience | underwater breathing and bubbles | `rate` 0.1..4 |
| `hum` | sfx | faint detuned hum near the pearl | `pitch` 0.25..4, `bright` 0..4 |

**Event options**

- `pos`: plays through a `PannerNode` (HRTF, inverse distance, refDistance 1.5 m, maxDistance 60 m, rolloff 1.1). Without `pos` the sound is identical in both channels, or stereo-panned with `pan` (−1..1).
- `pitch`: multiplies every frequency and divides every decay time. `pitch: 1.5` is a brighter, shorter sound.
- `vol`: linear on the voice gain (0..4). The master compressor is not a limiter, so avoid stacking many `vol > 1` events.

## Graph

```
voices → bus user gain → duck → dry ─────────────────────────────┐
   │                          └────→ send (sfx .18 / amb .10 / music .50) → convolver A ×gain → reverb return ─┤
   │                                                                        → convolver B ×gain ─┘ │
   │                                                                                                  ▼
   │                                     sum → underwater low-pass → master gain → compressor → destination
   └── reverb cross-fade: two convolvers, equal-power over 1.5 s; impulse responses are generated once at start
```

- Compressor: threshold −12 dB, knee 20 dB, ratio 3, attack 0.01 s, release 0.25 s.
- Reverb: decaying noise through a progressive one-pole low-pass, with pre-delay, a tail
  build-up and early reflections, normalised to unit energy (return gain 1.4 / 2.2 / 2.0).
- "Mostly reverb" events (`drip`, `glyph`, `pickup`, `bell`, `ending*`) keep the full reverb
  send and attenuate the direct sound instead (÷ 2.5 / 3 / 1.5 / 1.3 / 1.5).
- Shared buffers: 2 s each of white, pink and brown noise. Every noise sound plays from them
  with a random offset; no buffers are allocated per event.
- Every envelope starts at 0 with an attack of at least 5 ms and ends with an exponential
  (`setTargetAtTime`) release; sources stop only once their envelope is below −60 dB.
- Voice cap: 28 one-shots. When full, the lowest-priority and quietest voice is stolen
  (15 ms fade), or the new event is dropped if it is itself the least important.
  Priority 3: `pickup`, `rumble`, `gateOpen`, `bell`, `blackout`. Priority 2: `gateClose`,
  `socketIn`, `socketOut`, `endingA/B/C`. Everything else is 1.
- Random textures (torch ticks, drips, bubbles, the flood pulse, music bells) are scheduled by
  a look-ahead scheduler against `ctx.currentTime` (0.45 s ahead, 120 ms timer), never per frame.

## Measured levels

Method: 48 kHz, master 1, buses 1, seeded RNG. dBFS are sample values before any speaker volume.
Each one-shot is rendered alone in the chapel (the longest reverb), with the ambience bed muted.

### One-shots

Peak must be within 0.02..0.92, RMS within −45..−8 dBFS, the largest sample-to-sample step
below 0.25 (no clicks), and the last 50 ms below 0.004. All 36 pass.

| event | peak dBFS | RMS dBFS | audible until (s) | character |
|---|---|---|---|---|
| stepStone | −16.4 | −40.5 | 1.42 | dry band-passed noise burst 1.2–2.4 kHz, tiny thump; pitch ±15 % |
| stepWet | −15.8 | −40.7 | 1.38 | step plus a 120 ms low-passed splashy tail |
| wade | −15.9 | −40.8 | 1.16 | low-passed slosh with a wobbling band-pass |
| jump | −16.3 | −42.8 | 1.14 | soft low-passed noise push |
| land | −11.1 | −31.5 | 1.72 | sine thud 70 → 45 Hz plus noise |
| splash | −13.7 | −35.9 | 1.38 | noise sweeping 2.5 kHz → 500 Hz plus descending plips |
| swimStroke | −14.8 | −40.3 | 1.16 | gentle low-passed water pull |
| dive | −13.9 | −36.6 | 1.50 | bloop 500 → 150 Hz plus muffled noise |
| surface | −15.0 | −42.5 | 1.00 | two soft band-passed noise bursts (gasp) |
| breathLow | −21.5 | −41.6 | 1.06 | airy noise tone |
| heartbeat | −11.5 | −32.4 | 1.62 | lub-dub, two low thumps 110 ms apart |
| pickup | −11.7 | −32.5 | 1.56 | rising arpeggio 880 / 1320 / 1760 Hz plus shimmer |
| rumble | −8.2 | −22.2 | 5.72 | deep rumble swelling over 0.8 s, sub drop 55 → 30 Hz |
| torchOut | −14.2 | −40.5 | 1.00 | high-passed hiss with exponential decay, steam puff |
| glyph | −21.1 | −37.7 | 1.36 | sine chime, mostly reverb |
| gateOpen | −7.8 | −24.2 | 3.90 | 2.5 s resonant grinding (180 Hz, Q 6) ending in a boom |
| gateClose | −9.5 | −29.8 | 2.94 | shorter grind ending in a heavy clunk |
| socketIn | −9.2 | −25.7 | 3.42 | resonant clink 1.2 / 1.9 kHz then a warm chord |
| socketOut | −11.2 | −31.0 | 1.72 | soft pop then a falling tone |
| bell | −7.2 | −28.7 | 3.34* | additive bronze bell, hum decays over 6 s |
| drip | −16.8 | −42.2 | 1.34 | chirp 900 → 1500 Hz, mostly reverb |
| blackout | −6.9 | −24.3 | 2.68 | low-pass closing on a low tone plus a deep boom |
| respawn | −12.4 | −28.3 | 2.20 | rising tone with a breath |
| uiClick | −19.0 | −41.8 | 1.56 | filtered click plus blip |
| uiHover | −19.3 | −41.4 | 1.36 | softer blip |
| uiBack | −13.8 | −37.0 | 1.58 | low falling blip |
| wave | −10.6 | −27.2 | 3.48 | shore wash, low-pass sweeping 1.5 kHz → 400 Hz |
| windGust | −15.9 | −35.0 | 2.32 | band-passed noise with a wandering centre |
| endingA | −11.4 | −30.1 | 3.36 | hollow stinger: open fifths and an unresolved 4th |
| endingB | −10.3 | −28.8 | 3.24 | bright D-major arpeggio stinger |
| endingC | −10.8 | −29.7 | 2.98 | warm four-note phrase |
| creak | −8.8 | −28.9 | 1.82 | low sawtooth rising 90 → 140 Hz with amplitude jitter |
| stoneFall | −9.2 | −33.7 | 1.64 | stone clack then small plops |
| bubbles | −16.6 | −36.3 | 1.64 | 8–15 rising blips over 0.8 s |
| whoosh | −13.9 | −35.6 | 1.54 | band-pass sweeping 300 → 1800 → 400 Hz |
| thunder | −11.6 | −29.7 | 2.26 | distant low rumble with a mid crack |

\* "Audible until" is the last time the 20 ms RMS envelope exceeds −50 dBFS. For the bell the
direct sound reaches that point at 3.3 s; its quiet hum partial decays to −60 dB at about 6 s.

### Loops (3 s render, `vol = 1`, siphon environment, `stop(0.3)` at 2.0 s)

RMS over one-second windows must vary by less than 3 dB, and the output must be below 0.002 half
a second after `stop(0.3)`.

| loop | RMS dBFS (0.2–1.2 s) | RMS dBFS (1.2–2.0 s) | difference | peak dBFS | 0.5 s after stop |
|---|---|---|---|---|---|
| torch | −28.7 | −25.8 | 2.87 dB | −10.8 | −57.9 dBFS |
| waterLap | −25.4 | −27.1 | 1.76 dB | −13.9 | −58.6 dBFS |
| floodRoar | −35.0 | −33.5 | 1.50 dB | −21.6 | −66.8 dBFS |
| windLoop | −30.7 | −29.4 | 1.26 dB | −17.3 | −66.6 dBFS |
| seaLoop | −27.5 | −25.7 | 1.82 dB | −14.5 | −59.2 dBFS |
| dripLoop | −30.0 | −28.8 | 1.13 dB | −17.6 | −62.6 dBFS |
| breathLoop | −26.5 | −24.9 | 1.54 dB | −12.8 | −58.6 dBFS |
| hum | −30.3 | −29.1 | 1.22 dB | −22.3 | −60.0 dBFS |

`setVol(0.25)` on a loop lowered its level by 14.5 dB (expected 12 dB; slow modulation of the hum accounts for the rest).

### Reverb and ambience beds

| environment | measured RT60 | bed RMS dBFS | bed peak dBFS | notes |
|---|---|---|---|---|
| outside | 0.49 s | −32.6 | −21.6 | wind and distant surf |
| chapel | 2.44 s | −31.7 | −18.3 | room tone, muffled sea, wind moan, about 3 drips in 5 s |
| siphon | 0.91 s | −32.3 | −20.2 | rushing water and low pressure tone |

In the chapel a footstep's reverb tail is 11 dB below its direct sound after 0.2 s.

### `setFlood(level)` (6 s render, ambience muted)

| level | pulse tempo | RMS 2–6 s | peak |
|---|---|---|---|
| 0 | — | silence | silence |
| 0.25 | 59 BPM | −32.6 dBFS | −15.2 dBFS |
| 0.5 | 70 BPM | −28.3 dBFS | −12.0 dBFS |
| 0.75 | 81 BPM | −24.9 dBFS | −9.7 dBFS |
| 1 | 92 BPM | −21.5 dBFS | −6.0 dBFS |

### Music (12 s render, ambience muted, chapel)

Peak must stay below 0.7 (−3.1 dBFS) and the 12 s RMS within −30..−12 dBFS.

| theme | peak dBFS | RMS 0–12 s | RMS 10–12 s |
|---|---|---|---|
| title | −8.0 | −18.8 dBFS | −17.5 dBFS |
| explore | −7.3 | −18.4 dBFS | −17.0 dBFS |
| flood | −4.2 | −16.7 dBFS | −15.6 dBFS |
| endingA | −3.8 | −21.0 dBFS | −80.9 dBFS |
| endingB | −3.5 | −19.3 dBFS | silence |
| endingC | −6.8 | −23.1 dBFS | silence |
| none | silence | silence | silence |

The three endings fall below −50 dBFS within 10 s. Switching from `title` to `explore` mid-render
produced a largest sample step of 0.005.

`setTension(1)` on the title theme: spectral centroid about 230 Hz → 1680 Hz, level −18.6 → −24.3 dBFS.
The dry centroid is sensitive to the sparse high partials and has read 150 to 230 Hz between runs;
with tension on it stays between 1.5 and 1.8 kHz.

### Underwater (2 s, `stepStone` every 0.25 s)

| state | spectral centroid | RMS |
|---|---|---|
| dry | 304 Hz | −21.2 dBFS |
| underwater | 114 Hz | −21.1 dBFS |
| surfaced again 0.9 s later | 312 Hz | — |

The centroid drops by 63 % underwater (requirement: at least 50 %).

### Positional sound

| test | result |
|---|---|
| `splash` 2 m ahead vs 20 m ahead | −14.8 vs −35.4 dBFS |
| `splash` 3 m to the right | left −19.9 dBFS, right −14.9 dBFS |
| `splash` with `pan: -1` | left only |
| `stepStone` spectral centroid at pitch 0.6 vs 1.5 | 124 vs 305 Hz |
| `stepStone` peak at `vol` 0.5 vs 1 | −23.1 vs −17.0 dBFS |

### Mix controls

The same steady loop before and after a change: `setMaster(0.5)` and `setBus('sfx', 0.5)` both
lower the level by about 7 dB (expected 6 dB; the loop's slow modulation accounts for the rest),
`setMuted(true)` gives silence.

### Stress mix

20 s with all eight loops at full volume, `setFlood(1)`, music `flood`, `setTension(0.5)` and 60
random events (half positional): **peak 0.900 (−0.9 dBFS)**, RMS −15.0 dBFS, 642 source nodes
created, no clicks (largest sample step 0.18).

### Timing, cleanup and safety

| measurement | result |
|---|---|
| `event('stepStone')`, 2000 calls on a live `AudioContext` | 4 to 38 µs per call across runs (limit 0.3 ms) |
| one-shots alive after 2000 steps and 40 heartbeats | 28 (the cap holds) |
| voices left 0.7 s after those steps | 0 |
| `stopAll(0.2)` with bell, rumble, gate, loops, music, flood, tension and underwater running | 15 to 17 live voices → 0 within 0.9 s; every source stopped |
| offline render, `stopAll(0.2)` at 3.0 s | `activeVoices()` 0, no source without a stop time, all 177 sources ended, silence once the 2.4 s chapel tail has rung out |
| every method before `start()` | no exception; `loop()` returns a no-op handle |
| `start()` on a context that begins suspended | resumes it, master gain reaches 1 |
| `start()` when `resume()` never settles | resolves within 1.6 s |
| no `window.AudioContext` at all | constructs, `start()` resolves, `ready` stays `false`, every call is a no-op |
| `pause()` / `resume()` | context goes to `suspended`, events are dropped while paused, then back to `running` |

## Test hooks (`audio.debug`)

Not needed by the game. `activeVoices()` counts voices that can still sound (one-shots, loops and
adaptive layers; stopped voices and the ambience bed are excluded). `liveVoices()` counts every
undisposed non-bed voice. `pendingStops()` counts sources without a stop time outside the bed.
`voiceReport()` lists undisposed voices by kind and name. `sourcesCreated()`,
`sourcesStopped()`, `sourcesEnded()`, `sourcesStopErrors()` and `errors()` audit node lifetimes
(the last two must stay 0). `impulseResponse(name)` returns a generated impulse response,
`muteBed(bool)` silences the ambience bed, `masterGain()` reads the live master gain value,
`createdVoices(name)` counts voices ever created with that name.

## Integration notes

- Call `await audio.start()` from a click or key press. Anything triggered earlier is dropped
  silently, and a context created without a gesture starts suspended until then.
- Call `setListener` every frame with the camera's world position, direction and up vector.
  Coordinates are metres on three.js axes; a source at positive X is on the listener's right.
- `setFlood` has its own heartbeat-like pulse. Fire the `heartbeat` event yourself only when you
  want a separate heartbeat (for low breath, for example), or the two will overlap.
- `setEnvironment` and `setMusic` each take 1.5 s to cross-fade. The endings are one-shot
  cadences of about 8 s; call `setMusic('none')` afterwards or leave it.
- Keep the handles returned by `loop()` and stop them when their source goes away, or call
  `stopAll` on restart. Calling a handle twice is harmless.
- A worst-case mix peaks at 0.90. The compressor evens out levels but does not limit transients,
  so keep `vol` at or below 1 for routine events.
- The engine is built for a live `AudioContext`. An injected `OfflineAudioContext` is for tests:
  it has no timer, so sounds are pre-scheduled there, nothing is scheduled into the last second
  of the render, and sounds already playing when `stopAll` is called end at their natural stop
  time inside the render.

## Not verified

- How anything sounds. Timbre, musicality and whether the recipes are convincing were not
  listened to by anyone; only the numeric limits above were checked.
- Browsers other than one headless Chromium build (161, Linux). Firefox and Safari were not run.
- Speaker or headphone loudness, real output latency and mobile performance.
- Memory and CPU over a full 4-minute play session (2000 events plus a full teardown were checked).
- The balance between layers is a starting point chosen from the tables, not from listening.
