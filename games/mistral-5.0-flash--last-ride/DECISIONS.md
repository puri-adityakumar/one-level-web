# LAST RIDE — development decisions

First-person notes on the choices that shaped the game, what they cost, and what I observed. Earlier entries are kept even where I changed my mind later.

## Concept

- I wanted the "get in, take it, get out" loop to turn on a single physical verb the player already knows: **jumping**. The heist target sits at the top of a dead Ferris wheel; taking it wakes the ride, and the only way down is to jump from a moving gondola onto a maintenance catwalk. Height, distance and orientation all bite: falls from height wipe you out, gaps must be jumped, and the jump happens from a rotating frame of reference.
- Setting: a closed carnival at midnight. One wheel, one midway, one exit gate. I chose a Ferris wheel over a temple/station because a wheel is a machine the player can read at a glance — its rotation *is* the clock, and gondolas passing a fixed catwalk create a natural rhythm (wait, commit, jump) without any UI timer.
- The twist on pickup: the music box starts playing by itself, the lights chase on, the wheel lurches into motion and accelerates, and the maintenance scaffold you climbed tears loose and falls. The player discovers all of this by pressing E — no cutscene, control is never taken away.

## Technology

- Three.js r188, vendored into `game/vendor/` (MIT, credited in README). The npm registry in this environment serves metadata but 404s on tarballs, so I fetched the build through the allowed research proxy from threejs.org and committed it locally — the game runs fully offline, no CDN at runtime.
- No build step, no bundler: plain ES modules served by a 40-line static server (`serve.js`). A single HTML file was tempting, but modules kept the world/player/audio code separable while I iterated.
- All audio is synthesized with WebAudio (wind, wheel rumble and creaks, a detuned A-minor calliope waltz that starts on pickup, jump/land/pickup/collapse/win stingers). Zero audio files — nothing to license, nothing to load, and the melody can detune itself for creepiness.
- All textures are canvas-generated at runtime (asphalt speckle, awning stripes, sign lettering). No image assets.

## Level layout (the part I revised most)

- First layout had the approach scaffold (stairs, hub walkway, spoke ladder) staying in place after pickup. I realized during design review that any static platform within jump range of the gondola path is either a bypass (climb down and walk to the exit) or a softlock (stranded on an unreachable island). Fixed by making the **entire approach scaffold collapse on pickup** — it falls as rigid chunks with sound. Cost: the approach route is one-use per run, which is fine because R restarts instantly.
- The escape catwalk went through three geometry revisions. v1 sat under the wheel plane and gondolas clipped through it as they swept past (I computed the sweep annulus: gondola corners reach radius ~10.8 from the hub). v2 moved it radially clear but only 2.2m wide — playtesting by bot showed a full-speed jump from the gondola overshoots a narrow platform and flies over the far railing. v3 (shipped): near edge at x=10.3 (1.1m gap from the gondola's closest edge), 3.2m wide, with a solid far railing that catches overshooting jumps and drops the player onto the deck. Both light taps and full running jumps now land.
- Ladders are climb volumes with explicit mount/dismount points and a facing check, not physics. Stairs are open treads with step-up logic (0.35m) so walking up "just works". I chose stairs over a second ladder for the long climb because step-up collision is more forgiving than ladder volumes at speed.

## Player controller

- Kinematic capsule, no physics engine: gravity 22, jump 8 (≈1.45m), walk 5 / sprint 7.2, coyote time 0.12s, jump buffer 0.15s, step-up 0.35m. One-way walkable tops (you can jump up through a gondola floor edge but not fall through), solid pushout for walls/railings, head-bump for ceilings.
- Moving platforms: the player is carried by the gondola they stand on (delta applied before physics). This was the single most important feel decision — without carry, riding a gondola feels like standing on ice.
- Bug found by testing: vertical velocity accumulated while grounded (gravity applied every frame, never zeroed in the walk-snap branch), so after ~1.3s of standing the player fell through the ground. Fixed by zeroing vel.y on ground contact. This is why the first smoke test showed the player endlessly falling and wipeout-looping at spawn.
- Fall rule: landing on the ground plane from higher than 2.0m is a wipeout (fade, respawn, +5s during the escape). Landing on any platform is always safe. Jumping on flat ground peaks at 1.45m, so normal jumping never triggers it; hopping off the bottom gondola (floor at 2.7m) does — which is the point: the catwalk jump is mandatory, not optional.

## Game flow and onboarding

- Start overlay states the story, the goal and every control. In-game: a single objective line top-left, a bobbing gold marker over the current target (stairs → music box → catwalk → exit gate), an interact prompt, and a two-tone ding when the ridden gondola nears the catwalk pass. The marker moves as the player progresses (stairs bottom → box → catwalk → gate).
- Timer starts on the first click; falls add +5s each during the escape; the win screen grades S/A/B/C/D and stores a best time in localStorage. R restarts instantly from anywhere — built for replay.
- Pause on P or pointer-lock loss; mouse look via pointer lock with arrow-keys as a fallback (also what makes automated testing possible).

## Testing approach

- Headless Chromium (SwiftShader) driven by Playwright with real keyboard/mouse events; a debug API (`window.__LR`) exposes player/world state so a bot can steer like a player (read position, set yaw, hold keys). The full loop — approach, stairs, spoke ladder, pickup, ride, catwalk jump, ladder down, exit, win, restart — is exercised with normal controls, not teleports. Teleports exist in the debug API but the validation runs avoid them (one focused jump-physics test used a teleport to set up the scenario quickly).
- Software GL runs at a fraction of real time (10–25 fps at small viewports), so bot runs are slow and key-hold durations had to be outcome-polled rather than timed. Full-size 1280×720 runs were used only for captures.
- Known uncertainty: audio cannot be heard in headless — I verified the AudioContext reaches "running" and no audio code throws, but the mix itself needs a human ear. Pointer lock did engage headless and mouse-look was verified numerically (yaw changed with mouse movement), but real-mouse feel needs a human hand.

## Bugs found by playtesting (and what they cost)

- **Falling through the ground at spawn.** Vertical velocity accumulated while grounded (gravity applied every frame, never zeroed in the walk-snap branch); after ~1.3s of standing the player fell through the floor and wipeout-looped. Found by the first smoke test; fixed by zeroing vel.y on ground contact. Cost: an hour of confusing "why is the player falling" debugging.
- **Gondola roofs acted as walls.** The roof collision box pushed the player sideways whenever their body intersected its vertical range — so every jump from a gondola was ejected backward (-x) mid-air. Found with frame-by-frame telemetry (position moved opposite to velocity). Fixed by making gondola floors/roofs one-way platforms only: landable from above, never side-pushers, never ceilings. This was the single most important fix for the escape mechanic — before it, the catwalk jump was impossible.
- **Ladder re-grab at the bottom.** Walking away from a ladder base re-engaged the climb (the engage rule only checked facing + key). Fixed with a velocity-toward-center requirement plus a 0.6s post-dismount cooldown, and by tightening the climb volumes so their bottom exits sit clear of the volume.
- **Exit trigger never fired.** The win check required feet y > 0 while the ground is exactly y=0. Fixed by lowering the trigger's minY below ground and deepening its z range.
- **Catwalk geometry, three revisions** (see Level layout): clipping gondolas, then an overshoot-prone narrow deck, then the shipped 3.2m deck with a catch railing. Each revision came from a bot playtest, not from staring at the code.
- **Interact range too strict.** The music box prompt required looking almost directly at the box from within 1.5m; players standing on the landing plate (a natural spot) couldn't take it. Relaxed to 2.2m with a facing check, or 1.2m regardless of facing.
- **Start overlay unclickable on short windows.** The panel overflowed small viewports; fixed with scrollable overlays and a compact media query. Found when the test viewport shrank.
- **Win screen kept the HUD visible.** `winGame()` runs mid-frame inside `updateGame`, which then continued and re-showed the objective line via `setObjective`. Fixed with mode guards after every state-changing call. Found by screenshot review.
- **Ladders grabbed from their top half.** Walking across the catwalk toward the hatch re-engaged the ladder and rode it up, oscillating forever. Fixed by only allowing upward engages from the ladder's lower half, plus the toward-center velocity rule and dismount cooldown above.
- **Blown-out hero prop.** The music box and the held viewmodel saturated to white under the flashlight at close range. Fixed by toning the gold material and glow, softening the flashlight, and rendering the held viewmodel with unlit materials (standard first-person-prop practice) so it always reads.

## Things I cut (and why)

- Gondola-to-gondola jumping as a required mechanic: chord distance between gondolas (~5.6m) is at the edge of jump range; I kept it possible but optional rather than tuning the whole game around it.
- Enemies/guards: scope. The wheel itself is the antagonist.
- Shadow maps: night scene, software-GL testing, and fog carry the mood; skipped for performance and simplicity.
