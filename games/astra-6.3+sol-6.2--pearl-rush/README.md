# Pearl Rush

Pilot a little yellow submarine into a sunken canyon. Bring the Moon Pearl home.

## Launch

From this directory, with Node.js 20 or newer, run

```sh
node serve.mjs
```

Open the printed loopback URL in a desktop browser with WebGL 2 enabled. Use a hardware-accelerated browser for smooth steering. Stop the local server with Ctrl+C. All dependencies are included. No package install, build or internet connection is needed.

## Controls

- Click **Dive in** or press **Enter**. Forward motion is automatic.
- Steer left, right, up and down with **WASD** or the **arrow keys**. The little circle shows where you will cross the next ring.
- Hold **Space** to boost. Aim for gold shells and follow the new prompt after the theft.
- At the shrine, line up and press **E** to take the pearl.
- **Esc** or **P** pauses. **M** toggles sound, **F** toggles fullscreen, and **R** starts a fresh dive.
- **Enter** on the result screen retries the escape after a loss or starts a new dive after a win.

A successful run earns 125 points per shell and 250 per remaining hull point, plus 50 per second under one minute. The best score is stored locally for the current browser origin. The launcher chooses a fresh port each time, so keep the same server running to compare scores.

Run `node test.mjs` for the simulation regression tests.

## Credits

The models, scenery, shaders, animation, interface, music and effects were built for this game. Codex GPT-6.3 Astra (high) designed the game, built the course, controls, effects and interface, integrated the art and audio, and playtested it. Two Codex GPT-6.2 Sol agents (high) made the submarine and pearl shrine, and the reef ecosystem. A third GPT-6.2 Sol agent (medium) composed and synthesized the score and effects.

- Three.js r180 and BufferGeometryUtils by the three.js authors, MIT. See [license](vendor/THREE-LICENSE.txt).
- Changa One Italic by Eduardo Tunni, [SIL OFL 1.1](vendor/changa-one-LICENSE.txt).
- Barlow by the Barlow Project Authors, [SIL OFL 1.1](vendor/barlow-LICENSE.txt). Both fonts were obtained through Fontsource.
