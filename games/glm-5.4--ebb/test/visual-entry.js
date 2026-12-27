// Visual harness: builds the real world without game logic, for numeric frame audits.
import * as THREE from 'three';
import { createEngine, lumaMap, lumaStats } from '../src/core/engine.js';
import { createMaterials } from '../src/world/materials.js';
import { buildWorld, FOG_AIR, FOG_WATER } from '../src/world/world.js';
import { L } from '../src/world/level.js';

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const engine = createEngine(canvas, { fov: 75 });
engine.setQuality(q.get('quality') || 'test');
const M = createMaterials();
const world = buildWorld(engine, M);
window.__world = world; window.__engine = engine; window.__M = M;
const waterY = q.has('water') ? parseFloat(q.get('water')) : L.seaLow;
world.waterY = waterY; world.water.setHeight(waterY);
world.water.setInteriorVisible(q.has('water'));
world.flood = q.has('water') ? 0.6 : 0;
if (q.has('awake')) world.glyphAwakeAt = -1;
if (q.has('hand')) { world.pearlState = 'hand'; world.pearl.showWorld(false); world.pearl.showHand(true); world.pearlSources = () => [engine.camera.position]; }
else world.pearlSources = () => [new THREE.Vector3(L.pearlHome.x, L.pearlHome.y, L.pearlHome.z)];
if (q.has('gate')) { world.level.gate.door.position.y = L.gate.y + 4.4; world.level.solids.forEach((d) => { if (d.id === 'gateDoor') d.disabled = true; }); }
if (q.has('grate')) { world.level.grate.group.rotation.x = -1.2; }

const cam = engine.camera;
const p = (q.get('cam') || '0,1.62,-28').split(',').map(Number);
cam.position.set(p[0], p[1], p[2]);
const look = q.get('look') || 'n';
const yaw = { n: Math.PI, s: 0, e: -Math.PI / 2, w: Math.PI / 2 }[look] ?? (parseFloat(look) * Math.PI / 180);
const pitch = (parseFloat(q.get('pitch') || '0')) * Math.PI / 180;
cam.rotation.set(pitch, yaw, 0, 'YXZ');
if (q.has('fov')) engine.setFov(parseFloat(q.get('fov')));

let frames = 0;
function frame() {
  const dt = 1 / 30;
  world.pixelScale = 300 * engine.renderer.getPixelRatio();
  world.update(dt, cam.position, null);
  engine.render();
  frames++;
  if (frames < 4) requestAnimationFrame(frame); else { window.__ready = true; }
}
requestAnimationFrame(frame);

window.__audit = (opts = {}) => {
  world.update(1 / 30, cam.position, null);
  engine.render();
  const cols = opts.cols || 96, rows = opts.rows || 36;
  const luma = engine.grabLuma(cols, rows);
  const audit = engine.audit(cols, rows);
  return { lumaMap: lumaMap(luma, cols, rows), stats: lumaStats(luma), cats: audit.map, counts: audit.counts };
};
window.__setCam = (x, y, z, look, pitch = 0) => {
  cam.position.set(x, y, z);
  const yw = { n: Math.PI, s: 0, e: -Math.PI / 2, w: Math.PI / 2 }[look] ?? (look * Math.PI / 180);
  cam.rotation.set(pitch * Math.PI / 180, yw, 0, 'YXZ');
};
window.__underwater = (v) => {
  engine.scene.fog.color.copy(v ? FOG_WATER.color : FOG_AIR.color); engine.scene.fog.density = v ? FOG_WATER.density : FOG_AIR.density;
};

window.__pick = (nx, ny) => {
  const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(nx, ny), cam);
  const hits = rc.intersectObjects(engine.scene.children, true).slice(0, 6);
  return hits.map((h) => ({ cat: h.object.userData.cat || 'misc', type: h.object.type, d: +h.distance.toFixed(2), p: [h.point.x, h.point.y, h.point.z].map((v) => +v.toFixed(2)), n: [h.face.normal.x, h.face.normal.y, h.face.normal.z].map((v) => +v.toFixed(2)), mat: h.object.material.type }));
};
window.__objs = () => { const out = []; engine.scene.traverse((o) => { if (o.isMesh || o.isSprite || o.isPoints) out.push({ cat: o.userData.cat || 'misc', type: o.type, visible: o.visible, geo: o.geometry && o.geometry.type, count: o.geometry && o.geometry.attributes.position ? o.geometry.attributes.position.count : 0, inst: o.count || 0, mat: o.material.type }); }); return out; };
window.__groundH = (x, z) => null;
