# UNDERTOW — The Moon Pearl Heist

A complete, original first-person 3D tide-heist for desktop browsers.

At the lowest tide of the century the Moon Shrine opens. Walk in, take the Moon Pearl from its altar — and discover what taking it costs. The entry collapses, the braziers gutter out, and the sea starts climbing the shrine behind you. You have one way out: up.

Everything in the game is procedural and self-contained: geometry, textures, sky, water shader, particles, UI, music and sound are generated at runtime from code. The only third-party file is three.js (vendored, MIT).

## Launch

The game is plain ES modules, so serve the `game/` folder over HTTP (a double-clicked `file://` page will not work). No build step, no network access, no install needed.

```bash
cd game
python3 -m http.server 8000
# open http://localhost:8000/ in a desktop browser
```

or, without Python:

```bash
cd game
node serve.mjs            # http://localhost:8000/  (optional port: node serve.mjs 8080)
```

Any static file server rooted at `game/` works. Recommended: a current Chrome, Edge, Firefox or Safari on a desktop/laptop with a mouse and keyboard, sound on, 1280×720 or larger.

Click **BEGIN THE DESCENT** (or press **Enter**). The click captures the mouse for look controls; **Esc** releases it and pauses the game.

## The Game

**Get in. Take it. Get out.**

1. **Get in** — cross the Ebb Causeway and descend the carved stair corridor into the Altar Vault. A Driftglass shard hides in an alcove halfway down.
2. **Take it** — lift the Moon Pearl from the altar. The stairs you came down seal themselves with a rockslide; your lantern is replaced by the glowing pearl; the vault's warm braziers die and the whole shrine turns cold; water vents open and the tide begins to rise.
3. **Get out** — climb the broken stair of the Tide Well, cross the Drowned Gallery's broken viaduct (one running jump over a collapsed span), leap the Cistern's three platforms over a sunken basin, then climb the Spillway's switchback stair to the cliff-top terrace and **light the beacon**.

### Height and depth have consequences

- **The tide is real geometry, not a timer overlay.** A single water level rises from knee-deep in the vault to peak high water over about 55 seconds. It floods the lowest rooms first and never recedes on its own.
- **Wading slows you** (down to about 58% speed at chest depth), and when the water is deeper than your chest you switch to full 3D **swimming**: point where you want to go and swim, **Space** swims up, **C** dives, and at the surface **Space** hops you out onto a ledge. The staircases can be climbed straight out of the water.
- **Breath** lasts 30 seconds underwater. A room whose ceiling stays above high water keeps an air gap at the top, where you can surface and breathe; rooms with low ceilings flood completely.
- **If the tide catches you** (drowning, or falling out of the world), *the tide spits you back*: you wake at the last checkpoint with full breath and the water pushed back to that checkpoint's safe level — but the escape clock keeps running and the tide starts climbing again.
- **A scripted surge** hits the Spillway when you reach the Cistern's top ledge: the sea rushes up the shaft behind you as you climb the last steps.

### Controls

| Input | Action |
| --- | --- |
| `W A S D` (or arrow keys for forward/back) | Move / swim |
| Mouse | Look (click the canvas first so the mouse is captured) |
| `Shift` | Sprint (walking) / swim faster |
| `Space` | Jump — **hold for full height**, tap for a short hop · swim up · hop out of water at the surface |
| `C` or `Ctrl` | Dive |
| `E` | Interact: take the Moon Pearl / light the beacon |
| `Esc` | Pause (releases the mouse) |
| `M` | Mute / unmute |
| `Enter` | Begin from the title · Run again from the victory screen |
| `R` | Restart run while paused |

If the browser refuses to capture the mouse (or you add `?nolock=1`), the game still plays: **drag** to look and use **← →** to turn; `Esc` then toggles pause.

### HUD, records and replay

- **Objective** (top-left) and **Driftglass** counter (3 shards per run) — the objective changes when you take the pearl.
- **Escape time** starts the moment you take the pearl. **Tide gauge** (top-right) fills toward high water and shows the seconds left to peak.
- **Prompts & Breath** at bottom centre; **checkpoints** appear as toasts and restore you on a wipe-out.
- **Driftglass shards** (optional, for replay): one in the corridor alcove before the theft, one on a parkour ledge under the glowing Tide God relief in the gallery, and one on the sunken basin floor in the cistern (jump down and climb the blocks out, or dive for it once the basin is flooded).
- **Ranks** use an adjusted time (escape time + 6 s per missing shard): **Tidewalker** ≤ 66 s, **Moon Thief** ≤ 86 s, **Castaway** ≤ 115 s, **Barnacle** otherwise.
- **Best escape** is saved in `localStorage` (`undertow.best.v1`); sound and reduced-motion toggles are remembered in `undertow.settings.v1`.
- **Victory** shows an orbit to a wide shot of the burning beacon, the moon and the drowned coast, then a stats card with **Run Again** and **Return to Title**. Restarting resets the pearl, tide, rockslide, shards, beacon, audio and HUD.

### A few tips (mild spoilers)

- You cannot go back the way you came in; the stairwell out of the vault is in its back-left corner, and the first step is at the bottom right of that well.
- The water only ever rises, so don't wait for it. But if it gets high, floating at the surface is safe; look for rooms with high ceilings to breathe.
- Jumping: hold `Space`. A tapped jump is only a short hop and will not clear a 0.8 m ledge.
- The Tide Well, the viaduct, the cistern platforms and the spillway are all navigable even when fully submerged — slower, and on a lungful of air.

## Files

```
game/
  index.html            page, HUD, title / pause / victory screens
  styles.css            UI styling, atmosphere overlays
  serve.mjs             optional zero-dependency static server
  src/main.js           boot, state machine, input, pointer lock, camera, HUD glue, QA hooks
  src/world.js          the whole shrine: colliders, meshes, lights, set pieces, checkpoints
  src/player.js         first-person controller: walk/sprint/jump/wade/swim/breath + AABB collision
  src/water.js          tide state + GLSL water shader
  src/fx.js             CPU particle pool, splashes, dust, embers, bubbles
  src/audio.js          procedural WebAudio: ambience, adaptive music, all SFX
  src/textures.js       canvas-painted rock, masonry, gold, murals, runes, banner, dial
  src/ui.js             DOM HUD / screens
  src/utils.js          math, seeded RNG, AABB helpers
  vendor/three.module.min.js   three.js r170 (MIT, license alongside)
  captures/             optional screenshots generated by the tests
  tests/                Playwright QA scripts and notes (see tests/README.md)
  README.md, DECISIONS.md
```

## QA summary

Checked with Playwright-driven Chromium (software WebGL) against this build — details and how to re-run are in `tests/README.md`:

- **Full escape route** with the in-page autopilot driving the same controller/intent code as the keyboard: causeway → corridor → altar → take pearl → Tide Well → gallery gap jump → cistern platforms → spillway → beacon; **escape in about 24 s**, all 5 checkpoints in order, with the spillway surge firing at the cistern ledge.
- **Collector route**: all 3 Driftglass shards collected; victory in about 36–37 s with rank *Tidewalker*.
- **Fully flooded late route** (water at peak): swim from the flooded vault through the well and gallery, dive the exit arch, surface in the cistern, float through the arch, climb out at the spillway, light the beacon.
- **Real input**: clicking Begin captures the pointer; `Shift+W` walks the whole corridor and stairs to the altar; mouse movement turns the view; `E` takes the pearl; `M` mutes; losing the pointer lock pauses and freezes the timer; Resume, Restart Run and Return to Title all work and fully reset the world; `Enter` starts a new run from the victory card.
- **Fallback / accessibility**: `?nolock=1` drag-to-look, arrow-key turning/walking and `Esc` pause without pointer lock.
- **Respawn**: drowning in the flooded corridor fades out, respawns at the checkpoint with full breath, recedes the tide to the checkpoint's safe level, and the tide resumes rising; falling out of bounds does the same.
- **Audio** (not auditioned by ear in the headless environment): AudioContext runs, all SFX functions execute without throwing, the music scheduler advances, and music switches calm → escape → victory at the right events.
- **Full-resolution load** (`?dev=1`, shadows and antialiasing on, 1280×720) boots and renders the hero captures in `captures/01-title.png` and `captures/02-causeway.png`.

Not directly verified: frame rate on a real GPU (the test sandbox only has SwiftShader, roughly 4–6 fps at full resolution, where the fixed-step code still plays but slowly), and the mix/balance of the synthesized audio by listening.

## Credits & licenses

- **three.js r170** — MIT License, © 2010–2024 three.js authors. Vendored at `vendor/three.module.min.js`; license text in `vendor/THREE-LICENSE.txt`. Source package obtained from npm (`three@0.170.0`).
- **Everything else** — concept, design, code, procedural geometry, canvas textures, shaders, synthesized audio and all text — was created from scratch for this project. No external art, audio, font or code assets are used. UI uses system font stacks.
