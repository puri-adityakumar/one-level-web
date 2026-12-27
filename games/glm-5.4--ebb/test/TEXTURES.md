# EBB procedural texture pack — `src/world/textures.js`

Everything is generated at runtime on 2D canvases / typed arrays: no image files, no library besides
three.js (r0.188). Every repeating texture tiles seamlessly, every function is cached (same arguments →
the same texture object), and the whole pack is deterministic for a given seed.

**Test:** `node test/textures.test.cjs` (from `game/`, exit code 0 = every check passed). It prints the
statistics table below and writes a labelled contact sheet to `test/textures-sheet.png` (680×2188 px:
each row one texture; columns = albedo, normal, roughness, AO, and the albedo repeated 2×2 to show seams).
Neither the author of the pack nor the lead can view images, so everything below is measured, not eyeballed.

## Quick start

```js
import * as TX from './textures.js';

const pack = TX.generateAll();               // warm up once; returns every texture (see API)
const wall = TX.stoneWall();                 // same objects as pack.stoneWall (cached)
const floor = new THREE.MeshStandardMaterial({
  map: floorTex.map, normalMap: floorTex.normalMap, roughnessMap: floorTex.roughnessMap,
  roughness: 1, metalness: 0,                  // roughness comes from the map: keep the factor at 1
  aoMap: floorTex.aoMap, aoMapIntensity: 0.9, // optional (uses the default uv set)
});
```

**Textures are shared, so clone before you set `repeat`/`offset`.** `stoneWall()` returns the same
texture objects to every caller; setting `map.repeat` on them changes every material that uses them
(e.g. a wall and a dark-stone variant, or rock and terrain). A clone shares the canvas but has its own
UV transform and GPU copy:

```js
function tiled(set, tilesX, tilesY = tilesX) {        // per-surface copies with their own repeat
  const out = {};
  for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) {
    if (!set[k]) continue;
    const t = set[k].clone();                         // shares the canvas, uploads once
    t.repeat.set(tilesX, tilesY);
    out[k] = t;
  }
  return out;
}
```

Tile sizes used while tuning (one tile covers): walls / columns **2.5 m**, flagstones **3 m**, rock **8 m**.
Suggested for the rest: wood 2 m (planks roughly 30–60 cm wide), shingle 1.6 m (large pebbles 7–9 cm,
small ones 2–3 cm), plaster 3 m, bronze 0.8 m (hammer dimples about 10 cm apart), iron 0.6 m,
caustics 3–6 m, foam 2–4 m.

## API

| Function | Arguments (defaults) | Returns | Size | Notes |
|---|---|---|---|---|
| `stoneWall({ size=512, seed=11, moss=0.35 })` | `moss` 0..1 | `{ map, normalMap, roughnessMap, aoMap }` | size² | 4–5 courses, staggered joints |
| `columnStone({ size=512, seed=23 })` | | `{ map, normalMap, roughnessMap, aoMap }` | size² | 3 drums per tile (u wraps around the column) |
| `flagstones({ size=512, seed=31 })` | | `{ map, normalMap, roughnessMap, aoMap }` | size² | 9 polygonal stones, puddles |
| `rock({ size=512, seed=41 })` | | `{ map, normalMap, roughnessMap, aoMap }` | size² | slate, strata, cracks |
| `shingle({ size=512, seed=51 })` | | `{ map, normalMap, roughnessMap }` | size² | ~400 large + up to ~1600 small pebbles |
| `wood({ size=512, seed=61 })` | | `{ map, normalMap, roughnessMap }` | size² | 4–6 vertical planks, 2 nails each |
| `iron({ size=256, seed=71 })` | | `{ map, normalMap, roughnessMap }` | size² | rust patches, pitting |
| `bronze({ size=256, seed=81 })` | | `{ map, normalMap, roughnessMap }` | size² | hammered, tarnish, verdigris |
| `plaster({ size=512, seed=91 })` | | `{ map, normalMap, roughnessMap }` | size² | mottled, hairline cracks, stains |
| `glyphAtlas()` | | `CanvasTexture` 1024×512 | 4×2 cells of 256² | white glyphs, alpha mask |
| `GLYPH_UV` (exported constant) | | `{ tide, moon, spiral, chevron, ripple, gate, eye, ladder }` | | each `[u0, vTop, u1, vBottom]` |
| `caustics({ size=256, seed=101 })` | | `DataTexture` (R=G=B=intensity, A=255) | size² | mipmapped, linear |
| `noiseRGBA({ size=256, seed=111 })` | | `DataTexture` RGBA, 4 independent uniform channels | size² | no mipmaps, linear |
| `softSprite({ size=128 })` | | `CanvasTexture`, white, alpha = 1 − smoothstep(r) | size² | radial falloff |
| `flameSprite({ size=128 })` | | `CanvasTexture`, white, alpha | size² | teardrop, pointed top, wide base |
| `bubbleSprite({ size=64 })` | | `CanvasTexture`, white, alpha | size² | ring + upper-left highlight |
| `foam({ size=256, seed=121 })` | | `CanvasTexture`, white RGB, mask in **alpha** | size² | tileable lace |
| `generateAll()` | | object with all of the above + `GLYPH_UV` | | uses the same cache |

Pass a different `seed` (or `moss`) to get an independent variant. Sizes should be powers of two
(mipmaps).

### Texture settings (checked by the test for every texture)

- `wrapS = wrapT = RepeatWrapping`, `anisotropy = 8`, `magFilter = LinearFilter`.
- Color maps (all `map`s, the glyph atlas, sprites, foam): `colorSpace = SRGBColorSpace`.
- Normal, roughness and AO maps: `NoColorSpace`. Mipmaps on, `minFilter = LinearMipmapLinearFilter`.
- `caustics`: mipmaps on (it is minified over large areas), `NoColorSpace` — values are linear.
- `noiseRGBA`: `LinearFilter`, `generateMipmaps = false`, `NoColorSpace`.
- Canvas textures keep three.js's default `flipY = true`: a canvas drawn upright is displayed upright.

### Channel conventions

- **Roughness map**: the value is in **G** (three.js reads the green channel); R and B hold the same
  gray value so the map can be viewed directly.
- **AO map**: the value is in **R** (three.js reads red). `aoMap.channel = 0`, i.e. the default `uv` set.
- **Normal maps**: tangent space, three.js default (OpenGL convention, **+Y up**).
  `n = normalize(−dh/dx · s, +dh/dyDown · s, 1)` where `yDown` is the canvas direction. So the **left flank
  of a bump points −X, its top flank points +Y**, and a bump lit from the upper-left is bright on its
  upper-left side. Verified on the real textures: on the stone wall the upper block's lower flank has mean
  ny = −0.31 (points down), the lower block's upper flank ny = +0.30 (points up), the right block's left
  flank nx = −0.21 (points −X), the left block's right flank nx = +0.22. On the shingle, nx anti-correlates
  with the albedo's x-gradient (−3.54) and ny correlates with the y-gradient (+3.52), as domes require.
  Every normal map has unit length (mean 1.000–1.001), no invalid pixels, and a mean within 0.04 of (0, 0, 1).
- **Foam**: RGB is pure white and the mask is in **alpha**. Use it as `map` with `transparent: true`
  (or `alphaTest`) or as a custom shader sampler. Do **not** assign it to `alphaMap`: three.js reads the
  *green* channel for `alphaMap`, which is white everywhere.
- **Caustics**: intensity in R, G and B (A = 255). Sampling one channel gives the pattern; sampling two
  scales and multiplying (as a custom shader can) gives the familiar interference look. Additive use:
  multiply the sampled value into the lit colour; do not rely on the texture's alpha.
- **Glyph atlas**: pure white with the glyph shape in alpha (stroke ≈ 20 px, round caps/joins, 30 px empty
  margins). `glyphs.js` uses the alpha channel directly; tint with a material colour or an instanced attribute.

### Glyph atlas layout and `GLYPH_UV`

Canvas cells are 256×256 in a 4×2 grid; `(col, row)` is the pixel rectangle
`[col·256, row·256, 256, 256]` with **row 0 at the top** of the canvas. Order: top row `tide, moon, spiral,
chevron`; bottom row `ripple, gate, eye, ladder`.

`GLYPH_UV[name] = [u0, vTop, u1, vBottom]` is the same cell in three.js UV space with v up (canvas
textures are uploaded with `flipY = true`, so the canvas top row is v = 1). For a `PlaneGeometry` with
default UVs:

```js
const [u0, vTop, u1, vBottom] = TX.GLYPH_UV.eye;
const tex = TX.glyphAtlas().clone();          // own UV transform (the atlas itself is shared)
tex.repeat.set(u1 - u0, vTop - vBottom);      // 0.25, 0.5
tex.offset.set(u0, vBottom);                  // bottom-left corner of the cell
const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, color: 0x9fe8ff, blending: THREE.AdditiveBlending, depthWrite: false });
```

The test renders each cell this way with a real WebGL renderer and compares it with the canvas cell:
correlation with the upright cell is ≥ 0.995 for all eight glyphs (a vertically flipped comparison
scores 0.02 for tide, 0.43 for chevron, 0.57 for spiral — so the mapping is proven, not assumed).
`ripple`, `eye` and `ladder` are symmetric top-to-bottom by design.

## Measured statistics

Printed by the test (this table from one run; timings depend on machine load, see below).

| texture | size | mean sRGB luminance | std | mean R,G,B | min | max | seam col | seam row | normal mean x,y,z | normal length | mean tilt (max) | roughness | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| stoneWall | 512 | 0.456 | 0.052 | 0.47, 0.46, 0.40 | 0.214 | 0.605 | 1.09 | 0.75 | 0.000, 0.000, 0.991 | 1.000 | 3.4° (45°) | 0.72–0.95 | 236 |
| columnStone | 512 | 0.484 | 0.041 | 0.52, 0.48, 0.42 | 0.257 | 0.564 | 1.01 | 0.87 | 0.000, 0.000, 0.998 | 1.000 | 1.3° (32°) | 0.73–0.94 | 160 |
| flagstones | 512 | 0.453 | 0.083 | 0.46, 0.45, 0.42 | 0.106 | 0.561 | 0.90 | 1.30 | 0.000, 0.000, 0.990 | 1.000 | 2.9° (49°) | 0.45–0.91 | 221 |
| rock | 512 | 0.331 | 0.075 | 0.31, 0.33, 0.37 | 0.093 | 0.492 | 0.69 | 0.93 | 0.000, 0.000, 0.993 | 1.000 | 5.0° (36°) | 0.75–0.91 | 178 |
| shingle | 512 | 0.277 | 0.144 | 0.28, 0.28, 0.29 | 0.075 | 0.635 | 0.87 | 1.01 | 0.001, 0.001, 0.962 | 1.000 | 12.5° (47°) | 0.42–0.90 | 110 |
| wood | 512 | 0.211 | 0.041 | 0.27, 0.20, 0.14 | 0.071 | 0.481 | 0.94 | 0.01 | 0.000, 0.000, 0.990 | 1.001 | 3.8° (47°) | 0.55–0.95 | 169 |
| iron | 256 | 0.213 | 0.026 | 0.25, 0.20, 0.18 | 0.129 | 0.294 | 0.28 | 0.08 | 0.000, 0.000, 0.994 | 1.000 | 2.5° (57°) | 0.41–0.96 | 44 |
| bronze | 256 | 0.442 | 0.050 | 0.53, 0.44, 0.24 | 0.317 | 0.543 | 0.22 | 0.34 | 0.000, 0.000, 1.000 | 1.001 | 2.8° (8°) | 0.30–0.85 | 86 |
| plaster | 512 | 0.669 | 0.036 | 0.70, 0.67, 0.60 | 0.385 | 0.750 | 0.05 | 0.18 | 0.000, 0.000, 1.000 | 1.000 | 0.4° (13°) | 0.77–0.95 | 195 |
| caustics (R) | 256 | 0.273 | 0.243 | gray | 0.000 | 1.000 | 1.22 | 1.42 | – | – | – | – | 65 |
| foam (alpha) | 256 | 0.269 | – | white | 0.000 | 1.000 | 0.37 | 0.36 | – | – | – | – | 58 |
| softSprite (alpha) | 128 | 0.236 | – | white | centre 1.000 | corner 0.000 | – | monotone | – | – | – | – | 6 |
| flameSprite (alpha) | 128 | – | – | white | top w 16 px | bottom w 40 px | – | centroid y 0.59 | – | – | – | – | 10 |
| bubbleSprite (alpha) | 64 | – | – | white | centre 0.071 | ring 0.62 | – | highlight 1.0 | – | – | – | – | 4 |
| noiseRGBA | 256 | 0.499/0.500/0.498/0.499 | 0.289 ×4 | 4 channels | 0 | 1 | – | – | – | – | – | – | 8 |
| glyphAtlas | 1024×512 | coverage per cell 12–32 % | – | white | – | – | – | – | – | – | – | – | 1 |

Reading the table:

- **Seam error** = mean |last column − first column| ÷ mean |neighbouring columns| (same for rows); it must be
  < 1.6 for every colour map, and the test also requires it for every normal map (worst case: flagstones
  rows 1.30). ≈ 1.0 means the tile edge looks like any other pixel pair. Values far below 1 (wood rows,
  plaster) happen on fields that are almost constant in that direction.
- **Stone albedo**: mean sRGB luminance 0.45–0.48 for the three chapel stones (spec: 0.42–0.58). Mortar
  (darkest 3 % of the wall) 0.30 (spec 0.25–0.35). No texture contains pure black or white.
- **stoneWall**: roughness 0.72–0.95. Damp stains (roughness < 0.78, 10.8 % of the area) are darker
  (0.434) than dry faces (0.489). Moss coverage scales with `moss`: 0 % → 7 % → 43 % green pixels for
  `moss` 0 / 0.35 / 1.
- **flagstones**: puddles cover 8.7 % with roughness 0.45 and luminance 0.345 against 0.468 for dry stone.
- **noiseRGBA**: each channel uniform (mean 0.50, std 0.289 = 1/√12), channel correlations < 0.02.
- **sprites**: `softSprite` centre alpha 1, corners 0, non-increasing along 32 radii; `flameSprite` is
  40 px wide in its lower third against 16 px in the upper third, pointed on the centre column, with its
  bright mass below centre; `bubbleSprite` has a continuous ring (min alpha 0.62 around) and a highlight
  of alpha 1.0 at the upper left.
- **Generation time**: `generateAll()` on a fresh module measured **1.2 s** in the quietest window and
  **1.9–2.9 s** while other processes were busy on this shared machine (the same 64-px sprite took 2–48 ms
  from run to run, so wall-clock here varies about two-fold with CPU contention). The test runs it on
  three fresh modules, prints all three times and applies the 3.0 s limit to the fastest. The per-texture
  column above is one such loaded run.

## Visual intent

- **stoneWall** — Big warm-grey limestone ashlar: 4–5 uneven courses, staggered vertical joints, dark recessed
  mortar. Block-to-block tone shifts, chipped corners, damp stains and green-grey moss/barnacles collecting
  in the joints. At night it should read as old, slightly wet masonry with soft highlights on block edges.
- **columnStone** — Same limestone as the walls but as three stacked drums with tight horizontal joints, long
  vertical weathering streaks and almost no moss. Smoother and calmer than the wall so columns read as turned
  stone rather than rubble.
- **flagstones** — Grey chapel floor of nine large irregular polygonal slabs separated by narrow dark gaps.
  Worn, slightly dished tops; darker, glossy puddles (roughness 0.45) sit in hollows and make the floor
  reflect torches.
- **rock** — Dark slate-blue cliff: wavy horizontal strata in stepped layers of slightly different tone, fbm
  mottling, sparse thin cracks, darker crevices. A stronger normal map so raking moonlight shows the layers.
- **shingle** — Beach of hundreds of gray-blue pebbles (some warmer brown-grey) with dark gaps between them.
  A broad darker, less rough "wet band" where the tide has been. Dome-shaped pebbles in the normal map.
- **wood** — Old dark oak: 4–6 vertical planks of different tone, wavy vertical grain lines of varying width
  and darkness, tiny fibre, two iron nail heads per plank with a rust halo. Slightly glossy where worn.
- **iron** — Dark, cold iron with orange-brown rust patches and fine pits. Smooth-ish bare metal, very rough
  rust. Meant for grates, brackets, chains and nail heads.
- **bronze** — Tarnished gold-bronze with shallow hammer dimples: polished bright dome centres, darker dull
  tarnish between them, green verdigris in the seams and hollows. For the bell and the pearl stand.
- **plaster** — Pale warm lime plaster for the vault: soft cloudy mottling, a few hairline cracks, yellow-brown
  water stains with darker rims where the roof leaks.
- **glyphAtlas** — Eight white carved signs in a 4×2 sheet: tide line, crescent moon, spiral, upward chevrons,
  ripples, a notched "moon gate" ring with a centre dot, an open eye, and a ladder. Strokes ~20 px with rounded
  ends, meant to be tinted and made to glow.
- **caustics** — A tileable net of thin bright lines surrounding dark cells, like sunlight focused on a
  flooded floor. Gray intensity, mean 0.27, to be scrolled and added underwater.
- **noiseRGBA** — Pure static in four independent channels for particle randomisation (per-particle phase,
  speed, lifetime, choice).
- **softSprite** — A plain round glow: opaque at the centre, fading smoothly to nothing at the circle's edge.
  For halos, points of light and soft particles.
- **flameSprite** — A candle-flame silhouette: pointed at the top, rounded and widest just below the middle,
  bright core fading to transparent edges. White, to be tinted orange/yellow and jittered.
- **bubbleSprite** — A small soap-bubble ring with a faint interior and a bright highlight at the upper left.
- **foam** — Lacy white foam webs with holes between them (mask in alpha), paler and thinner at the edges of
  each blotch. For the waterline and splash rings.

## How it is built (for whoever tunes it)

- **Periodic value noise**: lattice of random values, quintic interpolation, wrapped with modulo. fbm sums
  octaves at 2× frequency and 0.5 amplitude. Smooth octaves are evaluated at half resolution and bilinearly
  upsampled in one shared pass per texture; a Voronoi (`F1`, `F2`) gives polygonal cells, cracks and pits.
- **Seam rule learned the hard way**: any high-contrast feature that lies exactly on the tile edge (a mortar
  joint, a plank gap) makes the seam metric explode even though the texture is perfectly periodic. So the tile
  boundary always crosses a calm area: the middle of a block course, a drum, a plank; the wood's "single
  block" courses hide a hairline joint inside the tile.
- **Albedo**: base colours are defined in sRGB, per-block tone (±12 %) and hue drift are applied in linear
  light and converted back; fine grain and stains are multiplied in sRGB (small factors).
- **Roughness / AO**: constant ranges per material with noise variation; damp and wet patches lower roughness.
- Large scratch arrays are recycled between generators; results are deterministic for a given seed.

## Caveats

- Timing on this machine depends strongly on what else is running (see above). The 3.0 s budget was met in
  every run, but the margin ranged from about 60 % in a quiet window to under 10 % (2.86 s measured) while
  other processes were busy. The pack itself is single-threaded; a 2× slower machine would need about 2.4 s.
- `anisotropy = 8` is clamped by the renderer to its maximum at upload time.
- The normal-map "tilt" numbers are averages; isolated pixels at crack or pit edges reach 45–57°.
- All quality judgements here are numeric. The contact sheet exists for a human to confirm the look.
