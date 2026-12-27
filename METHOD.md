# One Level · How it works

We give a coding agent one private prompt and a fresh workspace. It makes a complete 3D browser game with a single playable level. The world, mechanics, camera, art direction and production decisions belong to the agent.

Every model gets the same version of the short brief and optional game development field guide. The agent can research beyond it, work alone or organize its own team where supported. A single HTML file is welcome. The website and the games have independent toolchains.

We let the agent decide when the game is ready. We record the model, serving provider, harness and version, requested reasoning effort, research and delegation access, elapsed time, usage, actual cost where available, and any external stop. We include helper use in totals and identify any mixed-model team. We keep incomplete runs visible and leave unavailable measurements blank. A stopped run and an early finish mean different things.

The creator plays the game and comments on the experience. A separate frontier model reviews a frozen copy of the source. Each published entry can link to the approved game code, decisions and playable build. The exact handout and raw sessions stay private.

This is a look at what happened in a particular run. Spend, code volume, visual effects and team size earn no points.

## Leaderboards

The [current lab version](benchmark.json) identifies the test setup. Each result retains its original version when known. Compatible lab releases can share a leaderboard.

The creator checks whether a player can start unaided, use the controls and camera, understand the goal, reach an ending and restart. Every game must pass all five checks to qualify. A failed or pending check keeps the game visible in the archive with its review. The independent reviewer reports evidence and can prompt a retest.

- **Best game** asks which of two individual games the creator would recommend first. Compare each new game with the middle of the existing order, then narrow the range until it fits. Allow ties. Publish the reason in the play notes.
- **Most affordable** compares verified total build charges in US dollars. Estimates and partial bills cannot earn a cost placement.
- **Fastest build** compares elapsed wall seconds for the whole team, including interruptions.

Each board uses its own measurements. A missing comparison or measurement affects only its own board. Ties share the same place and the next place counts everyone ahead. Rankings compare individual attempts under the same rules. Provider, hardware and harness conditions can differ, so these results apply to the individual run.

See the [illustrated method](app/how-it-works/page.jsx) and [release policy](VERSIONING.md).
