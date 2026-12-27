> Archive note: the original title overlay may remain after Begin. Press Escape, then Resume. The hosted edition closes the overlay on start and restart. The original game files below are unchanged.

# EBB — a tide theft in one drowning room

A first-person 3D game for desktop browsers. **Get in. Take it. Get out.**

At low tide a sea-side chapel is dry for one reason: a pearl on its altar holds the water back. You are there to take it. What happens next is something you should discover by playing.

## Launch

1. Open `game/index.html` in a recent desktop browser (Chrome, Edge, Firefox or Safari). Double-clicking the file works, and so does serving the folder:
   ```
   cd game
   python3 -m http.server 8000
   ```
   then visit `http://localhost:8000/`.
2. Click **Begin**, then click the game once to capture the mouse. `Esc` pauses and releases the mouse.
3. Nothing is downloaded while you play: the engine, textures and sound are all inside the one file.

If audio stays silent, click once inside the page; browsers only allow sound after a user action. Sound is optional; every sound cue has a visible counterpart.

## Controls

| Action | Keys |
| --- | --- |
| Move | `W` `A` `S` `D` |
| Look | Mouse, or the arrow keys (keyboard-only play works) |
| Jump, climb out of water, swim up | `Space` |
| Dive, swim down | `C` or `Ctrl` |
| Sprint | `Shift` |
| Interact (take, put back, set in a socket) | `E` |
| Pause | `Esc` (resumes with `Esc` again or the Resume button) |
| Restart while paused | `R` |

If the browser refuses to capture the mouse, hold the left mouse button and drag to look, or use the arrow keys. Right-click pauses.

## What to expect

- One place: a shingle beach, a doorway in a cliff, and a columned chapel that the sea has been kept out of. A run lasts from a few seconds to about five minutes, depending on what you choose to do with what you find.
- The goal is on screen from the first frame, and changes when the situation does. Prompts appear only when an action is possible.
- There are **three endings**. The game keeps count of the ones you have reached; a typical first run finds one of them and explains why you might want another. Reaching the other two is a matter of noticing what the water gives you, and what it takes away.
- Your best escape time per ending and the endings you have reached are kept in the browser's local storage. Settings (sensitivity, invert, field of view, volume, reduced camera motion, graphics quality) are kept there too.

## Rebuilding from source

The shipped `index.html` is a build product. To rebuild it you need Node 18 or later and network access once, to install the two dependencies:

```
cd game
npm install
npm run build        # writes index.html (single self-contained file)
```

`npm run build:dev` produces an unminified bundle for reading in DevTools.

### Source layout

| Path | Contents |
| --- | --- |
| `src/main.js` | Boot, settings, menus wiring, fixed-step loop |
| `src/shell.html` | Page skeleton, HUD and menu markup, all CSS |
| `src/game/game.js` | Game flow: approach, theft, flood, endings, respawn, camera |
| `src/game/hud.js`, `src/game/ui.js` | HUD and menu screens |
| `src/core/engine.js` | Renderer, post-processing, quality levels, the numeric frame audit |
| `src/core/input.js` | Keyboard, mouse, pointer lock and its fallback |
| `src/core/player.js`, `src/core/collision.js` | First-person controller (walk, jump, mantle, swim, breath) and collision queries |
| `src/world/level.js` | The chapel, tunnel, shaft and siphon: geometry and colliders together |
| `src/world/terrain.js` | The headland as one height field shared by rendering and collision |
| `src/world/water.js`, `sky.js` | Water surface and night sky shaders |
| `src/world/materials.js`, `textures.js` | Procedurally drawn PBR textures and materials, including underwater absorption and caustics |
| `src/world/glyphs.js`, `fx.js`, `pearl.js` | Carvings that wake near the pearl, particles, the pearl and the hand that holds it |
| `src/audio/audio.js` | Every sound, synthesised with the Web Audio API |

## Tests

These drive the real `index.html` in headless Chromium through ordinary keyboard and mouse events. The test machine renders in software, so they are functional checks, not performance measurements. They need Playwright with Chromium (`npx playwright install chromium`).

| Script | Checks |
| --- | --- |
| `node test/playthrough.cjs A` (also `B`, `C`) | Each ending from the title screen to the ending screen using only keys, then "Play again" |
| `node test/served.cjs` | The README's own launch steps: served over HTTP with default settings and a fresh profile, then walked with real keys |
| `node test/stress.cjs` | Settings screen, pause and resume, hidden tab, restart mid-flood, five restarts without resource growth, window resize |
| `node test/reach.mjs` | Physics only (no rendering, about a second): every route on the real level colliders, from the walk to the altar to the spiral stair, the dive and the terrace rocks |
| `node test/controller.test.mjs` | Controller and collision unit tests (jump apex, coyote time, jump buffer, step-up, tunnelling, swimming, breath, determinism) |
| `node test/audio.test.cjs` | Every sound rendered offline and measured for level, clicks and cleanup |
| `node test/textures.test.cjs` | Tile seams, normal maps and albedo ranges of every generated texture |
| `node test/audit.cjs`, `node test/captures.cjs` | Prints coverage and luminance maps of key views as text; takes the stills in `captures/` |

Run them from the `game` directory after `npm install` (`node test/<name>`).

## What was verified, and how

This game was built without anyone seeing or hearing it: the environment it was made in has no image or audio perception. Everything was checked by measurement instead, which is worth knowing when you play:

- **Routes and physics.** Every route was simulated on the real level geometry with the real controller (`test/reach.mjs`), and the controller has 50 unit checks for jump height, coyote time, jump buffering, step-up, tunnelling, swimming and breath.
- **Real input.** The three endings were each played from the title screen to the ending screen in headless Chromium with ordinary keyboard events only (arrow keys to look), then restarted with "Play again". The test machine renders in software at a few frames per second, so while a real key is held the harness advances simulated time in fixed steps and pauses drawing (after the first real frames); the keys themselves go through the game's normal input path. Stills are captured separately at full quality. Pause, hidden-tab, resize and five consecutive restarts were checked the same way, with flat resource counts and no errors.
- **Picture.** Frames were read as data: what covers each part of the view (walls, columns, water, sky, the pearl) and how bright it is, region by region, in the key moments. Lighting was tuned from those numbers (no black screens, no clipped highlights, the pearl visibly brighter than its surroundings).
- **Sound.** Every sound was rendered offline and measured for level, clicks and cleanup. Nothing was listened to.

Not verified, and worth your judgement: how it looks and feels on real hardware (frame rate, the look of the procedurally drawn textures and the hand that holds the pearl, mouse sensitivity defaults), whether the sounds are pleasant as well as correctly shaped, and any browser other than Chromium (the game uses standard WebGL 2 and Web Audio features, but Firefox and Safari were not run). Settings for sensitivity, field of view, volume and graphics quality are on the title screen.

## Captures

The original captures are stored separately. Run the capture tests to produce new stills.

## Credits

- [three.js](https://threejs.org/) r0.188, MIT licence, bundled into the file.
- Textures and sound are generated procedurally at runtime; the game ships no image, model or audio files.
- Design and engineering notes, including what was chosen, what it cost and what was observed, are in `DECISIONS.md`.
