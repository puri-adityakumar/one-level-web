# QA scripts

Playwright scripts used to test UNDERTOW in headless Chromium. They are not needed to play.

## Prerequisites

- Node 18+ and the `playwright` package with its Chromium build available (`require('playwright')`).
- The game served at `http://127.0.0.1:8000/` (override with `UNDERTOW_URL`), e.g. from `game/`:
  `python3 -m http.server 8000` or `node serve.mjs`.
- The scripts launch Chromium with software-GL flags
  (`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --no-zygote --single-process`
  plus Chromium's background-throttling-disable flags so headless rAF is not throttled to 1 fps)
  and load the game with the QA-only URL parameters
  `?dev=1&lowres=1&norender=1`:
  - `dev=1` exposes `window.__game` (state inspection, dev teleports, autopilot hooks).
  - `lowres=1` lowers the render resolution and disables shadow maps.
  - `norender=1` simulates at full speed and draws only on demand (`__game.renderOnce()`), because
    software WebGL otherwise runs at ~4 fps. Normal play never sets these.

Run from this directory (`cd game/tests`). Scripts write screenshots to `out/`.

## Scripts

| Script | What it checks | Expected |
| --- | --- | --- |
| `01-real-input.cjs` | Real clicks/keys/mouse: Begin button → pointer lock; `Shift+W` down the corridor/stairs to the altar; prompt appears; mouse look; arrow-key turn; `E` takes pearl and starts the tide; `M` mute; losing pointer lock pauses and freezes the timer; Resume; Restart Run resets player/pearl/water/rockfall/shards/beacon/objective; Return to Title; Begin again. | all `PASS` |
| `02-full-route-autopilot.cjs` | Full escape with the in-page autopilot (same intent + controller as keyboard): causeway → altar → take pearl → Tide Well stair → gallery gap jump → cistern jump-ups → spillway switchback → beacon. Reports escape time, checkpoint progression and the spillway surge. | `state: victory`, ~23 s escape time, checkpoints 0→5 |
| `03-flooded-route.cjs` | Late-game reachability at peak high water: swim from the flooded vault, up the well, surface in the gallery to breathe, dive the gallery exit arch, surface in the cistern, float through the exit arch, climb the spillway out of the water, light the beacon. | reaches victory without drowning |
| `04-shards-run.cjs` | All three Driftglass shards: corridor alcove before the theft, gallery parkour ledge, sunken cistern basin (jump in, climb the blocks out), then finishes the run. | victory with `shards: 3`, rank `Tidewalker` |
| `05-respawn.cjs` | Flooded corridor: breath drains, drowning fade, respawn at checkpoint 2 with full breath, tide recedes to the checkpoint's safe level and resumes rising; `C` dives and drains breath; out-of-bounds fall respawns at checkpoint 3. (Timing-tolerant polling inside.) | all `PASS` |
| `06-nolock-fallback.cjs` | `?nolock=1`: drag-to-look, no spurious pause, arrow-key turning/walking, `Esc` toggles pause when pointer lock is not active. | all `PASS` |
| `07-audio.cjs` | AudioContext starts after the Begin click; every SFX method and setter runs without throwing; the music scheduler advances; music modes switch to `escape` on theft and `victory` on beacon ignition. (Does not judge sound.) | all `PASS` |
| `08-capture-tour.cjs` | Re-creates the screenshot set: full-resolution hero shots (title, causeway with shadows/AA) plus on-demand gameplay shots of each zone, the beacon wide shot and the victory card. | PNGs in `out/captures/` |

## Notes on honesty

- The autopilot scripts drive the **real controller** (movement, collision, step-up, jump, swim, interaction) but choose their own yaw/pitch and key intent; they are not human play. Human-control coverage comes from `01-real-input.cjs` and `06-nolock-fallback.cjs`.
- `02` and `03` rely on package-specific waypoint lists in `route.js` / the script; if the level geometry changes, update the waypoints.
- Software WebGL in this sandbox cannot tell us real frame rates or how the audio mix sounds.
