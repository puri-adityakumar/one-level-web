import * as THREE from 'three';

const TAU = Math.PI * 2;
const SECTION_LENGTH = 24;

const SAND = ['#baad78', '#74a58a', '#418c82'].map((value) => new THREE.Color(value));
const STONE = [
  ['#173a51', '#235d70', '#276f79', '#448b89', '#30747c', '#4c9691'],
  ['#203c58', '#2c546c', '#37677f', '#49858d', '#396e81', '#579595'],
  ['#11374b', '#185162', '#236a71', '#397f7c', '#2a7276', '#4b8b81'],
  ['#162e48', '#27465f', '#315770', '#3c697c', '#335e77', '#517e90'],
].map((palette) => palette.map((value) => new THREE.Color(value)));

const BRANCH_PALETTES = [
  ['#712e53', '#c85166', '#f8877d', '#ffd39f'],
  ['#792b44', '#d7504d', '#f77d4b', '#ffce7f'],
  ['#5e345e', '#ab517f', '#e780a8', '#ffbfb4'],
].map((palette) => palette.map((value) => new THREE.Color(value)));

const SPONGES = [
  ['#692e4a', '#d06269', '#ffd37e'],
  ['#70432f', '#d77751', '#ffb769'],
  ['#473267', '#785d9c', '#e5acd0'],
].map((palette) => palette.map((value) => new THREE.Color(value)));

const KELP = [
  ['#10554b', '#197d61', '#64b981'],
  ['#33623d', '#668a4b', '#b8b85d'],
  ['#125954', '#298b77', '#7cc4a0'],
].map((palette) => palette.map((value) => new THREE.Color(value)));

const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;

function randomStream(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function range(random, low, high) {
  return mix(low, high, random());
}

function triangle(batch, a, b, c, ca, cb = ca, cc = ca) {
  batch.positions.push(...a, ...b, ...c);
  batch.colors.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
}

function geometryBatch() {
  return { positions: [], colors: [] };
}

function finish(batch) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(batch.colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function floorHeight(x, z) {
  const edge = clamp((Math.abs(x) - 4) / 19, 0, 1);
  return (
    -8 + 0.18 * Math.sin(z * 0.2) * Math.cos(x * 0.48) + edge * (1.25 + 0.75 * Math.sin(z * 0.26 + x * 0.6))
  );
}

function sandColor(x, z) {
  const edge = clamp((Math.abs(x) - 5 + Math.sin(z * 0.23)) / 19, 0, 1);
  const color = SAND[0].clone().lerp(SAND[1], edge);
  color.lerp(SAND[2], edge ** 4 * 0.68);
  return color.multiplyScalar(0.94 + 0.06 * Math.cos(z * 0.33 + x * 0.6));
}

function pointOnFloor(x, z, lift = 0) {
  return [x, floorHeight(x, z) + lift, z];
}

function makeFloor(batch, front, back) {
  for (let z = back; z < front; z += 2) {
    for (let x = -20; x < 20; x += 2) {
      const a = pointOnFloor(x, z);
      const b = pointOnFloor(x + 2, z);
      const c = pointOnFloor(x, z + 2);
      const d = pointOnFloor(x + 2, z + 2);
      const ca = sandColor(a[0], a[2]);
      const cb = sandColor(b[0], b[2]);
      const cc = sandColor(c[0], c[2]);
      const cd = sandColor(d[0], d[2]);
      const tint = 0.98 + 0.035 * Math.sin(x * 47.13 + z * 13.7);
      triangle(batch, a, c, b, ca.clone().multiplyScalar(tint), cc, cb);
      triangle(batch, b, c, d, cb, cc, cd);
    }
  }
}

function shadow(batch, x, z, radiusX, radiusZ, strength) {
  const center = pointOnFloor(x, z, 0.09);
  const centerColor = sandColor(x, z).multiplyScalar(0.44 * strength);
  const points = [];
  const colors = [];
  for (let n = 0; n < 10; n++) {
    const angle = (n / 10) * TAU;
    const px = x + radiusX * Math.cos(angle);
    const pz = z + radiusZ * Math.sin(angle);
    points.push(pointOnFloor(px, pz, 0.085));
    colors.push(sandColor(px, pz).multiplyScalar(0.43));
  }
  points.forEach((point, index) => {
    const next = (index + 1) % points.length;
    triangle(batch, center, points[next], point, centerColor, colors[next], colors[index]);
  });
}

// Offset rings make continuous strata with an occasional projecting ledge.
function rock(batch, random, x, y, z, width, depth, height, palette, lean = 0) {
  const count = 7;
  const baseAngle = range(random, 0, TAU);
  const angles = Array.from(
    { length: count },
    (_, i) => baseAngle + ((i + range(random, -0.19, 0.19)) / count) * TAU,
  );
  const radii = angles.map(() => range(random, 0.86, 1.08));
  const ridgeline = angles.map(() => range(random, -0.077, 0.077) * height);
  const peakX = x + lean * width;
  const peakZ = z + range(random, -0.31, 0.31) * depth;
  const tiers = [
    [0, 0.98],
    [0.22, 1.01],
    [0.52, 0.82],
    [0.63, 0.93],
    [0.86, 0.66],
    [0.98, 0.43],
  ];
  const rings = tiers.map(([level, size]) =>
    angles.map((angle, i) => {
      const radius = radii[i] * size * range(random, 0.9, 1.1);
      return [
        mix(x, peakX, level) + width * radius * Math.cos(angle),
        y + height * level + ridgeline[i] + range(random, -0.025, 0.025) * height,
        mix(z, peakZ, level) + depth * radius * Math.sin(angle),
      ];
    }),
  );
  for (let tier = 0; tier < rings.length - 1; tier++) {
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const face = range(random, 0.67, 1.22);
      const c0 = palette[tier].clone().multiplyScalar(face);
      const c1 = palette[tier + 1].clone().multiplyScalar(face * range(random, 0.79, 1.08));
      const crease = (i + tier) % 2 === 0;
      const a = rings[tier][i];
      const b = rings[tier + 1][i];
      const c = rings[tier][j];
      const d = rings[tier + 1][j];
      if (crease) {
        triangle(batch, a, b, c, c0, c1, c0);
        triangle(batch, c, b, d, c0, c1, c1);
      } else {
        triangle(batch, a, b, d, c0, c1, c1);
        triangle(batch, a, d, c, c0, c1, c0);
      }
    }
  }
  const cap = [peakX, y + height * 1.02, peakZ];
  const top = rings[rings.length - 1];
  for (let i = 0; i < count; i++) {
    const color = palette[5].clone().multiplyScalar(range(random, 0.83, 1.12));
    triangle(batch, cap, top[(i + 1) % count], top[i], color);
  }
}

function tube(batch, start, end, baseRadius, tipRadius, baseColor, tipColor) {
  const direction = new THREE.Vector3().fromArray(end).sub(new THREE.Vector3().fromArray(start)).normalize();
  const axis = new THREE.Vector3(0, 0, 1);
  if (Math.abs(direction.z) > 0.85) axis.set(0, 1, 0);
  const u = axis.cross(direction).normalize();
  const v = new THREE.Vector3().crossVectors(direction, u);
  const sides = 5;
  const ring = Array.from({ length: sides }, (_, index) => {
    const angle = (index * TAU) / sides;
    return u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
  });
  const points = (center, radius) =>
    ring.map((ray) =>
      ray.clone().multiplyScalar(radius).add(new THREE.Vector3().fromArray(center)).toArray(),
    );
  const a = points(start, baseRadius);
  const b = points(end, tipRadius);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    triangle(batch, a[i], a[j], b[i], baseColor, baseColor, tipColor);
    triangle(batch, a[j], b[j], b[i], baseColor, tipColor, tipColor);
    triangle(batch, b[i], b[j], end, tipColor);
  }
}

function branchingCoral(batch, random, x, y, z, scale, palette, yaw, fan = false) {
  const stem = [x, y, z];
  const heart = [x, y + scale * 0.43, z];
  tube(batch, stem, heart, scale * (fan ? 0.09 : 0.15), scale * 0.095, palette[0], palette[1]);
  const branches = fan ? 8 : 6;
  for (let i = 0; i < branches; i++) {
    const orbit = yaw + i * 2.39996;
    const outward = fan ? mix(-1.08, 1.08, i / (branches - 1)) : range(random, 0.36, 0.83);
    const ux = fan ? Math.cos(yaw) : Math.cos(orbit);
    const uz = fan ? Math.sin(yaw) : Math.sin(orbit);
    const tipHeight = fan ? 1.45 - Math.abs(outward) * 0.59 : range(random, 0.78, 1.35);
    const root = [x, y + range(random, 0.11, 0.37) * scale, z];
    const elbow = [
      x + ux * outward * scale * 0.5,
      y + tipHeight * scale * 0.59,
      z + uz * outward * scale * 0.5,
    ];
    const bud = [x + ux * outward * scale, y + tipHeight * scale, z + uz * outward * scale];
    const width = scale * (fan ? range(random, 0.041, 0.058) : range(random, 0.072, 0.106));
    tube(batch, root, elbow, width, width * 0.82, palette[0], palette[1]);
    tube(batch, elbow, bud, width * 0.82, width * 0.33, palette[1], palette[3]);

    const forks = fan ? 3 : 2;
    for (let fork = 0; fork < forks; fork++) {
      const t = 0.1 + 0.26 * fork;
      const anchor = elbow.map((value, axis) => mix(value, bud[axis], t));
      const sign = fork % 2 ? -1 : 1;
      const side = scale * range(random, 0.14, 0.27) * sign;
      const dx = fan ? ux * side : -uz * side;
      const dz = fan ? uz * side : ux * side;
      const knot = [anchor[0] + dx * 0.82, anchor[1] + scale * 0.2, anchor[2] + dz * 0.82];
      const tip = [knot[0] + dx * 0.27, knot[1] + scale * range(random, 0.12, 0.23), knot[2] + dz * 0.27];
      tube(batch, anchor, knot, width * 0.6, width * 0.46, palette[1], palette[2]);
      tube(batch, knot, tip, width * 0.46, width * 0.23, palette[2], palette[3]);
    }
  }
}

function cupSponge(batch, random, x, y, z, radius, height, palette) {
  const sides = 8;
  const driftX = range(random, -0.45, 0.45) * height;
  const driftZ = range(random, -0.32, 0.32) * height;
  const tiers = [
    [0, 0.61],
    [0.43, 0.91],
    [0.89, 1.03],
    [1, 0.96],
    [0.96, 0.65],
    [0.47, 0.6],
  ];
  const rings = tiers.map(([level, size]) =>
    Array.from({ length: sides }, (_, i) => {
      const angle = (i / sides) * TAU;
      const scallop = i % 2 === 0 ? 1.1 : 0.91;
      return [
        x + Math.cos(angle) * radius * size * scallop + driftX * level,
        y + height * level + Math.cos(angle + 0.65) * radius * level * 0.19,
        z + Math.sin(angle) * radius * size * scallop + driftZ * level,
      ];
    }),
  );
  const colors = [
    palette[0],
    palette[1],
    palette[1],
    palette[2],
    palette[0],
    palette[0].clone().multiplyScalar(0.34),
  ];
  for (let tier = 0; tier < rings.length - 1; tier++) {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const shade = i % 2 ? 0.86 : 1.1;
      const low = colors[tier].clone().multiplyScalar(shade);
      const high = colors[tier + 1].clone().multiplyScalar(shade);
      const a = rings[tier][i];
      const b = rings[tier + 1][i];
      const c = rings[tier][j];
      const d = rings[tier + 1][j];
      triangle(batch, a, b, c, low, high, low);
      triangle(batch, c, b, d, low, high, high);
    }
  }
  const center = [x + driftX * 0.47, y + height * 0.46, z + driftZ * 0.47];
  const bottom = rings[rings.length - 1];
  for (let i = 0; i < sides; i++) {
    triangle(batch, center, bottom[(i + 1) % sides], bottom[i], colors[5]);
  }
}

function plateCoral(batch, random, x, y, z, scale, palette) {
  for (let i = 0; i < 3; i++) {
    const rotate = range(random, 0, TAU);
    const size = scale * (0.95 - i * 0.14);
    const height = scale * (0.25 + i * 0.28);
    const stem = [x, y + height, z];
    const center = [x + Math.cos(rotate) * size * 0.3, y + height + 0.09, z + Math.sin(rotate) * size * 0.3];
    tube(batch, [x, y, z], stem, scale * 0.093, scale * 0.065, palette[0], palette[1]);
    const rim = [];
    const rimInside = [];
    for (let j = 0; j < 12; j++) {
      const angle = (j / 12) * TAU + rotate;
      const wave = j % 2 ? 0.95 : range(random, 1.02, 1.16);
      const dx = Math.cos(angle) * size * wave;
      const dz = Math.sin(angle) * size * wave * 0.78;
      const dy = (0.16 + Math.sin(angle + rotate) * 0.12 + 0.05 * (j % 2)) * scale;
      rim.push([center[0] + dx, center[1] + dy, center[2] + dz]);
      rimInside.push([center[0] + dx * 0.86, center[1] + dy * 0.85, center[2] + dz * 0.86]);
    }
    for (let j = 0; j < rim.length; j++) {
      const k = (j + 1) % rim.length;
      const stripe = palette[2].clone().multiplyScalar(j % 2 ? 0.88 : 1.06);
      triangle(batch, center, rimInside[k], rimInside[j], palette[1], stripe, stripe);
      triangle(batch, rimInside[j], rimInside[k], rim[k], stripe, stripe, palette[3]);
      triangle(batch, rimInside[j], rim[k], rim[j], stripe, palette[3], palette[3]);
      triangle(batch, stem, rim[j], rim[k], palette[0], palette[1], palette[1]);
    }
  }
}

function starfish(batch, x, z, size, yaw) {
  const center = pointOnFloor(x, z, size * 0.14);
  const shine = new THREE.Color('#ef9860');
  const red = new THREE.Color('#bd4f43');
  const tip = new THREE.Color('#f6ab71');
  const rim = Array.from({ length: 10 }, (_, i) => {
    const angle = yaw + (i * TAU) / 10;
    const radius = size * (i % 2 ? 0.32 : 1);
    return pointOnFloor(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius, size * 0.08);
  });
  for (let i = 0; i < rim.length; i++) {
    triangle(batch, center, rim[(i + 1) % rim.length], rim[i], shine, tip, i % 2 ? tip : red);
  }
}

function kelp(batch, random, x, y, z, height, palette) {
  const blades = 5 + Math.floor(random() * 3);
  const yaw = range(random, 0, TAU);
  for (let i = 0; i < blades; i++) {
    const angle = yaw + i * 2.39996;
    const ux = Math.cos(angle);
    const uz = Math.sin(angle);
    const bladeHeight = height * range(random, 0.53, 1.15);
    const reach = height * range(random, 0.15, 0.47);
    const width = bladeHeight * range(random, 0.079, 0.125);
    const points = Array.from({ length: 9 }, (_, j) => {
      const t = j / 8;
      const spread = j === 8 ? 0.012 : (0.16 + Math.sin(Math.PI * t) * 0.84) * (j % 2 ? 0.86 : 1);
      const curl = reach * t ** 1.32;
      const wave = Math.sin(t * 8 + i) * t * reach * 0.21;
      const cx = x + ux * curl - uz * wave;
      const cy = y + bladeHeight * (t - t ** 5 * 0.085);
      const cz = z + uz * curl + ux * wave;
      return [
        [cx - uz * spread * width, cy - 0.035, cz + ux * spread * width],
        [cx + ux * width * spread * 0.29, cy, cz + uz * width * spread * 0.29],
        [cx + uz * spread * width, cy + 0.045, cz - ux * spread * width],
      ];
    });
    for (let j = 0; j < points.length - 1; j++) {
      const [left, spine, right] = points[j];
      const [a, b, c] = points[j + 1];
      const shaded = palette[0].clone().lerp(palette[1], j / 8);
      const lit = palette[1].clone().lerp(palette[2], j / 8);
      triangle(batch, left, a, spine, shaded, shaded, lit);
      triangle(batch, spine, a, b, lit, shaded, lit);
      triangle(batch, spine, b, right, lit, lit, shaded);
      triangle(batch, right, b, c, shaded, lit, shaded);
    }
  }
}

function coralGarden(stone, plants, random, x, z, size, variant, side) {
  const y = floorHeight(x, z);
  const rockPalette = STONE[variant % 3];
  const branchColors = BRANCH_PALETTES[variant % 3];
  shadow(stone, x + side * 0.26, z, size * 1.32, size * 1.47, 0.48);
  rock(stone, random, x, y - 0.35, z, size * 0.84, size * 0.89, size * 0.63, rockPalette);
  const coralX = x - side * size * 0.13;
  const coralY = y - 0.35 + size * 0.56;
  branchingCoral(
    stone,
    random,
    coralX,
    coralY,
    z + size * 0.05,
    size * 0.84,
    branchColors,
    range(random, -1.3, 1.3),
    variant % 3 === 2,
  );
  plateCoral(
    stone,
    random,
    x + side * size * 0.4,
    y + size * 0.12,
    z + size * 0.51,
    size * 0.51,
    BRANCH_PALETTES[(variant + 1) % 3],
  );
  const spongeColors = SPONGES[(variant + 1) % 3];
  for (let i = 0; i < 4; i++) {
    const angle = range(random, 0, TAU);
    const px = x + Math.cos(angle) * size * 0.57;
    const pz = z + Math.sin(angle) * size * 0.73;
    cupSponge(
      stone,
      random,
      px,
      y + size * 0.19,
      pz,
      size * range(random, 0.1, 0.19),
      size * range(random, 0.32, 0.61),
      spongeColors,
    );
  }
  const kx = x + side * size * 0.78;
  const kz = z - size * 0.48;
  kelp(plants, random, kx, floorHeight(kx, kz), kz, size * 2.52, KELP[variant % 3]);
}

function cliffLine(stone, plants, random, side, front, index) {
  const depth = front - SECTION_LENGTH * 0.5;
  const phase = index * 1.42 + side * 1.25;
  const offset = 2.05 * Math.sin(phase) + 1.05 * Math.cos(index * 0.64 - side);
  const palette = STONE[(index + (side === 1 ? 1 : 0)) % 3];
  const crest = range(random, 15, 22) + 5 * Math.sin(phase * 0.91);
  rock(stone, random, side * (34 + offset), -10, depth + 3, 9.9, 18, crest + 10, STONE[3], side * 0.14);
  rock(
    stone,
    random,
    side * (23.2 + offset * 0.84),
    -9.8,
    depth + 2,
    range(random, 7.3, 8.4),
    range(random, 11.5, 16),
    crest,
    palette,
    side * 0.24,
  );
  rock(
    stone,
    random,
    side * (21.2 + offset * 0.54),
    -9.35,
    depth - 7.3,
    range(random, 5.8, 6.8),
    range(random, 6.7, 9.4),
    crest * range(random, 0.54, 0.8),
    palette,
    side * 0.22,
  );
  const spurX = side * (19.2 + offset * 0.43);
  const spurZ = depth + range(random, -5, 9);
  rock(
    stone,
    random,
    spurX,
    -8.65,
    spurZ,
    range(random, 3.25, 4.2),
    6.65,
    range(random, 6.5, 10.6),
    palette,
    side * 0.21,
  );

  const terrace = [spurX + side * 0.4, -8.1 + range(random, 1.4, 2.1), spurZ + 5.0];
  plateCoral(stone, random, ...terrace, range(random, 0.95, 1.55), BRANCH_PALETTES[index % 3]);
  const kx = spurX + side * 0.05;
  const kz = spurZ + 5.1;
  kelp(plants, random, kx, floorHeight(kx, kz), kz, range(random, 7.4, 10.2), KELP[index % 3]);
}

const FISH_COLORS = [
  ['#1e6080', '#7ed0b5', '#dbedaf', '#f4b04f', '#f9d470'],
  ['#49396f', '#dd786e', '#fff0bc', '#9e3d64', '#efb17c'],
  ['#225575', '#49adad', '#bde4bf', '#297484', '#82dad1'],
  ['#3d4d7b', '#777eb1', '#f0ceae', '#455385', '#ec8881'],
].map((palette) => palette.map((value) => new THREE.Color(value)));

function fishShape(variant) {
  const batch = geometryBatch();
  const [dorsal, flank, belly, band, fin] = FISH_COLORS[variant];
  const form = [1, 1.14, 0.67, 0.79][variant];
  const sides = 8;
  const ribs = [
    [-0.57, 0.052, 0.065],
    [-0.36, 0.18, 0.093],
    [-0.15, 0.27, 0.14],
    [0.04, 0.28, 0.15],
    [0.17, 0.25, 0.139],
    [0.36, 0.16, 0.1],
    [0.52, 0.045, 0.045],
  ];
  const rings = ribs.map(([x, height, width]) =>
    Array.from({ length: sides }, (_, i) => {
      const angle = (i / sides) * TAU;
      return [x, height * Math.cos(angle) * form, width * Math.sin(angle)];
    }),
  );
  for (let rib = 0; rib < rings.length - 1; rib++) {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const isStripe = (rib === 3 || (variant === 1 && rib === 1)) && i !== 0 && i !== 7;
      const color = isStripe ? band : flank;
      const a = rings[rib][i];
      const b = rings[rib + 1][i];
      const c = rings[rib][j];
      const d = rings[rib + 1][j];
      const colorA = color
        .clone()
        .lerp(a[1] > 0 ? dorsal : belly, Math.abs(Math.cos((i / sides) * TAU)) * 0.83);
      const colorC = color
        .clone()
        .lerp(c[1] > 0 ? dorsal : belly, Math.abs(Math.cos((j / sides) * TAU)) * 0.83);
      triangle(batch, a, c, b, colorA, colorC, colorA);
      triangle(batch, c, d, b, colorC, colorC, colorA);
    }
  }
  const tail = [-0.57, 0, 0];
  const snout = [0.53, 0, 0];
  const front = rings[rings.length - 1];
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    triangle(batch, tail, rings[0][next], rings[0][i], dorsal);
    triangle(batch, snout, front[i], front[next], flank);
  }
  const tips = [
    [-0.94, 0.25 * form, 0],
    [-0.82, 0, 0],
    [-0.94, -0.23 * form, 0],
  ];
  triangle(batch, tail, tips[0], tips[1], band, fin, fin);
  triangle(batch, tail, tips[1], tips[2], band, fin, fin);
  triangle(batch, [0.2, 0.23 * form, 0], [-0.31, 0.42 * form, 0], [-0.4, 0.12 * form, 0], dorsal, fin, band);
  triangle(
    batch,
    [0.005, -0.22 * form, 0],
    [-0.3, -0.35 * form, 0],
    [-0.4, -0.07 * form, 0],
    band,
    fin,
    dorsal,
  );
  const pupil = new THREE.Color('#101d32');
  const ivory = new THREE.Color('#fdf1b6');
  for (const side of [-1, 1]) {
    triangle(
      batch,
      [0.09, -0.02, side * 0.138],
      [-0.29, -0.19, side * 0.24],
      [-0.14, -0.1, side * 0.14],
      band,
      fin,
      dorsal,
    );
    const eyeX = 0.342;
    const eyeY = 0.058 * form;
    const eyeZ = side * 0.102;
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * TAU;
      const next = ((i + 1) / 7) * TAU;
      const outline = (r, theta, offset) => [
        eyeX + Math.cos(theta) * r,
        eyeY + Math.sin(theta) * r,
        eyeZ + side * (offset - Math.cos(theta) * r * 0.36),
      ];
      const outerRadius = 0.056 * form;
      const irisRadius = 0.037 * form;
      const a = outline(outerRadius, angle, 0.004);
      const b = outline(outerRadius, next, 0.004);
      const c = outline(irisRadius, angle, 0.015);
      const d = outline(irisRadius, next, 0.015);
      triangle(batch, a, b, c, ivory);
      triangle(batch, c, b, d, ivory);
      triangle(batch, c, d, [eyeX, eyeY, eyeZ + side * 0.02], pupil);
    }
  }
  return finish(batch);
}

function withMotion(material, time, key, source) {
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.reefTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float reefTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${source}`);
  };
  return material;
}

function seaMaterials(time, sub = { value: new THREE.Vector3(0, 0, 0) }) {
  const stone = new THREE.MeshBasicMaterial({ vertexColors: true });
  const floor = new THREE.MeshLambertMaterial({ vertexColors: true });
  const twoSided = { vertexColors: true, side: THREE.DoubleSide };
  floor.customProgramCacheKey = () => 'reefSand';
  floor.onBeforeCompile = (shader) => {
    shader.uniforms.reefTime = time;
    shader.uniforms.subLocation = sub;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 reefSandXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nreefSandXZ = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 reefSandXZ;\nuniform vec3 subLocation;\nuniform float reefTime;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 p = reefSandXZ;
        float swell = sin(p.x * 0.79 + sin(p.y * 1.3) * 0.47 + reefTime * 0.75);
        float crossing = sin(p.y * 0.95 + sin(p.x * 0.97) * 0.75 - reefTime * 0.42);
        float filaments = pow(1.0 - clamp(abs(swell + crossing * 0.63), 0.0, 1.0), 7.0);
        float lightPool = 0.43 + 0.57 * sin(p.y * 0.28 + p.x * 0.31) * sin(p.x * 0.63);
        float ripple = sin(p.y * 5.0 + sin(p.x * 1.68) * 0.5 + p.x * 1.8);
        vec2 q = (p - subLocation.xz) * vec2(0.57,0.39);
        float shade = 1.-smoothstep(.1,1.8+.045*subLocation.y,dot(q,q));
        diffuseColor.rgb *= (0.93 + ripple * 0.03)*(1.-shade*(.32-.029*subLocation.y));
        diffuseColor.rgb += vec3(0.07, 0.105, 0.088) * filaments * lightPool;
      `,
      );
  };

  const kelpMaterial = withMotion(
    new THREE.MeshLambertMaterial(twoSided),
    time,
    'reefKelp',
    `
    float lift = max(0.0, transformed.y + 6.7);
    float phase = transformed.z * 0.25 + reefTime * 1.7;
    transformed.x += sin(phase + transformed.y * 0.31) * lift * 0.095;
    transformed.z += cos(phase * 0.91) * lift * 0.067;
  `,
  );
  const fish = withMotion(
    new THREE.MeshLambertMaterial(twoSided),
    time,
    'reefFish',
    `
    float tailWeight = clamp((-transformed.x + 0.18) * 0.88, 0.0, 1.0);
    float phase = reefTime * 9.0 + instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.32;
    transformed.z += sin(phase - transformed.x * 5.4) * tailWeight * tailWeight * 0.23;
  `,
  );
  return { floor, stone, kelp: kelpMaterial, fish };
}

function addSchool(group, random, geometry, material, x, y, z, amount, scale) {
  const mesh = new THREE.InstancedMesh(geometry, material, amount);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), 13);
  mesh.name = 'Reef fish';
  group.add(mesh);

  const individuals = Array.from({ length: amount }, (_, i) => ({
    x: range(random, -0.72, 0.72),
    y: range(random, -1.0, 1.0),
    z: range(random, -3.1, 3.1),
    phase: range(random, 0, TAU),
    size: scale * range(random, 0.63, 1.22),
    delay: i * 0.047,
  }));
  return { mesh, individuals, x, y, z, phase: range(random, 0, TAU), speed: range(random, 0.34, 0.64) };
}

function updateSchool(school, time, transform) {
  const { x, y, z, phase, speed, individuals, mesh } = school;
  for (let i = 0; i < individuals.length; i++) {
    const fish = individuals[i];
    const a = (time - fish.delay) * speed + phase;
    const dart = Math.sin(time * 2.4 + fish.phase) * 0.21;
    transform.position.set(
      x + Math.cos(a) * 1.85 + fish.x + dart,
      y + Math.sin(a + 0.72) * 0.83 + fish.y + Math.sin(time * 3.3 + fish.phase) * 0.18,
      z + Math.sin(a) * 6.9 + fish.z,
    );
    transform.rotation.set(
      Math.sin(a * 2 + fish.phase) * 0.11,
      Math.atan2(-Math.cos(a) * 6.9, -Math.sin(a) * 1.85) + dart * 0.14,
      Math.cos(a + 0.72) * 0.12,
      'YXZ',
    );
    transform.scale.setScalar(fish.size);
    transform.updateMatrix();
    mesh.setMatrixAt(i, transform.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function addBatch(group, batch, material, name) {
  if (!batch.positions.length) return;
  const mesh = new THREE.Mesh(finish(batch), material);
  if (material.isMeshBasicMaterial) {
    // Bake the fixed light into terrain facets, preserving coral pigment in shade.
    const { normal, color } = mesh.geometry.attributes;
    for (let i = 0; i < color.count; i++) {
      const key = Math.max(0, -0.47 * normal.getX(i) + 0.81 * normal.getY(i) + 0.35 * normal.getZ(i));
      const bright = color.getX(i) > color.getZ(i) * 1.3;
      const a = (bright ? 1.08 : 0.48) + key * 0.68 + normal.getY(i) * 0.16;
      color.setXYZ(i, color.getX(i) * a, color.getY(i) * (a + 0.085), color.getZ(i) * (a + 0.2));
    }
  }
  mesh.name = name;
  group.add(mesh);
}

const OPENING_GARDENS = [
  [-12.65, 4.0, 3.05, 0],
  [12.9, -1.9, 2.95, 1],
  [-12.9, -9.5, 3.15, 2],
  [12.3, -15.7, 2.77, 0],
  [-12.6, -23.6, 3.1, 1],
  [13.2, -29.2, 2.72, 2],
  [-13.3, -37.8, 2.61, 0],
  [12.5, -45.2, 2.53, 1],
];

export function makeReef(scene, length) {
  const timeUniform = { value: 0 };
  const sub = { value: new THREE.Vector3() };
  const materials = seaMaterials(timeUniform, sub);
  const fish = FISH_COLORS.map((_, variant) => fishShape(variant));
  const reef = new THREE.Group();
  reef.name = 'Sunken canyon reef';
  scene.add(reef);

  const sections = [];
  for (let front = 48, index = 0; front > -length - 40; front -= SECTION_LENGTH, index++) {
    const back = front - SECTION_LENGTH;
    const center = (front + back) * 0.5;
    const random = randomStream(1260185 + index * 965623);
    const group = new THREE.Group();
    group.name = `Reef ${index + 1}`;
    reef.add(group);

    const floor = geometryBatch();
    const stone = geometryBatch();
    const plants = geometryBatch();
    makeFloor(floor, front, back);
    for (const side of [-1, 1]) {
      cliffLine(stone, plants, random, side, front, index);
      if (center > 24 || center < -48) {
        for (let i = 0; i < 2; i++) {
          const x = side * range(random, 12.1, 14.4);
          const z = front - 5.5 - i * 12 + range(random, -1.4, 1.4);
          coralGarden(
            stone,
            plants,
            random,
            x,
            z,
            range(random, 1.7, 2.82),
            (index + i + (side > 0 ? 1 : 0)) % 3,
            side,
          );
        }
      }

      for (let i = 0; i < 4; i++) {
        const x = side * range(random, 9.7, 14.9);
        const z = front - i * 5.35 - range(random, 1.1, 4.4);
        if (index % 3 === 0 && i % 2 === 0) {
          plateCoral(
            stone,
            random,
            x,
            floorHeight(x, z),
            z,
            range(random, 0.48, 0.83),
            BRANCH_PALETTES[(index + i) % 3],
          );
        } else {
          rock(
            stone,
            random,
            x,
            floorHeight(x, z) - 0.2,
            z,
            range(random, 0.59, 1.15),
            range(random, 0.65, 1.24),
            range(random, 0.36, 0.79),
            STONE[index % 3],
          );
        }
      }
      for (let i = 0; i < 2; i++) {
        const x = side * range(random, 6.9, 11.2);
        const z = range(random, back + 0.5, front - 0.5);
        starfish(stone, x, z, range(random, 0.25, 0.58), range(random, 0, TAU));
      }
    }

    for (const [x, z, size, variant] of OPENING_GARDENS) {
      if (z <= front && z > back) {
        coralGarden(stone, plants, random, x, z, size, variant, Math.sign(x));
      }
    }
    addBatch(group, floor, materials.floor, 'Sand banks');
    addBatch(group, stone, materials.stone, 'Cliffs and corals');
    addBatch(group, plants, materials.kelp, 'Kelp');

    const schools = [];
    if (index % 2 === 0 || Math.abs(center) < 50) {
      const side = index % 4 < 2 ? -1 : 1;
      schools.push(
        addSchool(
          group,
          random,
          fish[index % fish.length],
          materials.fish,
          side * range(random, 13.0, 13.7),
          range(random, -0.1, 3.8),
          center + 2,
          9,
          0.8,
        ),
      );
    }
    if (index % 3 === 0 || Math.abs(center) < 18) {
      const side = index % 4 < 2 ? 1 : -1;
      schools.push(
        addSchool(
          group,
          random,
          fish[(index + 1) % fish.length],
          materials.fish,
          side * range(random, 8, 10.5),
          range(random, 7.7, 9.0),
          center - 3.5,
          12,
          0.72,
        ),
      );
    }
    sections.push({ center, group, schools });
  }

  const transform = new THREE.Object3D();
  function update(time, playerZ, escape, _dt, ship) {
    if (ship) sub.value.copy(ship);
    timeUniform.value = time;
    // Opaque fog hides the last section before it drops out of the draw list.
    const minOffset = escape ? -24 : -84;
    const maxOffset = escape ? 84 : 24;
    for (const { center, group, schools } of sections) {
      const offset = center - playerZ;
      group.visible = offset > minOffset && offset < maxOffset;
      if (group.visible) {
        for (const school of schools) {
          school.mesh.visible = Math.abs(offset) < 46;
          if (school.mesh.visible) updateSchool(school, time, transform);
        }
      }
    }
  }
  update(0, 0, false, 0);
  return update;
}

// The title camera sits just inside a bed of coral, with a school below the bow.
export function makeForeground(scene) {
  const random = randomStream(4729);
  const group = new THREE.Group();
  scene.add(group);
  const timer = { value: 0 },
    materials = seaMaterials(timer);
  const left = new THREE.Group(),
    right = new THREE.Group();
  group.add(left, right);
  for (const side of [-1, 1]) {
    const parent = side === 1 ? right : left;
    const corals = geometryBatch(),
      leaves = geometryBatch();
    for (let j = 0; j < 3; j++) {
      const s = 1 - j * 0.19,
        y = -1.95 - j * 0.14;
      const x = side * (0.37 - j * 0.45),
        z = -0.3 + j * 0.45;
      rock(corals, random, x, y - 0.64, z, 1.24, 0.87, 0.87, STONE[0]);
      branchingCoral(corals, random, x, y, z, s * 1.04, BRANCH_PALETTES[j], 0.4 * side, j === 0);
      kelp(leaves, random, x + 0.28 * side, y - 0.45, z - 0.2, 2.6 * s, KELP[2]);
      plateCoral(corals, random, x - side * 0.34, y - 0.05, z + 0.38, 0.49 * s, BRANCH_PALETTES[2]);
      for (let k = 0; k < 3; k++)
        cupSponge(
          corals,
          random,
          x - side * 0.18 * k,
          y + 0.04,
          z + 0.52,
          0.12 * s,
          0.38 + random() * 0.35,
          SPONGES[1],
        );
    }
    addBatch(parent, corals, materials.stone, 'Fan coral');
    addBatch(parent, leaves, materials.kelp, 'Seagrass');
  }
  const pose = new THREE.Object3D();
  const stream = addSchool(group, random, fishShape(1), materials.fish, 0, 0, 0, 9, 1);
  return (show, time, aspect) => {
    group.visible = show;
    if (!show) return;
    timer.value = time;
    left.position.x = -2.77 * aspect;
    right.position.x = 2.77 * aspect;
    stream.individuals.forEach((f, i) => {
      const a = time * 0.35 + f.z * 0.17;
      pose.position.set(
        2.95 + Math.sin(a) * 1.8 + f.x * 1.7,
        -2.13 + f.y * 0.64 + Math.cos(a * 2) * 0.22,
        -3.8 + f.z * 0.48 + Math.cos(a) * 0.76,
      );
      pose.rotation.set(0, Math.atan2(Math.sin(a), Math.cos(a) * 2), 0.06 * Math.sin(a * 3));
      pose.scale.setScalar(f.size * 0.47);
      pose.updateMatrix();
      stream.mesh.setMatrixAt(i, pose.matrix);
    });
    stream.mesh.instanceMatrix.needsUpdate = true;
  };
}
