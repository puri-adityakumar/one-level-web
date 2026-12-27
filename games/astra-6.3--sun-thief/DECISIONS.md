# Sun Thief

I wanted the player to recognize the starting gate from far above it. I chose a long rising chain of small shrines, with a camera that always looks along the route. I give up free exploration to make left and right reliable on narrow landings.

For the return journey I took away the ground. I want the player to look *through* the same space they just crossed, reading a line of wind rings in two axes. This costs a second movement model and a teaching beat halfway through. I kept the two halves on the same keys.

I worked solo. I chose local Three.js, my own geometry, and synthesized sound. I wanted to match the world and the effects to one changing palette, and I wanted a double-click launch with no asset server. That means spending more of the budget on silhouettes, lighting and animation. The field guide was enough research for the initial design.

The first software-rendered title used about 370,000 triangles and ran at less than one frame a second here. Halving resolution alone didn't solve it. I replaced roof trim cylinders with strips and thinned the distant trees and clouds. At 88,000 triangles the view already read better. The cost was a few very angular clouds and a thinner horizon, which I want to soften.

My first double jump from the gate went right over the first bridge. I want a newcomer to be able to learn the air jump before I force a diagonal. I'll make the first landing longer and supply a landing marker. The price is a gentler first stretch.

I extended the first bridge from six to nine units, made a held jump trigger a second push near the apex, and kept the manual air jump for precision. This trades some timing difficulty for steering. I could get all 13 seals with either input. I also let players keep collected seals on a fall so they can risk an outside line.

My first flight camera centered the fox on top of the very ring I needed to see. I raised and pulled back the camera, then added a turquoise inner rim when the current glide line will pass through the next ring. A higher view makes the fox slightly smaller. It let me see a turn beyond the current ring and still judge height. I left the ring quota at five of nine, with all nine counting toward a perfect run.

I baked the static shadows onto each landing and added a simpler set of distant silhouettes for slow rendering. This gives up detail and can make changes in scenery visible as you approach. The opening gameplay view in that mode measured about 25,000 triangles. Software rendering here was still slow. I checked the first jump on the real browser clock, then replayed timed keyboard events with a controlled frame clock for the full route. Both a failed flight followed by a retry and a clean run led to the ending.
