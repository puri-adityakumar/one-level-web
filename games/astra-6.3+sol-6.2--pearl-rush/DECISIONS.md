# Pearl Rush · Design choices

## The same swim twice
I wanted the theft to change how the player reads familiar space. I made the rings optional on the way in. You can fly around them. On the way out they become the only holes in a moving wall of energy. The cost is a straight course, but it gives the player a clear look at several layers of the canyon and a chance to line up the next turn.

## Who builds what
I chose two Sol high-effort artists for the hero models and the reef, and Sol medium for the Web Audio score. I kept the route, water, architecture, camera, interface, controls, timing and integration together so I could revise the whole game around what I saw on screen. The price of parallel work was specifying the size of every opening, lighting and coordinate system up front.

## Local delivery
I used Three.js for perspective, geometry, materials and instancing. I kept the rendering modules, fonts and licenses local to avoid network timing affecting the first dive. A static HTTP server is required for the module imports. I checked a full keyboard run and a fresh restart on the served build.

## The sub has a face
My first title shot looked like a big blue window. I turned the craft until the yellow flank, prop housing and fins read as one silhouette, painted a scallop on the side, and added a blinking pair of lights behind the glass. They cost a little shader work, but gave the player a recognizable companion. I kept the stern clear of those details so the propeller and carried pearl are easy to see in motion.

## Seeing and steering
The standard chase camera put the sub directly over the prize, even when the pickup prompt said I was lined up. I moved the camera over one shoulder at the shrine, kept the steering axes fixed, and added a direction cue for arriving off center. In the next capture I could see the pearl, the open clam and the sub together. The trade-off is a brief change in perspective just before the turn.

## What a shell buys
I let players boost without a fuel limit on the way in. Racing through the centers earns points and stores up to six seconds of slow time. The same key slows the current on the return while steering stays responsive. In the test that held a straight line I lost all three hull points. I added a checkpoint at the theft so the next attempt starts with the shells and charge the player earned, without asking them to repeat the approach.

## What to draw
The first fog pass nearly erased the first gold target. I let distant rings fade separately, then baked the fixed lighting into cliff colors, reduced small mesh detail and culled distant schools. The opening view went from roughly 124,000 triangles to 67,000 in the renderer counters. I also let the game lower canvas resolution when frames run long. Text stays sharp, while fine coral detail softens on a slow machine.
