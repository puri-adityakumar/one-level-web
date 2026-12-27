// The headland: one analytic height field drives both the visible terrain mesh and the
// outdoor collision, with notches cut for the tunnel mouth, the well shaft, the light wells
// and the siphon exit so the interior spaces connect to the outside.
import * as THREE from 'three';

function hash2(i, j) {
  let n = (i | 0) * 374761393 + (j | 0) * 668265263;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
export function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const sx = xf * xf * (3 - 2 * xf), sz = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return (a * (1 - sx) + b * sx) * (1 - sz) + (c * (1 - sx) + d * sx) * sz;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
function sdRoundRect(px, pz, hx, hz, r) {
  const qx = Math.abs(px) - hx + r, qz = Math.abs(pz) - hz + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

export const PLATEAU_Y = 20;
export const WELLS = [[0, -20], [0, -12], [0, -4], [0, 4]]; // light wells above the hall (x,z)
export const TERRACE = { y: 1.6, x0: -5.5, x1: 5.5, z0: 37.4, z1: 41.6 };

export function groundH(x, z) {
  const lateral = Math.exp(-(((x + 4) / 27) ** 2));
  const ramp = -1.8 + 2.0 * smooth(-58, -43, z);
  let beach = -5 + (ramp + 5) * lateral + (vnoise(x * 0.14 + 3, z * 0.14 + 7) - 0.5) * 0.35 * lateral;
  // low rocks flanking the beach
  beach += (vnoise(x * 0.05 + 11, z * 0.05 + 2) - 0.5) * 1.6 * smooth(8, 20, Math.abs(x)) * smooth(-70, -45, z);
  const d = sdRoundRect(x, z + 1, 34, 37, 12) + (vnoise(x * 0.07 + 5, z * 0.07 + 9) - 0.5) * 7;
  // a hill over the chapel with lower shoulders, so the headland reads as a silhouette
  const core = Math.max(Math.abs(x) - 14, Math.max(-33 - z, z - 19));
  const plateau = PLATEAU_Y - 11 * smooth(0, 20, core);
  let h = mix(beach, plateau, 1 - smooth(-2.5, 2.5, d));
  // uneven plateau top, kept flat around the well head
  const ds = Math.hypot(x, z - 15.6);
  h += (vnoise(x * 0.09 + 21, z * 0.09 + 4) - 0.5) * 1.6 * smooth(4, 10, ds) * smooth(16, 18, h);
  if (Math.abs(x) < 2.3 && z > -39.7 && z < -37.4) h = Math.min(h, 0); // recess at the tunnel mouth
  if (Math.abs(x) < 1.45 && z > 14.85 && z < 17.75) return -Infinity; // the well shaft
  for (const [wx, wz] of WELLS) if (Math.abs(x - wx) < 1.3 && Math.abs(z - wz) < 1.3) return -Infinity; // light wells
  if (Math.abs(x) < 1.7 && z > 35.3 && z < 37.5) h = Math.min(h, TERRACE.y); // siphon exit notch
  if (Math.abs(x) < TERRACE.x1 && z >= 37.5 && z < TERRACE.z1) h = mix(h, TERRACE.y + (vnoise(x * 0.3, z * 0.3) - 0.5) * 0.3, smooth(37.5, 38.2, z) * (1 - smooth(TERRACE.z1 - 0.8, TERRACE.z1, z)));
  return h;
}

export function buildTerrain(M) {
  const size = 250, seg = 250;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const set = (i, r, g, b) => { colors[i * 3] = r; colors[i * 3 + 1] = g; colors[i * 3 + 2] = b; };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let h = groundH(x, z);
    if (!isFinite(h)) h = -60;
    pos.setY(i, h);
  }
  // drop every triangle that touches a hole vertex so wells and the shaft are true openings
  {
    const idx = geo.index.array, keep = [];
    for (let i = 0; i < idx.length; i += 3) { const a = idx[i], b = idx[i + 1], c = idx[i + 2]; if (pos.getY(a) > -50 && pos.getY(b) > -50 && pos.getY(c) > -50) keep.push(a, b, c); }
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1));
  }
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = pos.getY(i), ny = n.getY(i);
    const v = vnoise(x * 0.25 + 40, z * 0.25 + 17), v2 = vnoise(x * 0.9 + 2, z * 0.9 + 31);
    if (h < PLATEAU_Y - 1.5) { // low ground: shingle above water, weed below
      const wet = smooth(0.9, -1.6, h);
      c.setRGB(mix(0.50, 0.2, wet), mix(0.52, 0.26, wet), mix(0.55, 0.25, wet));
      c.multiplyScalar(0.85 + v * 0.3);
    } else {
      // cliff vs plateau top
      const top = smooth(0.62, 0.9, ny);
      c.setRGB(mix(0.33, 0.27, top), mix(0.36, 0.34, top), mix(0.41, 0.24, top));
      c.multiplyScalar((0.8 + v * 0.35) * (0.9 + v2 * 0.2));
    }
    set(i, c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // top-down UVs at a constant world scale
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 9, pos.getZ(i) / 9);
  const mat = M.terrain;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true; mesh.castShadow = true;
  mesh.userData.cat = 'rock';
  const group = new THREE.Group();
  group.add(mesh);

  // scattered boulders on the beach and under the plateau rim
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) { const s = 1 + (vnoise(rp.getX(i) * 3 + i, rp.getY(i) * 3) - 0.5) * 0.5; rp.setXYZ(i, rp.getX(i) * s, rp.getY(i) * s * 0.7, rp.getZ(i) * s); }
  rockGeo.computeVertexNormals();
  const boulders = [];
  let seed = 9;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 46; i++) {
    const x = (rnd() - 0.5) * 90, z = -42 - rnd() * 34;
    const h = groundH(x, z);
    if (h < -1.4 || Math.abs(x) < 4.5) continue;
    boulders.push({ x, z, h, s: 0.5 + rnd() * 1.3, r: rnd() * 6.3 });
  }
  const inst = new THREE.InstancedMesh(rockGeo, M.rock, boulders.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
  boulders.forEach((b, i) => { e.set(0, b.r, 0); q.setFromEuler(e); sc.set(b.s, b.s * 0.8, b.s); m4.compose(new THREE.Vector3(b.x, b.h + b.s * 0.25, b.z), q, sc); inst.setMatrixAt(i, m4); });
  inst.castShadow = true; inst.receiveShadow = true;
  inst.userData.cat = 'rock';
  group.add(inst);

  // climbing ledges from the siphon terrace up to the crown
  const ledges = [
    { x: -2.4, z: 42.3, top: 2.3, sx: 3.6, sz: 2.9, yaw: 0.3 },
    { x: 0.6, z: 43.4, top: 3.0, sx: 3.3, sz: 3.1, yaw: -0.4 },
    { x: 3.4, z: 44.4, top: 3.7, sx: 3.3, sz: 2.9, yaw: 0.5 },
    { x: 1.6, z: 46.3, top: 4.4, sx: 3.4, sz: 2.9, yaw: 0.1 },
  ];
  const crown = { x: -1.6, z: 48.0, top: 5.1, sx: 6.5, sz: 6.0 };
  const solids = [];
  const ledgeGeo = new THREE.BoxGeometry(1, 1, 1);
  const lg = [];
  const mkLedge = (L, thick) => {
    const g = ledgeGeo.clone();
    g.scale(L.sx, thick, L.sz);
    const rp2 = g.attributes.position;
    for (let i = 0; i < rp2.count; i++) { rp2.setY(i, rp2.getY(i) + (vnoise(rp2.getX(i) * 2 + L.x, rp2.getZ(i) * 2 + L.z) - 0.5) * 0.12 * (rp2.getY(i) < 0 ? 1 : 0)); rp2.setX(i, rp2.getX(i) + (vnoise(rp2.getZ(i) * 3 + i, i) - 0.5) * 0.25); }
    g.computeVertexNormals();
    const uv2 = g.attributes.uv;
    for (let i = 0; i < uv2.count; i++) uv2.setXY(i, uv2.getX(i) * L.sx / 3, uv2.getY(i) * Math.max(L.sx, L.sz) / 3);
    g.rotateY(L.yaw || 0);
    g.translate(L.x, L.top - thick / 2, L.z);
    lg.push(g);
  };
  for (const L of [...ledges, crown]) { mkLedge(L, 1.1); solids.push({ kind: 'box', cx: L.x, cy: L.top - 0.55, cz: L.z, sx: L.sx, sy: 1.1, sz: L.sz, yaw: L.yaw || 0, tag: 'rock' }); }
  const ledgeMesh = new THREE.Mesh(mergeSimple(lg), M.rock);
  ledgeMesh.castShadow = true; ledgeMesh.receiveShadow = true; ledgeMesh.userData.cat = 'rock';
  group.add(ledgeMesh);
  // a fallen pillar marks the crown: the place to stand
  return { group, solids, ledges, crown, boulders };
}

function mergeSimple(geos) {
  let total = 0, idx = 0;
  for (const g of geos) { total += g.attributes.position.count; idx += g.index.count; }
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2);
  const index = new Uint32Array(idx);
  let vo = 0, io = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, vo * 3); nor.set(g.attributes.normal.array, vo * 3); uv.set(g.attributes.uv.array, vo * 2);
    for (let i = 0; i < g.index.count; i++) index[io + i] = g.index.getX(i) + vo;
    vo += g.attributes.position.count; io += g.index.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}
