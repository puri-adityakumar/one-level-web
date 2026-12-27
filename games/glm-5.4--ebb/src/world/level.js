// The level: a tide chapel cut into a headland. Geometry and collision are generated together
// so every visible surface has a matching collider. Geometry is merged per material into a few
// draw calls; colliders are emitted as plain descriptors for the physics world.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { vnoise, PLATEAU_Y, WELLS, TERRACE } from './terrain.js';

export const L = {
  seaLow: -1.2, seaMax: 11.8,
  hall: { x0: -11, x1: 11, z0: -30, z1: 14, ceil: 13.5 },
  tunnel: { x0: -1.9, x1: 1.9, z0: -38, z1: -30, ceil: 3.6 },
  pit: { x0: -3.2, x1: 3.2, z0: 3, z1: 7, y: -2.94 },
  dais: { x0: -4, x1: 4, z0: 8.6, z1: 13.6, y: 0.45 },
  cornice: { x0: -6.5, x1: 6.5, z0: 12.6, z1: 14, y: 5.0 },
  gate: { x: 0, y: 7.2, z: 14, r: 2.05, y0: 5.15, y1: 9.25 },
  socket: { x: 1.62, y: 5.9, z: 13.72 },
  shaft: { x0: -2.0, x1: 2.0, z0: 14.5, z1: 18.1, y0: 5.0, y1: 20, newel: { x: 0, z: 16.3 } },
  siphon: { x0: -1.5, x1: 1.5, z0: 7, z1: 36 },
  terrace: TERRACE,
  plateau: PLATEAU_Y,
  pearlHome: { x: 0, y: 1.72, z: 11.4 },
  columns: [],
  start: { x: 0.8, z: -50 },
};
for (const z of [-26, -19, -12, -5, 2]) { L.columns.push({ x: -5.5, z }, { x: 5.5, z }); }
export const COLUMN_TOP = 10.75;

function boxUV(g, sx, sy, sz, scale) {
  const uv = g.attributes.uv;
  const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let f = 0; f < 6; f++) {
    const [w, h] = dims[f];
    for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * w / scale, uv.getY(i) * h / scale); }
  }
}

class Batch {
  constructor(scale = 2.5) { this.geos = []; this.scale = scale; }
  box(cx, cy, cz, sx, sy, sz, { yaw = 0, scale = this.scale, pitch = 0 } = {}) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    boxUV(g, sx, sy, sz, scale);
    const m = new THREE.Matrix4().makeRotationY(yaw);
    if (pitch) m.multiply(new THREE.Matrix4().makeRotationZ(pitch));
    m.setPosition(cx, cy, cz);
    g.applyMatrix4(m);
    this.geos.push(g);
    return this;
  }
  add(g) { this.geos.push(g); return this; }
  mesh(mat, cat, { cast = true, receive = true } = {}) {
    if (!this.geos.length) return null;
    const merged = mergeGeometries(this.geos, false);
    for (const g of this.geos) g.dispose();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = cast; mesh.receiveShadow = receive; mesh.userData.cat = cat;
    return mesh;
  }
}

export function buildLevel(M, scene) {
  const group = new THREE.Group();
  const solids = [];
  const S = {
    box: (cx, cy, cz, sx, sy, sz, { yaw = 0, tag = 'stone', id = null } = {}) => { const d = { kind: 'box', cx, cy, cz, sx, sy, sz, yaw, tag, id }; solids.push(d); return d; },
    cyl: (x, z, y0, y1, r, tag = 'stone', id = null) => { const d = { kind: 'cyl', x, z, y0, y1, r, tag, id }; solids.push(d); return d; },
  };
  const H = L.hall, T = L.tunnel, P = L.pit, D = L.dais, C = L.cornice, G = L.gate, SH = L.shaft;
  const wallB = new Batch(2.5), colB = new Batch(2.5), floorB = new Batch(3), woodB = new Batch(1.2), ironB = new Batch(1), bronzeB = new Batch(1), darkB = new Batch(2.5), plasterB = new Batch(3);

  // ---------- floor, pit, under-floor ----------
  const slabY = -0.3, slabT = 0.6;
  floorB.box(0, slabY, (H.z0 + P.z0) / 2, 22, slabT, P.z0 - H.z0);                 // west floor
  floorB.box((H.x0 + P.x0) / 2, slabY, (P.z0 + P.z1) / 2, P.x0 - H.x0, slabT, P.z1 - P.z0); // south of pit
  floorB.box((P.x1 + H.x1) / 2, slabY, (P.z0 + P.z1) / 2, H.x1 - P.x1, slabT, P.z1 - P.z0);  // north of pit
  floorB.box(0, slabY, (P.z1 + H.z1) / 2, 22, slabT, H.z1 - P.z1);                 // east floor
  S.box(0, slabY, (H.z0 + P.z0) / 2, 22, slabT, P.z0 - H.z0, { tag: 'floor' });
  S.box((H.x0 + P.x0) / 2, slabY, (P.z0 + P.z1) / 2, P.x0 - H.x0, slabT, P.z1 - P.z0, { tag: 'floor' });
  S.box((P.x1 + H.x1) / 2, slabY, (P.z0 + P.z1) / 2, H.x1 - P.x1, slabT, P.z1 - P.z0, { tag: 'floor' });
  S.box(0, slabY, (P.z1 + H.z1) / 2, 22, slabT, H.z1 - P.z1, { tag: 'floor' });
  // pit steps (six nested steps on the west side) and pit walls
  // seven treads of 42 cm reach a floor deep enough that a swimmer passes under the altar floor with room to spare
  for (let k = 0; k < 7; k++) {
    const z0 = P.z0 + k * 0.23, top = -0.42 * (k + 1), z1 = k < 6 ? z0 + 0.23 : P.z1;
    floorB.box(0, (top - 3.6) / 2, (z0 + z1) / 2, P.x1 - P.x0, top + 3.6, z1 - z0, { scale: 3 });
    S.box(0, (top - 3.6) / 2, (z0 + z1) / 2, P.x1 - P.x0, top + 3.6, z1 - z0, { tag: 'stair' });
  }
  // blocks under the floor around the pit and siphon
  const uy0 = -3.8, uy1 = -0.6;
  darkB.box((H.x0 + P.x0) / 2, (uy0 + uy1) / 2, (P.z0 + P.z1) / 2, P.x0 - H.x0, uy1 - uy0, P.z1 - P.z0);
  darkB.box((P.x1 + H.x1) / 2, (uy0 + uy1) / 2, (P.z0 + P.z1) / 2, H.x1 - P.x1, uy1 - uy0, P.z1 - P.z0);
  darkB.box(0, (uy0 + uy1) / 2, (H.z0 + P.z0) / 2, 22, uy1 - uy0, P.z0 - H.z0);
  darkB.box((H.x0 - 1.3) / 2, (uy0 + uy1) / 2, (P.z1 + H.z1) / 2, -1.3 - H.x0, uy1 - uy0, H.z1 - P.z1);
  darkB.box((1.3 + H.x1) / 2, (uy0 + uy1) / 2, (P.z1 + H.z1) / 2, H.x1 - 1.3, uy1 - uy0, H.z1 - P.z1);
  // a tall rectangular passage under the altar: the floor slab above is its ceiling, 1 m below it a swimmer fits
  darkB.box(0, -3.6, (P.z1 + 13.8) / 2, 2.6, 0.4, 13.8 - P.z1);                 // passage floor
  for (const s of [-1, 1]) darkB.box(s * 1.5, -2.2, (P.z1 + 13.8) / 2, 0.4, 3.2, 13.8 - P.z1); // passage sides
  S.box((H.x0 + P.x0) / 2, (uy0 + uy1) / 2, (P.z0 + P.z1) / 2, P.x0 - H.x0, uy1 - uy0, P.z1 - P.z0);
  S.box((P.x1 + H.x1) / 2, (uy0 + uy1) / 2, (P.z0 + P.z1) / 2, H.x1 - P.x1, uy1 - uy0, P.z1 - P.z0);
  S.box(0, (uy0 + uy1) / 2, (H.z0 + P.z0) / 2, 22, uy1 - uy0, P.z0 - H.z0);
  S.box((H.x0 - 1.3) / 2, (uy0 + uy1) / 2, (P.z1 + H.z1) / 2, -1.3 - H.x0, uy1 - uy0, H.z1 - P.z1);
  S.box((1.3 + H.x1) / 2, (uy0 + uy1) / 2, (P.z1 + H.z1) / 2, H.x1 - 1.3, uy1 - uy0, H.z1 - P.z1);
  S.box(0, -3.6, (P.z1 + 13.8) / 2, 2.6, 0.4, 13.8 - P.z1);
  for (const s of [-1, 1]) S.box(s * 1.5, -2.2, (P.z1 + 13.8) / 2, 0.4, 3.2, 13.8 - P.z1);

  // dais: three low steps
  floorB.box(0, (0.15 - 0.6) / 2, (D.z0 + D.z1) / 2, 8, 0.75, D.z1 - D.z0, { scale: 3 });
  floorB.box(0, (0.3 - 0.6) / 2, (D.z0 + 0.4 + D.z1) / 2, 8, 0.9, D.z1 - D.z0 - 0.4, { scale: 3 });
  floorB.box(0, (0.45 - 0.6) / 2, (D.z0 + 0.8 + D.z1) / 2, 8, 1.05, D.z1 - D.z0 - 0.8, { scale: 3 });
  S.box(0, (0.15 - 0.6) / 2, (D.z0 + D.z1) / 2, 8, 0.75, D.z1 - D.z0, { tag: 'stair' });
  S.box(0, (0.3 - 0.6) / 2, (D.z0 + 0.4 + D.z1) / 2, 8, 0.9, D.z1 - D.z0 - 0.4, { tag: 'stair' });
  S.box(0, (0.45 - 0.6) / 2, (D.z0 + 0.8 + D.z1) / 2, 8, 1.05, D.z1 - D.z0 - 0.8, { tag: 'stair' });

  // ---------- walls ----------
  const wt = 0.5, wh = H.ceil;
  const wallSeg = (b, x0, x1, y0, y1, z0, z1) => b.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0);
  // west wall with doorway
  wallSeg(wallB, H.x0 - wt, T.x0, 0, wh, H.z0 - wt, H.z0); wallSeg(wallB, T.x1, H.x1 + wt, 0, wh, H.z0 - wt, H.z0); wallSeg(wallB, T.x0, T.x1, T.ceil, wh, H.z0 - wt, H.z0);
  S.box((H.x0 - wt + T.x0) / 2, wh / 2, H.z0 - wt / 2, T.x0 - H.x0 + wt, wh, wt); S.box((T.x1 + H.x1 + wt) / 2, wh / 2, H.z0 - wt / 2, H.x1 + wt - T.x1, wh, wt); S.box(0, (T.ceil + wh) / 2, H.z0 - wt / 2, T.x1 - T.x0, wh - T.ceil, wt);
  // east wall with the moon gate opening
  wallSeg(wallB, H.x0 - wt, -G.r, 0, wh, H.z1, H.z1 + wt); wallSeg(wallB, G.r, H.x1 + wt, 0, wh, H.z1, H.z1 + wt);
  wallSeg(wallB, -G.r, G.r, 0, G.y0, H.z1, H.z1 + wt); wallSeg(wallB, -G.r, G.r, G.y1, wh, H.z1, H.z1 + wt);
  S.box((H.x0 - wt - G.r) / 2, wh / 2, H.z1 + wt / 2, -G.r - H.x0 + wt, wh, wt); S.box((G.r + H.x1 + wt) / 2, wh / 2, H.z1 + wt / 2, H.x1 + wt - G.r, wh, wt);
  S.box(0, G.y0 / 2, H.z1 + wt / 2, 2 * G.r, G.y0, wt); S.box(0, (G.y1 + wh) / 2, H.z1 + wt / 2, 2 * G.r, wh - G.y1, wt);
  // side walls
  wallSeg(wallB, H.x0 - wt, H.x0, 0, wh, H.z0, H.z1); wallSeg(wallB, H.x1, H.x1 + wt, 0, wh, H.z0, H.z1);
  S.box(H.x0 - wt / 2, wh / 2, (H.z0 + H.z1) / 2, wt, wh, H.z1 - H.z0); S.box(H.x1 + wt / 2, wh / 2, (H.z0 + H.z1) / 2, wt, wh, H.z1 - H.z0);
  // pilasters on the side walls between the column bays
  for (const z of [-22.5, -15.5, -8.5, -1.5, 9.5]) for (const s of [-1, 1]) { wallB.box(s * (H.x1 - 0.25), wh / 2, z, 0.5, wh, 0.9); S.box(s * (H.x1 - 0.25), wh / 2, z, 0.5, wh, 0.9); }

  // ---------- ceiling with four light wells ----------
  const cz0 = H.ceil, cz1 = H.ceil + 0.8;
  const bands = [];
  let zPrev = H.z0 - wt;
  for (const [wx, wz] of WELLS) { bands.push([zPrev, wz - 1.3]); zPrev = wz + 1.3; }
  bands.push([zPrev, H.z1 + wt]);
  for (const [a, b] of bands) { plasterB.box(0, (cz0 + cz1) / 2, (a + b) / 2, 22 + 2 * wt, cz1 - cz0, b - a, { scale: 3 }); S.box(0, (cz0 + cz1) / 2, (a + b) / 2, 22 + 2 * wt, cz1 - cz0, b - a, { tag: 'ceiling' }); }
  for (const [wx, wz] of WELLS) {
    for (const s of [-1, 1]) {
      const x0 = s < 0 ? H.x0 - wt : 1.3, x1 = s < 0 ? -1.3 : H.x1 + wt;
      plasterB.box((x0 + x1) / 2, (cz0 + cz1) / 2, wz, x1 - x0, cz1 - cz0, 2.6, { scale: 3 });
      S.box((x0 + x1) / 2, (cz0 + cz1) / 2, wz, x1 - x0, cz1 - cz0, 2.6, { tag: 'ceiling' });
    }
    // rim on the plateau and an iron grate over the well
    for (const s of [-1, 1]) { wallB.box(s * 1.75, PLATEAU_Y + 0.1, wz, 1.1, 0.35, 5.2); wallB.box(0, PLATEAU_Y + 0.1, wz + s * 1.75, 2.4, 0.35, 1.1); }
    for (let i = -3; i <= 3; i++) ironB.box(i * 0.34, PLATEAU_Y + 0.22, wz, 0.07, 0.07, 2.6);
    ironB.box(0, PLATEAU_Y + 0.26, wz, 2.6, 0.06, 0.08); ironB.box(0, PLATEAU_Y + 0.26, wz - 1.0, 2.6, 0.06, 0.08); ironB.box(0, PLATEAU_Y + 0.26, wz + 1.0, 2.6, 0.06, 0.08);
    S.box(0, PLATEAU_Y + 0.22, wz, 2.6, 0.1, 2.6, { tag: 'grate', id: 'well' });
  }

  // ---------- columns ----------
  const prof = [[0, 0], [1.25, 0], [1.25, 0.14], [1.05, 0.32], [1.05, 0.5], [1.0, 0.62], [0.93, 0.76], [0.88, 0.95], [0.86, 3], [0.85, 6], [0.82, 8.8], [0.84, 9.0], [0.92, 9.15], [1.08, 9.35], [1.22, 9.6], [1.28, 9.95], [1.22, 10.25], [1.05, 10.36], [0, 10.36]];
  const colGeo = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 32);
  const cuv = colGeo.attributes.uv;
  for (let i = 0; i < cuv.count; i++) cuv.setXY(i, cuv.getX(i) * 5, cuv.getY(i) * 3.6);
  const colMesh = new THREE.InstancedMesh(colGeo, M.column, L.columns.length);
  const m4 = new THREE.Matrix4();
  L.columns.forEach((c, i) => { m4.makeTranslation(c.x, 0, c.z); colMesh.setMatrixAt(i, m4); colMesh.setColorAt(i, new THREE.Color().setScalar(0.92 + vnoise(c.x, c.z) * 0.16)); });
  colMesh.castShadow = true; colMesh.receiveShadow = true; colMesh.userData.cat = 'column';
  group.add(colMesh);
  for (const c of L.columns) {
    colB.box(c.x, 10.55, c.z, 2.7, 0.36, 2.7); // abacus
    S.cyl(c.x, c.z, 0, 0.5, 1.25, 'column'); S.cyl(c.x, c.z, 0.5, 9.3, 0.9, 'column'); S.cyl(c.x, c.z, 9.3, 10.37, 1.3, 'column'); S.box(c.x, 10.55, c.z, 2.7, 0.36, 2.7, { tag: 'column' });
  }

  // ---------- arches ----------
  function arch(b, ax, ay, az, bx, by, bz, rise, thick = 0.5, width = 0.55, n = 22, collideBelow = 10.2) {
    const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz);
    const h = new THREE.Vector3().subVectors(B, A); const len = h.length(); h.normalize();
    const side = new THREE.Vector3(h.z, 0, -h.x);
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, tm = (t0 + t1) / 2;
      const p = new THREE.Vector3().lerpVectors(A, B, tm); p.y += rise * Math.sin(Math.PI * tm);
      const Tg = new THREE.Vector3(h.x * len, rise * Math.PI * Math.cos(Math.PI * tm), h.z * len).normalize();
      const N = new THREE.Vector3().crossVectors(side, Tg); if (N.y < 0) N.negate();
      const seg = (len / n) * 1.04;
      const g = new THREE.BoxGeometry(seg, thick, width);
      boxUV(g, seg, thick, width, 2.5);
      const m = new THREE.Matrix4().makeBasis(Tg, N, side); m.setPosition(p); g.applyMatrix4(m); b.add(g);
      if (p.y < collideBelow) S.box(p.x, p.y, p.z, Math.max(seg, Math.abs(Tg.x) * seg + 0.3), thick, Math.max(seg, Math.abs(Tg.z) * seg + 0.3), { tag: 'arch' });
    }
  }
  for (let i = 0; i < L.columns.length; i += 2) {
    const a = L.columns[i], b = L.columns[i + 1];
    arch(colB, a.x, 9.3, a.z, b.x, 9.3, b.z, 2.6); // transverse
  }
  for (let i = 0; i < L.columns.length - 2; i++) {
    if (i % 2 === 1) continue;
    const a = L.columns[i], b = L.columns[i + 2];
    arch(colB, a.x, 9.3, a.z, b.x, 9.3, b.z, 2.0, 0.5, 0.55); // longitudinal
  }
  // the big arch over the choir, spanning the full hall width
  arch(wallB, H.x0, 10.2, 6.5, H.x1, 10.2, 6.5, 2.7, 0.6, 0.7, 30, -1);

  // ---------- broken columns (stumps) used as steps ----------
  // the first five are the dry climb from the dais to the north loft: rises a jump (0.9 m) can clear
  const stumps = [
    { x: 4.0, z: 10.4, h: 1.2, r: 0.75 }, { x: 4.8, z: 9.0, h: 1.95, r: 0.75 }, { x: 5.5, z: 7.6, h: 2.7, r: 0.75 }, { x: 5.9, z: 6.1, h: 3.45, r: 0.75 }, { x: 6.2, z: 4.6, h: 4.2, r: 0.75 },
    { x: -8.6, z: -9.5, h: 2.0 }, { x: -8.0, z: -1.6, h: 3.2 }, { x: 8.7, z: -15.5, h: 1.3 }, { x: -9.0, z: -22.5, h: 1.7 }, { x: 8.4, z: -8.8, h: 2.4 }, { x: 8.9, z: -26, h: 3.6 },
  ];
  const stumpGeo = new THREE.CylinderGeometry(0.86, 0.9, 1, 24, 1, false);
  const sp = stumpGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) { if (sp.getY(i) > 0.4) sp.setY(i, sp.getY(i) * 0.5 + (vnoise(sp.getX(i) * 4 + 9, sp.getZ(i) * 4 + 3) - 0.5) * 0.14); }
  stumpGeo.computeVertexNormals();
  const suv = stumpGeo.attributes.uv; for (let i = 0; i < suv.count; i++) suv.setXY(i, suv.getX(i) * 4, suv.getY(i) * 0.5);
  const stumpMesh = new THREE.InstancedMesh(stumpGeo, M.column, stumps.length);
  const stumpTops = [];
  const sr = (s) => (s.r || 0.88) / 0.88;
  stumps.forEach((s, i) => { m4.compose(new THREE.Vector3(s.x, s.h / 2, s.z), new THREE.Quaternion(), new THREE.Vector3(sr(s), s.h, sr(s))); stumpMesh.setMatrixAt(i, m4); stumpMesh.setColorAt(i, new THREE.Color().setScalar(0.85 + vnoise(s.x * 3, s.z * 3) * 0.2)); S.cyl(s.x, s.z, 0, s.h + 0.03, s.r || 0.88, 'stump'); stumpTops.push(new THREE.Vector3(s.x, s.h, s.z)); });
  stumpMesh.castShadow = true; stumpMesh.receiveShadow = true; stumpMesh.userData.cat = 'column';
  group.add(stumpMesh);
  // fallen drums and rubble near stumps (visual only)
  const rubble = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.3, 0), M.darkStone, 60);
  let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 60; i++) {
    const s = stumps[i % stumps.length]; const a = rnd() * 6.28, r = 1.1 + rnd() * 0.9; const sc = 0.5 + rnd() * 1.1;
    m4.compose(new THREE.Vector3(s.x + Math.cos(a) * r, 0.12 * sc, s.z + Math.sin(a) * r), new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(), rnd(), rnd())), new THREE.Vector3(sc, sc * 0.7, sc));
    rubble.setMatrixAt(i, m4);
  }
  rubble.castShadow = true; rubble.receiveShadow = true; rubble.userData.cat = 'prop';
  group.add(rubble);

  // ---------- lofts (balconies) ----------
  const loftNE = { x0: 6.4, x1: H.x1, z0: 6.5, z1: 13.6, y: 4.6 }, loftSW = { x0: H.x0, x1: -6.4, z0: -30, z1: -22.5, y: 3.4 };
  for (const f of [loftNE, loftSW]) {
    floorB.box((f.x0 + f.x1) / 2, f.y - 0.25, (f.z0 + f.z1) / 2, f.x1 - f.x0, 0.5, f.z1 - f.z0);
    S.box((f.x0 + f.x1) / 2, f.y - 0.25, (f.z0 + f.z1) / 2, f.x1 - f.x0, 0.5, f.z1 - f.z0, { tag: 'floor' });
    // corbels underneath and an iron rail along the open edges
    const nx = Math.round((f.x1 - f.x0) / 2);
    for (let k = 1; k < nx; k++) { const x = f.x0 + (k / nx) * (f.x1 - f.x0); darkB.box(x, f.y - 0.75, f.z0 + 0.2, 0.4, 0.5, 0.4); darkB.box(x, f.y - 0.75, f.z1 - 0.2, 0.4, 0.5, 0.4); }
    const edgeX = f.x0 > 0 ? f.x0 : f.x1, midZ = (f.z0 + f.z1) / 2, midX = (f.x0 + f.x1) / 2;
    for (let z = f.z0 + 0.4; z < f.z1; z += 0.5) if (Math.abs(z - midZ) > 1.6) ironB.box(edgeX, f.y + 0.5, z, 0.05, 1.0, 0.05);
    for (const s of [-1, 1]) { const a = midZ + s * 1.6, b = s < 0 ? f.z0 : f.z1; ironB.box(edgeX, f.y + 1.0, (a + b) / 2, 0.07, 0.07, Math.abs(b - a)); }
    const edgeZ = f.z0 > 0 ? f.z0 : f.z1;
    for (let x = Math.min(f.x0, f.x1) + 0.4; x < Math.max(f.x0, f.x1); x += 0.5) if (Math.abs(x - midX) > 1.6) ironB.box(x, f.y + 0.5, edgeZ, 0.05, 1.0, 0.05);
    for (const s of [-1, 1]) { const a = midX + s * 1.6, b = s < 0 ? Math.min(f.x0, f.x1) : Math.max(f.x0, f.x1); ironB.box((a + b) / 2, f.y + 1.0, edgeZ, Math.abs(b - a), 0.07, 0.07); }
  }

  // ---------- cornice under the moon gate ----------
  floorB.box((C.x0 + C.x1) / 2, C.y - 0.25, (C.z0 + C.z1) / 2, C.x1 - C.x0, 0.5, C.z1 - C.z0);
  S.box((C.x0 + C.x1) / 2, C.y - 0.25, (C.z0 + C.z1) / 2, C.x1 - C.x0, 0.5, C.z1 - C.z0, { tag: 'floor' });
  for (let x = C.x0 + 0.5; x < C.x1; x += 1.3) darkB.box(x, C.y - 0.8, C.z0 + 0.3, 0.45, 0.6, 0.6);

  // ---------- the bell ----------
  const bellGroup = new THREE.Group();
  const bellProf = [[0, 0], [0.18, 0], [0.3, 0.25], [0.42, 0.6], [0.56, 1.1], [0.68, 1.6], [0.84, 1.9], [1.0, 2.02], [1.08, 2.0], [1.1, 1.9], [0.98, 1.86], [0.82, 1.7], [0.62, 1.3], [0.46, 0.8], [0.3, 0.35], [0.18, 0.3], [0, 0.3]];
  const bellGeo = new THREE.LatheGeometry(bellProf.map(([r, y]) => new THREE.Vector2(r, y)), 36);
  const bell = new THREE.Mesh(bellGeo, M.bronze);
  bell.castShadow = true; bell.userData.cat = 'bell';
  bellGroup.add(bell);
  const yoke = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 0.22), M.iron); yoke.position.y = 2.1; yoke.userData.cat = 'bell'; bellGroup.add(yoke);
  bellGroup.position.set(0, 10.9, -8.5);
  group.add(bellGroup);
  woodB.box(0, H.ceil - 0.25, -8.5, 3.6, 0.5, 0.5); // beam
  S.cyl(0, -8.5, 10.8, 13.0, 1.0, 'bell');
  // eye glyph inlaid in the floor beneath the bell
  // ---------- altar furnishings: candlesticks ----------
  const candles = [];
  for (const x of [-2.6, 2.6]) {
    const g = new THREE.LatheGeometry([[0, 0], [0.22, 0], [0.22, 0.05], [0.08, 0.1], [0.06, 0.9], [0.14, 0.95], [0.14, 1.05], [0.05, 1.05], [0.05, 1.5], [0, 1.5]].map(([r, y]) => new THREE.Vector2(r, y)), 16);
    const m = new THREE.Mesh(g, M.bronze); m.position.set(x, D.y, 9.9); m.castShadow = true; m.userData.cat = 'stand'; group.add(m);
    candles.push(new THREE.Vector3(x, D.y + 1.5, 9.9));
  }
  // sarcophagi along the side aisles
  for (const [x, z, y] of [[-9.6, -22.5, 0], [9.7, -22, 0], [-9.6, -5.5, 0], [9.7, 0.8, 0], [-9.2, 8.5, 0]]) {
    darkB.box(x, y + 0.55, z, 1.5, 1.1, 2.6); wallB.box(x, y + 1.16, z, 1.62, 0.12, 2.72);
    S.box(x, y + 0.6, z, 1.6, 1.2, 2.7, { tag: 'prop' });
  }

  // ---------- moonwell shaft and spiral stair ----------
  // The shaft sits north of the hall's east wall (which already fills z 14..14.5 up to y 13.5).
  const wall4 = (x0, x1, y0, y1, z0, z1, tag = 'stone') => {
    wallB.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0);
    S.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, { tag });
  };
  wall4(-2.5, 2.5, 13.5, SH.y1, 14.0, SH.z0);                      // above the gate, continuing the hall wall up to the plateau
  wall4(-2.5, 2.5, SH.y0 - 0.6, SH.y1, SH.z1, SH.z1 + 0.5);       // north wall
  wall4(-SH.x1 - 0.5, -SH.x1, SH.y0 - 0.6, SH.y1, SH.z0, SH.z1 + 0.5); // west wall
  wall4(SH.x1, SH.x1 + 0.5, SH.y0 - 0.6, SH.y1, SH.z0, SH.z1 + 0.5);    // east wall
  floorB.box(0, SH.y0 - 0.3, (SH.z0 + SH.z1) / 2, 2 * SH.x1, 0.6, SH.z1 - SH.z0); S.box(0, SH.y0 - 0.3, (SH.z0 + SH.z1) / 2, 2 * SH.x1, 0.6, SH.z1 - SH.z0, { tag: 'floor' });
  // stair geometry is built after the shaft; well head rim on the plateau
  for (const s of [-1, 1]) { wallB.box(s * (SH.x1 + 0.55), PLATEAU_Y + 0.12, (SH.z0 + SH.z1) / 2, 0.7, 0.24, SH.z1 - SH.z0 + 1.8); }
  wallB.box(0, PLATEAU_Y + 0.12, SH.z1 + 0.55, 2 * SH.x1 + 1.8, 0.24, 0.7);
  S.box(0, PLATEAU_Y + 0.12, SH.z1 + 0.55, 2 * SH.x1 + 1.8, 0.24, 0.7, { tag: 'rim' });
  for (const s of [-1, 1]) S.box(s * (SH.x1 + 0.55), PLATEAU_Y + 0.12, (SH.z0 + SH.z1) / 2, 0.7, 0.24, SH.z1 - SH.z0 + 1.8, { tag: 'rim' });
  const stairCount = 49, rise = 0.3, stepYaw = (Math.PI * 2) / 15;
  const stairB = new Batch(1.5);
  for (let i = 0; i < stairCount; i++) {
    const a = i * stepYaw + Math.PI, y = SH.y0 + (i + 1) * rise;
    const r = 1.05, x = SH.newel.x + Math.cos(a) * r, z = SH.newel.z + Math.sin(a) * r;
    stairB.box(x, y - 0.125, z, 1.6, 0.25, 1.05, { yaw: -a });
    S.box(x, y - 0.125, z, 1.6, 0.25, 1.05, { yaw: -a, tag: 'stair' });
  }
  const newel = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, SH.y1 - SH.y0 + 0.6, 20), M.column);
  newel.position.set(SH.newel.x, (SH.y0 + SH.y1) / 2 + 0.2, SH.newel.z); newel.castShadow = true; newel.userData.cat = 'column'; group.add(newel);
  S.cyl(SH.newel.x, SH.newel.z, SH.y0, SH.y1 + 0.5, 0.3, 'column');

  // ---------- moon gate ----------
  const gate = { door: new THREE.Group(), state: 'closed', t: 0, collider: null, socketMesh: null };
  const doorGeo = new THREE.CylinderGeometry(G.r, G.r, 0.5, 48);
  doorGeo.rotateX(Math.PI / 2);
  const duv = doorGeo.attributes.uv; for (let i = 0; i < duv.count; i++) duv.setXY(i, duv.getX(i) * 3, duv.getY(i) * 3);
  const door = new THREE.Mesh(doorGeo, M.darkStone); door.castShadow = true; door.receiveShadow = true; door.userData.cat = 'gate';
  gate.door.add(door);
  for (const s of [-1, 1]) { const ring = new THREE.Mesh(new THREE.RingGeometry(G.r - 0.02, 2.95, 48), M.darkStone); ring.position.z = s * 0.26; ring.userData.cat = 'gate'; if (s < 0) ring.rotation.y = Math.PI; gate.door.add(ring); }
  gate.door.position.set(G.x, G.y, G.z + 0.25);
  group.add(gate.door);
  // ring plates stay on the wall when the door rises
  for (const s of [-1, 1]) { const plate = new THREE.Mesh(new THREE.RingGeometry(G.r, 2.9, 48), M.darkStone); plate.position.set(G.x, G.y, G.z + s * 0.26); plate.receiveShadow = true; plate.userData.cat = 'gate'; if (s < 0) plate.rotation.y = Math.PI; group.add(plate); }
  gate.collider = S.box(0, (G.y0 + G.y1) / 2, G.z + 0.25, 2 * G.r, G.y1 - G.y0, 0.5, { tag: 'gate', id: 'gateDoor' });
  // socket: a bronze ring on the right jamb, with a small shelf
  const socket = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.035, 10, 24), M.bronze); ring.userData.cat = 'gate'; socket.add(ring);
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.3), M.bronze); shelf.position.set(0, -0.28, 0.06); shelf.userData.cat = 'gate'; socket.add(shelf);
  socket.position.set(L.socket.x, L.socket.y, L.socket.z);
  group.add(socket);
  gate.socketMesh = socket;

  // ---------- tunnel to the beach ----------
  floorB.box(0, -0.3, (T.z0 + T.z1) / 2, T.x1 - T.x0 + 1, 0.6, T.z1 - T.z0); S.box(0, -0.3, (T.z0 + T.z1) / 2, T.x1 - T.x0 + 1, 0.6, T.z1 - T.z0, { tag: 'floor' });
  for (const s of [-1, 1]) { wallB.box(s * (T.x1 + 0.25), 1.8, (T.z0 + T.z1) / 2, 0.5, 3.6, T.z1 - T.z0); S.box(s * (T.x1 + 0.25), 1.8, (T.z0 + T.z1) / 2, 0.5, 3.6, T.z1 - T.z0); }
  wallB.box(0, (T.ceil + 5.2) / 2, (T.z0 + T.z1) / 2, T.x1 - T.x0 + 1, 5.2 - T.ceil, T.z1 - T.z0); S.box(0, (T.ceil + 5.2) / 2, (T.z0 + T.z1) / 2, T.x1 - T.x0 + 1, 5.2 - T.ceil, T.z1 - T.z0, { tag: 'ceiling' });
  // portal: facade either side of the mouth and a lintel, with a lamp niche
  for (const s of [-1, 1]) wallB.box(s * 2.1, 2.0, T.z0 - 0.2, 0.5, 4.0, 0.5);
  wallB.box(0, (3.6 + 5.4) / 2, T.z0 - 0.2, 4.6, 1.8, 0.5);
  for (const s of [-1, 1]) wallB.box(s * 1.95, 1.75, T.z0 + 0.15, 0.2, 3.5, 0.3);
  // ribs along the tunnel
  for (let z = T.z0 + 2; z < T.z1; z += 3) for (const s of [-1, 1]) darkB.box(s * (T.x1 - 0.05), 1.75, z, 0.2, 3.5, 0.3);
  const lampPos = new THREE.Vector3(0, 4.3, T.z0 - 0.55);
  ironB.box(0, 4.75, T.z0 - 0.6, 0.3, 0.05, 0.3); ironB.box(0, 4.3, T.z0 - 0.75, 0.03, 0.9, 0.03); ironB.box(0, 4.62, T.z0 - 0.75, 0.03, 0.03, 0.4);

  // ---------- siphon: flooded tunnel under the altar to the east cliff ----------
  const siph = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -2.0, 13), new THREE.Vector3(0, -2.9, 17.5), new THREE.Vector3(0, -3.8, 21.5), new THREE.Vector3(0, -3.8, 25.5), new THREE.Vector3(0, -0.4, 31.5), new THREE.Vector3(0, 2.9, 36.2)], false, 'catmullrom', 0.2);
  const tubeGeo = new THREE.TubeGeometry(siph, 72, 1.45, 22, false);
  const tuv = tubeGeo.attributes.uv; for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tuv.getX(i) * 12, tuv.getY(i) * 3.2);
  const tubeMat = M.wall.clone(); tubeMat.side = THREE.BackSide; M.wet(tubeMat);
  const tube = new THREE.Mesh(tubeGeo, tubeMat); tube.receiveShadow = true; tube.userData.cat = 'wall'; group.add(tube);
  const ribs = new Batch(1.2);
  for (let t = 0.06; t < 1; t += 0.075) {
    const p = siph.getPointAt(t), tg = siph.getTangentAt(t);
    const g = new THREE.TorusGeometry(1.4, 0.1, 8, 28); const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), tg); const mm = new THREE.Matrix4().makeRotationFromQuaternion(q); mm.setPosition(p); g.applyMatrix4(mm); ribs.add(g);
  }
  // colliders follow the curve: floor, ceiling and side walls per metre
  // colliders follow the curve: floor, ceiling and side walls. Finer on the climbs, where coarse
  // horizontal slabs would turn the slope into a staircase of ledges taller than a swimmer's clearance.
  const segs = 120;
  for (let i = 0; i < segs; i++) {
    const t = (i + 0.5) / segs, p = siph.getPointAt(t), tg = siph.getTangentAt(t), t0 = i / segs, t1 = (i + 1) / segs;
    const a = siph.getPointAt(t0), b = siph.getPointAt(t1), len = a.distanceTo(b) * 0.64;
    const yaw = Math.atan2(tg.x, tg.z);
    const half = 1.45;
    S.box(p.x, p.y - half + 0.07, p.z, 2.3, 0.2, len * 2, { yaw, tag: 'siphon' });
    S.box(p.x, p.y + half - 0.07, p.z, 2.3, 0.2, len * 2, { yaw, tag: 'siphon' });
    for (const s of [-1, 1]) S.box(p.x + Math.cos(yaw) * s * (half - 0.07), p.y, p.z - Math.sin(yaw) * s * (half - 0.07), 0.2, 2.3, len * 2, { yaw, tag: 'siphon' });
  }
  // exit portal framing the tube's mouth in the cliff face (kept clear of the 2.6 m passage)
  wallB.box(0, 4.8, 36.3, 3.9, 1.0, 0.6); for (const s of [-1, 1]) wallB.box(s * 1.7, 2.95, 36.3, 0.5, 2.7, 0.6);
  // ---------- grate in the pit ----------
  const grate = { group: new THREE.Group(), bars: [], collider: S.box(0, -2.0, P.z1 + 0.15, 2.6, 2.8, 0.3, { tag: 'grate', id: 'grate' }), broken: false, t: 0 };
  for (let i = 0; i < 9; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.7, 8), M.iron); b.position.set(-1.1 + i * 0.275, 0, 0); b.userData.cat = 'grate'; grate.group.add(b); grate.bars.push(b); }
  for (const y of [-0.9, 0, 0.9]) { const b = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.08, 0.08), M.iron); b.position.y = y; b.userData.cat = 'grate'; grate.group.add(b); }
  grate.group.position.set(0, -2.0, P.z1 + 0.12);
  group.add(grate.group);
  // frame
  ironB.box(0, -0.64, P.z1 + 0.1, 2.7, 0.1, 0.3); ironB.box(0, -3.36, P.z1 + 0.1, 2.7, 0.1, 0.3); for (const s of [-1, 1]) ironB.box(s * 1.32, -2.0, P.z1 + 0.1, 0.1, 2.8, 0.3);

  // ---------- pearl stand ----------
  const stand = new THREE.Group();
  const standGeo = new THREE.LatheGeometry([[0, 0], [0.5, 0], [0.5, 0.1], [0.34, 0.16], [0.2, 0.3], [0.14, 0.6], [0.13, 1.0], [0.2, 1.08], [0.32, 1.16], [0.34, 1.26], [0.26, 1.24], [0.16, 1.2], [0, 1.2]].map(([r, y]) => new THREE.Vector2(r, y)), 28);
  const standMesh = new THREE.Mesh(standGeo, M.bronze); standMesh.castShadow = true; standMesh.userData.cat = 'stand'; stand.add(standMesh);
  stand.position.set(L.pearlHome.x, D.y, L.pearlHome.z);
  group.add(stand);
  S.cyl(L.pearlHome.x, L.pearlHome.z, D.y, D.y + 1.26, 0.42, 'stand');

  // ---------- assemble static meshes ----------
  const add = (b, mat, cat, opts) => { const m = b.mesh(mat, cat, opts); if (m) group.add(m); return m; };
  add(wallB, M.wall, 'wall'); add(colB, M.column, 'arch'); add(floorB, M.floor, 'floor'); add(woodB, M.wood, 'prop');
  add(ironB, M.iron, 'prop', { cast: false }); add(bronzeB, M.bronze, 'stand'); add(darkB, M.darkStone, 'wall'); add(plasterB, M.plaster, 'ceiling');
  add(stairB, M.floor, 'stair'); add(ribs, M.darkStone, 'wall', { cast: false });

  // ---------- torches ----------
  const torches = [];
  const sconceB = new Batch(0.8);
  const bracketGeo = new THREE.BoxGeometry(0.08, 0.3, 0.34), stickGeo = new THREE.CylinderGeometry(0.028, 0.035, 0.55, 8);
  const torchSpots = [];
  for (const c of L.columns) torchSpots.push({ x: c.x - Math.sign(c.x) * 1.42, z: c.z, y: 3.1, dir: -Math.sign(c.x) });
  torchSpots.push({ x: -2.6, z: 9.9, y: D.y + 1.55, dir: 0, candle: true }, { x: 2.6, z: 9.9, y: D.y + 1.55, dir: 0, candle: true });
  const stickMesh = new THREE.InstancedMesh(stickGeo, M.wood, torchSpots.length);
  const flameGeo = new THREE.PlaneGeometry(0.3, 0.55);
  flameGeo.translate(0, 0.22, 0);
  torchSpots.forEach((s, i) => {
    const tip = new THREE.Vector3(s.x + s.dir * 0.32, s.y + 0.42, s.z);
    m4.compose(new THREE.Vector3(s.x + s.dir * 0.26, s.y + 0.2, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, s.dir * 0.5)), new THREE.Vector3(1, 1, 1));
    stickMesh.setMatrixAt(i, m4);
    sconceB.box(s.x + s.dir * 0.12, s.y, s.z, 0.3, 0.06, 0.3);
    const light = new THREE.PointLight(s.candle ? 0xffc27a : 0xff9a4a, s.candle ? 7 : 26, s.candle ? 8 : 15, 2);
    light.position.copy(tip).add(new THREE.Vector3(0, 0.18, 0)); group.add(light);
    const flame = new THREE.Mesh(flameGeo, new THREE.MeshBasicMaterial({ map: M.flame, color: new THREE.Color(3.2, 1.7, 0.55), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: true }));
    flame.position.copy(tip); flame.position.x -= s.dir * 0.05; flame.userData.cat = 'torch'; group.add(flame);
    if (!s.candle) { sconceB.box(s.x + s.dir * 0.3, s.y + 0.47, s.z, 0.16, 0.16, 0.16); }
    torches.push({ pos: tip.clone(), light, flame, lit: true, phase: Math.random() * 10, candle: !!s.candle, base: s.candle ? 7 : 26 });
  });
  stickMesh.castShadow = true; stickMesh.userData.cat = 'torch'; group.add(stickMesh);
  add(sconceB, M.iron, 'torch', { cast: false });
  const lamp = new THREE.PointLight(0xffb070, 9, 14, 2); lamp.position.copy(lampPos); group.add(lamp);
  const lampFlame = new THREE.Mesh(flameGeo, new THREE.MeshBasicMaterial({ map: M.flame, color: new THREE.Color(3.0, 1.6, 0.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  lampFlame.scale.setScalar(1.3); lampFlame.position.copy(lampPos); lampFlame.userData.cat = 'torch'; group.add(lampFlame);
  // lantern housing
  ironB && sconceB.box(lampPos.x, lampPos.y - 0.18, lampPos.z, 0.34, 0.05, 0.34);

  // ---------- fake moonbeams through the light wells ----------
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0.42, 0.5, 0.7) }, uStrength: { value: 0.045 } },
    vertexShader: `varying vec3 vLocal; void main(){ vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 uColor; uniform float uStrength; varying vec3 vLocal;
      void main(){ float along = 1.0 - clamp((vLocal.y + 8.0) / 16.0, 0.0, 1.0); float edge = (1.0 - smoothstep(0.9, 1.3, abs(vLocal.x))) * (1.0 - smoothstep(0.9, 1.3, abs(vLocal.z)));
        gl_FragColor = vec4(uColor * uStrength * (0.25 + 0.75 * along) * edge, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const beams = new THREE.Group();
  const beamMesh = new THREE.Mesh(new THREE.BoxGeometry(2.6, 17, 2.6), beamMat);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-0.42, 0.80, -0.42).normalize());
  for (const [wx, wz] of WELLS) { const b = beamMesh.clone(); const mid = new THREE.Vector3(0, 13.5, wz).addScaledVector(new THREE.Vector3(0.42, 0.8, 0.42).normalize(), 8.5); b.position.copy(mid); b.quaternion.copy(q); b.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 4, 0))); b.userData.cat = 'particles'; beams.add(b); }
  group.add(beams);

  // ---------- interior volumes (height field is ignored inside them) ----------
  const interiorBoxes = [
    { min: { x: H.x0 - 0.2, y: -3.2, z: T.z0 + 0.9 }, max: { x: H.x1 + 0.2, y: H.ceil + 0.2, z: H.z1 + 0.6 } },
    { min: { x: T.x0 - 0.3, y: -1, z: T.z0 - 0.3 }, max: { x: T.x1 + 0.3, y: 6, z: T.z0 + 1 } },
    { min: { x: SH.x0 - 0.25, y: SH.y0 - 0.6, z: SH.z0 - 0.2 }, max: { x: SH.x1 + 0.25, y: SH.y1 + 3.5, z: SH.z1 + 0.25 } },
    { min: { x: L.siphon.x0 - 0.35, y: -5.6, z: L.siphon.z0 }, max: { x: L.siphon.x1 + 0.35, y: 3.2, z: L.siphon.z1 + 0.7 } },
  ];

  // ---------- triggers and respawn nodes ----------
  // places a blackout may return you to. zone: the space a node belongs to (a blackout never moves you
  // through a closed door or solid rock); dive: the node for the tunnel under the altar; float: open water above
  const airNodes = [
    { x: 0, y: 0.1, z: -40, zone: 'hall' }, { x: 0, y: 0, z: -34, zone: 'hall' }, { x: 0, y: 0, z: -27, zone: 'hall' },
    { x: 0, y: 0, z: -16, zone: 'hall', float: true }, { x: 0, y: 0, z: -6, zone: 'hall', float: true }, { x: 0, y: 0, z: 1.2, zone: 'hall', float: true },
    { x: 0, y: D.y, z: 10.4, zone: 'hall', float: true, dive: true }, { x: 0, y: C.y + 1.9, z: 11.6, zone: 'hall', float: true, dive: true },
    { x: C.x0 + 1, y: C.y, z: 13.3, zone: 'hall' }, { x: C.x1 - 1, y: C.y, z: 13.3, zone: 'hall' },
    { x: 0, y: 10.5, z: 10.5, zone: 'hall', float: true }, { x: -6, y: 10.5, z: -16, zone: 'hall', float: true }, { x: 6, y: 10.5, z: -10, zone: 'hall', float: true },
    { x: 0, y: SH.y0, z: SH.newel.z + 1.2, zone: 'shaft' },
    { x: 0, y: L.terrace.y, z: 39.5, zone: 'terrace', float: true }, { x: -1.6, y: 5.1, z: 48, zone: 'terrace' },
  ];


  return {
    group, solids, interiorBoxes, airNodes, torches, lamp, lampFlame, beams, beamMat, gate, grate, bell: bellGroup, candles, stumpTops,
    loftNE, loftSW, stumps, wellTops: WELLS.map(([x, z]) => new THREE.Vector3(x, PLATEAU_Y, z)),
    heightfield: { fn: groundHSafe, min: { x: -125, z: -125 }, max: { x: 125, z: 125 } },
  };
}

// groundH with holes mapped to a deep floor so ray/step logic never meets Infinity.
function groundHSafe(x, z) {
  const h = groundHImpl(x, z);
  return isFinite(h) ? h : -60;
}
import { groundH } from './terrain.js';
function groundHImpl(x, z) { return groundH(x, z); }
