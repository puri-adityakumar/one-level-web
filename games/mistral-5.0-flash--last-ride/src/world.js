// LAST RIDE — world building and simulation.
// Layout (all units meters):
//   Ferris wheel center C=(0,13,0), radius R=9, wheel plane = XY, axle along Z.
//   10 gondolas hang at the rim, floors 1.3 below their rim point, always upright.
//   Approach: switchback stairs (z 3.2..5.0) -> hub walkway (y=13.1) -> spoke ladder
//             -> top plate (y=20.75) -> top gondola (floor y=20.7) with the music box.
//   Escape:   ride a gondola; on the +x side it descends past the maintenance catwalk
//             (top y=7.0, x 10.6..12.8) — jump across when the floor is near y=7.
//             Catwalk ladder (hatch at x 11.1..11.9) down to the ground, then the EXIT gate.
//   The whole approach scaffold collapses when the box is taken.

import * as THREE from '../vendor/three.module.js';

export const LAYOUT = {
  CENTER: new THREE.Vector3(0, 13, 0),
  R: 9,
  GONDOLA_DROP: 1.3,        // floor top below rim point
  N_GONDOLAS: 10,
  RIM_Z: 1.2,
  CATWALK_TOP: 7.0,
  CATWALK_X0: 10.3, CATWALK_X1: 13.5,
  WALKWAY_TOP: 13.1,
  PLATE_TOP: 20.75,
  SPAWN: new THREE.Vector3(0, 0, 20),
  EXIT_GATE: new THREE.Vector3(11.5, 0, 7.5),
};
LAYOUT.PASS_ANGLE = Math.asin((LAYOUT.CATWALK_TOP + LAYOUT.GONDOLA_DROP - LAYOUT.CENTER.y) / LAYOUT.R); // ~ -0.549 rad

const C = LAYOUT.CENTER, R = LAYOUT.R;

// ---------------------------------------------------------------- helpers
function cylBetween(a, b, radius, mat, seg = 8) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, seg);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

function makeCanvas(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function textTexture(text, { bg = '#141824', fg = '#e8b64c', font = 'bold 90px Georgia', w = 512, h = 128, border = true } = {}) {
  return makeCanvas(w, h, (ctx) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    if (border) { ctx.strokeStyle = fg; ctx.lineWidth = 6; ctx.strokeRect(8, 8, w - 16, h - 16); }
    ctx.fillStyle = fg; ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 4);
  });
}

function asphaltTexture() {
  const tex = makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#242a3a'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const v = 34 + Math.random() * 34;
      ctx.fillStyle = `rgb(${v},${v + 4},${v + 12})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.6, 1.6);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(46, 46);
  return tex;
}

function stripeTexture(c1 = '#8a3b32', c2 = '#d8cbb0') {
  const tex = makeCanvas(128, 128, (ctx, w, h) => {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? c1 : c2;
      ctx.fillRect(i * (w / 8), 0, w / 8, h);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let i = 0; i < 40; i++) ctx.fillRect(Math.random() * w, Math.random() * h, 3, 2);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// ---------------------------------------------------------------- world
export function buildWorld(scene, renderer) {
  const world = {
    statics: [],      // {minX,maxX,minZ,maxZ,bottom,top,walkable,chunk?}
    ladders: [],      // climb volumes
    gondolas: [],
    chunks: [],       // scaffold pieces that collapse
    markers: {},
    lightsOn: false,
    phase: 'approach',
    phi: 0,           // wheel angle (radians); decreases during escape
    wheelSpeed: 0,
    lastAbsDelta: 0,
    time: 0,
    boxTaken: false,
    chainDropped: false,
  };

  const mat = {
    steel: new THREE.MeshStandardMaterial({ color: 0x4a5468, roughness: 0.5, metalness: 0.45 }),
    darkSteel: new THREE.MeshStandardMaterial({ color: 0x2e3646, roughness: 0.55, metalness: 0.4 }),
    rust: new THREE.MeshStandardMaterial({ color: 0x7a5540, roughness: 0.9, metalness: 0.15 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6a5238, roughness: 0.95 }),
    plank: new THREE.MeshStandardMaterial({ color: 0x7e6848, roughness: 0.95 }),
    cream: new THREE.MeshStandardMaterial({ color: 0xcfc3a8, roughness: 0.85 }),
    red: new THREE.MeshStandardMaterial({ color: 0x8a3830, roughness: 0.85 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9a83c, roughness: 0.5, metalness: 0.35, emissive: 0x2a1c06, emissiveIntensity: 0.5 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x2a2f3d, roughness: 1 }),
    canvasRed: new THREE.MeshStandardMaterial({ map: stripeTexture(), roughness: 0.9 }),
    bulb: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  };

  // ---------------- sky, fog, ground ----------------
  scene.fog = new THREE.FogExp2(0x0d1322, 0.019);
  const skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x070b18) },
      horizon: { value: new THREE.Color(0x232c44) },
      glow: { value: new THREE.Color(0x4a2e18) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      varying vec3 vP; uniform vec3 top; uniform vec3 horizon; uniform vec3 glow;
      void main(){
        vec3 d = normalize(vP);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizon, top, smoothstep(0.0, 0.45, h));
        float g = pow(max(0.0, dot(normalize(d.xz), normalize(vec2(-0.55, -0.83)))), 6.0) * (1.0 - h);
        col += glow * g * 0.9;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(170, 32, 16), skyMaterial);
  scene.add(sky);

  // environment map for metallic materials, generated from the sky gradient
  if (renderer) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 16, 12), skyMaterial.clone()));
      const warm = new THREE.Mesh(new THREE.PlaneGeometry(60, 12), new THREE.MeshBasicMaterial({ color: 0x6b4526, side: THREE.DoubleSide }));
      warm.position.set(-20, 4, -30); warm.lookAt(0, 4, 0);
      envScene.add(warm);
      scene.environment = pmrem.fromScene(envScene, 0.1).texture;
      scene.environmentIntensity = 0.55;
      pmrem.dispose();
    } catch (e) { console.warn('env map failed:', e.message); }
  }

  // stars
  {
    const n = 340, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(160);
      v.y = Math.abs(v.y) * 0.9 + 8;
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xaab8d8, size: 2.0, sizeAttenuation: false, transparent: true, opacity: 0.9, fog: false })));
  }

  // moon
  {
    const moon = new THREE.Mesh(new THREE.CircleGeometry(4.5, 32), new THREE.MeshBasicMaterial({ color: 0xcfd8ff, fog: false }));
    moon.position.set(-70, 85, -90); moon.lookAt(0, 0, 0);
    scene.add(moon);
  }

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(170, 170),
    new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const pad = new THREE.Mesh(new THREE.CircleGeometry(11.6, 48), mat.concrete);
  pad.rotation.x = -Math.PI / 2; pad.position.y = 0.02;
  scene.add(pad);

  // ---------------- lights ----------------
  const ambient = new THREE.AmbientLight(0x35405e, 1.0);
  scene.add(ambient);
  const hemi = new THREE.HemisphereLight(0x3d4c7a, 0x0d1018, 0.7);
  scene.add(hemi);
  const moonLight = new THREE.DirectionalLight(0xa8bcff, 2.4);
  moonLight.position.set(-70, 85, -90);
  scene.add(moonLight);
  world.ambient = ambient; world.hemi = hemi;

  const stringLightA = new THREE.PointLight(0xffb35c, 0, 20, 1.8);
  stringLightA.position.set(0, 4.4, 9);
  const stringLightB = new THREE.PointLight(0xffb35c, 0, 20, 1.8);
  stringLightB.position.set(0, 4.4, 16);
  scene.add(stringLightA, stringLightB);
  world.stringLights = [stringLightA, stringLightB];

  const exitLight = new THREE.PointLight(0x66ff99, 2.5, 14, 1.7);
  exitLight.position.set(LAYOUT.EXIT_GATE.x, 3.0, LAYOUT.EXIT_GATE.z);
  scene.add(exitLight);
  world.exitLight = exitLight;

  const lantern = new THREE.PointLight(0xffc46b, 5, 10, 1.6);
  lantern.position.set(12.9, 8.2, 0);
  scene.add(lantern);
  // lantern mesh on the catwalk far railing
  {
    const post = box(0.06, 1.2, 0.06, mat.darkSteel, 13.44, 7.6, 0);
    const lamp = box(0.22, 0.3, 0.22, new THREE.MeshBasicMaterial({ color: 0xffc46b }), 13.44, 8.25, 0);
    scene.add(post, lamp);
    world.lanternMesh = lamp;
  }

  // ---------------- ferris wheel ----------------
  const wheelStatic = new THREE.Group();   // legs, axle (never moves)
  const wheelSpin = new THREE.Group();     // rims, spokes, chase lights (rotates with phi)
  scene.add(wheelStatic, wheelSpin);
  world.wheelSpin = wheelSpin;

  // legs: 4 slanted cylinders + solid AABBs approximating their lower halves
  const legBase = [[-5.5, 2.5], [5.5, 2.5], [-5.5, -2.5], [5.5, -2.5]];
  for (const [lx, lz] of legBase) {
    const top = new THREE.Vector3(0, 13, Math.sign(lz) * 1.6);
    const bot = new THREE.Vector3(lx, 0, lz);
    wheelStatic.add(cylBetween(bot, top, 0.22, mat.steel, 10));
    // collision: two stacked boxes following the slant
    for (let s = 0; s < 2; s++) {
      const t0 = s * 0.25, t1 = (s + 1) * 0.25 + 0.02;
      const p0 = bot.clone().lerp(top, t0), p1 = bot.clone().lerp(top, t1);
      const cx = (p0.x + p1.x) / 2, cz = (p0.z + p1.z) / 2;
      world.statics.push({
        minX: cx - 0.45, maxX: cx + 0.45, minZ: cz - 0.45, maxZ: cz + 0.45,
        bottom: Math.min(p0.y, p1.y), top: Math.max(p0.y, p1.y) + 0.3, walkable: false,
      });
    }
    // foot
    wheelStatic.add(box(1.0, 0.35, 1.0, mat.concrete, lx, 0.17, lz));
  }
  // cross braces on each side plane
  for (const zs of [2.5, -2.5]) {
    for (const y of [3.2, 6.6, 10.0]) {
      const t = y / 13;
      const x = 5.5 * (1 - t);
      const z = zs + (Math.sign(zs) * 1.6 - zs) * t;
      wheelStatic.add(cylBetween(new THREE.Vector3(-x, y, z), new THREE.Vector3(x, y, z), 0.07, mat.darkSteel, 6));
    }
    wheelStatic.add(cylBetween(new THREE.Vector3(-5.2, 0.4, zs), new THREE.Vector3(4.4, 9.5, zs + (Math.sign(zs) * 1.6 - zs) * 0.73), 0.06, mat.darkSteel, 6));
  }
  // axle + hub discs
  wheelStatic.add(cylBetween(new THREE.Vector3(0, 13, -2.8), new THREE.Vector3(0, 13, 2.8), 0.3, mat.steel, 12));
  for (const zs of [1.2, -1.2]) {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.18, 20), mat.darkSteel);
    disc.rotation.x = Math.PI / 2; disc.position.set(0, 13, zs);
    wheelSpin.add(disc);
  }

  // rims (torus in XY plane) + spokes (instanced) + chase bulbs (instanced)
  for (const zs of [1.2, -1.2]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.09, 8, 72), mat.steel);
    rim.position.z = zs;
    wheelSpin.add(rim);
    const rim2 = new THREE.Mesh(new THREE.TorusGeometry(R - 0.55, 0.05, 6, 72), mat.darkSteel);
    rim2.position.z = zs;
    wheelSpin.add(rim2);
  }
  {
    const spokeGeo = new THREE.CylinderGeometry(0.045, 0.045, R - 0.6, 6);
    const spokes = new THREE.InstancedMesh(spokeGeo, mat.darkSteel, LAYOUT.N_GONDOLAS * 2);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(1, 1, 1);
    let i = 0;
    for (let k = 0; k < LAYOUT.N_GONDOLAS; k++) {
      const a = Math.PI / 2 + k * (Math.PI * 2 / LAYOUT.N_GONDOLAS);
      for (const zs of [1.2, -1.2]) {
        const dir = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
        pos.set(dir.x * (R - 0.6) / 2, 13 + dir.y * (R - 0.6) / 2, zs);
        q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        m4.compose(pos, q, scl);
        spokes.setMatrixAt(i++, m4);
      }
    }
    wheelSpin.add(spokes);
  }
  // chase bulbs on the rims
  const CHASE_N = 40;
  const chase = new THREE.InstancedMesh(new THREE.SphereGeometry(0.065, 6, 5), mat.bulb.clone(), CHASE_N);
  {
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < CHASE_N; i++) {
      const a = (i / CHASE_N) * Math.PI * 2;
      const zs = i % 2 ? 1.28 : -1.28;
      m4.makeTranslation(Math.cos(a) * (R + 0.16), 13 + Math.sin(a) * (R + 0.16), zs);
      chase.setMatrixAt(i, m4);
      chase.setColorAt(i, new THREE.Color(0x1a0d0d));
    }
    wheelSpin.add(chase);
  }
  world.chase = chase;

  // ---------------- gondolas ----------------
  const gondolaMats = [
    new THREE.MeshStandardMaterial({ color: 0x7a2e28, roughness: 0.85 }),  // faded red
    new THREE.MeshStandardMaterial({ color: 0xcfc3a8, roughness: 0.85 }),  // cream
  ];
  for (let i = 0; i < LAYOUT.N_GONDOLAS; i++) {
    const g = new THREE.Group();
    const bodyMat = gondolaMats[i % 2];
    const floor = box(3.0, 0.15, 2.2, mat.wood, 0, -0.075, 0);
    const roof = box(3.2, 0.1, 2.4, i === 0 ? mat.gold : bodyMat, 0, 2.65, 0);
    g.add(floor, roof);
    for (const sx of [-1.4, 1.4]) for (const sz of [-1.0, 1.0]) {
      g.add(box(0.07, 2.5, 0.07, mat.darkSteel, sx, 1.25, sz));
    }
    // bench
    g.add(box(2.2, 0.1, 0.5, mat.plank, 0, 0.45, -0.72));
    g.add(box(2.2, 0.5, 0.08, mat.plank, 0, 0.72, -0.95));
    // hanger arms up to the rim point (group origin = floor center; rim point is +1.3 above)
    for (const sz of [-1.15, 1.15]) {
      g.add(cylBetween(new THREE.Vector3(-1.5, 2.7, sz), new THREE.Vector3(0, 1.32, Math.sign(sz) * 1.2), 0.05, mat.steel, 6));
      g.add(cylBetween(new THREE.Vector3(1.5, 2.7, sz), new THREE.Vector3(0, 1.32, Math.sign(sz) * 1.2), 0.05, mat.steel, 6));
    }
    scene.add(g);
    const aabbFloor = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, bottom: 0, top: 0, walkable: true, gondola: i };
    const aabbRoof = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, bottom: 0, top: 0, walkable: true, gondola: i };
    world.gondolas.push({
      index: i, group: g, baseAngle: Math.PI / 2 + i * (Math.PI * 2 / LAYOUT.N_GONDOLAS),
      cx: 0, floorY: 0, cz: 0, aabbFloor, aabbRoof,
      delta: new THREE.Vector3(), prev: new THREE.Vector3(), sway: Math.random() * Math.PI * 2,
    });
  }

  // ---------------- music box (in gondola 0) ----------------
  // group origin sits at the box itself (1.15 above the gondola floor)
  const boxGroup = new THREE.Group();
  {
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.9, 10), mat.wood);
    ped.position.y = -0.7;
    const base = box(0.46, 0.24, 0.34, mat.gold, 0, -0.13, 0);
    const lid = box(0.46, 0.05, 0.34, mat.gold, 0, 0.02, -0.13);
    lid.rotation.x = -0.5;
    const crank = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 6), mat.gold);
    crank.rotation.z = Math.PI / 2; crank.position.set(0.32, -0.13, 0);
    const comb = box(0.3, 0.1, 0.02, mat.darkSteel, 0, -0.03, 0.1);
    boxGroup.add(ped, base, lid, crank, comb);
    const glow = new THREE.PointLight(0xffc46b, 0.8, 3.5, 1.6);
    glow.position.set(0, 0.15, 0);
    boxGroup.add(glow);
    world.boxGlow = glow;
    world.boxMesh = boxGroup;
  }
  boxGroup.position.y = 1.15;
  world.gondolas[0].group.add(boxGroup);
  world.boxBaseY = 1.15;

  // ---------------- approach scaffold (collapses on pickup) ----------------
  const scaffold = new THREE.Group();
  scene.add(scaffold);

  function addChunk(name, mesh, aabbs) {
    const chunk = { name, mesh, aabbs, state: 'attached', vel: new THREE.Vector3(), angVel: new THREE.Vector3(), home: mesh.position.clone(), homeRot: mesh.rotation.clone() };
    mesh.userData.chunk = chunk;
    for (const a of aabbs) { a.chunk = chunk; world.statics.push(a); }
    world.chunks.push(chunk);
    scaffold.add(mesh);
    return chunk;
  }

  // switchback stairs: 3 flights + 2 landings (open treads on stringers)
  function buildFlight(x0, x1, z0, z1, y0, y1, name) {
    const n = 15, grp = new THREE.Group();
    const aabbs = [];
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const inst = new THREE.InstancedMesh(geo, mat.plank, n);
    const m4 = new THREE.Matrix4();
    const dir = Math.sign(x1 - x0);
    const TREAD = 0.22;
    for (let k = 0; k < n; k++) {
      const xa = x0 + dir * (k * Math.abs(x1 - x0)) / n;
      const xb = x0 + dir * ((k + 1) * Math.abs(x1 - x0)) / n;
      const top = y0 + (k + 1) * (y1 - y0) / n;
      const cx = (xa + xb) / 2, w = Math.abs(xb - xa);
      m4.compose(new THREE.Vector3(cx, top - TREAD / 2, (z0 + z1) / 2), new THREE.Quaternion(), new THREE.Vector3(w + 0.02, TREAD, z1 - z0));
      inst.setMatrixAt(k, m4);
      aabbs.push({ minX: Math.min(xa, xb), maxX: Math.max(xa, xb), minZ: z0, maxZ: z1, bottom: top - TREAD, top, walkable: true });
    }
    grp.add(inst);
    // stringers + support posts
    grp.add(cylBetween(new THREE.Vector3(x0, y0 + 0.1, z0 + 0.05), new THREE.Vector3(x1, y1 + 0.1, z0 + 0.05), 0.05, mat.rust, 6));
    grp.add(cylBetween(new THREE.Vector3(x0, y0 + 0.1, z1 - 0.05), new THREE.Vector3(x1, y1 + 0.1, z1 - 0.05), 0.05, mat.rust, 6));
    for (let k = 2; k < n; k += 4) {
      const t = k / n;
      const px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
      for (const pz of [z0 + 0.06, z1 - 0.06]) {
        grp.add(cylBetween(new THREE.Vector3(px, 0, pz), new THREE.Vector3(px, py, pz), 0.04, mat.rust, 5));
      }
    }
    return addChunk(name, grp, aabbs);
  }
  buildFlight(-5.5, 0.5, 4.2, 5.0, 0, 4.4, 'stairsA');
  buildFlight(0.5, -5.5, 3.2, 4.0, 4.4, 8.8, 'stairsB');
  buildFlight(-5.5, 0.5, 4.2, 5.0, 8.8, 13.1, 'stairsC');

  function buildLanding(x0, x1, z0, z1, top, name) {
    const grp = new THREE.Group();
    grp.add(box(x1 - x0, 0.15, z1 - z0, mat.plank, (x0 + x1) / 2, top - 0.075, (z0 + z1) / 2));
    for (const [px, pz] of [[x0 + 0.1, z0 + 0.1], [x1 - 0.1, z0 + 0.1], [x0 + 0.1, z1 - 0.1], [x1 - 0.1, z1 - 0.1]]) {
      grp.add(box(0.08, top, 0.08, mat.rust, px, top / 2, pz));
    }
    return addChunk(name, grp, [{ minX: x0, maxX: x1, minZ: z0, maxZ: z1, bottom: top - 0.15, top, walkable: true }]);
  }
  buildLanding(0.5, 1.7, 3.2, 5.0, 4.4, 'landingA');
  buildLanding(-6.7, -5.5, 3.2, 5.0, 8.8, 'landingB');

  // hub walkway
  {
    const grp = new THREE.Group();
    grp.add(box(2.9, 0.15, 3.6, mat.plank, 0.25, LAYOUT.WALKWAY_TOP - 0.075, 3.2));
    // railings on the outer edges (visual)
    for (const z of [1.45, 4.95]) grp.add(box(2.9, 0.06, 0.06, mat.rust, 0.25, LAYOUT.WALKWAY_TOP + 0.9, z));
    for (const x of [-1.15, 1.65]) grp.add(box(0.06, 0.06, 3.6, mat.rust, x, LAYOUT.WALKWAY_TOP + 0.9, 3.2));
    for (const [px, pz] of [[-1.1, 1.5], [1.6, 1.5], [-1.1, 4.9], [1.6, 4.9]]) {
      grp.add(box(0.07, LAYOUT.WALKWAY_TOP, 0.07, mat.rust, px, LAYOUT.WALKWAY_TOP / 2, pz));
      grp.add(box(0.06, 1.0, 0.06, mat.rust, px, LAYOUT.WALKWAY_TOP + 0.5, pz));
    }
    const wt = LAYOUT.WALKWAY_TOP;
    addChunk('walkway', grp, [
      { minX: -1.2, maxX: 1.7, minZ: 1.4, maxZ: 5.0, bottom: wt - 0.15, top: wt, walkable: true },
      // railings (solid, collapse with the scaffold)
      { minX: -1.2, maxX: 1.7, minZ: 1.4, maxZ: 1.5, bottom: wt, top: wt + 0.95, walkable: false },
      { minX: -1.2, maxX: 1.7, minZ: 4.9, maxZ: 5.0, bottom: wt, top: wt + 0.95, walkable: false },
      { minX: -1.2, maxX: -1.1, minZ: 1.4, maxZ: 5.0, bottom: wt, top: wt + 0.95, walkable: false },
      { minX: 1.6, maxX: 1.7, minZ: 1.4, maxZ: 5.0, bottom: wt, top: wt + 0.95, walkable: false },
    ]);
  }

  // spoke ladder (walkway -> top plate)
  const SPOKE_LADDER = { cx: -0.6, cz: 2.0, halfX: 0.5, halfZ: 0.3, bottom: LAYOUT.WALKWAY_TOP, top: 21.4 };
  {
    const grp = new THREE.Group();
    const y0 = SPOKE_LADDER.bottom, y1 = SPOKE_LADDER.top;
    for (const sx of [-0.42, 0.42]) {
      grp.add(cylBetween(new THREE.Vector3(SPOKE_LADDER.cx + sx, y0, SPOKE_LADDER.cz), new THREE.Vector3(SPOKE_LADDER.cx + sx, y1, SPOKE_LADDER.cz), 0.035, mat.rust, 6));
    }
    for (let y = y0 + 0.3; y < y1; y += 0.34) {
      grp.add(cylBetween(new THREE.Vector3(SPOKE_LADDER.cx - 0.42, y, SPOKE_LADDER.cz), new THREE.Vector3(SPOKE_LADDER.cx + 0.42, y, SPOKE_LADDER.cz), 0.025, mat.rust, 5));
    }
    const chunk = addChunk('spokeLadder', grp, []);
    world.ladders.push({
      minX: SPOKE_LADDER.cx - SPOKE_LADDER.halfX, maxX: SPOKE_LADDER.cx + SPOKE_LADDER.halfX,
      minZ: SPOKE_LADDER.cz - SPOKE_LADDER.halfZ, maxZ: SPOKE_LADDER.cz + SPOKE_LADDER.halfZ,
      bottom: SPOKE_LADDER.bottom, top: SPOKE_LADDER.top,
      cx: SPOKE_LADDER.cx, cz: SPOKE_LADDER.cz,
      faceX: 0, faceZ: -1,
      exitTop: { x: SPOKE_LADDER.cx, y: LAYOUT.PLATE_TOP, z: 1.35 },
      exitBottom: { x: SPOKE_LADDER.cx, y: LAYOUT.WALKWAY_TOP, z: 3.1 },
      chunk,
    });
  }

  // top plate (ladder landing -> gondola)
  {
    const grp = new THREE.Group();
    grp.add(box(1.4, 0.1, 0.75, mat.plank, -0.6, LAYOUT.PLATE_TOP - 0.05, 1.525));
    grp.add(cylBetween(new THREE.Vector3(-1.25, LAYOUT.PLATE_TOP - 0.1, 1.6), new THREE.Vector3(-1.25, LAYOUT.WALKWAY_TOP, 2.6), 0.04, mat.rust, 6));
    addChunk('plate', grp, [{ minX: -1.3, maxX: 0.1, minZ: 1.15, maxZ: 1.9, bottom: LAYOUT.PLATE_TOP - 0.1, top: LAYOUT.PLATE_TOP, walkable: true }]);
  }

  // ---------------- maintenance catwalk (escape target, static) ----------------
  {
    const g = new THREE.Group();
    const t = LAYOUT.CATWALK_TOP;
    const X0 = LAYOUT.CATWALK_X0, X1 = LAYOUT.CATWALK_X1;
    // deck boxes with a ladder hatch at x 11.1..11.9, z 1.3..1.8
    g.add(box(X1 - X0, 0.15, 3.1, mat.plank, (X0 + X1) / 2, t - 0.075, -0.25)); // z -1.8..1.3
    g.add(box(0.8, 0.15, 0.5, mat.plank, 10.7, t - 0.075, 1.55));
    g.add(box(1.6, 0.15, 0.5, mat.plank, 12.7, t - 0.075, 1.55));
    world.statics.push(
      { minX: X0, maxX: X1, minZ: -1.8, maxZ: 1.3, bottom: t - 0.15, top: t, walkable: true },
      { minX: X0, maxX: 11.1, minZ: 1.3, maxZ: 1.8, bottom: t - 0.15, top: t, walkable: true },
      { minX: 11.9, maxX: X1, minZ: 1.3, maxZ: 1.8, bottom: t - 0.15, top: t, walkable: true },
    );
    // railings (solid): far +x side, and z sides (gap at the hatch)
    const railMat = mat.rust;
    g.add(box(0.08, 1.1, 3.6, railMat, X1 - 0.06, t + 0.55, 0));
    world.statics.push({ minX: X1 - 0.12, maxX: X1, minZ: -1.8, maxZ: 1.8, bottom: t, top: t + 1.1, walkable: false });
    g.add(box(X1 - X0, 1.0, 0.07, railMat, (X0 + X1) / 2, t + 0.5, -1.76));
    world.statics.push({ minX: X0, maxX: X1, minZ: -1.8, maxZ: -1.72, bottom: t, top: t + 1.0, walkable: false });
    g.add(box(0.8, 1.0, 0.07, railMat, 10.7, t + 0.5, 1.76));
    g.add(box(1.6, 1.0, 0.07, railMat, 12.7, t + 0.5, 1.76));
    world.statics.push(
      { minX: X0, maxX: 11.1, minZ: 1.72, maxZ: 1.8, bottom: t, top: t + 1.0, walkable: false },
      { minX: 11.9, maxX: X1, minZ: 1.72, maxZ: 1.8, bottom: t, top: t + 1.0, walkable: false },
    );
    // support posts + braces (visual)
    for (const z of [-1.5, 1.5]) {
      g.add(cylBetween(new THREE.Vector3(12.9, 0, z), new THREE.Vector3(12.9, t - 0.15, z), 0.09, mat.steel, 8));
      g.add(cylBetween(new THREE.Vector3(12.9, 2.2, z), new THREE.Vector3(10.5, t - 0.15, z), 0.06, mat.darkSteel, 6));
    }
    g.add(box(2.6, 0.08, 0.08, mat.darkSteel, 11.9, t - 0.2, -1.5));
    scene.add(g);

    // catwalk ladder (ground <-> catwalk, through the hatch)
    const CL = { cx: 11.5, cz: 1.8 };
    const lg = new THREE.Group();
    for (const sx of [-0.4, 0.4]) {
      lg.add(cylBetween(new THREE.Vector3(CL.cx + sx, 0, CL.cz), new THREE.Vector3(CL.cx + sx, 7.6, CL.cz), 0.035, mat.rust, 6));
    }
    for (let y = 0.3; y < 7.6; y += 0.34) {
      lg.add(cylBetween(new THREE.Vector3(CL.cx - 0.4, y, CL.cz), new THREE.Vector3(CL.cx + 0.4, y, CL.cz), 0.025, mat.rust, 5));
    }
    scene.add(lg);
    world.ladders.push({
      minX: CL.cx - 0.45, maxX: CL.cx + 0.45, minZ: 1.2, maxZ: 2.4,
      bottom: 0, top: 7.6, cx: CL.cx, cz: CL.cz,
      faceX: 0, faceZ: 1,
      exitTop: { x: CL.cx, y: t, z: 0.9 },
      exitBottom: { x: CL.cx, y: 0, z: 3.3 },
      chunk: null,
    });

    // MAINTENANCE sign on the far railing
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), new THREE.MeshBasicMaterial({ map: textTexture('MAINTENANCE', { w: 512, h: 128, font: 'bold 64px monospace' }), side: THREE.DoubleSide }));
    sign.position.set(13.44, t + 1.35, 0); sign.rotation.y = -Math.PI / 2;
    scene.add(sign);
  }

  // ---------------- exit gate ----------------
  {
    const g = new THREE.Group();
    const gx = LAYOUT.EXIT_GATE.x, gz = LAYOUT.EXIT_GATE.z;
    for (const sx of [-1.3, 1.3]) {
      g.add(box(0.18, 3.0, 0.18, mat.darkSteel, gx + sx, 1.5, gz));
      world.statics.push({ minX: gx + sx - 0.12, maxX: gx + sx + 0.12, minZ: gz - 0.12, maxZ: gz + 0.12, bottom: 0, top: 3.0, walkable: false });
    }
    g.add(box(2.9, 0.22, 0.22, mat.darkSteel, gx, 3.05, gz));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.55), new THREE.MeshBasicMaterial({ map: textTexture('EXIT', { bg: '#06130b', fg: '#66ff99', font: 'bold 100px monospace' }), side: THREE.DoubleSide }));
    sign.position.set(gx, 3.42, gz);
    g.add(sign);
    world.exitSign = sign;
    // chain across the opening (drops on pickup)
    const chain = box(2.5, 0.07, 0.07, new THREE.MeshStandardMaterial({ color: 0x8a8f9c, metalness: 0.8, roughness: 0.4 }), gx, 1.05, gz);
    g.add(chain);
    world.chain = chain;
    // fence wings either side of the gate
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        g.add(box(0.06, 1.1, 0.06, mat.rust, gx + sx * (1.6 + i * 0.9), 0.55, gz));
      }
      g.add(box(3.4, 0.06, 0.05, mat.rust, gx + sx * 3.0, 0.95, gz));
      g.add(box(3.4, 0.06, 0.05, mat.rust, gx + sx * 3.0, 0.55, gz));
    }
    scene.add(g);
    world.exitTrigger = { minX: gx - 1.15, maxX: gx + 1.15, minZ: gz - 0.5, maxZ: gz + 0.7, minY: -0.5, maxY: 2.6 };
  }

  // ---------------- midway dressing: stalls, string lights, fences ----------------
  const stallSigns = [];
  function buildStall(x, z, rotY, label, awningMat) {
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = rotY;
    g.add(box(3.0, 2.6, 2.4, mat.wood, 0, 1.3, 0));
    g.add(box(3.2, 0.12, 2.6, mat.plank, 0, 2.66, 0));
    // counter window (dark)
    g.add(box(2.2, 1.0, 0.06, new THREE.MeshStandardMaterial({ color: 0x0a0c12, roughness: 0.4 }), 0, 1.7, 1.21));
    g.add(box(2.6, 0.1, 0.5, mat.plank, 0, 1.05, 1.35));
    // awning
    const aw = box(3.4, 0.08, 1.6, awningMat, 0, 2.95, 1.5);
    aw.rotation.x = 0.32;
    g.add(aw);
    // sign
    const signMat = new THREE.MeshStandardMaterial({ map: textTexture(label, { font: 'bold 72px Georgia' }), emissiveMap: null, emissive: 0x000000, roughness: 0.8 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), signMat);
    sign.position.set(0, 3.35, 0.6);
    g.add(sign);
    stallSigns.push(signMat);
    scene.add(g);
    // solid body
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const hw = Math.abs(c) * 1.5 + Math.abs(s) * 1.2, hd = Math.abs(s) * 1.5 + Math.abs(c) * 1.2;
    world.statics.push({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd, bottom: 0, top: 2.7, walkable: false });
  }
  buildStall(-9.5, 8, Math.PI / 2, 'TICKETS', mat.canvasRed);
  buildStall(-9.5, 13.5, Math.PI / 2, 'PRIZES', mat.canvasRed);
  buildStall(-9.5, 19, Math.PI / 2, 'CORN DOGS', mat.canvasRed);
  buildStall(9.5, 13, -Math.PI / 2, 'FORTUNES', mat.canvasRed);
  buildStall(9.5, 18.5, -Math.PI / 2, 'CANDY', mat.canvasRed);
  world.stallSigns = stallSigns;

  // string light poles + bulbs (instanced)
  const bulbPositions = [];
  {
    const poleMat = mat.darkSteel;
    const poleTops = [];
    for (const sx of [-6.5, 6.5]) {
      for (const z of [5.5, 11.5, 17.5]) {
        scene.add(cylBetween(new THREE.Vector3(sx, 0, z), new THREE.Vector3(sx, 4.4, z), 0.06, poleMat, 6));
        poleTops.push(new THREE.Vector3(sx, 4.4, z));
      }
    }
    // cross-path strings with sag
    for (const z of [5.5, 11.5, 17.5]) {
      const a = new THREE.Vector3(-6.5, 4.4, z), b = new THREE.Vector3(6.5, 4.4, z);
      for (let i = 1; i < 10; i++) {
        const t = i / 10;
        const p = a.clone().lerp(b, t);
        p.y -= Math.sin(t * Math.PI) * 0.75;
        bulbPositions.push(p);
      }
    }
    // side strings along z
    for (const sx of [-6.5, 6.5]) {
      for (let s = 0; s < 2; s++) {
        const a = new THREE.Vector3(sx, 4.4, 5.5 + s * 6), b = new THREE.Vector3(sx, 4.4, 11.5 + s * 6);
        for (let i = 1; i < 7; i++) {
          const t = i / 7;
          const p = a.clone().lerp(b, t);
          p.y -= Math.sin(t * Math.PI) * 0.45;
          bulbPositions.push(p);
        }
      }
    }
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 6, 5), mat.bulb.clone(), bulbPositions.length);
    const m4 = new THREE.Matrix4();
    bulbPositions.forEach((p, i) => {
      m4.makeTranslation(p.x, p.y, p.z);
      bulbs.setMatrixAt(i, m4);
      bulbs.setColorAt(i, new THREE.Color(0x2a2118));
    });
    scene.add(bulbs);
    world.stringBulbs = bulbs;
    world.stringBulbCount = bulbPositions.length;
  }

  // queue fence switchback on the pad (visual only) + danger signs
  {
    const postGeo = new THREE.BoxGeometry(0.07, 1.05, 0.07);
    const railGeo = new THREE.BoxGeometry(1, 0.05, 0.05);
    const posts = [], rails = [];
    const ringR = 10.9;
    for (let i = 0; i < 26; i++) {
      const a = -1.35 + (i / 25) * 2.5; // radians around +x side
      const x = Math.cos(a) * ringR, z = Math.sin(a) * ringR;
      posts.push([x, z, a]);
      if (i > 0) {
        const [px, pz] = posts[i - 1];
        const mx = (px + x) / 2, mz = (pz + z) / 2;
        const len = Math.hypot(x - px, z - pz);
        const ang = Math.atan2(z - pz, x - px);
        rails.push([mx, mz, ang, len]);
      }
    }
    const postMesh = new THREE.InstancedMesh(postGeo, mat.rust, posts.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    posts.forEach(([x, z], i) => {
      m4.compose(new THREE.Vector3(x, 0.52, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
      postMesh.setMatrixAt(i, m4);
    });
    scene.add(postMesh);
    const railMesh = new THREE.InstancedMesh(railGeo, mat.rust, rails.length * 2);
    let ri = 0;
    rails.forEach(([x, z, ang, len]) => {
      for (const y of [0.45, 0.9]) {
        e.set(0, -ang, 0); q.setFromEuler(e);
        m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(len, 1, 1));
        railMesh.setMatrixAt(ri++, m4);
      }
    });
    scene.add(railMesh);
    // danger signs on the pad edge
    for (const a of [-0.9, 0.2, 1.0]) {
      const x = Math.cos(a) * 11.3, z = Math.sin(a) * 11.3;
      const s = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.45), new THREE.MeshBasicMaterial({ map: textTexture('DANGER', { bg: '#1a0d08', fg: '#c8402f', font: 'bold 84px monospace', w: 256, h: 128 }), side: THREE.DoubleSide }));
      s.position.set(x, 1.0, z); s.rotation.y = -a + Math.PI / 2;
      scene.add(s);
      scene.add(cylBetween(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, 1.0, z), 0.03, mat.rust, 5));
    }
  }

  // big CARNIVAL sign over the midway entrance (behind spawn)
  {
    const g = new THREE.Group();
    for (const sx of [-3.4, 3.4]) g.add(cylBetween(new THREE.Vector3(sx, 0, 24), new THREE.Vector3(sx, 5.2, 24), 0.09, mat.darkSteel, 8));
    const board = box(7.6, 1.5, 0.15, mat.wood, 0, 5.4, 24);
    g.add(board);
    const signMat = new THREE.MeshStandardMaterial({ map: textTexture('CARNIVAL', { bg: '#1a0f0a', fg: '#e8b64c', font: 'bold 110px Georgia', w: 1024, h: 192 }), emissive: 0x000000, roughness: 0.7 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.35), signMat);
    sign.position.set(0, 5.4, 23.9); sign.rotation.y = Math.PI;
    g.add(sign);
    scene.add(g);
    world.carnivalSign = signMat;
  }

  // ---------------- objective marker ----------------
  const marker = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.32, 0),
    new THREE.MeshBasicMaterial({ color: 0xe8b64c, transparent: true, opacity: 0.95 })
  );
  marker.visible = false;
  scene.add(marker);
  world.marker = marker;

  // ---------------- simulation ----------------
  world.setGondolaTransforms = function () {
    for (const g of world.gondolas) {
      const a = g.baseAngle + world.phi;
      const rx = Math.cos(a) * R, ry = C.y + Math.sin(a) * R;
      const floorY = ry - LAYOUT.GONDOLA_DROP;
      g.prev.set(g.cx, g.floorY, g.cz);
      g.cx = rx; g.floorY = floorY; g.cz = 0;
      g.delta.set(g.cx - g.prev.x, g.floorY - g.prev.y, g.cz - g.prev.z);
      g.group.position.set(g.cx, g.floorY, g.cz);
      // visual sway: lag behind the rotation
      const target = THREE.MathUtils.clamp(-world.wheelSpeed * 0.5 * Math.sin(world.time * 1.7 + g.sway), -0.10, 0.10);
      g.group.rotation.z += (target - g.group.rotation.z) * 0.08;
      // collision boxes
      const f = g.aabbFloor;
      f.minX = g.cx - 1.5; f.maxX = g.cx + 1.5; f.minZ = -1.1; f.maxZ = 1.1;
      f.bottom = floorY - 0.15; f.top = floorY;
      const r = g.aabbRoof;
      r.minX = g.cx - 1.6; r.maxX = g.cx + 1.6; r.minZ = -1.2; r.maxZ = 1.2;
      r.bottom = floorY + 2.6; r.top = floorY + 2.7;
    }
  };

  world.update = function (dt, state) {
    world.time += dt;
    // wheel motion
    if (state.phase === 'escape') {
      world.wheelSpeed = Math.min(0.15 + 0.008 * state.sincePickup, 0.40);
    } else {
      world.wheelSpeed = 0;
    }
    const dPhi = -world.wheelSpeed * dt;
    world.phi += dPhi;
    world.lastAbsDelta = Math.abs(dPhi);
    world.wheelSpin.rotation.z = world.phi;
    world.setGondolaTransforms();

    // chase lights
    if (world.lightsOn) {
      const t = world.time;
      const col = new THREE.Color();
      for (let i = 0; i < CHASE_N; i++) {
        const phase = (i / CHASE_N) * Math.PI * 2 * 3 - t * 5.0;
        const v = 0.5 + 0.5 * Math.sin(phase);
        col.setHSL((i / CHASE_N + t * 0.05) % 1, 0.85, 0.25 + v * 0.35);
        world.chase.setColorAt(i, col);
      }
      world.chase.instanceColor.needsUpdate = true;
      // string bulbs warm chase
      const c2 = new THREE.Color();
      for (let i = 0; i < world.stringBulbCount; i++) {
        const v = 0.55 + 0.45 * Math.sin(t * 3 + i * 0.9);
        c2.setRGB(1.0 * v, 0.62 * v, 0.28 * v);
        world.stringBulbs.setColorAt(i, c2);
      }
      world.stringBulbs.instanceColor.needsUpdate = true;
    }

    // music box idle animation
    if (!world.boxTaken) {
      world.boxMesh.rotation.y += dt * 0.7;
      world.boxMesh.position.y = world.boxBaseY + Math.sin(world.time * 2.2) * 0.03;
    }

    // marker bob + spin
    if (world.marker.visible) {
      world.marker.rotation.y += dt * 2.2;
      world.marker.position.y = world.markerBaseY + Math.sin(world.time * 3) * 0.18;
    }

    // collapsing scaffold chunks
    for (const ch of world.chunks) {
      if (ch.state !== 'falling') continue;
      ch.vel.y -= 22 * dt;
      ch.mesh.position.addScaledVector(ch.vel, dt);
      ch.mesh.rotation.x += ch.angVel.x * dt;
      ch.mesh.rotation.y += ch.angVel.y * dt;
      ch.mesh.rotation.z += ch.angVel.z * dt;
      if (ch.mesh.position.y < -2.5) { ch.state = 'rest'; ch.mesh.visible = false; }
    }

    // chain drop animation
    if (world.chainDropped && world.chain) {
      world.chain.position.y -= dt * 6;
      world.chain.rotation.z += dt * 3;
      if (world.chain.position.y < 0.05) { world.chain.visible = false; world.chainDropped = 'done'; }
    }
  };

  world.setMarker = function (x, y, z, visible = true) {
    world.marker.position.set(x, y, z);
    world.markerBaseY = y;
    world.marker.visible = visible;
  };

  world.boxWorldPos = function (target = new THREE.Vector3()) {
    return world.boxMesh.getWorldPosition(target);
  };

  world.takeBox = function () {
    world.boxTaken = true;
    world.boxGlow.intensity = 0;
  };

  world.setLightsOn = function () {
    world.lightsOn = true;
    world.ambient.intensity = 1.15;
    world.ambient.color.setHex(0x454a63);
    world.hemi.intensity = 0.95;
    for (const l of world.stringLights) l.intensity = 26;
    world.exitLight.intensity = 9;
    for (const m of world.stallSigns) { m.emissive.setHex(0xffb35c); m.emissiveIntensity = 0.85; m.emissiveMap = m.map; m.needsUpdate = true; }
    world.carnivalSign.emissive.setHex(0xffb35c); world.carnivalSign.emissiveIntensity = 0.9; world.carnivalSign.emissiveMap = world.carnivalSign.map; world.carnivalSign.needsUpdate = true;
  };

  world.collapseScaffold = function () {
    for (const ch of world.chunks) {
      if (ch.state !== 'attached') continue;
      ch.state = 'falling';
      ch.vel.set((Math.random() - 0.5) * 1.2, Math.random() * 1.5, 0.8 + Math.random() * 1.6);
      ch.angVel.set((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.6);
    }
    // remove scaffold collision + ladders
    world.statics = world.statics.filter(a => !a.chunk);
    world.ladders = world.ladders.filter(l => !l.chunk);
  };

  world.dropChain = function () {
    if (world.chainDropped) return;
    world.chainDropped = true;
  };

  world.reset = function () {
    world.phi = 0; world.wheelSpeed = 0; world.time = 0;
    world.lightsOn = false; world.boxTaken = false; world.chainDropped = false;
    world.ambient.intensity = 1.0; world.ambient.color.setHex(0x35405e);
    world.hemi.intensity = 0.7;
    for (const l of world.stringLights) l.intensity = 0;
    world.exitLight.intensity = 2.5;
    for (const m of world.stallSigns) { m.emissive.setHex(0x000000); m.emissiveIntensity = 0; m.needsUpdate = true; }
    world.carnivalSign.emissive.setHex(0x000000); world.carnivalSign.emissiveIntensity = 0; world.carnivalSign.needsUpdate = true;
    // chase + string bulbs dim
    const dim = new THREE.Color(0x1a0d0d);
    for (let i = 0; i < CHASE_N; i++) world.chase.setColorAt(i, dim);
    world.chase.instanceColor.needsUpdate = true;
    const dim2 = new THREE.Color(0x2a2118);
    for (let i = 0; i < world.stringBulbCount; i++) world.stringBulbs.setColorAt(i, dim2);
    world.stringBulbs.instanceColor.needsUpdate = true;
    // box back to gondola 0
    if (world.boxMesh.parent !== world.gondolas[0].group) {
      world.gondolas[0].group.add(world.boxMesh);
    }
    world.boxMesh.position.set(0, world.boxBaseY, 0);
    world.boxMesh.rotation.set(0, 0, 0);
    world.boxGlow.intensity = 0.8;
    // chain back
    if (world.chain) { world.chain.visible = true; world.chain.position.y = 1.05; world.chain.rotation.z = 0; }
    // scaffold back
    for (const ch of world.chunks) {
      ch.state = 'attached';
      ch.mesh.position.copy(ch.home);
      ch.mesh.rotation.copy(ch.homeRot);
      ch.mesh.visible = true;
      for (const a of ch.aabbs) if (!world.statics.includes(a)) world.statics.push(a);
    }
    // ladders back (spoke ladder returns with the scaffold)
    world.ladders = world._allLadders.slice();
    world.setGondolaTransforms();
    world.marker.visible = false;
  };
  world._allLadders = world.ladders.slice();

  // initial placement
  world.setGondolaTransforms();
  for (const g of world.gondolas) { g.prev.set(g.cx, g.floorY, g.cz); g.delta.set(0, 0, 0); }

  return world;
}
