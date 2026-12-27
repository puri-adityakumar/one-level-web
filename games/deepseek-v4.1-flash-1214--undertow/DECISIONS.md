# DECISIONS — UNDERTOW

Short first-person notes on the choices that shaped the game: what I chose, why, what it cost, and what I saw when I tried it. Earlier entries are kept when I changed my mind.

---

### 1. Pitch: a tide heist instead of a gravity flip or a shrinking room
I brainstormed a gravity-reversing station, a lighthouse that goes dark when its lens is stolen, and a tidal shrine. I picked the tide because the change is *legible in one glance*: the thing you take is the moon pearl, and the moon pulls the sea back into the shrine. Water gives me depth, height, time, light, sound and a vertical level in one mechanic.
**Cost:** water brought swimming, breath, buoyancy and late-game reachability questions that a simple alarm timer would not have.
**Observed:** in autopilot tests the tide is felt from the first seconds (knee-high when you leave the dais, chest-high at the well arch) and most of the drama is in the first two minutes after the theft.

### 2. One global water level, two masked surfaces
I use a single `innerLevel` driving the shrine water and the outside sea (two heights that meet at the same peak, `+7.6 m`), rendered as an inner rectangle over the mountain footprint plus four outer sea quads around it. A single giant plane would have sliced through the dry, low rooms before the theft — an early visual bug I avoided by masking.
**Cost:** a little bookkeeping and four extra quads; the water is not simulated (no flow), it is one rising plane with a shader.
**Observed:** rooms flood from their floors up; air gaps stay under high ceilings, which turned into a real safety net for slow players.

### 3. The entrance seals itself; there is no "walk back out"
The moment the pearl is lifted, a rockslide drops into the entry corridor (colliders are enabled only when the boulders land, after a 0.6 s fall with dust and rumble). Without that, the optimal escape from the vault would be to sprint back up the stairs, and the tidal ascent would be scenery.
**Cost:** one scripted event, and a "point of no return" that has to be telegraphed — I put the collapse behind the player and added a toast plus the swell of the tide so it is read even if they never turn around.
**Observed:** the rockfall is visible through the vault's south arch from the altar; the autopilot never gets trapped by it.

### 4. Level as one continuous climb (24 m of height, 100 m of travel)
The whole game is a single north-running shrine: causeway (y=0) → corridor down to the vault (y=−6) → Tide Well → Drowned Gallery (y=−0.6 → +3.0) → Cistern (y=+3.0 → +5.4) → Spillway (y=+5.4 → +12.0) → Beacon Terrace (y=+12.0). Every zone climbs and the exit of each zone is the floor of the next. Player metrics: 1.8 m tall, 0.34 m radius, 4.9 m/s walk, 7.1 m/s sprint, 0.56 m auto step-up, 1.28 m held jump apex.
**Cost:** a lot of hand-authored coordinates; every height change has to satisfy the jump/step/swim limits in both dry and flooded states.
**Observed:** the "gallery gap" (1.5 m) and the cistern platform jumps were tuned until both a clean run and a fully flooded run can complete them.

### 5. Custom AABB controller instead of a physics engine
I wrote a sub-stepped first-person controller on axis-aligned boxes: axis-separated collision, stair step-up, stair snap-down, wading speed, a swim regime with buoyancy/surface float/surface hop, variable-height jump (coyote time + jump buffer) and a breath meter. It has no dependencies beyond three.js and behaves identically at any frame rate.
**Cost:** no slopes or curved colliders; all walls, steps and platforms are boxes, and I had to debug collision edge cases myself.
**Observed:** the autopilot run exposed two real controller/geometry interactions (entries 8 and 9) that I would never have caught by reading the code.

### 6. Forgiveness where the sea is concerned
*The tide spits you back*: drowning or falling respawns you at the ordered last checkpoint with full breath and the water pulled back to that checkpoint's safe level, while the clock keeps running. Water re-reaches those heights in 20–40 s.
**Cost:** a player can deliberately drown to push the tide back — at the price of several seconds and the mistake itself; I decided that is a fair trade for never soft-locking.
**Observed:** drowning in the flooded corridor at 85 % tide respawns in a dry corridor at water −1.6 m and the tide resumes rising; breath is restored to 30.

### 7. Light: brightening, a NaN bug, and a 4-light pool
First render was almost black. I brightened the procedural canvases (they were authored at sRGB values around 10–90), raised ambient/hemisphere/directional lights and exposure, and switched to a pool of the 4 nearest virtual point lights feeding fixed `PointLight`s (plus the player's hand light), because I wanted a consistent shader light count and predictable cost.
**Change of mind:** I first believed the 17 point lights were exceeding a WebGL limit, because removing them "fixed" the black screen. It was actually a NaN: the hand light's colour was lerped toward a `Vector3` instead of a `Color`, which poisoned the lighting sum. With that fixed I restored a richer 4-light pool + hand light (5 total) and kept the pool for performance.
**Cost:** some debugging time and one full lighting pass.
**Observed:** final captures show warm firelight vs. cold moon/cyan shrine light, and interiors stay readable without blowing out.

### 8. Stairs: rebuilt twice after the autopilot got stuck
Autopilot first stalled 8–17 s on the original square-helix stairs in the Tide Well. Collision inspection showed why: at a corner, the player's box touched the *next* step (0.72 m higher) while trying to step onto the current one (0.36 m higher); step-up computes the highest overlapping top and refused.
**Change of mind:** first I replaced the helix with a corner-landing layout of abutting steps (0.45 m rises, 12 steps) — clean, no overlapping tops. Later I rebuilt the Spillway the same way as a three-flight switchback (two lanes, thin floating slabs, south/north/exit landings) so that its 6.6 m climb has full 4 m headroom under the flights above.
**Observed:** with the new stairs the full route autopilot went from several 7–17 s stalls to a 23.7 s clean escape with zero stuck events.

### 9. Catching the full jump: gravity, jump height, platform depth
A focused jump log showed the autopilot only ever short-hopped (it never held Space), but the same log showed the real problem for players: with the original 24 m/s² gravity and 8.35 m/s jump, a held jump carried ~3.4 m horizontally — enough to overshoot the cistern's 1.8 m platforms. I tightened the jump to gravity 29 / 8.6 m/s (apex 1.28 m, ~2.9 m flat carry) and redesigned the cistern's climb as three deep platforms (0.8 m up, 0.6–0.8 m gaps), so jumping even while holding forward lands safely.
**Cost:** jump feel changed globally; the 1.28 m apex makes 0.8–1.0 m jump-ups comfortable but removes 1.4 m "super jumps" from the design space.
**Observed:** cistern jumps now succeed in one attempt from a wall-pressed start or a short run-up; a tap still gives a short deliberate hop.

### 10. The third act needed a push: the spillway surge
With a fair 55 s tide, a good player crossed the cistern at ~17 s with the water still 6 m below; the final stair felt unthreatened. When the Cistern Ledge checkpoint triggers, the game now calls `water.surgeTo(6.3, 1.35 m/s)` with rumble, a splash burst and a combined toast: the sea visibly races up the spillway shaft behind you.
**Cost:** it is a scripted set piece layered on the physical rise, not pure simulation; a very fast player could notice the level jumps faster than before.
**Observed:** in the 23 s autopilot run the water goes from −1.1 m at the ledge to +6.5 m while the player climbs the last 7 m; the player stays 4–5 m above it and the finale reads as a chase.

### 11. Shards that make you look up, down and off the path
Three optional Driftglass shards: a corridor alcove you walk past on the way down, a three-block parkour ledge under the Tide God mural (near the first checkpoint), and the sunken cistern basin floor (jump in and climb four blocks out, or dive later). They feed a rank and the victory card.
**Bug found by testing:** the sink-in-the-basin shard run collected only 2/3 — shard pickup lived inside the `escape`-only update, so the corridor shard could never be taken before the theft. I moved pickup out of that branch.
**Observed:** the collector autopilot now gets all three (36.4 s, rank Tidewalker); the flooded and clean routes still ignore them safely.

### 12. Presentation: procedural everything, lantern becomes pearl
Every texture is painted on a canvas at load (rock, ashlar, tiles, gold, wood, rune circles, glyph strips, Tide God mural, tidal dial, tattered banner); the sky, moon, water, moonbeam, waterfalls, pearl and beacons are custom shader/material work; rocks are displaced icosahedra. The first-person viewmodel is rendered in a second pass (same camera orientation, own scene) so it never clips walls: a brass lantern with a leather forearm before the theft, the glowing Moon Pearl in a palm after it, with the world hand-light shifting warm → pearl-white.
**Cost:** all art is stylised low-poly and procedural; there are no hand-sculpted hero assets or baked global illumination, and the viewmodel had to be re-scaled and re-lit after screenshots (first lantern and held pearl were far too large and blowing out the corner).
**Observed:** the title vista (moon over the lowered cliff shoulder, warm braziers, rune arch), the blue post-theft vault, the flooded gallery's tint and the beacon wide shot all read clearly at 1280×720.

### 13. Audio: an adaptive, fully synthesised score
No audio files: noise-buffer surf/rumble/wind beds, a convolution reverb from a generated impulse, and an 8th-note scheduler with three modes. Calm = slow pad and sparse bells; Escape = D-minor bass ostinato, kick/hat/rim, pad progression, and an arpeggio layer fading in as the tide rises; Victory = D-major swell and bells. 18 SFX (footsteps wet/dry, jump, landing, splash, swim, heartbeat, pearl pickup, tide, rockfall, surge, shard, checkpoint, drown, respawn, beacon, UI) are synthesised per call. Submerging low-passes the master bus and adds an underwater rumble.
**Cost:** the headless sandbox gives no ears; I could only verify that the context starts on the Begin click, every method runs, the scheduler advances and the mode changes on theft/victory.
**Observed:** those programmatic checks pass; balance and musicality remain unverified by listening.

### 14. UX and accessibility: never trap the player in pointer lock
Title card carries the goal, three steps and the full control sheet. Clicking Begin requests pointer lock; losing it (Esc or focus/tab change) opens the pause screen and freezes the simulation and timer. If the lock is refused or unavailable (`?nolock=1`), the game silently falls back to drag-to-look plus ← → turning and Esc toggles pause. Pause offers Resume, Restart Run, Return to Title, Sound and Reduced Motion toggles; reduced motion damps bob, shake and landing dip. Best time/rank and settings persist in `localStorage`.
**Cost:** more input paths to keep consistent; I tested the fallback path explicitly rather than assuming it.
**Observed:** all real-input checks pass (click, Shift+W to the altar, mouse look, E, M, pointer-lock-loss pause, Resume, Restart, Return to Title, Begin again, Enter from victory).

### 15. QA with an in-page autopilot — and its limits
Because software WebGL here renders at 4–6 fps, I added a dev-only `?dev=1&lowres=1&norender=1` mode that runs the simulation at full speed and draws only on demand, plus a waypoint autopilot that emits the same `intent` object as the keyboard and turns the view with the same yaw/pitch state — the real controller does all the movement, collision, jumping and swimming. Teleports were used only for screenshots and targeted state tests, never to claim reachability.
**What this verified:** clean route, collector route, fully flooded route, checkpoint ordering, surge, respawn/recede, restart resets, shards, no console errors.
**What it does not prove:** human feel and difficulty, frame rate on real GPUs, audio by ear, or that a first-time player notices every cue (e.g. that the first step of the Tide Well stair is on its right). I kept the level's hints redundant (glowing nosing, runes, checkpoint toasts, objective text) for that reason.

### 16. Scope cuts
No enemies or combat (the tide, breath and falls are the whole threat model), no touch/mobile controls (desktop only), no external assets or CDN, no build pipeline. I kept the work solo. Keeping design, code and QA in one head was faster than briefing anyone for a project this size.
