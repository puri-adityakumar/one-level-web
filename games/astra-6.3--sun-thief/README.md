# Sun Thief

Open **index.html** directly in a desktop browser with WebGL 2 and graphics acceleration. Keep the folder together. The build is included and works offline.

Press **Enter** or click **Play**. Climb to the highest shrine and touch the sun. Move with **WASD** or the **arrow keys**. Tap **Space** to jump, then tap again in the air, or hold it for a double jump. Release movement to brake. The gold seals are optional. Red gates mark checkpoints.

The game introduces the return controls at the summit. **Esc** pauses and offers a full restart. **M** toggles sound. **Enter** accepts the main action after a win or loss. Best time is stored locally when available. A retry keeps the climb time and replaces the failed escape time.

## Development

Source lives in `src/`. From this directory, run `npm ci` and `npm run build` to regenerate `game.js` with esbuild. To run the optional keyboard replays with Playwright Chromium installed, run `npm test` and `CLEAN=1 npm test` in a POSIX shell. Set `SHOTS=1` to save screenshots in `captures/`. The tests drive the offline build with a controlled animation clock and skip intermediate GPU draws. They check the visible game UI without editing player state.

## Credits

Original character, environment, animation, shaders, interface, gameplay, music and effects created for this game. Audio uses the Web Audio API. Rendering uses [Three.js](https://threejs.org/) r180, MIT. The bundled Latin fonts are [Kanit](https://github.com/cadsondemak/kanit) by the Kanit Project Authors and [Outfit](https://github.com/Outfitio/Outfit-Fonts) by the Outfit Project Authors, via Fontsource, SIL Open Font License 1.1. License texts are in `assets/`.
