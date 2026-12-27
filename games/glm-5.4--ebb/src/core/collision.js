// collision.js — pure-math collision library for a vertical-capsule character controller.
// No DOM, no three.js. Every collider is a plain object with x/y/z number fields.

const EPS = 1e-9;
const finite = Number.isFinite;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Module-level scratch. The entry points are not re-entrant: never call one from
// inside an opts.filter callback (a filter must only inspect the collider it is given).
const N = { x: 0, y: 0, z: 0 }; // world-space normal of the most recent contact
const LIST = []; // broadphase result
const Q = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } }; // query AABB
const DIRS = [1, 0, -1, 0, 0, 1, 0, -1]; // +x, -x, +z, -z
const DIAG8 = [1, 0, 0.7071, 0.7071, 0, 1, -0.7071, 0.7071, -1, 0, -0.7071, -0.7071, 0, -1, 0.7071, -0.7071]; // 8 directions
const EDGE_REACH = 3; // m: how far resolveCapsule searches for the edge of flat high ground the feet are inside
const EDGE_STEP = 0.25; // m: most it moves the player per call toward such an edge
let edgePushed = false; // per resolveCapsule call: the edge push already happened (reset at the start of each call)

// ── Collider constructors ─────────────────────────────────────────────────────

/** Axis-aligned box, or an OBB when yaw ≠ 0 (rotated about the vertical axis through its center). */
export function box(min, max, { yaw = 0, tag = null, id = null } = {}) {
  const cx = (min.x + max.x) / 2, cy = (min.y + max.y) / 2, cz = (min.z + max.z) / 2;
  const c = {
    type: 'box',
    min: { x: min.x, y: min.y, z: min.z },
    max: { x: max.x, y: max.y, z: max.z },
    center: { x: cx, y: cy, z: cz },
    half: { x: (max.x - min.x) / 2, y: (max.y - min.y) / 2, z: (max.z - min.z) / 2 },
    yaw, cos: Math.cos(yaw), sin: Math.sin(yaw), tag, id,
  };
  c.aabb = aabbOf(c);
  return c;
}

/** Vertical cylinder from y0 to y1 at (x, z). */
export function cylinder(x, z, y0, y1, r, { tag = null, id = null } = {}) {
  const c = { type: 'cylinder', x, z, y0, y1, r, tag, id };
  c.aabb = aabbOf(c);
  return c;
}

export function sphere(x, y, z, r, { tag = null, id = null } = {}) {
  const c = { type: 'sphere', x, y, z, r, tag, id };
  c.aabb = aabbOf(c);
  return c;
}

/** Ground surface fn(x, z) over the XZ rectangle [min.x..max.x] × [min.z..max.z].
 *  fn may return -Infinity for holes. Outside the rectangle the surface does not exist. */
export function heightfield(fn, min, max, { tag = null, id = null } = {}) {
  // Rough y-range for the broadphase. Queries test heightfields on XZ only, so this
  // estimate never decides whether a heightfield is found; it only feeds aabbOf().
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i <= 8; i++) {
    for (let j = 0; j <= 8; j++) {
      const h = fn(min.x + ((max.x - min.x) * i) / 8, min.z + ((max.z - min.z) * j) / 8);
      if (finite(h)) { if (h < lo) lo = h; if (h > hi) hi = h; }
    }
  }
  if (lo === Infinity) { lo = -1e6; hi = 1e6; }
  const c = {
    type: 'heightfield', fn,
    min: { x: min.x, z: min.z }, max: { x: max.x, z: max.z }, yMin: lo, yMax: hi, tag, id,
  };
  c.aabb = aabbOf(c);
  return c;
}

/** World AABB of a collider (cached on creation; for an OBB it encloses the rotated box). */
export function aabbOf(c) {
  if (c.aabb) return c.aabb;
  let a;
  if (c.type === 'box') {
    // Extent of a rotated rectangle along an axis: |hx·cos| + |hz·sin|.
    const ex = Math.abs(c.half.x * c.cos) + Math.abs(c.half.z * c.sin);
    const ez = Math.abs(c.half.x * c.sin) + Math.abs(c.half.z * c.cos);
    a = { min: { x: c.center.x - ex, y: c.min.y, z: c.center.z - ez }, max: { x: c.center.x + ex, y: c.max.y, z: c.center.z + ez } };
  } else if (c.type === 'cylinder') {
    a = { min: { x: c.x - c.r, y: c.y0, z: c.z - c.r }, max: { x: c.x + c.r, y: c.y1, z: c.z + c.r } };
  } else if (c.type === 'sphere') {
    a = { min: { x: c.x - c.r, y: c.y - c.r, z: c.z - c.r }, max: { x: c.x + c.r, y: c.y + c.r, z: c.z + c.r } };
  } else {
    a = { min: { x: c.min.x, y: c.yMin, z: c.min.z }, max: { x: c.max.x, y: c.yMax, z: c.max.z } };
  }
  c.aabb = a;
  return a;
}

// ── Broadphase: uniform XZ grid ───────────────────────────────────────────────

export function createWorld({ cell = 4 } = {}) {
  const grid = new Map();
  const colliders = [];
  let stamp = 0;
  // Cell keys pack (ix, iz) into one exact integer; the guards keep a runaway AABB
  // (e.g. ±1e9) from iterating billions of cells.
  const OFF = 1 << 20, SPAN = 1 << 21, MAX_CELLS = 8192;
  const key = (ix, iz) => (ix + OFF) * SPAN + (iz + OFF);
  // Cell range of an AABB, written into RX0/RX1/RZ0/RZ1 (no allocation in the hot path).
  let RX0 = 0, RX1 = 0, RZ0 = 0, RZ1 = 0;
  function cellRange(a) {
    RX0 = clamp(Math.floor(a.min.x / cell), -OFF + 1, OFF - 2);
    RZ0 = clamp(Math.floor(a.min.z / cell), -OFF + 1, OFF - 2);
    RX1 = clamp(Math.floor(a.max.x / cell), RX0, RX0 + MAX_CELLS);
    RZ1 = clamp(Math.floor(a.max.z / cell), RZ0, RZ0 + MAX_CELLS);
  }

  function register(c) {
    cellRange(aabbOf(c));
    const keys = [];
    for (let ix = RX0; ix <= RX1; ix++) {
      for (let iz = RZ0; iz <= RZ1; iz++) {
        const k = key(ix, iz);
        let arr = grid.get(k);
        if (!arr) { arr = []; grid.set(k, arr); }
        arr.push(c);
        keys.push(k);
      }
    }
    c._cells = keys;
  }

  return {
    cell,
    colliders,
    add(c) { colliders.push(c); register(c); return c; },
    remove(c) {
      const i = colliders.indexOf(c);
      if (i >= 0) colliders.splice(i, 1);
      const keys = c._cells;
      if (keys) {
        for (const k of keys) {
          const arr = grid.get(k);
          if (!arr) continue;
          const j = arr.indexOf(c);
          if (j >= 0) arr.splice(j, 1);
          if (arr.length === 0) grid.delete(k);
        }
      }
      c._cells = null;
    },
    /** All colliders whose AABB overlaps `aabb` (heightfields: XZ overlap only). */
    query(aabb, out) {
      if (!out) out = [];
      out.length = 0;
      if (!finite(aabb.min.x) || !finite(aabb.min.z)) return out;
      stamp++;
      cellRange(aabb);
      for (let ix = RX0; ix <= RX1; ix++) {
        for (let iz = RZ0; iz <= RZ1; iz++) {
          const arr = grid.get(key(ix, iz));
          if (!arr) continue;
          for (let i = 0; i < arr.length; i++) {
            const c = arr[i];
            if (c._q === stamp) continue; // already reported from another cell
            c._q = stamp;
            const a = c.aabb;
            if (a.min.x > aabb.max.x || a.max.x < aabb.min.x || a.min.z > aabb.max.z || a.max.z < aabb.min.z) continue;
            if (c.type !== 'heightfield' && (a.min.y > aabb.max.y || a.max.y < aabb.min.y)) continue;
            out.push(c);
          }
        }
      }
      return out;
    },
  };
}

// ── Narrowphase: capsule vs one shape ─────────────────────────────────────────
// The capsule is the vertical segment (x, y0..y1, z) with radius r.
// Each function returns the penetration depth (> 0) or 0, and leaves the
// world-space contact normal (pointing from the solid toward the capsule) in N.

/** Rotates a local normal into world space. */
function toWorld(c, nx, ny, nz) {
  if (c.yaw !== 0) {
    const wx = c.cos * nx + c.sin * nz, wz = -c.sin * nx + c.cos * nz;
    nx = wx; nz = wz;
  }
  N.x = nx; N.y = ny; N.z = nz;
}

function capsuleBox(c, x, y0, y1, z, r) {
  // Work in the box's local frame (translate to its center, un-rotate).
  let lx = x - c.center.x, lz = z - c.center.z;
  if (c.yaw !== 0) {
    const tx = c.cos * lx - c.sin * lz;
    lz = c.sin * lx + c.cos * lz;
    lx = tx;
  }
  const ly0 = y0 - c.center.y, ly1 = y1 - c.center.y;
  const hx = c.half.x, hy = c.half.y, hz = c.half.z;
  // Closest pair between a vertical segment and a box by alternating projections:
  // only the y coordinates move, and they settle within two rounds.
  const qx = clamp(lx, -hx, hx), qz = clamp(lz, -hz, hz);
  let py = (ly0 + ly1) * 0.5, qy = py;
  for (let i = 0; i < 3; i++) {
    qy = clamp(py, -hy, hy);
    const npy = clamp(qy, ly0, ly1);
    const done = Math.abs(npy - py) < 1e-7;
    py = npy;
    if (done) break;
  }
  const dx = lx - qx, dy = py - qy, dz = lz - qz;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 > EPS) {
    const d = Math.sqrt(d2);
    if (d >= r) return 0;
    toWorld(c, dx / d, dy / d, dz / d);
    return r - d;
  }
  // The segment pierces the box: leave through the face that needs the smallest push.
  let best = hx - lx + r, nx = 1, ny = 0, nz = 0; // +x
  let v = lx + hx + r; // -x
  if (v < best) { best = v; nx = -1; }
  v = hz - lz + r; // +z
  if (v < best) { best = v; nx = 0; nz = 1; }
  v = lz + hz + r; // -z
  if (v < best) { best = v; nz = -1; }
  v = hy - ly0 + r; // +y: the capsule is sunk into the top
  if (v < best) { best = v; nz = 0; ny = 1; }
  v = ly1 + hy + r; // -y: the capsule is buried under the bottom
  if (v < best) { best = v; ny = -1; }
  toWorld(c, nx, ny, nz);
  return best;
}

function capsuleCylinder(c, x, y0, y1, z, r) {
  const dx = x - c.x, dz = z - c.z, hd = Math.sqrt(dx * dx + dz * dz); // horizontal offset from the axis
  const R = c.r, Y0 = c.y0, Y1 = c.y1;
  let nx = 0, ny = 0, nz = 0, pen = 0;
  if (y0 <= Y1 && y1 >= Y0) {
    // The segment's height range overlaps the side surface.
    if (hd >= R) {
      if (hd - R >= r) return 0;
      nx = dx / hd; nz = dz / hd; // hd ≥ R > 0
      pen = r - (hd - R);
    } else {
      // The segment is inside: out through the side, the top cap or the bottom cap, whichever is nearest.
      const outSide = R - hd + r, outUp = Y1 - y0 + r, outDown = y1 - Y0 + r;
      if (outUp <= outSide && outUp <= outDown) { ny = 1; pen = outUp; }
      else if (outDown < outSide && outDown < outUp) { ny = -1; pen = outDown; }
      else { if (hd > EPS) { nx = dx / hd; nz = dz / hd; } else { nx = 1; } pen = outSide; }
    }
  } else {
    // Entirely above the top cap or below the bottom cap: the closest point is on the flat cap or on its rim.
    const top = y0 > Y1;
    const dy = top ? y0 - Y1 : Y0 - y1; // vertical gap to the cap plane (≥ 0)
    let d;
    if (hd <= R) { d = dy; ny = top ? 1 : -1; }
    else {
      const side = hd - R; // horizontal gap to the rim
      d = Math.sqrt(side * side + dy * dy);
      if (d > EPS) { nx = (dx / hd) * (side / d); nz = (dz / hd) * (side / d); ny = (top ? dy : -dy) / d; }
    }
    if (d >= r) return 0;
    pen = r - d;
  }
  N.x = nx; N.y = ny; N.z = nz;
  return pen;
}

function capsuleSphere(c, x, y0, y1, z, r) {
  const py = clamp(c.y, y0, y1);
  const dx = x - c.x, dy = py - c.y, dz = z - c.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d >= r + c.r) return 0;
  if (d > EPS) { N.x = dx / d; N.y = dy / d; N.z = dz / d; } else { N.x = 0; N.y = 1; N.z = 0; }
  return r + c.r - d;
}

/** Capsule vs one solid (anything but a heightfield). Shared by resolve and pointFree. */
function capsuleVs(c, x, y0, y1, z, r) {
  if (c.type === 'box') return capsuleBox(c, x, y0, y1, z, r);
  if (c.type === 'cylinder') return capsuleCylinder(c, x, y0, y1, z, r);
  if (c.type === 'sphere') return capsuleSphere(c, x, y0, y1, z, r);
  return 0;
}

/** Height at (x, z), clamped into the rectangle; NaN for holes. */
function hfSample(c, x, z) {
  const h = c.fn(clamp(x, c.min.x, c.max.x), clamp(z, c.min.z, c.max.z));
  return finite(h) ? h : NaN;
}

/** Unit surface normal of a heightfield at (x, z), written into out (x, y, z).
 *  `h` is the height there when already known (saves one evaluation). */
function hfNormal(c, x, z, out, h) {
  const e = 0.05;
  if (h === undefined) h = hfSample(c, x, z);
  const ax = hfSample(c, x + e, z), az = hfSample(c, x, z + e);
  const gx = h === h && ax === ax ? (ax - h) / e : 0; // forward differences; NaN never equals itself
  const gz = h === h && az === az ? (az - h) / e : 0;
  const il = 1 / Math.sqrt(gx * gx + gz * gz + 1);
  out.x = -gx * il; out.y = il; out.z = -gz * il;
}

/** Heightfield part of resolveCapsule. Returns true when the position was changed. */
function heightfieldResolve(c, pos, radius, stepUp, ignoreAbove, out) {
  const fn = c.fn;
  let x = pos.x, z = pos.z;
  if (x < c.min.x || x > c.max.x || z < c.min.z || z > c.max.z) return false;
  let h = fn(x, z);
  if (!finite(h)) return false; // a hole: no ground here
  // By default a surface far above the feet is solid ground the player stands inside (a cliff, a hill), not
  // an overhead interior: games with interiors under terrain exclude the heightfield there with opts.filter.
  // opts.ignoreAbove = d switches on the implicit rule instead: a surface more than d above the feet is
  // treated as an overhead and ignored.
  if (ignoreAbove !== undefined && h - pos.y > ignoreAbove) return false;
  let moved = false;
  const lim = pos.y + stepUp;
  if (h <= lim) {
    // The feet are on walkable ground. Ground that rises above the step limit within the
    // capsule's footprint is a wall: keep the capsule a full radius away from its foot,
    // so a cliff, a tall step or a too-steep slope cannot be walked into.
    for (let d = 0; d < 8; d += 2) {
      const ux = DIRS[d], uz = DIRS[d + 1];
      x = pos.x; z = pos.z;
      const fx = x + ux * radius, fz = z + uz * radius;
      if (fx < c.min.x || fx > c.max.x || fz < c.min.z || fz > c.max.z) continue;
      if (!(fn(fx, fz) > lim)) continue; // low ground (or a hole): nothing to block
      // March inward to bracket the foot, then bisect for it.
      let lo = 0, hi = radius;
      for (let k = 1; k <= 3; k++) {
        const t = (radius * k) / 4;
        if (fn(x + ux * t, z + uz * t) > lim) { hi = t; break; }
        lo = t;
      }
      for (let k = 0; k < 3; k++) {
        const m = (lo + hi) * 0.5;
        if (fn(x + ux * m, z + uz * m) > lim) hi = m; else lo = m;
      }
      const pen = radius - (lo + hi) * 0.5;
      if (pen > 1e-6) {
        pos.x -= ux * pen; pos.z -= uz * pen; moved = true;
        // Report it like a wall contact, so bump events and the mantle check see cliffs too.
        out.wallNormal.x -= ux; out.wallNormal.z -= uz; out.wallCollider = c; out.touched.add(c);
      }
    }
    x = pos.x; z = pos.z;
    h = fn(x, z);
  }
  const rel = h - pos.y;
  if (rel > stepUp) {
    // The feet are inside ground too steep to step onto: project outward, downhill along the gradient.
    // On flat high ground (zero gradient) head for the nearest edge of the high ground instead.
    const e = 0.1;
    const ax = hfSample(c, x + e, z), bx = hfSample(c, x - e, z);
    const az = hfSample(c, x, z + e), bz = hfSample(c, x, z - e);
    const gx = ax === ax && bx === bx ? (ax - bx) / (2 * e) : 0;
    const gz = az === az && bz === bz ? (az - bz) / (2 * e) : 0;
    const gl = Math.sqrt(gx * gx + gz * gz);
    if (gl > 1e-6) {
      const d = Math.min((rel - stepUp) / gl, radius);
      pos.x -= (gx / gl) * d; pos.z -= (gz / gl) * d;
    } else {
      // Flat high ground: the feet are under a plateau. Head for the nearest edge of the high ground when one
      // is within reach, at a bounded pace (once per call, whatever the number of solver iterations). With no
      // edge near, leave the player alone rather than ejecting them blindly: they are deep inside a hill, or in
      // a space the game should have excluded with a filter.
      if (edgePushed) return moved;
      const step = radius * 0.5;
      let bestD = Infinity, bx = 1, bz = 0;
      for (let d = 0; d < 16; d += 2) {
        const ax = DIAG8[d], az = DIAG8[d + 1];
        for (let t = step; t <= EDGE_REACH; t += step) {
          const sx = x + ax * t, sz = z + az * t;
          // Outside the rectangle the surface does not exist, which counts as an edge.
          if (sx < c.min.x || sx > c.max.x || sz < c.min.z || sz > c.max.z || !(fn(sx, sz) > lim)) {
            if (t < bestD) { bestD = t; bx = ax; bz = az; }
            break;
          }
        }
      }
      if (bestD === Infinity) return moved;
      const push = Math.min(bestD + radius, EDGE_STEP);
      pos.x += bx * push; pos.z += bz * push;
      edgePushed = true;
    }
    moved = true;
  } else if (rel > 1e-6) {
    // Walkable ground above the feet: lift the feet onto it.
    pos.y = h;
    out.grounded = true;
    hfNormal(c, x, z, out.groundNormal);
    out.groundId = c.id; out.groundCollider = c;
    out.touched.add(c);
    out.penetration += rel;
    moved = true;
  }
  return moved;
}

function resetOut(out) {
  out.grounded = false; out.groundId = null; out.ceiling = false; out.ceilingId = null;
  out.penetration = 0;
  out.groundNormal.x = 0; out.groundNormal.y = 1; out.groundNormal.z = 0;
  out.wallNormal.x = 0; out.wallNormal.y = 0; out.wallNormal.z = 0;
  out.groundCollider = null; out.ceilingCollider = null; out.wallCollider = null;
  if (out.touched instanceof Set) out.touched.clear(); else out.touched = new Set();
}

/** Fresh result object in the documented shape (plus the three *Collider extras). */
export function makeContactOut() {
  return {
    grounded: false, groundNormal: { x: 0, y: 1, z: 0 }, groundId: null,
    ceiling: false, ceilingId: null, wallNormal: { x: 0, y: 0, z: 0 },
    touched: new Set(), penetration: 0,
    groundCollider: null, ceilingCollider: null, wallCollider: null,
  };
}

/** Pushes the capsule (feet at `pos`, mutated) out of all nearby colliders.
 *  opts: stepUp (walkable rise, default 0.5), filter(c) → bool, ignoreAbove (see heightfieldResolve). */
export function resolveCapsule(world, pos, radius, height, opts = {}, out) {
  if (!out) out = makeContactOut();
  resetOut(out);
  const stepUp = opts.stepUp ?? 0.5;
  const filter = opts.filter;
  const ignoreAbove = opts.ignoreAbove;
  edgePushed = false;
  Q.min.x = pos.x - radius; Q.max.x = pos.x + radius;
  Q.min.z = pos.z - radius; Q.max.z = pos.z + radius;
  Q.min.y = pos.y - stepUp; Q.max.y = pos.y + height + radius;
  world.query(Q, LIST);
  for (let iter = 0; iter < 4; iter++) {
    let any = false;
    const y0 = pos.y + radius, y1 = pos.y + height - radius;
    for (let i = 0; i < LIST.length; i++) {
      const c = LIST[i];
      if (c.type === 'heightfield' || (filter && !filter(c))) continue;
      const pen = capsuleVs(c, pos.x, y0, y1, pos.z, radius);
      if (pen > 1e-6) {
        pos.x += N.x * pen; pos.y += N.y * pen; pos.z += N.z * pen;
        out.penetration += pen;
        out.touched.add(c);
        if (N.y > 0.55) { // walkable: the contact is a floor
          out.grounded = true;
          out.groundNormal.x = N.x; out.groundNormal.y = N.y; out.groundNormal.z = N.z;
          out.groundId = c.id; out.groundCollider = c;
        } else if (N.y < -0.55) { // a ceiling
          out.ceiling = true; out.ceilingId = c.id; out.ceilingCollider = c;
        } else { // a wall; normals accumulate and are normalised at the end
          out.wallNormal.x += N.x; out.wallNormal.y += N.y; out.wallNormal.z += N.z;
          out.wallCollider = c;
        }
        any = true;
      }
    }
    for (let i = 0; i < LIST.length; i++) {
      const c = LIST[i];
      if (c.type === 'heightfield' && (!filter || filter(c)) && heightfieldResolve(c, pos, radius, stepUp, ignoreAbove, out)) any = true;
    }
    if (!any) break;
  }
  const wn = out.wallNormal;
  const wl = Math.sqrt(wn.x * wn.x + wn.y * wn.y + wn.z * wn.z);
  if (wl > EPS) { wn.x /= wl; wn.y /= wl; wn.z /= wl; }
  return out;
}

// ── Ray casts ─────────────────────────────────────────────────────────────────
// Each returns the ray parameter t (world distance along the unit direction), or
// Infinity for a miss. They only report hits with t < best and leave the normal in N.

function rayBox(c, ox, oy, oz, dx, dy, dz, best) {
  // Transform into the box's local frame; a rotation keeps lengths, so t is unchanged.
  let lx = ox - c.center.x, lz = oz - c.center.z, vx = dx, vz = dz;
  if (c.yaw !== 0) {
    const tx = c.cos * lx - c.sin * lz; lz = c.sin * lx + c.cos * lz; lx = tx;
    vx = c.cos * dx - c.sin * dz; vz = c.sin * dx + c.cos * dz;
  }
  const o0 = lx, o1 = oy - c.center.y, o2 = lz;
  const d0 = vx, d1 = dy, d2 = vz;
  const h0 = c.half.x, h1 = c.half.y, h2 = c.half.z;
  let tmin = -Infinity, tmax = Infinity, axis = 0, sign = 0, exitAxis = 0, exitSign = 0;
  for (let i = 0; i < 3; i++) {
    const o = i === 0 ? o0 : i === 1 ? o1 : o2, d = i === 0 ? d0 : i === 1 ? d1 : d2, h = i === 0 ? h0 : i === 1 ? h1 : h2;
    if (Math.abs(d) < 1e-12) {
      if (o < -h || o > h) return Infinity; // parallel to this pair of faces and outside it
      continue;
    }
    let t1 = (-h - o) / d, t2 = (h - o) / d;
    let s1 = -1, s2 = 1; // outward normal sign of the face crossed at t1 / t2
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s1 = 1; s2 = -1; }
    if (t1 > tmin) { tmin = t1; axis = i; sign = s1; }
    if (t2 < tmax) { tmax = t2; exitAxis = i; exitSign = s2; }
    if (tmin > tmax) return Infinity;
  }
  let t, a, s;
  if (tmin >= 0) { t = tmin; a = axis; s = sign; }
  else if (tmax >= 0) { t = 0; a = exitAxis; s = exitSign; } // origin inside: report the face the ray leaves through
  else return Infinity;
  if (t >= best) return Infinity;
  toWorld(c, a === 0 ? s : 0, a === 1 ? s : 0, a === 2 ? s : 0);
  return t;
}

function rayCylinder(c, ox, oy, oz, dx, dy, dz, best) {
  const rx = ox - c.x, rz = oz - c.z, R = c.r;
  const a = dx * dx + dz * dz, b = 2 * (rx * dx + rz * dz), cc = rx * rx + rz * rz - R * R;
  let t = Infinity, nx = 0, ny = 0, nz = 0;
  if (a > 1e-14) { // the curved side
    const disc = b * b - 4 * a * cc;
    if (disc >= 0) {
      const t0 = (-b - Math.sqrt(disc)) / (2 * a);
      if (t0 >= 0 && t0 < best) {
        const y = oy + dy * t0;
        if (y >= c.y0 && y <= c.y1) {
          const px = ox + dx * t0 - c.x, pz = oz + dz * t0 - c.z, l = Math.sqrt(px * px + pz * pz) || 1;
          t = t0; nx = px / l; ny = 0; nz = pz / l;
        }
      }
    }
  }
  if (Math.abs(dy) > 1e-12) { // the two flat caps
    for (let k = 0; k < 2; k++) {
      const tc = ((k ? c.y1 : c.y0) - oy) / dy;
      if (tc >= 0 && tc < t && tc < best) {
        const px = ox + dx * tc - c.x, pz = oz + dz * tc - c.z;
        if (px * px + pz * pz <= R * R) { t = tc; nx = 0; ny = k ? 1 : -1; nz = 0; }
      }
    }
  }
  if (t === Infinity) return Infinity;
  N.x = nx; N.y = ny; N.z = nz;
  return t;
}

function raySphere(c, ox, oy, oz, dx, dy, dz, best) {
  const ex = ox - c.x, ey = oy - c.y, ez = oz - c.z;
  const b = ex * dx + ey * dy + ez * dz;
  const cc = ex * ex + ey * ey + ez * ez - c.r * c.r;
  const disc = b * b - cc;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc);
  let t = -b - s;
  if (t < 0) t = -b + s;
  if (t < 0 || t >= best) return Infinity;
  const px = ox + dx * t - c.x, py = oy + dy * t - c.y, pz = oz + dz * t - c.z;
  const l = Math.sqrt(px * px + py * py + pz * pz) || 1;
  N.x = px / l; N.y = py / l; N.z = pz / l;
  return t;
}

/** True when (x, y, z) is above the heightfield surface (or over a hole, or outside the rectangle). */
function hfAbove(c, x, y, z) {
  if (x < c.min.x || x > c.max.x || z < c.min.z || z > c.max.z) return true;
  const h = c.fn(x, z);
  return !(finite(h) && y < h);
}

/** Marches 0.1 m at a time and bisects the crossing from above the surface into it. */
function rayHeightfield(c, ox, oy, oz, dx, dy, dz, best) {
  if (!hfAbove(c, ox, oy, oz)) return Infinity; // starts below the surface: a heightfield only stops rays from above
  if (dx === 0 && dz === 0) {
    // Vertical ray: the surface is single-valued, so the hit is exactly under the origin.
    const h = c.fn(ox, oz);
    const t = oy - h;
    if (!finite(h) || t < 0 || t >= best) return Infinity;
    hfNormal(c, ox, oz, N, h);
    return t;
  }
  let t = 0;
  while (t < best) {
    const nt = Math.min(best, t + 0.1);
    if (!hfAbove(c, ox + dx * nt, oy + dy * nt, oz + dz * nt)) {
      let lo = t, hi = nt;
      for (let k = 0; k < 10; k++) {
        const m = (lo + hi) * 0.5;
        if (hfAbove(c, ox + dx * m, oy + dy * m, oz + dz * m)) lo = m; else hi = m;
      }
      hfNormal(c, ox + dx * hi, oz + dz * hi, N);
      return (lo + hi) * 0.5; // the crossing lies between the last "above" and first "below" samples
    }
    t = nt;
  }
  return Infinity;
}

function ignored(c, ignoreTags) {
  if (!ignoreTags) return false;
  if (typeof ignoreTags === 'string') return c.tag === ignoreTags;
  if (typeof ignoreTags.has === 'function') return ignoreTags.has(c.tag);
  return ignoreTags.includes(c.tag);
}

/** Returns null or { collider, point:{x,y,z}, normal:{x,y,z}, dist } (dist in world units along dir). */
export function raycast(world, origin, dir, maxDist, { filter = null, ignoreTags = null } = {}) {
  const len = Math.sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z);
  if (!(len > EPS) || !(maxDist > 0)) return null;
  const dx = dir.x / len, dy = dir.y / len, dz = dir.z / len;
  const ox = origin.x, oy = origin.y, oz = origin.z;
  const ex = ox + dx * maxDist, ey = oy + dy * maxDist, ez = oz + dz * maxDist;
  Q.min.x = Math.min(ox, ex); Q.max.x = Math.max(ox, ex);
  Q.min.y = Math.min(oy, ey); Q.max.y = Math.max(oy, ey);
  Q.min.z = Math.min(oz, ez); Q.max.z = Math.max(oz, ez);
  world.query(Q, LIST);
  let best = maxDist, hit = null;
  for (let i = 0; i < LIST.length; i++) {
    const c = LIST[i];
    if ((filter && !filter(c)) || ignored(c, ignoreTags)) continue;
    let t = Infinity;
    if (c.type === 'box') t = rayBox(c, ox, oy, oz, dx, dy, dz, best);
    else if (c.type === 'cylinder') t = rayCylinder(c, ox, oy, oz, dx, dy, dz, best);
    else if (c.type === 'sphere') t = raySphere(c, ox, oy, oz, dx, dy, dz, best);
    else if (c.type === 'heightfield') t = rayHeightfield(c, ox, oy, oz, dx, dy, dz, best);
    if (t < best) { best = t; hit = c; }
  }
  if (!hit) return null;
  return {
    collider: hit,
    point: { x: ox + dx * best, y: oy + dy * best, z: oz + dz * best },
    normal: { x: N.x, y: N.y, z: N.z },
    dist: best,
  };
}

// ── Sphere / point queries ────────────────────────────────────────────────────

/** Squared distance from a point to the closest point on a solid. */
function distSqToSolid(c, x, y, z) {
  if (c.type === 'sphere') {
    const dx = x - c.x, dy = y - c.y, dz = z - c.z;
    const d = Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - c.r);
    return d * d;
  }
  let qx, qy, qz;
  if (c.type === 'cylinder') {
    const dx = x - c.x, dz = z - c.z, hd = Math.sqrt(dx * dx + dz * dz);
    qy = clamp(y, c.y0, c.y1);
    if (hd <= c.r && qy === y) return 0; // inside
    if (qy !== y && hd <= c.r) { qx = x; qz = z; } // over a flat cap (this also covers the axis, hd ≈ 0)
    else if (hd > EPS) { qx = c.x + (c.r * dx) / hd; qz = c.z + (c.r * dz) / hd; } // side surface or rim
    else { qx = c.x + c.r; qz = c.z; }
  } else {
    let lx = x - c.center.x, lz = z - c.center.z;
    let ly = y - c.center.y;
    if (c.yaw !== 0) {
      const tx = c.cos * lx - c.sin * lz; lz = c.sin * lx + c.cos * lz; lx = tx;
    }
    qx = clamp(lx, -c.half.x, c.half.x); qy = clamp(ly, -c.half.y, c.half.y); qz = clamp(lz, -c.half.z, c.half.z);
    lx -= qx; ly -= qy; lz -= qz; // offsets to the closest point; a rotation keeps their lengths
    return lx * lx + ly * ly + lz * lz;
  }
  const ex = x - qx, ey = y - qy, ez = z - qz;
  return ex * ex + ey * ey + ez * ez;
}

/** Colliders overlapping a sphere at `point` with radius r. ignoreAbove as in pointFree. */
export function overlapSphere(world, point, r, { filter = null, ignoreAbove } = {}) {
  Q.min.x = point.x - r; Q.max.x = point.x + r;
  Q.min.y = point.y - r; Q.max.y = point.y + r;
  Q.min.z = point.z - r; Q.max.z = point.z + r;
  world.query(Q, LIST);
  const res = [];
  const r2 = r * r;
  for (let i = 0; i < LIST.length; i++) {
    const c = LIST[i];
    if (filter && !filter(c)) continue;
    if (c.type === 'heightfield') {
      if (point.x < c.min.x || point.x > c.max.x || point.z < c.min.z || point.z > c.max.z) continue;
      const h = c.fn(point.x, point.z);
      // A heightfield is solid below its surface: the sphere overlaps when its lowest point is under it.
      if (finite(h) && h >= point.y - r && !(ignoreAbove !== undefined && h - point.y > ignoreAbove)) res.push(c);
      continue;
    }
    if (distSqToSolid(c, point.x, point.y, point.z) <= r2) res.push(c);
  }
  return res;
}

/** True if a capsule with its feet at (x, y, z) touches no solid.
 *  opts: filter(c) → bool, stepUp (default 0.5), ignoreAbove (a heightfield surface more than this far
 *  above the feet counts as an overhead and is not solid; by default it is solid, like in resolveCapsule). */
export function pointFree(world, x, y, z, radius, height, { filter = null, stepUp = 0.5, ignoreAbove } = {}) {
  Q.min.x = x - radius; Q.max.x = x + radius;
  Q.min.z = z - radius; Q.max.z = z + radius;
  Q.min.y = y; Q.max.y = y + height;
  world.query(Q, LIST);
  const y0 = y + radius, y1 = y + height - radius;
  for (let i = 0; i < LIST.length; i++) {
    const c = LIST[i];
    if (filter && !filter(c)) continue;
    if (c.type === 'heightfield') {
      if (x < c.min.x || x > c.max.x || z < c.min.z || z > c.max.z) continue;
      const h = c.fn(x, z);
      // Ground is solid only if it rises above the step the capsule could climb.
      if (finite(h) && h > y + stepUp && !(ignoreAbove !== undefined && h - y > ignoreAbove)) return false;
      continue;
    }
    if (capsuleVs(c, x, y0, y1, z, radius) > 1e-4) return false;
  }
  return true;
}

/** Helper kept for call sites that prefer the shorter name. */
export const freeAt = pointFree;

/** Highest walkable ground below (x, y, z) within maxDrop, searching a list of colliders that
 *  a world.query already returned for that spot. Shared by groundHeightBelow and the controller
 *  (which probes two points with a single query). Returns the height or null. */
export function groundBelowIn(list, x, y, z, maxDrop, filter) {
  const bottom = y - maxDrop;
  let oy = y + 0.05; // start just above the feet so a resting capsule still finds its floor
  for (let k = 0; k < 4; k++) {
    const reach = oy - bottom;
    if (reach <= 0) break;
    // One downward ray over everything in the list (heightfields resolve exactly).
    let best = reach, hit = null;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (filter && !filter(c)) continue;
      let t = Infinity;
      if (c.type === 'box') t = rayBox(c, x, oy, z, 0, -1, 0, best);
      else if (c.type === 'cylinder') t = rayCylinder(c, x, oy, z, 0, -1, 0, best);
      else if (c.type === 'sphere') t = raySphere(c, x, oy, z, 0, -1, 0, best);
      else if (c.type === 'heightfield') t = rayHeightfield(c, x, oy, z, 0, -1, 0, best);
      if (t < best) { best = t; hit = c; }
    }
    if (!hit) break;
    if (N.y > 0.55) return oy - best; // N holds the normal of the nearest hit
    oy = oy - best - 1e-3; // not walkable (an underside or a wall top edge): look further down
  }
  return null;
}

/** Highest walkable ground below the feet position (x, y, z) within maxDrop, or null. */
export function groundHeightBelow(world, x, y, z, maxDrop, { filter = null } = {}) {
  Q.min.x = x; Q.max.x = x; Q.min.y = y - maxDrop; Q.max.y = y + 0.05; Q.min.z = z; Q.max.z = z;
  world.query(Q, LIST);
  return groundBelowIn(LIST, x, y, z, maxDrop, filter);
}
