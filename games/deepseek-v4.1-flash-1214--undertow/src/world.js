// Builds the entire shrine: colliders, geometry, lights, interactables and set pieces.
// Coordinate convention: +Z is "north" (deeper into the shrine / toward the beacon),
// +Y is up, +X is east. The player starts on the causeway at the south and climbs north.
import * as THREE from '../vendor/three.module.min.js';
import { mulberry32, clamp, lerp } from './utils.js';

export const MOON_DIR = new THREE.Vector3(-0.50, 0.36, 0.80).normalize();

// ------------------------------------------------------------------ materials
function makeMaterials(T) {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const M = {};
  M.rock = std({ map: T.rock, roughness: 0.86, metalness: 0.05, color: 0xdce8f4 });
  M.rockDark = std({ map: T.rockDark, roughness: 0.9, metalness: 0.04, color: 0xf0f4fa });
  M.rockOrg = std({ map: T.rock, roughness: 0.92, metalness: 0.02, color: 0xd8e5f2, flatShading: true });
  M.rockOrgDark = std({ map: T.rockDark, roughness: 0.95, metalness: 0.02, color: 0xd2dfec, flatShading: true });
  M.rockWarm = std({ map: T.rockWarm, roughness: 0.9, metalness: 0.03, color: 0xfff8ee });
  M.carved = std({ map: T.carved, roughness: 0.78, metalness: 0.06, color: 0xe6eef8 });
  M.carvedDark = std({ map: T.carved, roughness: 0.84, metalness: 0.05, color: 0xbfcddd });
  M.tile = std({ map: T.tile, roughness: 0.62, metalness: 0.1, color: 0xe4edf7 });
  M.tileWet = std({ map: T.tile, roughness: 0.3, metalness: 0.2, color: 0xd4e4f2 });
  M.gold = std({ map: T.gold, roughness: 0.34, metalness: 0.9, color: 0xffe2a0, emissive: 0x4a2e0c, emissiveIntensity: 0.5 });
  M.bronze = std({ map: T.gold, roughness: 0.5, metalness: 0.8, color: 0xd9b27a, emissive: 0x1c1206, emissiveIntensity: 0.4 });
  M.iron = std({ color: 0x3c4752, roughness: 0.55, metalness: 0.8 });
  M.wood = std({ map: T.wood, roughness: 0.82, metalness: 0.02, color: 0xe8d8c8 });
  M.dark = std({ color: 0x05080d, roughness: 1, metalness: 0 });
  M.cloth = std({ color: 0x7a2230, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  M.emissiveCyan = new THREE.MeshBasicMaterial({ color: 0x9af4ff, toneMapped: false });
  M.tideMark = std({ color: 0x1d6a85, emissive: 0x1f8fb0, emissiveIntensity: 0.7, roughness: 0.6 });
  M.emissiveWarm = new THREE.MeshBasicMaterial({ color: 0xffcf8a, toneMapped: false });
  return M;
}

// ------------------------------------------------------------------ geometry helpers
function scaleBoxUV(geo, w, h, d, tile = 2.4) {
  const uv = geo.attributes.uv;
  const sizes = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = sizes[f];
    for (let i = f * 4; i < f * 4 + 4; i++) {
      uv.setXY(i, uv.getX(i) * su / tile, uv.getY(i) * sv / tile);
    }
  }
  uv.needsUpdate = true;
}

function rockChunkGeometry(seed, detail = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const rnd = mulberry32(seed);
  const a = rnd() * 6.3, b = rnd() * 6.3, c = rnd() * 6.3;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 1 + 0.24 * Math.sin(x * 3.1 + a) + 0.2 * Math.sin(y * 4.3 + b) + 0.22 * Math.sin(z * 3.7 + c)
      + 0.12 * Math.sin((x + y + z) * 6.1 + a * 2.0);
    p.setXYZ(i, x * n, y * n, z * n);
  }
  g.computeVertexNormals();
  return g;
}

export function buildWorld(scene, T) {
  const M = makeMaterials(T);
  const root = new THREE.Group();
  root.name = 'world';
  scene.add(root);

  const colliders = [];       // static AABBs
  const rockfallColliders = [];
  const rnd = mulberry32(20261227);

  const world = {
    root, colliders, rockfallColliders, M, T, rnd,
    lights: [], braziers: [], waterfalls: [], pearl: null, beacon: null,
    rockfall: null, shards: [], checkpoints: [], banners: [], oculus: null,
    info: {},
  };

  // -------------------------------------------------------- primitives
  function addBox(x0, y0, z0, x1, y1, z1, mat, opts = {}) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    const geo = new THREE.BoxGeometry(w, h, d);
    if (opts.tile !== 0) scaleBoxUV(geo, w, h, d, opts.tile || 2.4);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    if (opts.rotY) mesh.rotation.y = opts.rotY;
    mesh.castShadow = !!opts.cast;
    mesh.receiveShadow = opts.receive !== false;
    (opts.parent || root).add(mesh);
    if (opts.collide !== false) colliders.push({ x0, y0, z0, x1, y1, z1 });
    return mesh;
  }
  function addSlab(x0, x1, z0, z1, top, thick, mat, opts = {}) {
    return addBox(x0, top - thick, z0, x1, top, z1, mat, opts);
  }

  // Organic rock blob (visual only unless opts.collide).
  const rockGeos = [11, 23, 37, 41, 59, 67, 71].map((s) => rockChunkGeometry(s, 1));
  function addRock(x, y, z, sx, sy, sz, opts = {}) {
    const geo = rockGeos[Math.floor(rnd() * rockGeos.length)];
    const mesh = new THREE.Mesh(geo, opts.mat || M.rockOrg);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.set(opts.rx ?? (rnd() - 0.5) * 0.6, opts.ry ?? rnd() * Math.PI * 2, opts.rz ?? (rnd() - 0.5) * 0.6);
    mesh.castShadow = !!opts.cast;
    mesh.receiveShadow = opts.receive !== false;
    (opts.parent || root).add(mesh);
    return mesh;
  }

  // Small additive billboard sprite.
  function sprite(tex, color, scale, x, y, z, opacity = 1, parent = root) {
    const mat = new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const s = new THREE.Sprite(mat);
    s.scale.set(scale, scale, 1);
    s.position.set(x, y, z);
    parent.add(s);
    return s;
  }

  // Light sources are virtual records. A fixed pool of POOL_N real PointLights follows the
  // nearest sources to the camera, so the shader always compiles with the same light count.
  const POOL_N = 4;
  world.lightSources = [];
  world.lightPool = [];
  for (let i = 0; i < POOL_N; i++) {
    const pl = new THREE.PointLight(0xffffff, 0, 10, 1.7);
    pl.position.set(0, -100, 0);
    scene.add(pl);
    world.lightPool.push(pl);
  }
  function addPointLight(color, intensity, dist, x, y, z, opts = {}) {
    const inten = intensity * 2.45;
    const l = new THREE.PointLight(color, inten, dist, opts.decay ?? 1.7);
    l.position.set(x, y, z);
    const rec = { light: l, base: inten, dist, flicker: opts.flicker ?? 0, phase: rnd() * 10, off: false, color0: new THREE.Color(color), color1: opts.colorAlt ? new THREE.Color(opts.colorAlt) : null, _score: 0 };
    world.lights.push(rec);
    world.lightSources.push(rec);
    return rec;
  }

  // Flame = a few animated additive sprites. `power` scales everything.
  function makeFlame(x, y, z, color = 0xffb45a, size = 1, parent = root) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    const s1 = sprite(T.flame, color, 1.15 * size, 0, 0.3 * size, 0, 0.95, g);
    const s2 = sprite(T.flame, 0xffe6b0, 0.7 * size, 0.04 * size, 0.18 * size, 0.02 * size, 0.85, g);
    const s3 = sprite(T.flame, color, 0.8 * size, -0.12 * size, 0.36 * size, -0.05 * size, 0.7, g);
    const glow = sprite(T.glow, color, 3.2 * size, 0, 0.25 * size, 0, 0.32, g);
    const f = { group: g, sprites: [s1, s2, s3], glow, size, color, phase: rnd() * 20, power: 1, target: 1 };
    f.baseScales = [s1.scale.x, s2.scale.x, s3.scale.x];
    return f;
  }
  world.flames = [];
  function animateFlame(f, dt, time) {
    f.power += (f.target - f.power) * Math.min(1, dt * 3.2);
    const p = Math.max(0, f.power);
    f.group.visible = p > 0.01;
    const ph = f.phase, t = time;
    f.sprites.forEach((s, i) => {
      const wob = 1 + 0.16 * Math.sin(t * (9 + i * 2.7) + ph * (1 + i)) + 0.08 * Math.sin(t * 17 + ph);
      const sh = 1 + 0.22 * Math.sin(t * (11 + i) + ph * 1.7);
      s.scale.set(f.baseScales[i] * p * (0.94 + 0.1 * Math.sin(t * 7 + i)), f.baseScales[i] * p * 1.15 * sh, 1);
      s.position.x = (i === 2 ? -0.13 : i === 1 ? 0.05 : 0) * f.size + Math.sin(t * 6 + ph + i * 2) * 0.06 * f.size;
      s.material.opacity = (0.72 + 0.24 * Math.sin(t * 10 + ph * 2 + i)) * Math.min(1, p);
      s.material.rotation = Math.sin(t * 1.6 + ph + i) * 0.22;
    });
    f.glow.scale.setScalar(3.2 * f.size * (0.9 + 0.12 * Math.sin(t * 6 + ph)));
    f.glow.material.opacity = 0.26 * Math.min(1, p) * (0.85 + 0.25 * Math.sin(t * 8.3 + ph));
  }

  function addBrazier(x, y, z, opts = {}) {
    const s = opts.scale || 1;
    // Stone plinth + bronze bowl.
    addBox(x - 0.42 * s, y, z - 0.42 * s, x + 0.42 * s, y + 0.75 * s, z + 0.42 * s, M.carvedDark, { tile: 1.2, collide: opts.collide !== false });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * s, 0.26 * s, 0.6 * s, 10), M.bronze);
    stem.position.set(x, y + 1.05 * s, z); stem.castShadow = true; root.add(stem);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.62 * s, 0.34 * s, 0.42 * s, 14, 1, true), M.bronze);
    bowl.position.set(x, y + 1.52 * s, z); bowl.castShadow = true; bowl.material.side = THREE.DoubleSide; root.add(bowl);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.62 * s, 0.07 * s, 8, 20), M.gold);
    rim.position.set(x, y + 1.72 * s, z); rim.rotation.x = Math.PI / 2; root.add(rim);
    const flame = makeFlame(x, y + 1.62 * s, z, opts.color ?? 0xffb45a, (opts.flameSize ?? 1.25) * s);
    world.flames.push(flame);
    const rec = { flame, x, y: y + 1.9 * s, z, base: opts.lightBase ?? 0, rec: null, kind: opts.kind || 'warm' };
    if (opts.light !== false) {
      rec.rec = addPointLight(opts.color ?? 0xffb45a, opts.intensity ?? 14, opts.dist ?? 18, x, y + 2.0 * s, z, { flicker: 0.14 });
    }
    world.braziers.push(rec);
    return rec;
  }

  function addChain(x, yTop, yBot, z, mat = M.iron, r = 0.045) {
    const geo = new THREE.CylinderGeometry(r, r, yTop - yBot, 6);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, (yTop + yBot) / 2, z);
    root.add(m);
    return m;
  }

  function addRunePlane(tex, x, y, z, w, h, rotY, color = 0x8fecff, opacity = 0.85, parent = root) {
    const mat = new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z); m.rotation.y = rotY;
    parent.add(m);
    return m;
  }

  // -------------------------------------------------------- SKY + MOON + MOONLIGHT
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uMoonDir: { value: MOON_DIR }, uTime: { value: 0 }, uStorm: { value: 0 } },
    vertexShader: `
      varying vec3 vDir;
      void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
    `,
    fragmentShader: `
      varying vec3 vDir; uniform vec3 uMoonDir; uniform float uTime; uniform float uStorm;
      float hash21(vec2 p){ p = fract(p*vec2(123.34, 345.45)); p += dot(p, p+34.345); return fract(p.x*p.y); }
      float hash31(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      void main(){
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -1.0, 1.0);
        vec3 top = vec3(0.018, 0.045, 0.13);
        vec3 mid = vec3(0.06, 0.15, 0.29);
        vec3 hor = vec3(0.22, 0.42, 0.56);
        vec3 col = mix(hor, mid, smoothstep(-0.02, 0.22, h));
        col = mix(col, top, smoothstep(0.18, 0.75, h));
        // Horizon haze glow
        col += vec3(0.16, 0.32, 0.4) * exp(-abs(h)*12.0) * 0.55;
        // Stars
        vec3 q = d * 140.0; vec3 c = floor(q); vec3 f = fract(q) - 0.5;
        float rnd = hash31(c);
        float star = smoothstep(0.992, 1.0, rnd) * smoothstep(0.42, 0.05, length(f));
        float tw = 0.65 + 0.35*sin(uTime*(1.5+rnd*4.0) + rnd*40.0);
        col += vec3(0.75, 0.88, 1.0) * star * tw * smoothstep(0.02, 0.25, h) * 2.2;
        // Moon disc + halo
        float md = dot(d, uMoonDir);
        float disc = smoothstep(0.9972, 0.9979, md);
        float halo = pow(max(md, 0.0), 260.0)*0.55 + pow(max(md, 0.0), 24.0)*0.18;
        vec3 moonCol = vec3(1.0, 0.95, 0.82);
        // subtle maria
        float maria = 0.86 + 0.14*sin(d.x*820.0 + 1.3)*sin(d.y*760.0+0.4);
        col = mix(col, moonCol*maria, disc);
        col += vec3(0.55, 0.72, 0.95) * halo * (1.0 - uStorm*0.5);
        // Storm clouds (post-theft)
        float cl = sin(d.x*9.0 + uTime*0.05) * sin(d.z*7.0 - uTime*0.03 + d.y*11.0);
        float cloud = smoothstep(0.25, 0.9, cl*0.5+0.5) * smoothstep(-0.05, 0.35, h);
        col = mix(col, vec3(0.04,0.07,0.10), cloud * uStorm * 0.55);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 40, 20), skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);
  world.sky = sky; world.skyMat = skyMat;

  const moonLight = new THREE.DirectionalLight(0xbcd6ff, 2.7);
  moonLight.position.copy(MOON_DIR).multiplyScalar(70);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(1024, 1024);
  moonLight.shadow.camera.left = -24; moonLight.shadow.camera.right = 24;
  moonLight.shadow.camera.top = 26; moonLight.shadow.camera.bottom = -24;
  moonLight.shadow.camera.near = 1; moonLight.shadow.camera.far = 160;
  moonLight.shadow.bias = -0.0012;
  scene.add(moonLight); scene.add(moonLight.target);
  world.moonLight = moonLight;
  const hemi = new THREE.HemisphereLight(0x86b2ee, 0x1c2836, 0.88);
  scene.add(hemi);
  world.hemi = hemi;
  scene.add(new THREE.AmbientLight(0x2e4c74, 0.52));

  // ================================================================ ZONE A — CAUSEWAY
  // Causeway floor (top y=0) from z=-14 to 6.2.
  addBox(-3.4, -1.6, -14, 3.4, 0, 6.2, M.tileWet, { tile: 2.2 });
  // Low rocky parapets along the causeway edges.
  for (let z = -13; z <= 5; z += 1.85) {
    addRock(-3.55, 0.1, z, 0.75, 0.62, 1.15, { mat: M.rockOrg, ry: 0.3, receive: true, cast: true });
    addRock(3.55, 0.1, z + 0.5, 0.75, 0.66, 1.2, { mat: M.rockOrg, ry: 1.2, receive: true, cast: true });
  }
  colliders.push({ x0: -4.3, y0: 0, z0: -14.5, x1: -3.4, y1: 1.4, z1: 6.2 });
  colliders.push({ x0: 3.4, y0: 0, z0: -14.5, x1: 4.3, y1: 1.4, z1: 6.2 });
  colliders.push({ x0: -4.3, y0: 0, z0: -15.2, x1: 4.3, y1: 1.6, z1: -14.0 }); // back rocks
  addRock(0, 0.5, -14.9, 3.6, 1.5, 1.5, { mat: M.rockOrgDark, cast: true });

  // Causeway stone posts with glowing tide-lanterns.
  for (const [px, pz] of [[-2.9, -3.6], [2.9, -3.6], [-2.9, 1.8], [2.9, 1.8]]) {
    addBox(px - 0.26, 0, pz - 0.26, px + 0.26, 1.9, pz + 0.26, M.carved, { tile: 1.1, cast: true });
    addBox(px - 0.36, 1.9, pz - 0.36, px + 0.36, 2.05, pz + 0.36, M.gold, { tile: 0.8 });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), M.emissiveCyan);
    orb.position.set(px, 2.25, pz); root.add(orb);
    sprite(T.glow, 0x6fe8ff, 1.6, px, 2.25, pz, 0.5);
    addRock(px, 0.1, pz, 0.62, 0.4, 0.62, { mat: M.rockOrg, receive: true, cast: true });
  }

  // Wrecked skiff on the right side of the causeway (story prop).
  {
    const bx = 4.6, bz = -5.5, by = -2.3;
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.55, 4.6, 10, 1, true, 0, Math.PI), M.wood);
    hull.material.side = THREE.DoubleSide;
    hull.position.set(bx, by, bz); hull.rotation.z = Math.PI / 2 + 0.32; hull.rotation.y = 0.35; hull.castShadow = true; root.add(hull);
    addBox(bx - 0.8, by + 0.1, bz - 2.0, bx - 0.65, by + 0.22, bz + 1.8, M.wood, { collide: false, tile: 1 });
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 3.4, 7), M.wood);
    mast.position.set(bx - 0.3, by + 1.4, bz + 0.4); mast.rotation.z = 0.5; mast.castShadow = true; root.add(mast);
  }

  // Sea stacks around the cove.
  const stacks = [
    [-15, 2.5, -8, 4.2, 10.5, 3.6], [-21, 1.0, 2, 5.5, 8, 5], [-11.5, 0.5, -19, 2.6, 6.5, 2.4],
    [13, 2.0, -11, 3.8, 9.0, 3.2], [19, 2.5, -2, 5.0, 12.5, 4.4], [10.5, 0.0, -21, 2.3, 5.0, 2.2],
    [-8, 0.0, 9.5, 3.0, 5.6, 2.8], [11, 0.5, 10.5, 3.4, 6.4, 3.0], [-17, 2.0, 13, 4.6, 9.0, 4.2], [18, 1.5, 16, 4.4, 10.0, 4.0],
  ];
  for (const [x, y, z, sx, sy, sz] of stacks) {
    addRock(x, y, z, sx, sy, sz, { mat: M.rockOrgDark, cast: true, rx: (rnd() - 0.5) * 0.25, rz: (rnd() - 0.5) * 0.25 });
    addRock(x + sx * 0.35, y - sy * 0.25, z + sz * 0.3, sx * 0.55, sy * 0.55, sz * 0.6, { mat: M.rockOrg, cast: true });
    // glowing moss caps
    addRock(x + 0.2, y + sy * 0.82, z, sx * 0.3, 0.5, sz * 0.3, { mat: M.rockOrg, cast: false });
  }

  // ---- South cliff face with the shrine mouth ----
  // Wall occupies z in [5.6, 7.2]; mouth opening x in [-2.2, 2.2], y in [0, 4.8].
  // The eastern shoulder is lower so the moon clears the cliff.
  addBox(-26, -6, 5.6, -9.0, 7.0, 7.2, M.rock, { tile: 4.5, cast: true });
  addBox(-9.0, -6, 5.6, -2.2, 8.0, 7.2, M.rock, { tile: 4.5, cast: true });
  addBox(2.2, -6, 5.6, 26, 11.8, 7.2, M.rock, { tile: 4.5, cast: true });
  addBox(-2.2, 4.8, 5.6, 2.2, 11.8, 7.2, M.rock, { tile: 4.5, cast: true });
  addBox(-3.2, 9.4, 5.6, 3.2, 12.8, 7.0, M.rock, { tile: 4.5, cast: true });
  // Cliff rock dressing in front of the wall (visual).
  for (let i = 0; i < 30; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (3.6 + rnd() * 17);
    const top = x < -9 ? 6.0 : x < 0 ? 6.8 : 10.6;
    const y = -3 + rnd() * (top + 1.0);
    if (y < 6.5 && Math.abs(x) < 5.2) continue;
    addRock(x, y, 5.3 + rnd() * 0.7, 1.6 + rnd() * 2.6, 1.5 + rnd() * 2.4, 1.2 + rnd() * 1.6, { mat: rnd() > 0.5 ? M.rockOrg : M.rockOrgDark, cast: true });
  }
  for (let i = 0; i < 5; i++) addRock(-22 + i * 2.8, 6.9 + rnd() * 0.7, 6.0, 2.0 + rnd(), 1.3 + rnd() * 0.9, 1.6, { mat: M.rockOrgDark, cast: true });
  for (let i = 0; i < 5; i++) addRock(6 + i * 3.2, 11.2 + rnd() * 1.2, 6.0, 2.0 + rnd(), 1.8 + rnd() * 1.4, 1.6, { mat: M.rockOrgDark, cast: true });
  // Arch frame around the mouth.
  addBox(-3.25, 0, 5.0, -2.2, 5.6, 6.0, M.carved, { tile: 2.2, cast: true });
  addBox(2.2, 0, 5.0, 3.25, 5.6, 6.0, M.carved, { tile: 2.2, cast: true });
  addBox(-3.7, 4.8, 4.95, 3.7, 5.95, 6.1, M.carved, { tile: 2.2, cast: true });
  addBox(-2.9, 5.95, 5.0, 2.9, 6.55, 5.75, M.carved, { tile: 2.2, cast: true });
  // Carvings + rune circle above the lintel.
  addRunePlane(T.runeCircle, 0, 7.75, 5.47, 4.4, 4.4, 0, 0x7fe8ff, 0.9);
  for (const sx of [-1, 1]) {
    addRunePlane(T.glyphStrip, sx * 2.72, 2.9, 4.98, 0.62, 3.6, 0, 0x7fe8ff, 0.8);
  }
  // Two great braziers flanking the mouth.
  addBrazier(-4.15, 0, 4.35, { color: 0xffb055, flameSize: 1.5, intensity: 32, dist: 22, scale: 1.25, kind: 'warm', collide: true });
  addBrazier(4.15, 0, 4.35, { color: 0xffb055, flameSize: 1.5, intensity: 32, dist: 22, scale: 1.25, kind: 'warm', collide: true });
  // Offering steps up to the mouth.
  addSlab(-2.2, 2.2, 4.6, 5.6, 0.14, 0.3, M.carved, { tile: 1.6 });
  // Left rock spire close to the mouth for framing.
  addRock(-6.8, 3.4, 4.2, 2.2, 5.0, 2.0, { mat: M.rockOrgDark, cast: true });
  addRock(7.4, 4.4, 4.0, 2.6, 6.0, 2.2, { mat: M.rockOrgDark, cast: true });

  // ================================================================ ENTRY CORRIDOR (z 5.6..18, y 0 -> -6)
  // Top landing floor.
  addSlab(-2.2, 2.2, 5.6, 8.4, 0, 0.8, M.carved, { tile: 2.0 });
  // 15 descending steps from z=8.4 (top -0.4) to z=16.8 (top -6.0).
  const stepRun = 0.56, stepRise = 0.4, nSteps = 15;
  for (let i = 0; i < nSteps; i++) {
    const top = -stepRise * (i + 1);
    const z0 = 8.4 + stepRun * i, z1 = z0 + stepRun;
    addBox(-2.2, -6.6, z0, 2.2, top, z1, i % 2 ? M.carved : M.carvedDark, { tile: 1.6 });
    // glowing nosing strip
    addBox(-2.05, top - 0.012, z1 - 0.05, 2.05, top + 0.012, z1, M.gold, { collide: false, tile: 1.2 });
  }
  addSlab(-2.2, 2.2, 16.8, 18.0, -6, 0.8, M.carved, { tile: 2.0 });
  // Corridor ceiling, walls (west wall has the shard alcove z 12.2..13.8).
  addBox(-3.0, 3.8, 5.6, 3.0, 4.6, 18.0, M.rock, { tile: 3.0 });
  addBox(2.2, -6.6, 5.6, 3.2, 3.8, 18.0, M.rock, { tile: 2.8 });
  addBox(-3.2, -6.6, 5.6, -2.2, 3.8, 12.2, M.rock, { tile: 2.8 });
  addBox(-3.2, -6.6, 13.8, -2.2, 3.8, 18.0, M.rock, { tile: 2.8 });
  // Alcove (west side): floor top -3.2, z 12.2..13.8, back wall x=-4.0.
  addBox(-4.0, -3.8, 12.2, -2.2, -3.2, 13.8, M.carvedDark, { tile: 1.4 });
  addBox(-4.4, -3.8, 12.0, -4.0, -0.2, 14.0, M.rock, { tile: 2.2 });
  addBox(-4.4, -0.2, 12.0, -2.2, 0.4, 14.0, M.rock, { tile: 2.2 });
  addBox(-4.4, -3.8, 12.0, -2.2, 0.4, 12.2, M.rock, { tile: 2.2 });
  addBox(-4.4, -3.8, 13.8, -2.2, 0.4, 14.0, M.rock, { tile: 2.2 });
  // Corridor arch frames at both ends + rune strips and wall braziers (visual).
  addBox(-2.7, 0, 5.45, -2.2, 3.9, 5.75, M.carved, { tile: 1.6, collide: false });
  addBox(2.2, 0, 5.45, 2.7, 3.9, 5.75, M.carved, { tile: 1.6, collide: false });
  addBox(-2.7, 3.65, 5.45, 2.7, 3.95, 5.75, M.carved, { tile: 1.6, collide: false });
  for (const z of [9.2, 14.2]) {
    const fr = makeFlame(2.02, -0.4 * ((z - 8.4) / stepRun) - 0.35, z, 0xffb45a, 0.55);
    world.flames.push(fr);
    sprite(T.glow, 0xffb45a, 1.8, 2.0, fr.group.position.y + 0.2, z, 0.35);
  }
  addRunePlane(T.glyphStrip, -2.18, -1.8, 10.4, 2.4, 0.32, Math.PI / 2, 0x7fe8ff, 0.55);
  addPointLight(0xffb060, 11, 15, 0, -1.4, 11.6, { flicker: 0.08 });
  sprite(T.glow, 0x7fe8ff, 4.5, 0, -5.4, 17.4, 0.22); // cool light promising the vault

  // Rockfall seal (disabled until the pearl is taken). Rocks pile in z 9.6..11.6.
  const rockfall = new THREE.Group();
  rockfall.visible = false;
  root.add(rockfall);
  {
    const rr = mulberry32(4242);
    // Colliders fully block the corridor cross-section at z 9.5..11.7.
    rockfallColliders.push({ x0: -2.25, y0: -3.4, z0: 9.55, x1: 0.05, y1: 4.0, z1: 11.65 });
    rockfallColliders.push({ x0: -0.4, y0: -3.4, z0: 9.55, x1: 2.25, y1: 4.0, z1: 11.65, enabled: false });
    for (let i = 0; i < 22; i++) {
      const z = 9.6 + rr() * 2.0;
      const stepTop = -stepRise * clamp(Math.ceil((z - 8.4) / stepRun), 1, 15);
      const y = stepTop + 0.5 + rr() * 2.6;
      const s = 0.5 + rr() * 0.55;
      const m = new THREE.Mesh(rockGeos[Math.floor(rr() * rockGeos.length)], M.rockOrg);
      m.position.set(-1.8 + rr() * 3.6, y, z);
      m.scale.set(s * (0.9 + rr() * 0.6), s, s * (0.9 + rr() * 0.5));
      m.rotation.set(rr() * 3, rr() * 3, rr() * 3);
      m.castShadow = false; m.receiveShadow = true;
      rockfall.add(m);
    }
    // A few big boulders spanning the opening.
    for (let i = 0; i < 6; i++) {
      addRock(-1.4 + i * 0.55, -2.0 + (i % 3) * 0.9, 10.5 + (i % 2) * 0.3, 0.95, 0.85, 0.8, { parent: rockfall, mat: M.rockOrgDark });
    }
  }
  world.rockfall = { group: rockfall, fallT: -1, landed: false };

  // ================================================================ ZONE B — ALTAR VAULT (z 18..40)
  addBox(-10, -6.8, 18, 10, -6, 40, M.tileWet, { tile: 3.0 });                 // floor slab
  addBox(-11.2, -6.8, 17, -10, 3.0, 40, M.rock, { tile: 3.4 });                // west wall
  addBox(10, -6.8, 17, 11.2, 3.0, 40, M.rock, { tile: 3.4 });                  // east wall
  // South wall z 17..18 with entry opening x [-2.2,2.2], y [-6,-2.2].
  addBox(-10.5, -6.8, 17, -2.2, 3.0, 18, M.rock, { tile: 3.4 });
  addBox(2.2, -6.8, 17, 10.5, 3.0, 18, M.rock, { tile: 3.4 });
  addBox(-2.2, -2.2, 17, 2.2, 3.0, 18, M.rock, { tile: 3.4 });
  // North wall z 40..41 with corridor slot x [-6.9,-5.1], y [-0.6, 2.0].
  addBox(-11.2, -6.8, 40, -6.9, 3.0, 41, M.rock, { tile: 3.4 });
  addBox(-5.1, -6.8, 40, 11.2, 3.0, 41, M.rock, { tile: 3.4 });
  addBox(-6.9, 2.0, 40, -5.1, 3.0, 41, M.rock, { tile: 3.4 });
  // Ceiling slab y [2.0, 3.0] with oculus hole x[-2.2,2.2], z[26.8,31.2].
  addBox(-11.2, 2.0, 18, -2.2, 3.0, 40, M.rockDark, { tile: 3.6 });
  addBox(2.2, 2.0, 18, 11.2, 3.0, 40, M.rockDark, { tile: 3.6 });
  addBox(-2.2, 2.0, 18, 2.2, 3.0, 26.8, M.rockDark, { tile: 3.6 });
  addBox(-2.2, 2.0, 31.2, 2.2, 3.0, 40, M.rockDark, { tile: 3.6 });
  // Oculus shaft rising above the ceiling with a glowing moon portal at the top.
  addBox(-3.0, 3.0, 26.0, -2.2, 7.4, 32.0, M.rock, { tile: 2.4 });
  addBox(2.2, 3.0, 26.0, 3.0, 7.4, 32.0, M.rock, { tile: 2.4 });
  addBox(-2.2, 3.0, 26.0, 2.2, 7.4, 26.8, M.rock, { tile: 2.4 });
  addBox(-2.2, 3.0, 31.2, 2.2, 7.4, 32.0, M.rock, { tile: 2.4 });
  const portal = new THREE.Mesh(new THREE.CircleGeometry(2.1, 28), new THREE.MeshBasicMaterial({ color: 0xdff4ff, toneMapped: false, fog: false }));
  portal.rotation.x = Math.PI / 2; portal.position.set(0, 7.35, 29); root.add(portal);
  sprite(T.glow, 0xbfe8ff, 12, 0, 6.9, 29, 0.55);
  world.oculus = portal;

  // Arch frame around the entry (south side inside the vault).
  addBox(-3.2, -6, 17.96, -2.2, -1.9, 18.2, M.carved, { tile: 2.0, collide: false });
  addBox(2.2, -6, 17.96, 3.2, -1.9, 18.2, M.carved, { tile: 2.0, collide: false });
  addBox(-3.2, -2.2, 17.96, 3.2, -1.5, 18.2, M.carved, { tile: 2.0, collide: false });
  addRunePlane(T.glyphStrip, 0, -1.85, 17.94, 4.6, 0.5, 0, 0x7fe8ff, 0.6);

  // Pillars.
  const pillarSpots = [[-6.6, 23.2], [6.6, 23.2], [6.6, 34.4], [-3.0, 35.0]];
  for (const [px, pz] of pillarSpots) {
    addBox(px - 0.65, -6, pz - 0.65, px + 0.65, 2.0, pz + 0.65, M.carved, { tile: 2.4 });
    addBox(px - 0.85, -6, pz - 0.85, px + 0.85, -5.3, pz + 0.85, M.carvedDark, { tile: 1.8 });
    addBox(px - 0.85, 1.3, pz - 0.85, px + 0.85, 2.0, pz + 0.85, M.carvedDark, { tile: 1.8 });
    addBox(px - 0.1, -4.7, pz - 0.68, px + 0.1, 1.2, pz + 0.68, M.gold, { collide: false, tile: 1.2 });
    addRunePlane(T.glyphStrip, px, 0.2, pz - 0.67, 0.9, 1.6, Math.PI, 0x7fe8ff, 0.5);
  }
  // Wall pilasters + reliefs.
  for (const z of [24, 30, 36]) {
    addBox(-10, -6, z - 0.5, -9.62, 2.0, z + 0.5, M.carvedDark, { tile: 2.0, collide: false });
    addBox(9.62, -6, z - 0.5, 10, 2.0, z + 0.5, M.carvedDark, { tile: 2.0, collide: false });
  }
  addRunePlane(T.runeCircle, -9.94, -1.2, 28.0, 6.6, 6.6, Math.PI / 2, 0x6fe2ff, 0.55);

  // Altar dais + pedestal + pearl.
  addBox(-2.5, -6, 26.2, 2.5, -5.82, 31.0, M.carved, { tile: 2.2 });
  addSlab(-3.0, 3.0, 25.7, 31.5, -5.9, 0.2, M.gold, { tile: 1.0, collide: false });
  const daisRing = addRunePlane(T.runeCircle, 0, -5.76, 28.6, 6.4, 6.4, 0, 0x8feaff, 0.75);
  daisRing.rotation.x = -Math.PI / 2;
  const daisRing2 = addRunePlane(T.runeCircle, 0, -5.75, 28.6, 4.6, 4.6, 0, 0x8feaff, 0.55);
  daisRing2.rotation.x = -Math.PI / 2; daisRing2.rotation.z = 0.6;
  world.daisRings = [daisRing, daisRing2];

  addBox(-0.55, -5.82, 28.3, 0.55, -4.9, 29.4, M.carvedDark, { tile: 1.2 });
  addBox(-0.72, -4.98, 28.18, 0.72, -4.8, 29.52, M.gold, { tile: 0.9 });
  for (const [ox, oz] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) {
    const claw = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.34, 5), M.gold);
    claw.position.set(ox, -4.72, 28.85 + oz); claw.rotation.z = ox > 0 ? -0.35 : 0.35; claw.rotation.x = oz > 0 ? 0.35 : -0.35; root.add(claw);
  }

  // ---- The Moon Pearl (custom glowing shader) ----
  const pearlMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDim: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vP = mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      varying vec3 vN; varying vec3 vP; uniform float uTime; uniform float uDim;
      void main(){
        vec3 n = normalize(vN); vec3 v = normalize(-vP);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 2.2);
        float sw = sin(n.x*6.0 + uTime*0.9) * sin(n.y*7.0 - uTime*0.7) * sin(n.z*5.0 + uTime*0.5);
        vec3 a = vec3(1.0, 0.95, 0.99), b = vec3(1.0, 0.58, 0.86), c = vec3(0.50, 0.88, 1.0);
        vec3 col = mix(a, b, 0.5 + 0.5*sw);
        col = mix(col, c, fres*0.65);
        col += vec3(1.0, 0.9, 0.98) * pow(max(dot(n, normalize(vec3(0.4,0.8,0.3))), 0.0), 22.0) * 1.6;
        gl_FragColor = vec4(col * (1.25 + 0.25*sw) * uDim, 1.0);
      }`,
  });
  const pearlGroup = new THREE.Group();
  pearlGroup.position.set(0, -4.05, 28.85);
  const pearlMesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 32, 24), pearlMat);
  pearlGroup.add(pearlMesh);
  const pearlGlow1 = sprite(T.glow, 0xffc4ec, 2.6, 0, 0, 0, 0.65, pearlGroup);
  const pearlGlow2 = sprite(T.glow, 0x9fe8ff, 4.6, 0, 0, 0, 0.28, pearlGroup);
  // Thin golden orbit ring.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.022, 8, 40), M.gold);
  ring.rotation.x = 1.1; pearlGroup.add(ring);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.014, 6, 40), M.bronze);
  ring2.rotation.x = -0.7; ring2.rotation.y = 0.5; pearlGroup.add(ring2);
  // Orbiting motes.
  const motes = [];
  for (let i = 0; i < 7; i++) {
    const m = sprite(T.glow, i % 2 ? 0xaef0ff : 0xffc0e8, 0.34, 0, 0, 0, 0.85, pearlGroup);
    motes.push(m);
  }
  root.add(pearlGroup);
  world.pearl = { group: pearlGroup, mesh: pearlMesh, mat: pearlMat, glow1: pearlGlow1, glow2: pearlGlow2, ring, ring2, motes, home: pearlGroup.position.clone(), light: null, lightRec: null, taken: false };
  {
    const rec = addPointLight(0xffb8e8, 17, 20, 0, -4.05, 28.85, { flicker: 0.08 });
    world.pearl.light = rec.light; world.pearl.lightRec = rec;
  }

  // Moonbeam cone from the oculus to the dais.
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.3 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uTime; uniform float uOpacity;
      void main(){
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.0);
        float fall = smoothstep(0.0, 0.35, vUv.y) * (0.35 + 0.65 * smoothstep(1.0, 0.75, vUv.y));
        float streak = 0.75 + 0.25 * sin(vUv.x*38.0 + uTime*0.35) * sin(vUv.x*17.0 - uTime*0.2);
        vec3 col = mix(vec3(0.42,0.68,1.0), vec3(0.95,0.98,1.0), vUv.x*0.3+0.3);
        gl_FragColor = vec4(col, edge * fall * streak * uOpacity);
      }`,
  });
  const beamGeo = new THREE.CylinderGeometry(2.0, 3.25, 8.0, 32, 1, true);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(0, 3.35, 29.0);
  root.add(beam);
  world.moonbeam = beam; world.moonbeamMat = beamMat;
  const floorGlow = new THREE.Mesh(new THREE.CircleGeometry(3.3, 32), new THREE.MeshBasicMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false }));
  floorGlow.rotation.x = -Math.PI / 2; floorGlow.position.set(0, -5.81, 28.9); root.add(floorGlow);
  world.floorGlow = floorGlow;

  // Vault braziers: two warm on the dais, two cyan at the corners. Warm ones are decorative (shared warm light in the vault).
  addBrazier(-2.3, -5.82, 26.5, { color: 0xffb45a, flameSize: 0.85, scale: 0.8, light: false, kind: 'vaultWarm' });
  addBrazier(2.3, -5.82, 26.5, { color: 0xffb45a, flameSize: 0.85, scale: 0.8, light: false, kind: 'vaultWarm' });
  addBrazier(-2.3, -5.82, 30.7, { color: 0xffb45a, flameSize: 0.85, scale: 0.8, light: false, kind: 'vaultWarm' });
  addBrazier(2.3, -5.82, 30.7, { color: 0xffb45a, flameSize: 0.85, scale: 0.8, light: false, kind: 'vaultWarm' });
  const vaultWarmLight = addPointLight(0xffb060, 26, 26, 0, -1.6, 28.6, { flicker: 0.08, colorAlt: 0x77d8ff });
  world.vaultWarmLight = vaultWarmLight;
  addPointLight(0x66e6ff, 14, 18, -7.0, -3.4, 36.0, { flicker: 0.05 }); // hint at the Tide Well

  // Tide marks on the walls (thin glowing lines showing where the water will reach).
  for (const y of [-3.2, -1.2, 0.8]) {
    addBox(-9.98, y, 18.4, -9.95, y + 0.04, 39.6, M.tideMark, { collide: false, tile: 0 });
    addBox(9.95, y, 18.4, 9.98, y + 0.04, 39.6, M.tideMark, { collide: false, tile: 0 });
  }
  // Stalactites + rubble + coral clusters for texture.
  for (let i = 0; i < 16; i++) {
    const x = -9 + rnd() * 18, z = 18.5 + rnd() * 20.5;
    if (Math.abs(x) < 3.2 && z > 25.5 && z < 32.5) continue;
    const h = 0.5 + rnd() * 1.1;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16 + rnd() * 0.22, h, 6), M.rockOrgDark);
    cone.position.set(x, 2.0 - h / 2, z); cone.rotation.x = Math.PI; root.add(cone);
  }
  for (let i = 0; i < 12; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (8.6 + rnd() * 0.9), z = 19 + rnd() * 20;
    addRock(x, -5.75, z, 0.35 + rnd() * 0.5, 0.3 + rnd() * 0.4, 0.35 + rnd() * 0.5, { mat: M.rockOrg });
  }
  // Coral / glowing barnacle bulbs.
  const coralCols = [0x4fd8e8, 0x58e0d0, 0x9fe8ff, 0xffd9a0];
  for (let i = 0; i < 22; i++) {
    const side = i % 2 ? 1 : -1;
    const z = 19.2 + rnd() * 19.5, y0 = -5.85;
    const bx0 = side * (9.86 - rnd() * 0.25);
    const n = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      const col = coralCols[(i + k) % coralCols.length];
      const s = 0.045 + rnd() * 0.07;
      const yy = y0 + rnd() * 1.5, zz = z + (rnd() - 0.5) * 0.5;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(s, 7, 5), new THREE.MeshBasicMaterial({ color: col, toneMapped: false }));
      bulb.position.set(bx0, yy, zz); root.add(bulb);
      sprite(T.glow, col, s * 5.5, bx0, yy, zz, 0.4);
    }
  }

  // ================================================================ TIDE WELL (inside vault, NW)
  // Shaft: x [-9.6,-4.6], z [33.6,38.4]; open to vault on the south.
  addBox(-4.6, -6.8, 32.9, -4.0, 2.0, 38.4, M.rock, { tile: 2.8 }); // east wall of well
  addBox(-4.25, -6.0, 33.1, -4.0, 2.0, 37.6, M.carvedDark, { tile: 1.8, collide: false }); // pilaster dressing
  // Corridor walls flanking the upper exit: z 38.4..42.0, x [-6.9,-5.1].
  addBox(-10.0, -6.8, 38.4, -6.9, 3.0, 40.0, M.rock, { tile: 3.0 });
  addBox(-5.1, -6.8, 38.4, -4.0, 3.0, 40.0, M.rock, { tile: 3.0 });
  addBox(-8.2, -6.8, 41.0, -6.9, 3.0, 42.0, M.rock, { tile: 2.6 });
  addBox(-5.1, -6.8, 41.0, -4.0, 3.0, 42.0, M.rock, { tile: 2.6 });
  // Landing slab top -0.6 from z 38.4 to 42.0, x [-6.9,-5.1] (abuts the top step cleanly).
  addSlab(-6.9, -5.1, 38.4, 42.0, -0.6, 0.8, M.carved, { tile: 1.8 });
  // Corridor ceiling y [2.0, 2.8].
  addBox(-8.2, 2.0, 38.4, -4.0, 2.8, 42.0, M.rockDark, { tile: 2.6 });
  // Rune strips along the corridor walls.
  addRunePlane(T.glyphStrip, -6.88, 0.7, 40.0, 2.4, 0.4, Math.PI / 2, 0x7fe8ff, 0.7);
  addRunePlane(T.glyphStrip, -5.12, 0.7, 40.0, 2.4, 0.4, -Math.PI / 2, 0x7fe8ff, 0.7);
  addPointLight(0x6fe8ff, 10, 12, -6.0, 1.0, 40.4, { flicker: 0.05 });

  // Broken corner-landing stair inside the well (12 rises of 0.45m, all steps abut cleanly).
  {
    const wellDefs = [
      [-6.95, -6.30, 33.6, 35.10, -5.55], [-7.60, -6.95, 33.6, 35.10, -5.10], [-8.25, -7.60, 33.6, 35.10, -4.65], // south flight, west
      [-9.60, -8.25, 33.6, 35.30, -4.20],                                                                    // SW landing
      [-9.60, -8.10, 35.30, 35.95, -3.75], [-9.60, -8.10, 35.95, 36.60, -3.30], [-9.60, -8.10, 36.60, 37.25, -2.85], // west flight, north
      [-9.60, -8.10, 37.25, 38.40, -2.40],                                                                   // NW landing
      [-8.10, -7.45, 36.9, 38.40, -1.95], [-7.45, -6.80, 36.9, 38.40, -1.50], [-6.80, -6.15, 36.9, 38.40, -1.05], [-6.15, -5.50, 36.9, 38.40, -0.60], // north flight, east
    ];
    world.wellSteps = [];
    wellDefs.forEach(([x0, x1, z0, z1, top], i) => {
      addBox(x0, top - 0.55, z0, x1, top, z1, i % 2 ? M.carved : M.carvedDark, { tile: 1.5 });
      addBox(x0 + 0.06, top - 0.02, z0 + 0.06, x1 - 0.06, top + 0.012, z1 - 0.06, M.gold, { collide: false, tile: 1.0 });
      world.wellSteps.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, y: top, i });
    });
  }
  // Cyan runes on the well walls + chains.
  addRunePlane(T.runeCircle, -9.58, -2.6, 36.0, 4.6, 4.6, Math.PI / 2, 0x5fe0ff, 0.6);
  addRunePlane(T.runeCircle, -7.1, -2.6, 38.38, 4.2, 4.2, Math.PI, 0x5fe0ff, 0.5);
  addChain(-7.6, 2.0, -3.4, 35.6);
  addChain(-8.3, 2.0, -1.2, 36.8);
  addPointLight(0x58dcff, 12, 13, -7.1, -2.2, 36.4, { flicker: 0.06 });

  // ================================================================ ZONE C — DROWNED GALLERY (z 42..63)
  addBox(-10, -1.6, 42, 8, -0.6, 63, M.tileWet, { tile: 3.2 });                // floor
  addBox(-11.2, -1.6, 42, -10, 9.6, 63, M.rock, { tile: 3.8 });                // west wall
  addBox(8, -1.6, 42, 9.2, 9.6, 63, M.rock, { tile: 3.8 });                    // east wall
  // South wall z 41..42 with corridor opening x [-6.9,-5.1], y [-0.6,2.2].
  addBox(-11.2, -1.6, 41, -6.9, 9.6, 42, M.rock, { tile: 3.8 });
  addBox(-5.1, -1.6, 41, 9.2, 9.6, 42, M.rock, { tile: 3.8 });
  addBox(-6.9, 2.2, 41, -5.1, 9.6, 42, M.rock, { tile: 3.8 });
  // North wall z 63..64 with exit arch x [2.2,4.8], y [3.0,6.4].
  addBox(-11.2, -1.6, 63, 2.2, 9.6, 64, M.rock, { tile: 3.8 });
  addBox(4.8, -1.6, 63, 9.2, 9.6, 64, M.rock, { tile: 3.8 });
  addBox(2.2, 6.4, 63, 4.8, 9.6, 64, M.rock, { tile: 3.8 });
  // Ceiling y [9.0, 10.0].
  addBox(-11.2, 9.0, 41, 9.2, 10.0, 64, M.rockDark, { tile: 4.0 });

  // Arch frames.
  for (const [ax, ay, az, dir] of [[-6.0, 0.8, 41.98, 0], [3.5, 4.7, 63.02, 0]]) {
    if (dir === 0 && ax === -6.0) {
      addBox(-7.5, -0.6, 41.9, -6.9, 2.5, 42.15, M.carved, { tile: 1.8, collide: false });
      addBox(-5.1, -0.6, 41.9, -4.5, 2.5, 42.15, M.carved, { tile: 1.8, collide: false });
      addBox(-7.5, 2.2, 41.9, -4.5, 2.85, 42.15, M.carved, { tile: 1.8, collide: false });
    } else {
      addBox(1.5, 3.0, 62.9, 2.2, 6.9, 63.15, M.carved, { tile: 1.8, collide: false });
      addBox(4.8, 3.0, 62.9, 5.5, 6.9, 63.15, M.carved, { tile: 1.8, collide: false });
      addBox(1.5, 6.4, 62.9, 5.5, 7.1, 63.15, M.carved, { tile: 1.8, collide: false });
    }
  }

  // Main viaduct. Stair 1: 8 steps, rise .25, run .6, lane x [1.0,6.6], z 47.0 -> 51.8.
  for (let i = 0; i < 8; i++) {
    const top = -0.6 + 0.25 * (i + 1);
    const z0 = 47.0 + 0.6 * i, z1 = z0 + 0.6;
    addBox(1.0, top - 0.75, z0, 6.6, top, z1, i % 2 ? M.carved : M.carvedDark, { tile: 2.0 });
    addBox(1.08, top - 0.015, z1 - 0.06, 6.52, top + 0.014, z1, M.gold, { collide: false, tile: 1.2 });
  }
  addBox(1.0, 0.65, 51.8, 8.0, 1.4, 55.2, M.carved, { tile: 2.4 });                  // L1
  addBox(1.0, 0.65, 51.8, 1.25, 1.4, 55.2, M.gold, { collide: false, tile: 1.1 });
  // Stair 2: 4 steps, x [4.2,8.0], z 55.2 -> 57.4, tops 1.65..2.4.
  for (let i = 0; i < 4; i++) {
    const top = 1.4 + 0.25 * (i + 1);
    const z0 = 55.2 + 0.55 * i, z1 = z0 + 0.55;
    addBox(4.2, top - 0.75, z0, 8.0, top, z1, i % 2 ? M.carved : M.carvedDark, { tile: 2.0 });
    addBox(4.28, top - 0.015, z1 - 0.06, 7.92, top + 0.014, z1, M.gold, { collide: false, tile: 1.2 });
  }
  // GAP z 57.4..58.9 — jump across!
  // L2: features gold warning strip on the lip.
  addBox(1.0, 1.65, 58.9, 8.0, 2.4, 60.4, M.carved, { tile: 2.4 });
  addBox(4.2, 2.39, 58.9, 8.0, 2.415, 59.08, M.gold, { collide: false, tile: 1.0 });
  addBox(1.0, 1.65, 58.9, 1.25, 2.4, 60.4, M.gold, { collide: false, tile: 1.1 });
  // Stair 3: 3 steps, x [2.0,5.0], z 60.4 -> 61.9, tops 2.6, 2.8, 3.0.
  for (let i = 0; i < 3; i++) {
    const top = 2.4 + 0.2 * (i + 1);
    const z0 = 60.4 + 0.5 * i, z1 = z0 + 0.5;
    addBox(2.0, top - 0.75, z0, 5.0, top, z1, i % 2 ? M.carved : M.carvedDark, { tile: 2.0 });
    addBox(2.08, top - 0.015, z1 - 0.06, 4.92, top + 0.014, z1, M.gold, { collide: false, tile: 1.2 });
  }
  // Upper landing L3 through the arch: z 61.9..64.0, x [2.0,5.0], top 3.0.
  addBox(2.0, 2.25, 61.9, 5.0, 3.0, 64.0, M.carved, { tile: 2.2 });
  addBox(1.75, 2.2, 61.9, 2.0, 3.0, 64.0, M.gold, { collide: false, tile: 1.1 });
  addRunePlane(T.runeCircle, 3.5, 8.0, 62.93, 2.4, 2.4, 0, 0x7fe8ff, 0.62);

  // Support pillars under the viaduct landings (visual + collision).
  for (const [px, pz, ph] of [[1.4, 53.5, 2.0], [7.4, 53.5, 2.0], [1.4, 59.6, 3.0], [7.4, 59.6, 3.0], [2.3, 62.6, 3.6], [4.7, 62.6, 3.6]]) {
    addBox(px - 0.32, -0.6, pz - 0.32, px + 0.32, ph - 0.05, pz + 0.32, M.carvedDark, { tile: 1.6 });
  }
  // Nave columns.
  for (const [px, pz] of [[-7.8, 46.8], [-4.4, 57.6], [-0.2, 54.8]]) {
    addBox(px - 0.6, -0.6, pz - 0.6, px + 0.6, 9.0, pz + 0.6, M.carved, { tile: 2.6 });
    addBox(px - 0.8, -0.6, pz - 0.8, px + 0.8, 0.25, pz + 0.8, M.carvedDark, { tile: 1.8 });
    addBox(px - 0.82, 8.2, pz - 0.82, px + 0.82, 9.0, pz + 0.82, M.carvedDark, { tile: 1.8 });
    addBox(px - 0.08, 1.0, pz - 0.62, px + 0.08, 7.4, pz + 0.62, M.gold, { collide: false, tile: 1.2 });
    addRunePlane(T.glyphStrip, px, 4.0, pz + 0.61, 0.8, 2.2, 0, 0x7fe8ff, 0.55);
  }
  // Optional shard #1 parkour blocks along the west wall.
  addBox(-8.6, -0.6, 49.4, -7.4, 0.3, 50.6, M.carvedDark, { tile: 1.4 });
  addBox(-9.6, -0.6, 51.4, -8.5, 1.1, 52.5, M.carvedDark, { tile: 1.4 });
  addBox(-9.9, 1.2, 53.6, -8.4, 1.9, 55.8, M.carved, { tile: 1.8 });
  addBox(-9.95, 1.86, 53.62, -8.42, 1.915, 55.78, M.gold, { collide: false, tile: 1.0 });
  addBox(-9.9, 0.8, 53.9, -9.3, 1.2, 54.3, M.carvedDark, { tile: 1.2, collide: false });

  // ---- The Tide God relief + waterfall on the west wall (z≈50, y≈5) ----
  addRunePlane(T.mural, -9.95, 4.9, 50.0, 7.2, 7.2, Math.PI / 2, 0x65dcf2, 0.78);
  const godLight = addPointLight(0x55d8f0, 13, 20, -8.6, 3.6, 50.0, { flicker: 0.07 });
  world.godLight = godLight;
  {
    // Water ribbons from the god's mouth to the floor: uv-animated additive planes.
    const fallMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv; uniform float uTime; uniform float uPower;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
        void main(){
          float x = vUv.x - 0.5;
          float w = smoothstep(0.5, 0.12, abs(x) + 0.06*sin(vUv.y*30.0 + uTime*7.0));
          float flow = sin(vUv.y*38.0 - uTime*9.0 + x*8.0) * 0.5 + 0.5;
          float flow2 = sin(vUv.y*17.0 - uTime*5.2 - x*14.0) * 0.5 + 0.5;
          float a = w * (0.35 + 0.45*flow*flow2 + 0.25*flow2);
          vec3 col = mix(vec3(0.35,0.75,0.95), vec3(0.9,0.98,1.0), flow);
          gl_FragColor = vec4(col, a * uPower * 0.85);
        }`,
    });
    world.fallMat = fallMat;
    const falls = [
      { x: -9.78, y: 4.6, z: 50.0, w: 1.1, h: 5.2, rotY: Math.PI / 2 },
      { x: -9.72, y: 4.6, z: 49.65, w: 0.55, h: 5.2, rotY: Math.PI / 2 },
      { x: -9.72, y: 4.6, z: 50.35, w: 0.55, h: 5.2, rotY: Math.PI / 2 },
    ];
    for (const f of falls) {
      const g = new THREE.PlaneGeometry(f.w, f.h);
      const m = new THREE.Mesh(g, fallMat);
      m.position.set(f.x, f.y - f.h / 2, f.z); m.rotation.y = f.rotY; root.add(m);
      world.waterfalls.push(m);
    }
    world.godFallAnchor = new THREE.Vector3(-9.6, -0.5, 50.0);
    sprite(T.glow, 0x7fe8ff, 5, -9.4, 0.2, 50.0, 0.22);
  }

  // Skylight shafts / hanging lanterns / banners.
  for (const [sx, sz, sw] of [[-2.0, 49.0, 6.0], [-2.0, 58.5, 5.0]]) {
    const shaftMat = beamMat.clone();
    shaftMat.uniforms = { uTime: { value: 0 }, uOpacity: { value: 0.2 } };
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.2, 9.4, 20, 1, true), shaftMat);
    sh.position.set(sx, 4.3, sz); root.add(sh);
    world.lights.push({ shaftMat });
  }
  {
    const spot = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 5.0), new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    spot.rotation.x = Math.PI / 2; spot.position.set(-2.0, 8.97, 49.0); root.add(spot);
    const spot2 = spot.clone(); spot2.position.set(-2.0, 8.97, 58.5); spot2.scale.set(0.8, 0.8, 1); root.add(spot2);
  }
  // Hanging chains + lanterns.
  for (const [lx, lz, ly] of [[-1.5, 46.0, 6.0], [0.5, 52.2, 5.4], [-6.5, 48.0, 5.8], [6.4, 58.2, 6.6]]) {
    addChain(lx, 9.0, ly + 0.45, lz);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffcf88, toneMapped: false }));
    orb.position.set(lx, ly, lz); root.add(orb);
    sprite(T.glow, 0xffb560, 2.6, lx, ly, lz, 0.6);
    const cage = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.03, 6, 14), M.bronze);
    cage.position.set(lx, ly, lz); cage.rotation.x = Math.PI / 2; root.add(cage);
  }
  addPointLight(0xffb060, 22, 26, -1.0, 5.6, 48.5, { flicker: 0.1 });
  addPointLight(0x86d8ff, 10, 30, -2.0, 8.0, 54.0, { flicker: 0 });
  // Banners.
  function addBanner(x, yTop, yBot, z, rotY = 0, w = 1.1) {
    const mat = new THREE.MeshStandardMaterial({ map: T.banner, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.95, color: 0xd8c0c0 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, yTop - yBot), mat);
    m.position.set(x, (yTop + yBot) / 2, z); m.rotation.y = rotY;
    root.add(m);
    world.banners.push({ mesh: m, phase: rnd() * 9, baseRot: rotY });
    addBox(x - w * 0.55, yTop, z - 0.05, x + w * 0.55, yTop + 0.12, z + 0.05, M.wood, { collide: false, tile: 1 });
    return m;
  }
  addBanner(-3.2, 8.2, 4.4, 44.0, 0, 1.3);
  addBanner(1.2, 8.2, 4.6, 44.0, 0, 1.2);
  addBanner(-6.6, 7.6, 4.2, 43.9, 0, 1.2);
  addBanner(6.1, 7.8, 4.4, 50.7, Math.PI / 2, 1.2);

  // Crates and barrels (a couple are colliders, placed off the critical path).
  function addCrate(x, y, z, s = 1, ry = 0) {
    addBox(x - 0.5 * s, y, z - 0.5 * s, x + 0.5 * s, y + s, z + 0.5 * s, M.wood, { tile: 1.0, rotY: ry });
    addBox(x - 0.54 * s, y + s * 0.82, z - 0.54 * s, x + 0.54 * s, y + s * 0.92, z + 0.54 * s, M.iron, { collide: false, tile: 1.0, rotY: ry });
  }
  addCrate(-8.9, -0.6, 46.2, 1.1, 0.2);
  addCrate(-7.7, -0.6, 46.4, 1.0, -0.15);
  addCrate(-8.7, 0.5, 46.3, 0.9, 0.5);
  addCrate(6.9, -0.6, 45.2, 1.1, 0.3);
  addCrate(-8.2, -0.6, 60.7, 1.0, 0.1);

  // ================================================================ ZONE D — CISTERN (z 64..78)
  // Floor slabs around the basin (basin hole x [1,7], z [68,76]).
  addSlab(-4, 10, 64, 68, 3.0, 0.8, M.tileWet, { tile: 2.8 });
  addSlab(-4, 10, 76, 78, 3.0, 0.8, M.tileWet, { tile: 2.8 });
  addSlab(-4, 1, 68, 76, 3.0, 0.8, M.tileWet, { tile: 2.8 });
  addSlab(7, 10, 68, 76, 3.0, 0.8, M.tileWet, { tile: 2.8 });
  // Basin liner.
  addSlab(1, 7, 68, 76, -1.5, 0.8, M.tileWet, { tile: 2.4 });
  addBox(1, -1.5, 67.4, 7, 3.0, 68, M.carvedDark, { tile: 2.2 });
  addBox(1, -1.5, 76, 7, 3.0, 76.6, M.carvedDark, { tile: 2.2 });
  addBox(0.4, -1.5, 68, 1, 3.0, 76, M.carvedDark, { tile: 2.2 });
  addBox(7, -1.5, 68, 7.6, 3.0, 76, M.carvedDark, { tile: 2.2 });
  // Walls: S z 63..64 opening x [2.0,5.0] y [3.0,6.4]; N z 78..79 opening x [-2.6,-0.2] y [6.0,8.8].
  addBox(-5.2, 2.2, 63, 2.0, 12.0, 64, M.rock, { tile: 3.8 });
  addBox(5.0, 2.2, 63, 11.2, 12.0, 64, M.rock, { tile: 3.8 });
  addBox(2.0, 6.4, 63, 5.0, 12.0, 64, M.rock, { tile: 3.8 });
  addBox(-5.2, 2.2, 78, -2.6, 12.0, 79, M.rock, { tile: 3.8 });
  addBox(-0.2, 2.2, 78, 11.2, 12.0, 79, M.rock, { tile: 3.8 });
  addBox(-2.6, 8.2, 78, -0.2, 12.0, 79, M.rock, { tile: 3.8 });
  addBox(-5.2, 2.2, 64, -4, 12.0, 78, M.rock, { tile: 3.8 });     // west wall
  addBox(10, 2.2, 64, 11.2, 12.0, 78, M.rock, { tile: 3.8 });     // east wall
  // Ceiling y [11.2, 12.2].
  addBox(-5.2, 11.2, 63, 11.2, 12.2, 79, M.rockDark, { tile: 4.2 });

  // Exit arch frame (north) + entry frame.
  addBox(-3.4, 5.4, 77.9, -2.6, 8.6, 78.15, M.carved, { tile: 1.8, collide: false });
  addBox(-0.2, 5.4, 77.9, 0.6, 8.6, 78.15, M.carved, { tile: 1.8, collide: false });
  addBox(-3.4, 8.2, 77.9, 0.6, 8.9, 78.15, M.carved, { tile: 1.8, collide: false });
  addBox(1.4, 3.0, 63.85, 2.0, 6.6, 64.1, M.carved, { tile: 1.8, collide: false });
  addBox(5.0, 3.0, 63.85, 5.6, 6.6, 64.1, M.carved, { tile: 1.8, collide: false });
  addBox(1.4, 6.4, 63.85, 5.6, 7.1, 64.1, M.carved, { tile: 1.8, collide: false });

  // Climb platforms P1..P3 on the west side (generous landing zones for jump-ups).
  addBox(-4.0, 2.2, 68.2, -1.2, 3.8, 71.0, M.carved, { tile: 1.9 });
  addBox(-4.0, 2.2, 71.8, -1.2, 4.6, 74.4, M.carved, { tile: 1.9 });
  addBox(-4.0, 4.6, 75.0, 0.2, 5.4, 79.0, M.carved, { tile: 2.2 });
  addBox(-4.0, 3.0, 74.85, 0.2, 4.6, 75.05, M.carvedDark, { tile: 1.9 });
  for (const [x0, z0, x1, z1, top] of [[-4.0, 68.2, -1.2, 71.0, 3.8], [-4.0, 71.8, -1.2, 74.4, 4.6], [-4.0, 75.0, 0.2, 79.0, 5.4]]) {
    addBox(x0 + 0.08, top - 0.015, z0 + 0.08, x1 - 0.08, top + 0.014, z0 + 0.16, M.gold, { collide: false, tile: 1.1 });
    addBox(x1 - 0.16, top - 0.015, z0 + 0.08, x1 - 0.08, top + 0.014, z1 - 0.08, M.gold, { collide: false, tile: 1.1 });
  }
  // Basin climb blocks along the north inner wall.
  addBox(1.0, -1.5, 74.6, 2.5, -0.5, 76.0, M.carvedDark, { tile: 1.5 });
  addBox(2.5, -1.5, 74.6, 4.0, 0.5, 76.0, M.carvedDark, { tile: 1.5 });
  addBox(4.0, -1.5, 74.6, 5.5, 1.5, 76.0, M.carved, { tile: 1.5 });
  addBox(5.5, -1.5, 74.6, 7.0, 2.5, 76.0, M.carved, { tile: 1.5 });
  // Glowing rune circle on the basin floor (sunken shrine).
  {
    const basinRune = addRunePlane(T.runeCircle, 4.0, -1.47, 70.6, 4.6, 4.6, 0, 0x5fe0ff, 0.6);
    basinRune.rotation.x = -Math.PI / 2;
    const basinRune2 = addRunePlane(T.glyphStrip, 7.0, 2.6, 72.0, 3.0, 0.42, -Math.PI / 2, 0x6fe2ff, 0.5);
  }

  // Giant tidal dial on the east wall with a moving hand.
  {
    const dial = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), new THREE.MeshBasicMaterial({ map: T.dial, transparent: true, opacity: 0.95, toneMapped: false }));
    dial.position.set(9.93, 7.9, 71.0); dial.rotation.y = -Math.PI / 2; root.add(dial);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.0, 0.04), M.gold);
    hand.geometry.translate(0, 0.85, 0);
    hand.position.set(9.86, 7.9, 71.0); hand.rotation.x = 0; root.add(hand);
    world.dialHand = hand;
    addPointLight(0x7fe4ff, 5.2, 14, 8.8, 7.9, 71.0, { flicker: 0.05 });
  }
  // Bronze pipework + valve wheel on the west wall.
  for (const y of [8.6, 9.5]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 13.4, 10), M.bronze);
    pipe.rotation.x = Math.PI / 2; pipe.position.set(-3.55, y, 71.0); pipe.castShadow = false; root.add(pipe);
  }
  {
    const vx = -3.86, vy = 6.6, vz = 69.2;
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.1, 8, 26), M.bronze);
    wheel.position.set(vx, vy, vz); wheel.rotation.y = Math.PI / 2; root.add(wheel);
    for (let i = 0; i < 4; i++) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.1, 6), M.bronze);
      sp.position.set(vx, vy, vz); sp.rotation.x = (i / 4) * Math.PI; root.add(sp);
    }
    world.valveWheel = wheel;
  }
  // Hanging chains + lights + aquatic decor.
  addChain(2.2, 11.2, 5.8, 66.2); addChain(8.2, 11.2, 6.2, 74.2); addChain(-2.2, 11.2, 8.6, 72.8);
  addPointLight(0xffb060, 22, 24, -0.6, 6.2, 68.2, { flicker: 0.1 });
  addPointLight(0x60dcff, 13, 20, 4.0, 2.0, 72.0, { flicker: 0.06 });
  for (const [lx, lz, ly] of [[5.6, 65.4, 6.4], [8.9, 70.2, 5.6], [-2.4, 65.4, 6.6]]) {
    addChain(lx, 11.2, ly + 0.4, lz);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffcf88, toneMapped: false }));
    orb.position.set(lx, ly, lz); root.add(orb);
    sprite(T.glow, 0xffb560, 2.4, lx, ly, lz, 0.55);
  }
  // Basin rim trim.
  addBox(0.92, 2.96, 68.5, 1.02, 3.03, 75.5, M.gold, { collide: false, tile: 1.1 });
  addBox(6.98, 2.96, 68.5, 7.08, 3.03, 75.5, M.gold, { collide: false, tile: 1.1 });
  // Barrels + crates near the entry (out of the way).
  for (const [bx, bz] of [[9.2, 65.2], [8.3, 64.6]]) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.0, 12), M.wood);
    barrel.position.set(bx, 3.5, bz); barrel.castShadow = true; root.add(barrel);
    colliders.push({ x0: bx - 0.42, y0: 3.0, z0: bz - 0.42, x1: bx + 0.42, y1: 4.0, z1: bz + 0.42 });
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.035, 6, 16), M.iron);
    band.rotation.x = Math.PI / 2; band.position.set(bx, 3.8, bz); root.add(band);
  }
  // Rune dial above the exit arch.
  addRunePlane(T.runeCircle, -1.3, 9.7, 77.93, 2.4, 2.4, Math.PI, 0x7fe8ff, 0.55);

  // ================================================================ ZONE E — SPILLWAY (z 79..85.5, open-top switchback stair well)
  addSlab(-3.8, 3.8, 78.9, 85.5, 5.4, 0.8, M.carved, { tile: 2.0 });
  // Shaft walls: west x [-4.8,-3.8], east [3.8,4.8], north z [85.5,86.5] below the terrace slab (top 11.0).
  addBox(-4.8, 4.6, 79, -3.8, 14.2, 86.5, M.rock, { tile: 3.4 });
  addBox(3.8, 4.6, 79, 4.8, 14.2, 86.5, M.rock, { tile: 3.4 });
  addBox(-4.8, 4.6, 85.5, 4.8, 11.0, 86.5, M.rock, { tile: 3.4 });
  // Jagged rim rocks around the open top (visual, framing the sky).
  for (let i = 0; i < 16; i++) {
    const side = i % 2 ? 1 : -1;
    const z = 79.2 + (i * 0.83) % 6.4;
    addRock(side * (4.3 + rnd() * 0.5), 13.8 + rnd() * 1.4, z, 1.3 + rnd() * 1.2, 1.6 + rnd() * 1.6, 1.4 + rnd() * 1.1, { mat: rnd() > 0.5 ? M.rockOrg : M.rockOrgDark });
  }
  // Three switchback flights (7 rises each, 0.314m rise, 0.543m run). Thin floating slabs leave headroom for the flights below.
  {
    const run = 0.543, rise = 2.2 / 7, thick = 0.34;
    const steps = [];
    // Flight 1 — east lane, heading north from z=80.2.
    for (let k = 0; k < 7; k++) {
      const z0 = 80.2 + run * k, z1 = z0 + run, top = 5.4 + rise * (k + 1);
      addBox(1.2, top - thick, z0, 3.2, top, z1, k % 2 ? M.carved : M.carvedDark, { tile: 1.6 });
      addBox(1.28, top - 0.016, z0 + 0.07, 3.12, top + 0.013, z0 + 0.15, M.gold, { collide: false, tile: 1.0 });
      steps.push({ x: 2.2, y: top, z: (z0 + z1) / 2, flight: 1 });
    }
    // North landing.
    addSlab(-3.8, 3.8, 84.0, 85.5, 7.6, 0.42, M.carved, { tile: 2.0 });
    // Flight 2 — west lane, heading south from z=84.0.
    for (let k = 0; k < 7; k++) {
      const z1 = 84.0 - run * k, z0 = z1 - run, top = 7.6 + rise * (k + 1);
      addBox(-2.4, top - thick, z0, -0.4, top, z1, k % 2 ? M.carvedDark : M.carved, { tile: 1.6 });
      addBox(-2.32, top - 0.016, z1 - 0.15, -0.48, top + 0.013, z1 - 0.07, M.gold, { collide: false, tile: 1.0 });
      steps.push({ x: -1.4, y: top, z: (z0 + z1) / 2, flight: 2 });
    }
    // South landing.
    addSlab(-3.8, 3.8, 79.0, 80.2, 9.8, 0.42, M.carved, { tile: 2.0 });
    // Flight 3 — east lane, heading north from z=80.2.
    for (let k = 0; k < 7; k++) {
      const z0 = 80.2 + run * k, z1 = z0 + run, top = 9.8 + rise * (k + 1);
      addBox(1.2, top - thick, z0, 3.2, top, z1, k % 2 ? M.carved : M.carvedDark, { tile: 1.6 });
      addBox(1.28, top - 0.016, z0 + 0.07, 3.12, top + 0.013, z0 + 0.15, M.gold, { collide: false, tile: 1.0 });
      steps.push({ x: 2.2, y: top, z: (z0 + z1) / 2, flight: 3 });
    }
    // Exit landing (top 12.0) reaching the terrace through the notch in the north wall.
    addSlab(1.0, 3.8, 84.0, 85.5, 12.0, 0.42, M.carved, { tile: 2.0 });
    world.spillSteps = steps;
    world.spillLandings = [{ x: 2.2, y: 7.6, z: 84.75 }, { x: -1.4, y: 9.8, z: 79.6 }, { x: 2.2, y: 12.0, z: 84.75 }];
  }
  // Central rune monolith in the gap between the stair lanes.
  addBox(-0.1, 5.4, 81.6, 0.7, 10.4, 82.4, M.carvedDark, { tile: 1.6 });
  addBox(-0.18, 10.4, 81.52, 0.78, 10.72, 82.48, M.gold, { tile: 1.0 });
  addRunePlane(T.glyphStrip, 0.3, 8.4, 81.59, 0.62, 2.4, 0, 0x7fe8ff, 0.7);
  addRunePlane(T.glyphStrip, 0.3, 8.4, 82.41, 0.62, 2.4, 0, 0x7fe8ff, 0.7);
  addPointLight(0x6fe2ff, 14, 22, 0.3, 9.2, 82.2, { flicker: 0.06 });
  addRunePlane(T.runeCircle, 0, 8.6, 85.47, 4.6, 4.6, Math.PI, 0x66e0ff, 0.5);
  // Rune strips marking each flight.
  addRunePlane(T.glyphStrip, 3.78, 6.6, 82.2, 2.6, 0.4, -Math.PI / 2, 0x7fe8ff, 0.6);
  addRunePlane(T.glyphStrip, -3.78, 8.9, 82.2, 2.6, 0.4, Math.PI / 2, 0x7fe8ff, 0.6);

  // ================================================================ BEACON TERRACE (z 85.5..97, top 12.0)
  addBox(-7.5, 11.0, 85.5, 7.5, 12.0, 97.0, M.tileWet, { tile: 3.0, cast: true });
  // Parapet rocks around the cliff edge (with colliders) — leave the stair entry at south open.
  addBox(-7.7, 12.0, 85.5, -7.3, 13.0, 97.2, M.rock, { tile: 2.4 });
  addBox(7.3, 12.0, 85.5, 7.7, 13.0, 97.2, M.rock, { tile: 2.4 });
  addBox(-7.7, 12.0, 96.8, 7.7, 13.0, 97.2, M.rock, { tile: 2.4 });
  // Rock parapet visual chunks (outside the colliders).
  for (let i = 0; i < 12; i++) {
    addRock(7.9 + rnd() * 0.6, 11.8 + rnd() * 0.5, 86 + i * 0.95, 1.0 + rnd() * 0.6, 1.2 + rnd() * 0.8, 1.1, { mat: rnd() > 0.5 ? M.rockOrgDark : M.rockOrg, cast: true });
    addRock(-7.9 - rnd() * 0.6, 11.8 + rnd() * 0.5, 86 + i * 0.95, 1.0 + rnd() * 0.6, 1.2 + rnd() * 0.8, 1.1, { mat: rnd() > 0.5 ? M.rockOrgDark : M.rockOrg, cast: true });
  }
  for (let i = 0; i < 9; i++) addRock(-6.5 + i * 1.6, 11.8 + rnd() * 0.5, 97.5 + rnd() * 0.5, 1.3 + rnd() * 0.7, 1.2 + rnd() * 1.0, 1.2, { mat: rnd() > 0.5 ? M.rockOrgDark : M.rockOrg, cast: true });
  // Cliff body below the terrace so the peak reads as solid from outside.
  addBox(-8.5, 2.0, 87.0, 8.5, 11.0, 95.5, M.rock, { tile: 5.0, cast: true });
  for (let i = 0; i < 18; i++) {
    const x = -9 + rnd() * 18, y = 1 + rnd() * 9.5;
    if (Math.abs(x) < 5 && y > 8.5) continue;
    addRock(x, y, 96.0 + rnd() * 2.2, 2.4 + rnd() * 2.4, 2.2 + rnd() * 2.6, 2.2 + rnd() * 2.2, { mat: rnd() > 0.5 ? M.rockOrgDark : M.rockOrg, cast: true });
  }
  // Standing stones / obelisks marking the way to the beacon.
  for (const [sx, sz, sh] of [[-5.6, 87.6, 3.4], [5.6, 87.6, 3.4], [-6.1, 90.8, 2.6], [6.1, 90.8, 2.6]]) {
    addBox(sx - 0.5, 12.0, sz - 0.5, sx + 0.5, 12.0 + sh, sz + 0.5, M.carved, { tile: 1.9, cast: true });
    addBox(sx - 0.64, 12.0 + sh, sz - 0.64, sx + 0.64, 12.0 + sh + 0.36, sz + 0.64, M.carvedDark, { tile: 1.4, cast: true });
    addRunePlane(T.glyphStrip, sx, 12.0 + sh * 0.6, sz - 0.51, 0.56, sh * 0.62, Math.PI, 0x8feeff, 0.75);
  }
  // Flag poles with banners, blowing in the sea wind.
  for (const [fx, fz] of [[-6.5, 90.9], [6.5, 90.9]]) {
    addBox(fx - 0.07, 12.0, fz - 0.07, fx + 0.07, 16.4, fz + 0.07, M.iron, { collide: true, tile: 1 });
    addBanner(fx + (fx > 0 ? -0.75 : 0.75), 16.2, 13.0, fz, 0, 1.35);
  }
  // The Beacon: stepped plinth + bronze tripod bowl.
  const bx = 2.0, bz = 93.0, by = 12.0;
  addBox(bx - 1.9, by, bz - 1.9, bx + 1.9, by + 0.35, bz + 1.9, M.carvedDark, { tile: 1.8 });
  addBox(bx - 1.4, by + 0.35, bz - 1.4, bx + 1.4, by + 0.7, bz + 1.4, M.carved, { tile: 1.6 });
  for (const a of [0, 2.094, 4.188]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 2.5, 8), M.bronze);
    leg.position.set(bx + Math.cos(a) * 0.72, by + 1.95, bz + Math.sin(a) * 0.72);
    leg.rotation.z = Math.cos(a) * 0.26; leg.rotation.x = -Math.sin(a) * 0.26; leg.castShadow = true; root.add(leg);
  }
  const bbowl = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 0.7, 0.85, 18, 1, true), M.bronze);
  bbowl.material = M.bronze.clone(); bbowl.material.side = THREE.DoubleSide;
  bbowl.position.set(bx, by + 3.35, bz); bbowl.castShadow = true; root.add(bbowl);
  const brim = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.11, 8, 28), M.gold);
  brim.position.set(bx, by + 3.78, bz); brim.rotation.x = Math.PI / 2; root.add(brim);
  const embers = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.1, 18), new THREE.MeshBasicMaterial({ color: 0x33150a, toneMapped: false }));
  embers.position.set(bx, by + 3.7, bz); root.add(embers);
  world.beacon = {
    pos: new THREE.Vector3(bx, by + 3.9, bz), interactPos: new THREE.Vector3(bx, by + 1.5, bz), x: bx, z: bz,
    flames: [], light: null, glow: null, beam: null, lit: false, power: 0, embers,
  };
  for (let i = 0; i < 5; i++) {
    const f = makeFlame(bx + Math.cos(i * 2.4) * 0.45, by + 3.6, bz + Math.sin(i * 2.4) * 0.45, i === 0 ? 0xffd27a : 0xffa63c, 1.9 - i * 0.17);
    f.power = 0; f.target = 0;
    world.flames.push(f); world.beacon.flames.push(f);
  }
  world.beacon.glow = sprite(T.glow, 0xffc070, 11, bx, by + 4.8, bz, 0);
  {
    const rec = addPointLight(0xffb050, 0, 60, bx, by + 5.2, bz, { flicker: 0.16 });
    world.beacon.light = rec;
  }
  // Light beam (hidden until lit).
  {
    const bmMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv; uniform float uTime; uniform float uPower;
        void main(){ float a = (1.0 - abs(vUv.x-0.5)*2.0); a = pow(a, 2.2) * (0.55 + 0.45*sin(vUv.y*60.0 - uTime*2.4)); gl_FragColor = vec4(vec3(1.0, 0.82, 0.55), a * uPower * 0.34); }`,
    });
    const bm = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.1, 90, 14, 1, true), bmMat);
    bm.position.set(bx, by + 4.4 + 45, bz); root.add(bm);
    world.beacon.beam = bm; world.beacon.beamMat = bmMat;
  }
  // Distant mountain ridge beyond the south so the vista from the terrace has silhouette depth.
  for (let i = 0; i < 11; i++) {
    const x = -40 + i * 8 + (rnd() - 0.5) * 5;
    addRock(x, 17.6 + rnd() * 2.6, 52 + rnd() * 20, 6.5 + rnd() * 4, 4.2 + rnd() * 2.0, 6.5 + rnd() * 4.5, { mat: rnd() > 0.5 ? M.rockOrgDark : M.rockOrg, ry: rnd() * 6 });
  }
  // Rock rim / cliff on the terrace's south-west to hide the terrace slab edge from the shaft.
  addRock(-9.2, 10.6, 89.5, 3.6, 4.2, 4.2, { mat: M.rockOrgDark, cast: true });
  addRock(9.4, 10.2, 90.5, 3.8, 4.6, 4.4, { mat: M.rockOrgDark, cast: true });

  // ================================================================ SHARDS
  function addShard(id, label, x, y, z) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), new THREE.MeshBasicMaterial({ color: 0xaef6ff, toneMapped: false }));
    gem.scale.set(0.8, 1.35, 0.8); g.add(gem);
    const core = sprite(T.glow, 0x7feaff, 1.9, 0, 0, 0, 0.8, g);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.018, 5, 22), new THREE.MeshBasicMaterial({ color: 0xd9fbff, toneMapped: false }));
    ring.rotation.x = 1.1; g.add(ring);
    root.add(g);
    const rec = { id, label, pos: new THREE.Vector3(x, y, z), group: g, gem, ring, core, collected: false, home: new THREE.Vector3(x, y, z) };
    world.shards.push(rec);
    return rec;
  }
  addShard('stair', 'Stairwell Shard', -3.05, -2.42, 13.0);
  addShard('gallery', 'Tide God Shard', -9.05, 2.62, 54.7);
  addShard('cistern', 'Sunken Shard', 4.2, -0.82, 70.6);

  // ================================================================ CHECKPOINTS
  const checkpoints = [
    { id: 'altar', name: 'Altar Vault', x: 0, y: -5.82, z: 26.2, hx: 2.2, hy: 1.5, hz: 1.2, respawn: { x: 0, y: -6, z: 25.2, yaw: Math.PI, pitch: 0 }, safeTide: -5.5, requiresEscape: true, initial: true },
    { id: 'well', name: 'The Tide Well', x: -7.1, y: -5.0, z: 32.2, hx: 2.4, hy: 1.6, hz: 1.4, respawn: { x: -7.1, y: -6, z: 31.0, yaw: Math.PI, pitch: 0 }, safeTide: -3.6, requiresEscape: true },
    { id: 'gallery-door', name: 'The Drowned Gallery', x: -6.0, y: 0.5, z: 40.8, hx: 1.1, hy: 1.5, hz: 1.3, respawn: { x: -6.0, y: -0.6, z: 39.6, yaw: Math.PI, pitch: 0 }, safeTide: -1.6, requiresEscape: true },
    { id: 'gallery-top', name: 'The Viaduct Crest', x: 3.5, y: 4.4, z: 62.2, hx: 1.6, hy: 1.4, hz: 1.3, respawn: { x: 3.5, y: 3.0, z: 61.9, yaw: Math.PI, pitch: 0 }, safeTide: 2.2, requiresEscape: true },
    { id: 'cistern-top', name: 'The Cistern Ledge', x: -1.4, y: 6.6, z: 77.2, hx: 1.4, hy: 1.6, hz: 1.6, respawn: { x: -1.4, y: 5.4, z: 77.0, yaw: Math.PI, pitch: 0 }, safeTide: 4.5, requiresEscape: true },
    { id: 'terrace', name: 'The Beacon Terrace', x: 1.6, y: 13.2, z: 87.2, hx: 2.4, hy: 1.6, hz: 1.5, respawn: { x: 1.6, y: 12.0, z: 86.6, yaw: Math.PI - 0.18, pitch: 0 }, safeTide: 99, requiresEscape: true },
  ];
  world.checkpoints = checkpoints;

  // ================================================================ INTERACTABLES / INFO
  world.info = {
    start: { x: 0, y: 0, z: -10.5, yaw: Math.PI, pitch: -0.02 },
    pearl: { pos: new THREE.Vector3(0, -4.05, 28.85), interactRange: 4.3 },
    beacon: { pos: new THREE.Vector3(2.0, 14.0, 93.0), interactRange: 5.0, threshold: new THREE.Vector3(2.0, 12.0, 93.0), radius: 4.6 },
    bounds: { minX: -40, maxX: 40, minY: -15, maxZ: 100, minZ: -16 },
    // Named teleport spots for dev tooling/screenshots only.
    spots: {
      title: { x: 0, y: 0, z: -10.5, yaw: Math.PI, pitch: 0.02 },
      vault: { x: 0, y: -6, z: 21.5, yaw: Math.PI, pitch: 0.04 },
      'vault-post': { x: 0, y: -5.82, z: 26.6, yaw: Math.PI, pitch: 0.0 },
      well: { x: -7.1, y: -6, z: 35.0, yaw: Math.PI, pitch: 0.25 },
      'gallery': { x: -6.0, y: -0.6, z: 43.5, yaw: Math.PI, pitch: 0.05 },
      'gallery-mid': { x: 3.8, y: 1.4, z: 52.8, yaw: Math.PI, pitch: 0.06 },
      'gallery-top': { x: 3.5, y: 3.0, z: 61.4, yaw: Math.PI, pitch: 0 },
      cistern: { x: 3.5, y: 3.0, z: 65.8, yaw: Math.PI, pitch: 0.05 },
      'cistern-top': { x: -1.4, y: 5.4, z: 77.2, yaw: Math.PI, pitch: 0.05 },
      spillway: { x: -1.4, y: 5.4, z: 79.6, yaw: Math.PI + 0.55, pitch: 0.32 },
      terrace: { x: 1.4, y: 12.0, z: 86.8, yaw: Math.PI - 0.1, pitch: 0.02 },
    },
  };

  // -------------------------------------------------------- per-frame world animation
  let time = 0;
  world.update = (dt, playerPos, state = {}) => {
    time += dt;
    skyMat.uniforms.uTime.value = time;
    sky.position.copy(playerPos);
    if (world.skyMat.uniforms.uStorm) world.skyMat.uniforms.uStorm.value += ((state.escape ? 1 : 0) - world.skyMat.uniforms.uStorm.value) * Math.min(1, dt * 0.7);
    // Moonlight shadow frustum follows the player outdoors.
    const outdoor = playerPos.z < 8 || playerPos.z > 84;
    moonLight.castShadow = outdoor && world.allowShadows !== false;
    moonLight.target.position.set(playerPos.x, 0, playerPos.z);
    moonLight.position.set(playerPos.x + MOON_DIR.x * 70, MOON_DIR.y * 70, playerPos.z + MOON_DIR.z * 70);
    moonLight.target.updateMatrixWorld();

    // flames
    for (const f of world.flames) animateFlame(f, dt, time);
    // flickering point lights
    for (const L of world.lights) {
      if (!L.light) continue;
      const k = L.off ? 0 : 1;
      const fl = L.flicker ? 1 + L.flicker * (Math.sin(time * 9.1 + L.phase) * 0.6 + Math.sin(time * 15.7 + L.phase * 2.1) * 0.4) : 1;
      L.light.intensity = L.base * k * fl;
    }
    // shaders
    pearlMat.uniforms.uTime.value = time;
    beamMat.uniforms.uTime.value = time;
    if (world.fallMat) { world.fallMat.uniforms.uTime.value = time; }
    for (const L of world.lights) if (L.shaftMat) L.shaftMat.uniforms.uTime.value = time;

    // pearl idle + taken animation
    const P = world.pearl;
    if (!P.taken) {
      P.group.position.set(P.home.x, P.home.y + Math.sin(time * 1.7) * 0.09, P.home.z);
      P.ring.rotation.z = time * 0.7; P.ring2.rotation.z = -time * 0.45; P.ring2.rotation.y = 0.5 + time * 0.3;
      P.mesh.rotation.y = time * 0.35;
      P.motes.forEach((m, i) => {
        const a = time * (0.9 + i * 0.13) + i * 1.7, r = 0.62 + 0.16 * Math.sin(time * 1.1 + i);
        m.position.set(Math.cos(a) * r, Math.sin(a * 0.8 + i) * 0.34, Math.sin(a) * r);
      });
      if (P.light) P.light.intensity = 46 * (0.9 + 0.12 * Math.sin(time * 2.3));
    }
    if (P.light) P.light.position.copy(P.group.position);
    // moonbeam shader
    beamMat.uniforms.uTime.value = time;

    // banners
    for (const b of world.banners) b.mesh.rotation.y = b.baseRot + Math.sin(time * 1.3 + b.phase) * 0.12;
    // dial hand: rotates with tide progress
    if (world.dialHand) world.dialHand.rotation.x = -(state.tideProgress || 0) * Math.PI * 2 * 0.75;
    // shards idle spin
    for (const s of world.shards) {
      if (s.collected) continue;
      s.group.position.y = s.home.y + Math.sin(time * 2.2 + s.home.x) * 0.07;
      s.gem.rotation.y = time * 1.6; s.ring.rotation.z = time * 0.9;
    }
    // beacon power animation
    const B = world.beacon;
    if (B.lit) B.power = Math.min(1, B.power + dt * 0.9);
    else B.power = Math.max(0, B.power - dt * 2);
    B.flames.forEach((f) => { f.target = B.power; });
    B.glow.material.opacity = 0.3 * B.power;
    if (B.light) B.light.base = 120 * B.power;
    if (B.beamMat) B.beamMat.uniforms.uTime.value = time, B.beamMat.uniforms.uPower.value = B.power;
    if (B.beam) B.beam.visible = B.power > 0.01;
    if (B.embers) B.embers.material.color.setRGB(0.2 + 0.9 * B.power, 0.08 + 0.35 * B.power, 0.04 + 0.1 * B.power);

    // ---- light pool: the POOL_N most relevant sources illuminate the player's surroundings ----
    const cands = [];
    for (const L of world.lightSources) {
      if (L.off || L.light.visible === false || L.light.intensity <= 0.02) continue;
      const lp = L.light.position;
      const dx = lp.x - playerPos.x, dy = lp.y - playerPos.y, dz = lp.z - playerPos.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      const lim = L.dist * 1.45;
      if (d2 > lim * lim) continue;
      L._score = Math.min(L.light.intensity, 180) / (d2 + 3.0);
      cands.push(L);
    }
    cands.sort((a, b) => b._score - a._score);
    for (let i = 0; i < world.lightPool.length; i++) {
      const pl = world.lightPool[i], src = cands[i];
      if (src) {
        pl.position.copy(src.light.position);
        pl.color.copy(src.light.color);
        pl.intensity = src.light.intensity;
        pl.distance = src.dist * 1.3;
        pl.decay = 1.7;
      } else { pl.intensity = 0; pl.position.set(0, -100, 0); }
    }
  };

  // Rockfall trigger helpers.
  world.triggerRockfall = () => {
    const R = world.rockfall;
    if (R.fallT >= 0) return;
    R.fallT = 0; R.landed = false;
    R.group.visible = true;
    R.group.position.y = 5.0;
    R.group.scale.setScalar(1);
  };
  world.resetDynamic = () => {
    const R = world.rockfall;
    R.fallT = -1; R.landed = false; R.group.visible = false; R.group.position.y = 0;
    for (const c of rockfallColliders) c.enabled = false;
    // pearl home
    const P = world.pearl;
    P.taken = false; P.group.visible = true; P.group.scale.setScalar(1);
    P.group.position.copy(P.home); P.mat.uniforms.uDim.value = 1;
    if (P.light) { P.light.visible = true; P.light.intensity = 46; }
    P.glow1.material.opacity = 0.65; P.glow2.material.opacity = 0.28;
    for (const m of P.motes) m.visible = true;
    // shards
    for (const s of world.shards) { s.collected = false; s.group.visible = true; s.group.position.copy(s.home); s.group.scale.setScalar(1); }
    // beacon
    const B = world.beacon; B.lit = false; B.power = 0;
    for (const f of B.flames) { f.power = 0; f.target = 0; }
    // braziers: warm vault ones relit; cyan mouth braziers stay lit.
    for (const b of world.braziers) {
      b.flame.target = 1;
      if (b.rec) b.rec.off = false;
      if (b.rec && b.kind === 'vaultLight') b.rec.off = false;
    }
    if (world.vaultWarmLight) {
      world.vaultWarmLight.off = false;
      world.vaultWarmLight.light.color.copy(world.vaultWarmLight.color0);
      world.vaultWarmLight.light.position.set(0, -1.6, 28.6);
    }
    P.mat.uniforms.uDim.value = 1;
    if (world.floorGlow) world.floorGlow.material.opacity = 0.12;
    if (world.moonbeamMat) world.moonbeamMat.uniforms.uOpacity.value = 0.3;
    if (world.fallMat) world.fallMat.uniforms.uPower.value = 0;
    if (world.godLight) { world.godLight.off = false; world.godLight.light.color.copy(world.godLight.color0); }
    world.skyMat.uniforms.uStorm.value = 0;
  };

  // Visual/audio change at the moment of theft.
  world.applyTheftMood = () => {
    // Vault braziers blown out to embers; the vault shifts from warm gold to cold cyan.
    for (const b of world.braziers) {
      if (b.kind === 'vaultWarm') { b.flame.target = 0.22; }
    }
    if (world.vaultWarmLight) {
      world.vaultWarmLight.light.color.set(0x6fdcff);
      world.vaultWarmLight.light.position.set(-2, -1.0, 30.5);
    }
    if (world.floorGlow) world.floorGlow.material.opacity = 0.05;
    if (world.moonbeamMat) world.moonbeamMat.uniforms.uOpacity.value = 0.2;
    if (world.fallMat) world.fallMat.uniforms.uPower.value = 1;
    if (world.godLight) world.godLight.light.color.set(0xffffff);
  };

  world.resetDynamic();
  return world;
}
