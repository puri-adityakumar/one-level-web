// Assembles the whole place: terrain, chapel, sky, lights, water, glyphs, particles, pearl.
// Shared by the game and by the visual test harness so both see exactly the same world.
import * as THREE from 'three';
import { createSky, LIGHT_DIR, MOON_DIR } from './sky.js';
import { createWater } from './water.js';
import { buildTerrain } from './terrain.js';
import { buildLevel, L, COLUMN_TOP } from './level.js';
import { createFX } from './fx.js';
import { createGlyphs } from './glyphs.js';
import { createPearl } from './pearl.js';

export const FOG_AIR = { color: new THREE.Color(0.035, 0.06, 0.09), density: 0.0125 };
export const FOG_WATER = { color: new THREE.Color(0.02, 0.1, 0.11), density: 0.075 };

const G_flood = (level) => level._flooding === true;
export function buildWorld(engine, M) {
  const { scene, vmScene, camera } = engine;
  const w = { time: 0, waterY: L.seaLow, underwater: false, flood: 0 };
  scene.fog = new THREE.FogExp2(FOG_AIR.color.clone(), FOG_AIR.density);

  const sky = createSky(); scene.add(sky.mesh);
  w.sky = sky;

  const terrain = buildTerrain(M); scene.add(terrain.group);
  w.terrain = terrain;
  const level = buildLevel(M, scene); scene.add(level.group);
  w.level = level;

  // ---- lights ----
  const moon = new THREE.DirectionalLight(new THREE.Color(0.62, 0.74, 1.0), 2.3);
  moon.position.copy(LIGHT_DIR).multiplyScalar(140);
  moon.castShadow = true;
  moon.shadow.mapSize.set(4096, 4096);
  const sc = moon.shadow.camera;
  sc.left = -62; sc.right = 62; sc.top = 62; sc.bottom = -62; sc.near = 40; sc.far = 260;
  moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.06;
  moon.target.position.set(0, 0, -6);
  scene.add(moon); scene.add(moon.target);
  w.moon = moon;
  const hemi = new THREE.HemisphereLight(new THREE.Color(0.3, 0.4, 0.62), new THREE.Color(0.2, 0.15, 0.11), 1.55);
  scene.add(hemi);
  w.hemi = hemi;
  // faint cool bounce inside the vault so shadows keep some form
  const fill = new THREE.PointLight(0x4a6a9a, 18, 70, 1.5); fill.position.set(0, 12.2, -8); scene.add(fill);
  w.fill = fill;

  // ---- water ----
  const water = createWater(M.noise); scene.add(water.mesh); scene.add(water.interior);
  water.setHeight(w.waterY);
  w.water = water;

  // ---- glyphs ----
  const glyphs = createGlyphs(M.glyphAtlas);
  const g = glyphs;
  // tide lines along both aisles, the tunnel and the columns
  for (let z = -29; z <= 12.5; z += 2.2) { g.add('tide', -10.94, 2.3, z, 'e', 1.9, { range: 7 }); g.add('tide', 10.94, 2.3, z + 1.1, 'w', 1.9, { range: 7 }); }
  for (let z = -37; z <= -31; z += 2.2) { g.add('tide', -1.84, 2.1, z, 'e', 1.7, { range: 7 }); g.add('tide', 1.84, 2.1, z + 1.1, 'w', 1.7, { range: 7 }); }
  for (const c of L.columns) g.add('tide', c.x - Math.sign(c.x) * 0.84, 2.1, c.z, c.x < 0 ? 'e' : 'w', 1.1, { range: 6 });
  g.add('tide', 0, 4.45, L.hall.z0 + 0.02, 'n', 1.9, { range: 6 }); // over the west door
  // ladder marks beside the west door: the way you came
  for (const s of [-1, 1]) g.add('ladder', s * 2.9, 2.0, L.hall.z0 + 0.02, 'n', 1.3, { range: 6 });
  // moon trail: up the east wall to the cornice and around the gate
  const eastFace = L.hall.z1 - 0.02;
  for (const [x, y] of [[-3.4, 0.9], [3.4, 0.9], [-3.1, 2.1], [3.1, 2.1], [-2.7, 3.3], [2.7, 3.3], [-2.3, 4.4], [2.3, 4.4]]) g.add('chevron', x, y, eastFace, 's', 0.95, { range: 8 });
  for (const x of [-4.6, 4.6]) g.add('gate', x, 4.72, L.cornice.z0 - 0.02, 's', 1.0, { range: 8 });
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; g.add('moon', Math.cos(a) * 2.75, L.gate.y + Math.sin(a) * 2.75, L.gate.z - 0.02, 's', 0.7, { roll: -a, range: 9, silent: i % 2 === 1 }); }
  w.doorGlyphs = [-2.2, 0, 2.2].map((x) => g.add('chevron', x, L.gate.y - 0.2, L.gate.z - 0.03, 's', 0.9, { range: 9, silent: true })); // on the door itself; they rise with it
  // on the north loft, which bridges to the cornice
  for (const z of [8, 11.4]) g.add('chevron', level.loftNE.x0 - 0.02, 4.25, z, 'w', 1.0, { range: 7 });
  // up the shaft, following the stair
  for (let i = 0; i < 5; i++) { const y = 6.8 + i * 3.1; const a = i * 2.1; const sx = Math.cos(a) > 0 ? 1 : -1; g.add('moon', sx * (L.shaft.x1 - 0.02), y, L.shaft.newel.z + Math.sin(a) * 1.1, sx > 0 ? 'w' : 'e', 0.75, { roll: sx * Math.PI / 2, range: 7, silent: true }); }
  // spirals: the pit, the grate and the whole siphon
  g.add('spiral', L.pit.x0 + 0.02, -1.2, 5.0, 'e', 1.0, { range: 6 }); g.add('spiral', L.pit.x1 - 0.02, -1.2, 5.0, 'w', 1.0, { range: 6 });
  for (const x of [-1.95, 1.95]) g.add('spiral', x, -1.9, L.pit.z1 - 0.03, 's', 0.8, { range: 6 });
  g.add('ripple', 0, L.pit.y + 0.012, 5.0, 'up', 2.4, { range: 6 });
  for (let z = 8.5; z < 35; z += 3.2) { const yc = siphonY(z); g.add('spiral', -1.28, yc + 0.35, z, 'e', 0.8, { range: 5.5, silent: z % 6.4 > 3 }); g.add('spiral', 1.28, yc + 0.35, z + 1.6, 'w', 0.8, { range: 5.5, silent: true }); }
  g.add('ripple', 0, 4.2, 35.5, 'down', 1.6, { range: 6, silent: true });
  // the eye under the bell and the seal over the portal
  g.add('eye', 0, 0.012, -8.5, 'up', 3.2, { range: 8 });
  g.add('gate', 0, 4.45, L.tunnel.z0 - 0.47, 's', 1.3, { range: 6, silent: true });
  scene.add(glyphs.build());
  w.glyphs = glyphs;

  // ---- particles ----
  const fx = createFX(M); scene.add(fx.group);
  w.fx = fx;

  // ---- pearl ----
  const pearl = createPearl(M); scene.add(pearl.world); vmScene.add(pearl.vm);
  pearl.showWorld(new THREE.Vector3(L.pearlHome.x, L.pearlHome.y, L.pearlHome.z));
  w.pearl = pearl;
  vmScene.add(new THREE.AmbientLight(0x30404c, 0.5));
  w.pearlState = 'stand';

  // ---- continuous emitters ----
  const H = L.hall;
  w.update = (dt, camPos, eye) => {
    w.time += dt;
    sky.mesh.position.copy(camPos);
    sky.uniforms.uTime.value = w.time;
    water.update(w.time, camPos, w.flood);
    M.shared.uTime.value = w.time;
    M.shared.uWaterY.value = w.waterY;
    // torches: flicker, embers, and drowning
    for (const t of level.torches) {
      if (t.lit) {
        const f = 0.82 + Math.sin(w.time * 13 + t.phase) * 0.1 + Math.sin(w.time * 29 + t.phase * 3) * 0.08;
        t.light.intensity = t.base * f;
        t.flame.scale.set(0.9 + f * 0.2, 0.85 + f * 0.3, 1);
        if (Math.random() < dt * 2.5) fx.ember(t.pos.x, t.pos.y + 0.1, t.pos.z);
        level._flooding = w.waterY > L.seaLow + 0.01;
    if (w.waterY > t.pos.y - 0.12) { t.lit = false; t.outAt = w.time; fx.steam(t.pos.x, t.pos.y, t.pos.z, 14); if (w.onTorchOut) w.onTorchOut(t); }
      } else if (t.light.intensity > 0) { t.light.intensity = Math.max(0, t.light.intensity - dt * t.base * 3); t.flame.visible = false; }
    }
    if (level.lampFlame.visible) { const f = 0.9 + Math.sin(w.time * 11) * 0.1; level.lamp.intensity = 9 * f; if (w.waterY > level.lamp.position.y - 0.2) { level.lampFlame.visible = false; level.lamp.intensity = 0; } }
    // as torches drown the room loses its fill: the pearl becomes the light
    { let lit = 0, tot = 0; for (const t of level.torches) { tot++; if (t.lit) lit++; } const gone = G_flood(level) ? (tot - lit) / tot : 0; const k = 1 - Math.exp(-dt * 0.7); hemi.intensity += ((1.55 - 0.95 * gone) - hemi.intensity) * k; fill.intensity += ((18 - 12 * gone) - fill.intensity) * k; }
    // drips in the hall
    w.dripT = (w.dripT || 0) - dt;
    if (w.dripT < 0) { w.dripT = 0.25 + Math.random() * 0.6; const x = (Math.random() - 0.5) * 20, z = H.z0 + 2 + Math.random() * (H.z1 - H.z0 - 4); fx.drip(x, H.ceil - 0.2, z); w.lastDrip = { x, z }; }
    // motes drifting in the moonbeams
    if (Math.random() < dt * 14) { const wz = [-20, -12, -4, 4][Math.floor(Math.random() * 4)]; const t = Math.random() * 12; fx.mote(t * 0.42, 13.5 - t * 0.8, wz + t * 0.42, 6); }
    // grate spray and bubbles while the flood is young
    w.grateRate = w.waterY > L.pit.y ? (w.waterY < 0.6 ? 38 : w.waterY < 2 ? 8 : 0) : 0;
    for (let i = 0; i < w.grateRate * dt; i++) { fx.spray(0, L.pit.y + 0.4, L.pit.z1 - 0.4, 0.8 + (0.6 - Math.max(0, w.waterY)) * 0.5); if (Math.random() < 0.5) fx.bubble((Math.random() - 0.5) * 1.2, w.waterY - 0.3, L.pit.z1 - 0.6, 0.05 + Math.random() * 0.06, 0.5); }
    if (w.waterY > -1 && w.waterY < 3 && Math.random() < dt * 10) fx.bubble((Math.random() - 0.5) * 5, w.waterY - 0.2, 3.5 + Math.random() * 3, 0.06, 0.3);
    // glyph glow
    const sources = w.pearlSources();
    glyphs.update(dt, sources, w.glyphAwakeAt, w.time, (gl) => w.onGlyph && w.onGlyph(gl));
    pearl.pulse(w.time, 0);
    fx.update(dt, w.pixelScale || 300);
  };
  w.siphonPoint = null;
  return w;
}

// centre height of the siphon at a given z (mirrors the curve in level.js)
export function siphonY(z) {
  if (z <= 13) return -2.0;
  if (z <= 17.5) return -2.0 - (z - 13) * (0.9 / 4.5);
  if (z <= 21.5) return -2.9 - (z - 17.5) * (0.9 / 4);
  if (z <= 25.5) return -3.8;
  if (z <= 31.5) return -3.8 + (z - 25.5) * (3.4 / 6);
  return -0.4 + (z - 31.5) * (3.3 / 4.7);
}
