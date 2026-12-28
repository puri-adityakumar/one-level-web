# LAST RIDE

A one-level 3D heist for the desktop browser. Midnight at a closed carnival: climb the dead Ferris wheel, take the golden music box from the top gondola — and discover what taking it does to the ride.

**Get in. Take it. Get out.**

[Play Last Ride on GitHub Pages](https://puri-adityakumar.github.io/one-level-web/play/last-ride/)

## Launch

Use a desktop browser with WebGL 2. To run a local copy with Python 3, open a terminal in this game directory and start a static server.

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [the game](http://127.0.0.1:8080/) in your browser and click **CLICK TO START**. The browser needs HTTP to load the JavaScript modules.

## How to play

| Input | Action |
|---|---|
| `W A S D` | walk |
| Mouse (click to capture) or arrow keys | look |
| `Space` | jump |
| `Shift` | sprint |
| `E` | take / use |
| `F` | flashlight |
| `M` | mute |
| `P` or `Esc` | pause |
| `R` | restart the ride instantly |

1. Climb the three flights of maintenance stairs behind the wheel. At the last railing, turn left toward the ladder and keep moving forward. The ladder can catch you from below the walkway.
2. Climb into the top gondola and take the music box with **E**. The carnival lights up and the wheel accelerates.
3. Listen for a ding as your gondola descends past the **MAINTENANCE** catwalk on the right. Jump across, climb down the ladder and run through the green **EXIT** gate.

A fall of more than two metres onto the ground knocks you out. During the escape you respawn on the wheel with a five-second penalty. The win screen shows your time, falls and grade. Your best time is saved in the browser.

## Tech

- Three.js r188 (vendored in `vendor/`, MIT license — see Credits), plain ES modules, no build step.
- All geometry, textures (canvas-generated) and audio (WebAudio synthesis) are procedural — no external assets.
- `src/` contains `main.js` (flow/HUD/input), `world.js` (level + simulation), `player.js` (controller), `audio.js` (synth).
- `window.__LR` exposes a debug API used for automated playtesting (state readouts, teleport). It does not affect normal play.

## Credits

- **Three.js** r188 — Copyright 2010-2026 Three.js Authors, MIT License (https://threejs.org). Vendored unmodified in `vendor/three.module.js` + `vendor/three.core.js`.
- Everything else — code, level design, procedural textures, synthesized music and sound — was made for this project.

## Archive notes

The game code and HTML match the submitted build. This archive includes the [Three.js license](vendor/THREE-LICENSE.txt) and the [original development notes](DECISIONS.md). The local test server and raw captures mentioned in the notes are omitted. The launch instructions above use a static server instead.
