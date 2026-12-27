// Physics-only reachability on the real level colliders (no rendering): each climb the design relies on.
// Run from game/: node test/reach.mjs
import * as THREE from 'three';
import { createWorld, box, cylinder, heightfield, resolveCapsule, makeContactOut } from '../src/core/collision.js';
const out = makeContactOut();
import { createPlayer } from '../src/core/player.js';
import { buildLevel, L } from '../src/world/level.js';
import { buildTerrain } from '../src/world/terrain.js';

// the level builds meshes alongside colliders; plain materials are enough without a renderer
const fakeM = { wall: new THREE.MeshBasicMaterial(), column: new THREE.MeshBasicMaterial(), floor: new THREE.MeshBasicMaterial(), wood: new THREE.MeshBasicMaterial(), iron: new THREE.MeshBasicMaterial(), bronze: new THREE.MeshBasicMaterial(), darkStone: new THREE.MeshBasicMaterial(), plaster: new THREE.MeshBasicMaterial(), flame: null, soft: null, wet() {} };
const level = buildLevel(fakeM, new THREE.Scene());
const cw = createWorld({ cell: 4 });
const terrain = buildTerrain(fakeM);
for (const d of [...level.solids, ...terrain.solids]) {
  d.collider = d.kind === 'box'
    ? box({ x: d.cx - d.sx / 2, y: d.cy - d.sy / 2, z: d.cz - d.sz / 2 }, { x: d.cx + d.sx / 2, y: d.cy + d.sy / 2, z: d.cz + d.sz / 2 }, { yaw: d.yaw || 0, tag: d.tag, id: d.id })
    : cylinder(d.x, d.z, d.y0, d.y1, d.r, { tag: d.tag, id: d.id });
  cw.add(d.collider);
}
const hf = heightfield(level.heightfield.fn, level.heightfield.min, level.heightfield.max, { tag: 'terrain' });
cw.add(hf);
const boxes = level.interiorBoxes;
const inside = (p) => boxes.some((b) => p.x > b.min.x && p.x < b.max.x && p.y > b.min.y && p.y < b.max.y && p.z > b.min.z && p.z < b.max.z);
const player = createPlayer(cw, { filter: (c) => c !== hf || !inside(player.pos) });
const gateSolid = level.solids.find((d) => d.id === 'gateDoor'), grateSolid = level.solids.find((d) => d.id === 'grate');
const DT = 1 / 60;
const yawTo = (tx, tz) => Math.atan2(-(tx - player.pos.x), -(tz - player.pos.z));
const norm = (a) => Math.atan2(Math.sin(a), Math.cos(a));
let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };

// steer toward a point with W held; jump every `jumpEvery` seconds while `jump` is true
function goTo(tx, tz, { seconds = 30, jump = false, jumpNear = 1.7, tol = 0.6, pitch = null, stopWhen = null, sprint: sprintOpt = false } = {}) {
  // steers toward a point with forward held; when `jump`, it runs up and jumps at the edge like a person would
  const t0 = player.time;
  while (player.time - t0 < seconds) {
    const s = player.pos, d = Math.hypot(s.x - tx, s.z - tz);
    if (stopWhen && stopWhen(s)) return true;
    if (d < tol && !jump) return true;
    const want = yawTo(tx, tz), err = norm(want - player.yaw); // steering is applied directly: this tests geometry, not input mapping
    player.yaw += Math.sign(err) * Math.min(Math.abs(err), 2.2 * DT);
    player.pitch = pitch ? pitch(s) : 0;
    const doJump = jump && player.grounded && d < jumpNear;
    player.update(DT, { move: { x: 0, y: 1 }, jump, jumpPressed: doJump, sprint: !!sprintOpt }, { waterY: ENV.waterY, depthBreathMult: MULT });
    if (player.events.length) player.events.length = 0;
    if (!isFinite(s.x + s.y + s.z)) return false;
  }
  return false;
}
// short steps toward a point, for standing on a small stump without overshooting its rim
function creep(tx, tz, tol = 0.12) { for (let i = 0; i < 150; i++) { const d = Math.hypot(player.pos.x - tx, player.pos.z - tz); if (d < tol) return true; player.yaw = yawTo(tx, tz); player.update(DT, { move: { x: 0, y: i % 6 < 2 ? 1 : 0 } }, { waterY: ENV.waterY }); } return false; }
const MULT = (d) => (d < 3 ? 1 : d < 7 ? 1.4 : d < 12 ? 2.0 : 2.6);
// look along the siphon where it climbs
import { siphonY } from '../src/world/world.js';
const tubePitch = (s) => Math.atan2(siphonY(s.z + 1.5) - siphonY(s.z - 0.5), 2);
const ENV = { waterY: L.seaLow };
const y = () => +player.pos.y.toFixed(2), xz = () => `(${player.pos.x.toFixed(2)}, ${player.pos.z.toFixed(2)})`;

// 1. approach: beach -> tunnel -> hall, then around the pit to the altar on foot
player.teleport(L.start.x, level.heightfield.fn(L.start.x, L.start.z), L.start.z, { yaw: Math.PI, pitch: 0 });
ENV.waterY = L.seaLow;
let ok = true; for (const [tx, tz] of [[0.8, -45], [0, -40.6], [0, -34], [0, -27], [0, -12], [5.2, 0.5], [5.0, 5.4], [4.9, 7.8], [4.9, 8.4], [3.8, 8.8], [1.6, 10.0]]) { ok = goTo(tx, tz, { seconds: 40 }) && ok; }
check('approach to the altar on foot', player.grounded && player.pos.z > 8.8 && player.pos.y > 0.4, `${ok} at ${xz()} y=${y()}`);

// 2. cliff is solid: walk north into it away from the mouth
player.teleport(-14, level.heightfield.fn(-14, -47), -47, { yaw: Math.PI });
goTo(-14, -30, { seconds: 20 });
check('headland is not walkable through', player.pos.z < -36.5 && player.pos.y < 4, `stopped at ${xz()} y=${y()}`);

// 3. cornice mantle from the flood: reachable from about 4.4 m, not yet at 3.8 m
for (const w of [4.5, 3.8]) {
  ENV.waterY = w; player.teleport(2.4, w - 1.45, 11.6, { yaw: Math.PI, pitch: 0 });
  for (let i = 0; i < 120; i++) player.update(DT, { move: { x: 0, y: 0 } }, { waterY: w });
  player.teleport(2.4, w - 1.45, 11.6, { yaw: Math.PI, pitch: 0 });
  const reached = goTo(2.4, 13.0, { seconds: 12, jump: true, stopWhen: (q) => player.grounded && q.y > 4.9 });
  const on = player.grounded && Math.abs(player.pos.y - L.cornice.y) < 0.05 && player.pos.z > 12.5;
  check(`cornice from water at ${w} m (${w > 4.3 ? 'reachable' : 'out of reach'})`, w > 4.3 ? on : !on, `${reached} at ${xz()} y=${y()} mode=${player.mode}`);
}

// 4. dry route up the broken columns: dais -> S1 -> S2 -> S3 -> loft -> cornice
ENV.waterY = L.seaLow; player.teleport(2.8, 0.45, 11.6, { yaw: Math.PI });
{
  const stumps = level.stumps.slice(0, 5); let all = true;
  player.teleport(3.0, 0.45, 11.2, { yaw: Math.PI });
  let prev = null;
  for (const s of stumps) {
    if (prev) { // like a person: stand near the rim that faces the next stump, jump and lean into it; the mantle does the rest
      const dl = Math.hypot(prev.x - s.x, prev.z - s.z), ux = (s.x - prev.x) / dl, uz = (s.z - prev.z) / dl;
      creep(prev.x + ux * 0.5, prev.z + uz * 0.5);
      player.yaw = yawTo(s.x, s.z);
      for (let i = 0; i < 70; i++) { player.update(DT, { move: { x: 0, y: i < 18 ? 1 : 0 }, jump: i < 25, jumpPressed: i === 0 }, { waterY: ENV.waterY }); if (player.grounded && player.pos.y > s.h - 0.08) break; }
    } else {
      goTo(s.x, s.z, { seconds: 7, jump: true, tol: 0.45, jumpNear: 1.25, stopWhen: (q) => player.grounded && q.y > s.h - 0.08 });
    }
    const on = player.grounded && Math.abs(player.pos.y - s.h) < 0.1; if (!on) all = false;
    console.log(`      stump top ${s.h}: ${on ? 'standing' : 'missed'} at ${xz()} y=${y()}`);
    prev = s;
  }
  // last stump to the loft
  { const s = prev; const dl = Math.hypot(6.6 - s.x, 6.9 - s.z), ux = (6.6 - s.x) / dl, uz = (6.9 - s.z) / dl; creep(s.x + ux * 0.5, s.z + uz * 0.5); player.yaw = yawTo(6.6, 6.9);
    for (let i = 0; i < 70; i++) { player.update(DT, { move: { x: 0, y: i < 22 ? 1 : 0 }, jump: i < 30, jumpPressed: i === 0 }, { waterY: ENV.waterY }); if (player.grounded && player.pos.y > 4.5) break; } }
  const loft = goTo(8.2, 9.5, { seconds: 8 });

  check('dry climb: five broken columns to the north loft', all && loft && Math.abs(player.pos.y - level.loftNE.y) < 0.06, `y=${y()} at ${xz()}`);
}
// 5. spiral stair: from the gate sill to the top step, pearl socketed (gate open)
cw.remove(gateSolid.collider); gateSolid.removed = true;
ENV.waterY = L.seaLow; player.teleport(0, 5.0, 14.6, { yaw: Math.PI });
{
  let top = false; const nz = L.shaft.newel.z;
  for (let k = 1; k < 50; k++) { const a = k * (Math.PI * 2 / 15) + Math.PI; goTo(Math.cos(a) * 1.05, nz + Math.sin(a) * 1.05, { seconds: 6, tol: 0.5 }); }
  const ys = y();
  // walk off the last step over the wall top onto the plateau
  const out = goTo(-0.3, 12.2, { seconds: 14 });
  check('spiral stair to the plateau', out && player.pos.y > 19.4, `top step y=${ys}, now ${xz()} y=${y()}`);
}
cw.add(gateSolid.collider); gateSolid.removed = false;

// 6. the dive: surface above the pit at 2.3 m, down through the grate, along the siphon, out to the terrace
{
  const w = 2.3; ENV.waterY = w; cw.remove(grateSolid.collider); grateSolid.removed = true;
  player.teleport(0, w - 1.45, 5.2, { yaw: Math.PI, pitch: -1.2 });
  let t = 0; while (t < 6 && player.pos.y > -2.6) { player.update(DT, { move: { x: 0, y: 1 }, down: true }, { waterY: w }); t += DT; }
  const depth = y();
  player.pitch = 0;
  const through = goTo(0, 9, { seconds: 10, tol: 1.0, pitch: tubePitch });
  const p1 = xz();
  let all = through; for (const z of [14, 20, 26, 31, 34, 36.4]) { const r = goTo(0, z, { seconds: 14, tol: 0.6, pitch: tubePitch }); if (!r) { const o = resolveCapsule(cw, player.pos, 0.35, 1.75, { filter: (c) => c !== hf || !inside(player.pos) }, out); console.log(`      stuck heading ${z}: y=${y()} at ${xz()} pitch=${player.pitch.toFixed(2)} touched ${[...o.touched].map((c) => c.type === 'box' ? `[${c.min.y.toFixed(2)}..${c.max.y.toFixed(2)} z ${c.min.z.toFixed(2)}..${c.max.z.toFixed(2)} x ${c.min.x.toFixed(2)}..${c.max.x.toFixed(2)}]` : c.type).join(' ')}`); } all = r && all; }
  const out = goTo(0, 39.2, { seconds: 12, tol: 1.0, pitch: () => 0.3 });
  check('dive through the siphon to the terrace', all && out, `depth ${depth}, grate ${through} at ${p1}, end ${xz()} y=${y()}`);
  cw.add(grateSolid.collider); grateSolid.removed = false;
}
// 7. terrace ledges to the crown with the sea low
{
  ENV.waterY = 2.3; player.teleport(0, 0.85, 39.2, { yaw: 0 });
  for (let i = 0; i < 60; i++) player.update(DT, { move: { x: 0, y: 0 } }, { waterY: 2.3 });
  let i0 = 0;
  for (const ld of terrain.ledges.concat([terrain.crown])) {
    if (i0++) { for (let i = 0; i < 15; i++) player.update(DT, { move: { x: 0, y: 0 } }, { waterY: 2.3 }); }
    goTo(ld.x, ld.z, { seconds: 9, jump: true, tol: 0.5, jumpNear: Math.hypot(ld.x - player.pos.x, ld.z - player.pos.z) - 1.9, stopWhen: (q) => player.grounded && q.y > ld.top - 0.08 });
    console.log(`      rock ${ld.top}: ${player.grounded && Math.abs(player.pos.y - ld.top) < 0.1 ? 'standing' : 'not yet'} at ${xz()} y=${y()}`);
  }
  check('terrace rocks to the crown', player.grounded && Math.abs(player.pos.y - terrain.crown.top) < 0.12, `y=${y()} at ${xz()}`);
}
// 8. breath budget for the dive (worst case: the hall full to 11.8 m, grate 14 m down)
{
  const w = L.seaMax; ENV.waterY = w; cw.remove(grateSolid.collider); grateSolid.removed = true;
  player.teleport(0, w - 1.45, 5.2, { yaw: Math.PI, pitch: -1.55 });
  let t = 0, minB = 1; const t0 = player.time;
  while (t < 12 && player.pos.y > -2.3) { player.update(DT, { move: { x: 0, y: 1 }, down: true }, { waterY: w, depthBreathMult: MULT }); t += DT; minB = Math.min(minB, player.breath); }
  player.pitch = 0;
  console.log(`      breath after the plunge: ${(player.breath * 100).toFixed(0)} % under=${player.headUnder} depth=${player.depth.toFixed(1)}`);
  let all = goTo(0, 9, { seconds: 12, tol: 1.0, pitch: tubePitch, sprint: true }); console.log(`      breath after z=9: ${(player.breath * 100).toFixed(0)} % at ${xz()} under=${player.headUnder}`); for (const z of [14, 20, 26, 31, 34, 36.4]) { all = goTo(0, z, { seconds: 16, tol: 0.6, pitch: tubePitch, sprint: true }) && all; console.log(`      z=${z}: breath ${(player.breath * 100).toFixed(0)} % at ${xz()} y=${y()} under=${player.headUnder} waterY=${player.waterY} mode=${player.mode}`); }
  all = goTo(0, 39.2, { seconds: 12, tol: 1.0, pitch: () => 0.3, sprint: true }) && all;
  console.log(`      after the dive loop: ${xz()} y=${y()} mode=${player.mode} grounded=${player.grounded}`);
  console.log(`      full hall: dive took ${(player.time - t0).toFixed(1)} s, breath left ${(player.breath * 100).toFixed(0)} %, blackout=${player.mode === 'blackout'}`);
  check('late dive through a full hall: possible when sprinting, with little air to spare', all && player.breath > 0.01 && player.breath < 0.5, `breath ${(player.breath * 100).toFixed(0)} % at ${xz()}`);
  cw.add(grateSolid.collider); grateSolid.removed = false;
}
console.log(failures ? `\n${failures} FAILED` : '\nALL REACHABILITY CHECKS PASSED');
process.exit(failures ? 1 : 0);
