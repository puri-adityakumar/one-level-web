# DECISIONS

First-person notes on the choices that shaped **EBB**. Later entries may contradict earlier ones; both stay.

## 1. The premise: a pearl that holds the sea back

I chose a tide chapel that is dry only because a pearl on its altar keeps the sea out. The player walks in on dry stone, lifts the pearl, and the sea remembers the place: water boils up through a floor grate and the room fills. I picked this over a collapsing temple or a gravity flip because the change re-uses the *same room* instead of swapping in a new one. On the way in every ledge is out of reach; on the way out the rising water turns each one into a step. Height (water level), depth (breath, darkness) and distance (the pearl lights the carvings around it) all change what the player can do, and the player learns that by standing in the water, not by reading it.

## 2. Three endings instead of one escape

My first design had a single exit up a shaft behind a gate that wants the pearl. I realised that "put the pearl in the socket to open the door" means the thief escapes *without the thing they came for*. Rather than hiding that, I made it ending one: **The Custodian** — you get out, you keep nothing. Keeping the pearl needs a flooded tunnel under the altar (**The Thief**), and putting it back floods nothing at all (**The Penitent**). A stranger who finishes the first ending has an obvious reason to go back in.

## 3. Shipping as one self-contained HTML file

I bundle Three.js and all source with esbuild into `game/index.html` and inline it. Textures are drawn on canvases and sound is synthesised, so nothing is fetched at runtime and a double-click from disk behaves the same as a local server. It costs a build step and a ~1 MB file; in exchange there is no CDN that can fail and no asset path that can break.

## 4. I cannot see or hear, so I verify with numbers

This environment gives me no image or audio perception: screenshots come back as an error. That changed how I work. For pictures I read the framebuffer as data: per-category coverage maps rendered with flat ID colours, luminance maps, clipped-pixel fractions and mean brightness by region. For sound and textures I analyse rendered buffers and pixel arrays. Anything that I could only judge by eye or ear is called out as uncertain in the README.

## 5. Letting the tide lift you, rather than a timer to outrun

I first pictured the flood as a clock: water rises, you run. Running is the wrong verb for a thief who has just lost the floor. I made the rise slow (about 7 cm a second, four minutes to fill the hall) and shaped the room so the water is the stair: ledges that are hopeless on the way in (a broken column at 1.45 m, a loft at 4.6 m, a cornice at 5 m) become mantles from the surface as the level climbs. The cost is that a patient player can simply wait; I accepted that, because waiting is when you notice the carvings light up around the pearl and the bell ring by itself. Pressure still arrives on its own: at the end there is one metre of air under the ceiling and the grate is fourteen metres down.

## 6. The stolen thing is also the lamp and the key

After the theft the torches drown one by one, so I made the pearl a light with a short reach, and the carvings respond to it. Dark tide-lines on the walls wake in a wave that spreads out from the altar, and keep glowing only within a few metres of the pearl. It is my wayfinding: no waypoint marker, but a lit path that you carry. When the pearl goes into the gate socket the carvings near the gate stay lit and yours go dark, which tells you what you just gave up.

## 7. Putting the moon behind the cliff

My first opening shot put the moon behind the player's back, and the coverage map showed why that felt wrong before anyone could feel it: 90% of the frame was cliff face. I moved the moon to the north-west, low, so it stands behind the headland. The cliff becomes a silhouette, the lamp over the doorway is the one warm thing in it, and the moonlit sea fills the right side. Then I lowered the headland's shoulders so it reads as a hill with the chapel under its crown rather than a wall. What it cost: moonlight and the visible moon no longer share a direction (the light is steeper so it falls through the ceiling wells), and I reshaped the beach so the thief starts on dry shingle.

## 8. What playing it by numbers caught

- The first keyboard-only run walked the thief straight through the headland. The collision library ignored any ground more than 2 m above the player's feet, a shortcut for rooms under terrain that also made cliffs passable. I replaced it with an explicit "you are indoors" test in the game.
- The flooded tunnel's grate was 1.9 m tall. The player is a 1.75 m vertical capsule, so the window to swim through was 15 cm. I dropped the tunnel mouth half a metre; the window is now 60 cm.
- The entrance vista had a median luminance of 0.07, close to a black screen. I raised the moon's ambient fill and torch strength, then pulled the ambient back down as each torch drowns, so the theft is the moment the room starts going dark.
- Turning right with the mouse or the arrow key turned left. Two sign errors I would not have found without a real-input run.

## 9. Self-contained file and a first frame that is already a picture

The texture pack generates about a dozen materials on canvases and the renderer compiles around thirty programs. Run during page load that meant seconds of blank page, and compiling on the main thread froze the title screen. The shell now shows the title card immediately, builds the world on the next tick and warms shaders in the background. In the headless test environment the compile is skipped because software rendering makes it take minutes.

## 10. Delegating the parts that can be proven

Because nothing here can be eyeballed, I handed out exactly the modules whose correctness is numeric: the capsule controller and collision library (unit tests for coyote time, step-up, tunnelling, breath), the procedural audio engine (offline renders checked for level, clicks and cleanup) and the texture pack (tile seams, normal-map sanity, albedo ranges). I kept the level, water, lighting, game flow and interface, where judgement is mostly about composition, and I integrate and tune everything myself.

What came back: the controller with 50 passing checks, the audio engine with 102, and a texture pack whose seams, normal maps and albedo ranges all measured within target. None of that made the game correct by itself. Every one of the bugs in entries 8, 11, 15, 17, 19 and 20 was found by my own integration checks afterwards, which is why I would delegate the provable parts again and still keep the whole-game checks close.

## 11. Closed spaces need honest distances

Thinking the Moon Gate through from the player's side, I found a shortcut I had never built: stand just inside the gate shaft and the "take the pearl back" prompt still reaches through the wall, because I measured interactions as a distance between points. Take the pearl back, the door closes under you, and you can walk up to the cliff top with it: the Thief ending without the dive. Every interaction now also needs a clear line of sight from the eye, which costs one ray cast per prompt and removed a whole class of through-the-wall tricks.

## 12. A test that ran the game at the wrong quality

My headless tests stalled on their first click for a while. The cause was my own quality override: a test URL that asked for the light profile was, because of an inverted condition, running the full-quality build (large shadow map, bloom, multisampling) under software rendering, which kept the page too busy to answer a click. I fixed the override and made the harness wait for real frames before it types. The lesson I keep re-learning on this project: when an automated check of a game misbehaves, check what the game was actually doing before blaming the check.

## 13. The sound has to be awake before the theft is

The restart test counted sound voices: over a hundred on the first run, one after a restart. Loops and music were being created in the same instant the audio context was asked to wake up, which is asynchronous, so they were politely declined. A player who pressed "Play again" would have gotten a near-silent second run, which is exactly the run that is supposed to be the good one. Restarting now waits for the context to be running before anything is scheduled.

## 14. Carvings that stay with the door

A coverage map of the open gate showed a floating rectangle of glyph in the middle of the doorway. The chevrons on the gate were separate quads placed on the door's face; when the door rose they stayed behind, hanging in the air. They now move with the door. It is a small thing, but it is the kind of thing a stranger notices in the one shot that is supposed to feel like release.

## 15. A physics-only harness found what eyes would have

Browser playthroughs in software rendering are slow and clumsy, so I added a check that runs the real level colliders with the real controller in plain Node, with no renderer, in about a second. Each route is scripted as a person would do it (run up, jump at the edge; look along the tunnel). It found six things I could not have seen from coverage maps:

- The pit in front of the altar was 40 cm deep, not 2.4 m. Its six "steps" were nested boxes that all reached the far wall, so the shallowest one capped the whole pit. The water now has somewhere to come from.
- The dry climb asked for 1.1 m rises between broken columns. A jump peaks at 0.9 m, and the mantle only catches a ledge that is 0.5 to 1.15 m above the feet at the moment of contact, so the timing was a coin toss. It is now five columns 0.75 m apart in height, close enough that the next one is within reach when you leave the one you stand on.
- The spiral stair ran into the wall above the gate at about 10.7 m and stopped. The shaft now sits north of that wall.
- The climbing rocks on the terrace had colliders that were built but never registered: a swimmer would have passed straight through them.
- The tunnel's collision was built from horizontal slabs, which turned its climbs into a staircase of 0.4 m risers that a swimmer looking level could not pass. The slabs are finer, the slopes gentler, and the passage under the altar taller (about a metre of clearance for the capsule instead of half).
- With the hall full, the dive used up all of the air 2.6 m from the exit. Depth still costs breath, but less: a late dive now works if you sprint, and an early one is easy.

The water route was always the intended one; the dry climb and the rocks are for players who look for a faster way, and now they actually work.

## 16. Real keys, an artificial clock

The headless browser on this machine draws the game in software at four to eight frames a second, so it runs the game in slow motion, and a key tap shorter than a frame never reaches the simulation. My first real-input playthroughs stalled for that reason, not because of the game. The harness now sends ordinary key events and, while a key is held, advances simulated time in fixed steps; it pauses drawing while it drives keys, after the first real frames have been drawn, because each software-rendered frame otherwise blocks the page between two keystrokes. That keeps the check honest about what it proves: the controls and every route, with real keys through the game's own input path, but not the game's timing on real hardware.

## 17. An idle swimmer floats up

Real-key runs of the dive kept stalling in places the physics-only harness passed. The difference was the harness: it held "forward" without a pause, while real play has gaps between presses, and in every gap the controller's buoyancy lifted the swimmer at up to 1.8 m/s. Looking down and pressing forward is not enough to follow a tunnel that descends; you have to hold the dive key. I kept that rule (it is what makes "dive" a verb rather than a camera tilt) and made sure the game says so at the first swim. It also cost a design change: the pit in front of the altar had to get deeper, because passing under the altar floor had only five centimetres of clearance and the slightest upward drift blocked the way into the tunnel.

## 18. Short windows, and focus that arrives a frame late

Two smaller things surfaced only when the whole interface was driven like a player would. On a 540-pixel-high window the ending card was taller than the screen and centring pushed its "Play again" button off the bottom, so short windows now lay the menus out from the top and scroll. And when a menu opens while it is still fading in from hidden, the browser refuses to move keyboard focus into it, so focus now moves on the next frame; a keyboard-only player can resume or restart without reaching for the mouse.

## 19. The mouse that stayed captured, and the air behind a closed door

Driving the ending screen with a real mouse click failed over and over, and the error blamed the ending text for covering the button. It was wrong. Every mouse event was arriving at one fixed point on the canvas: the game had taken pointer lock when play began and never given it back when the ending screen appeared. A real player would have reached an ending they could not click out of. The ending now hands the mouse back before asking for anything.

The same kind of misreading produced a cheat. A blackout picks the nearest place with air, measured in a straight line. From inside the flooded tunnel the nearest point by that measure was inside the gate shaft, on the far side of a closed door; the test's drowned swimmer woke up there, climbed the stair, and was credited with the Thief ending without ever finishing the dive. Places you can wake up in now belong to a space (hall, shaft, tunnel, terrace), and a blackout only returns you within the space you are in.

## 20. An ending that depended on the tide

The last full run found a softlock no earlier check had met. If the flood has reached its peak by the time you swim out of the tunnel, the terrace rocks are under water and you float above the crown higher than the Thief ending's trigger allowed, with nothing left to climb and no way back. The trigger now asks only that you are out of the tunnel and over the rocks with the pearl in hand. I had thought of the rising water as pressure; here it was a lock. Any rule that depends on the water level needs checking at both ends of the flood.

## 21. What I could not check

Three things about this game remain unverified and deserve a real person's eyes and ears: how it looks in motion on real hardware, whether the procedural textures, the hand that holds the pearl and the moonlit opening read as intended, and whether the synthesised sound is pleasant rather than merely correct. The numbers say the picture is readable and never black or blown out; they cannot say it is beautiful.
