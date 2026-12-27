import * as THREE from 'three';

const TAU = Math.PI * 2;
const SPHERE = new THREE.SphereGeometry(1, 16, 9);
const DETAIL_SPHERE = new THREE.SphereGeometry(1, 8, 5);
const ORB = new THREE.SphereGeometry(1, 40, 24);

function enamel(color, roughness = 0.32, metalness = 0.05) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function lamp(color, emissive = color, emissiveIntensity = 0.48) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness: 0.25,
  });
}

function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const object = new THREE.Mesh(geometry, material);
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}

function ellipsoid(parent, material, x, y, z, sx, sy, sz, geometry = SPHERE) {
  const object = mesh(parent, geometry, material, x, y, z);
  object.scale.set(sx, sy, sz);
  return object;
}

function roundedShape(parent, shape, material, depth, bevel) {
  return mesh(
    parent,
    new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 2,
      curveSegments: 5,
    }),
    material,
  );
}

function axial(parent, material, x, y, z, radius, depth, sides = 36) {
  const object = mesh(parent, new THREE.CylinderGeometry(radius, radius, depth, sides), material, x, y, z);
  object.rotation.x = Math.PI / 2;
  return object;
}

function torus(parent, material, radius, tube, x, y, z, yScale = 1) {
  const object = mesh(parent, new THREE.TorusGeometry(radius, tube, 7, 36), material, x, y, z);
  object.scale.y = yScale;
  return object;
}

function curveTube(parent, material, points, radius, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points, closed);
  return mesh(parent, new THREE.TubeGeometry(curve, points.length * 2, radius, 7, closed), material);
}

function instances(parent, geometry, material, transforms) {
  const object = new THREE.InstancedMesh(geometry, material, transforms.length);
  const pose = new THREE.Object3D();
  transforms.forEach(({ position, scale = [1, 1, 1], rotation = [0, 0, 0] }, index) => {
    pose.position.fromArray(position);
    pose.rotation.fromArray(rotation);
    pose.scale.fromArray(scale);
    pose.updateMatrix();
    object.setMatrixAt(index, pose.matrix);
  });
  parent.add(object);
  return object;
}

function indexedGeometry(positions, indices, colors) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (colors) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// The enamel and shell use the scene lights. Glass and nacre have painted
// reflections so their highlights hold up even in the fog at gameplay scale.
function glazedSurface(pearl = false) {
  return new THREE.ShaderMaterial({
    defines: pearl ? { NACRE: 1 } : {},
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { blink: { value: 1 } }]),
    fog: true,
    vertexShader: `
      varying vec3 vPaint;
      varying vec3 vNormalView;
      varying vec3 vEye;
      #include <fog_pars_vertex>
      void main() {
        vPaint = normalize(position);
        vNormalView = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
        vEye = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      varying vec3 vPaint;
      varying vec3 vNormalView;
      varying vec3 vEye;
      uniform float blink;
      #include <fog_pars_fragment>

      float softSpot(vec2 p, vec2 center, vec2 scale, float slant) {
        vec2 q = p - center;
        q = vec2(q.x + slant * q.y, q.y) * scale;
        return 1. - smoothstep(.64, 1., length(q));
      }

      void main() {
        vec3 n = normalize(vNormalView);
        vec3 eye = normalize(vEye);
        float facing = clamp(dot(n, eye), 0., 1.);
        float rim = pow(1. - facing, 2.3);
        float height = dot(n, normalize(vec3(-.42, .63, .43)));
        vec3 color;

        #ifdef NACRE
          vec3 p = normalize(vPaint);
          float wash = .5 + .5 * sin(10. * p.y + 3.7 * sin(p.z * 4.) + p.x * 5.);
          float band = .5 + .5 * sin(23. * p.y + 4. * sin(p.x * 3. + p.z * 2.));
          color = mix(vec3(.42, .14, .33), vec3(.96, .59, .59), smoothstep(-.7, .73, height));
          color = mix(color, vec3(.62, .44, .73), .27 * wash + .06 * band);
          color += vec3(.13, .22, .21) * rim;
          color = mix(color, vec3(.88, .94, .94), pow(1. - facing, 6.) * .62);
          color = mix(color, vec3(1., .93, .77),
            softSpot(n.xy, vec2(-.28, .43), vec2(2.6, 3.5), -.65) * .51);
          color += vec3(.23, .22, .16) * softSpot(n.xy, vec2(-.37, .47), vec2(7., 9.), -.65);
          color += vec3(.07, .17, .19) * softSpot(n.xy, vec2(.43, -.43), vec2(3.5, 8.), -.7);
        #else
          color = mix(vec3(.002, .008, .025), vec3(.008, .14, .29), smoothstep(-.76, .79, height));
          color += vec3(.025, .10, .16) * smoothstep(-.32, .2, -n.y) * rim;
          color = mix(color, vec3(.11, .55, .68), rim * .75);
          color += vec3(.08, .21, .23) * softSpot(n.xy, vec2(-.18, .55), vec2(1.9, 4.), -.83);
          color = mix(color, vec3(.79, .96, .94),
            softSpot(n.xy, vec2(-.31, .58), vec2(3.7, 8.2), -.83) * .83);
          color = mix(color, vec3(.67, .92, .99),
            softSpot(n.xy, vec2(.12, .57), vec2(15., 17.), -.4) * .66);
          color += vec3(.03, .15, .23) * softSpot(n.xy, vec2(.29, -.60), vec2(2.7, 8.5), -.75);
          vec2 eyeUV = vec2(abs(vPaint.x + .185) - .332, vPaint.y - .013);
          float lens=length(vec2(eyeUV.x*1.16,max(0.,abs(eyeUV.y)-.112*blink)));
          color+=vec3(.04,.33,.48)*exp(-10.*lens);
          color=mix(color,vec3(.58,1.,1.),1.-smoothstep(.087,.098,lens));
        #endif

        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

let auraTexture;
function glowTexture() {
  if (auraTexture) return auraTexture;
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const radius = Math.hypot(((x + 0.5) * 2) / size - 1, ((y + 0.5) * 2) / size - 1);
      const index = (y * size + x) * 4;
      pixels[index] = 255;
      pixels[index + 1] = 255;
      pixels[index + 2] = 255;
      pixels[index + 3] = Math.round(255 * Math.max(0, 1 - radius) ** 2.5);
    }
  }
  auraTexture = new THREE.DataTexture(pixels, size, size);
  auraTexture.minFilter = THREE.LinearFilter;
  auraTexture.magFilter = THREE.LinearFilter;
  auraTexture.needsUpdate = true;
  return auraTexture;
}

function glow(parent, color, diameter, opacity) {
  const object = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(),
      color,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      transparent: true,
    }),
  );
  object.scale.setScalar(diameter);
  parent.add(object);
  return object;
}

function pearlSet(parent, radius, shineCount) {
  const group = new THREE.Group();
  parent.add(group);
  const orb = ellipsoid(group, glazedSurface(true), 0, 0, 0, radius, radius, radius, ORB);
  const aura = glow(group, 0xffa4db, radius * 4.1, 0.64);
  const light = new THREE.MeshBasicMaterial({ color: 0xffe3c5 });
  const grains = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), light, shineCount);
  grains.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // The points drift in a small volume around the jewel.
  grains.frustumCulled = false;
  group.add(grains);

  const pose = new THREE.Object3D();
  function update(time) {
    orb.rotation.y = time * 0.21;
    orb.rotation.z = 0.15;
    aura.material.opacity = 0.55 + 0.08 * Math.sin(time * 2.1);
    for (let index = 0; index < shineCount; index++) {
      const phase = index * 2.39996;
      const angle = phase + 0.28 * time;
      const distance = radius * (1.13 + 0.24 * (0.5 + 0.5 * Math.sin(phase * 3)));
      const flicker = 0.18 + 0.82 * (0.5 + 0.5 * Math.sin(time * 2.2 + phase * 4)) ** 3;
      pose.position.set(
        Math.cos(angle) * distance,
        radius * (0.62 * Math.sin(phase) + 0.14 * Math.sin(time * 1.8 + phase)),
        Math.sin(angle) * distance,
      );
      const size = radius * 0.055 * flicker;
      pose.scale.set(size * 0.55, size * 1.5, size * 0.55);
      pose.rotation.set(0, angle, 0.22 * Math.sin(phase));
      pose.updateMatrix();
      grains.setMatrixAt(index, pose.matrix);
    }
    grains.instanceMatrix.needsUpdate = true;
  }

  update(0);
  return { group, update };
}

// Profiles are listed from bow to stern as [z, radius].
const HULL = [
  [-1.49, 0],
  [-1.465, 0.39],
  [-1.4, 0.61],
  [-1.3, 0.735],
  [-1.16, 0.83],
  [-0.97, 0.898],
  [-0.76, 0.935],
  [-0.51, 0.947],
  [-0.18, 0.945],
  [0.17, 0.924],
  [0.45, 0.881],
  [0.7, 0.814],
  [0.91, 0.726],
  [1.08, 0.628],
  [1.23, 0.53],
  [1.35, 0.435],
  [1.4, 0.31],
  [1.42, 0],
];
const HULL_HEIGHT = 0.84;

function hullRadius(z) {
  const right = HULL.findIndex(([station]) => station >= z);
  if (right <= 0) return 0;
  const [leftZ, leftRadius] = HULL[right - 1];
  const [rightZ, rightRadius] = HULL[right];
  return THREE.MathUtils.lerp(leftRadius, rightRadius, (z - leftZ) / (rightZ - leftZ));
}

function hullPatch(parent, material, start, end, firstAngle, lastAngle) {
  const stations = [start, ...HULL.map(([z]) => z).filter((z) => z > start && z < end), end];
  const divisions = Math.max(4, Math.ceil((44 * (lastAngle - firstAngle)) / TAU));
  const positions = [];
  const indices = [];
  stations.forEach((z, row) => {
    const radius = hullRadius(z) + 0.009;
    for (let column = 0; column <= divisions; column++) {
      const angle = THREE.MathUtils.lerp(firstAngle, lastAngle, column / divisions);
      positions.push(radius * Math.sin(angle), radius * HULL_HEIGHT * Math.cos(angle), z);
      if (row === 0 || column === 0) continue;
      const index = row * (divisions + 1) + column;
      const previous = index - divisions - 1;
      indices.push(previous - 1, index - 1, index, previous - 1, index, previous);
    }
  });
  return mesh(parent, indexedGeometry(positions, indices), material);
}

function subHull(parent, cream, rubber) {
  const profile = HULL.map(([z, radius]) => new THREE.Vector2(radius, z));
  const geometry = new THREE.LatheGeometry(profile, 64);
  geometry.rotateX(Math.PI / 2);
  geometry.scale(1, HULL_HEIGHT, 1);
  const position = geometry.getAttribute('position');
  const colors = [];
  const bottom = new THREE.Color(0xbb6018);
  const waist = new THREE.Color(0xffae17);
  const shoulder = new THREE.Color(0xffd938);
  const color = new THREE.Color();
  for (let index = 0; index < position.count; index++) {
    const height = position.getY(index);
    color.copy(waist).lerp(bottom, THREE.MathUtils.smoothstep(-height, 0, 0.79) * 0.83);
    color.lerp(shoulder, THREE.MathUtils.smoothstep(height, 0.1, 0.78));
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const paint = enamel(0xffffff, 0.27);
  paint.vertexColors = true;
  // A scallop roundel painted onto the curved enamel.
  paint.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 hull;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n hull=position;');
    shader.fragmentShader =
      'varying vec3 hull;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      vec2 uv=(hull.zy-vec2(-.55,.16))*3.95;
      float circle=length(uv);
      if(circle<1.){
        vec3 badge = circle>.87 ? vec3(1.,.89,.60) : vec3(.006,.054,.097);
        vec2 q=uv-vec2(0.,-.38);
        float scallop = abs(atan(q.x,q.y));
        float flute=cos(scallop*12.);
        if((length(q)<.925+.062*flute && q.y>0. && scallop<1.27 && (flute>-.86||length(q)<.25))
           || (abs(uv.x)<.3&&abs(uv.y+.49)<.063)) badge=vec3(1.,.91,.68);
        diffuseColor.rgb=badge;
      }`,
      );
  };
  mesh(parent, geometry, paint);
  hullPatch(parent, cream, 0.23, 0.38, 0, TAU);
  hullPatch(parent, cream, 0.43, 0.473, 0, TAU);
  hullPatch(parent, rubber, -0.55, 0.76, 2.91, 3.37);
  for (const side of [-1, 1]) {
    const angle = side * 1.78;
    hullPatch(parent, cream, -1.13, 0.2, angle - 0.085, angle + 0.085);
  }
}

function fins(parent, yellow, cream, rubber) {
  const wing = new THREE.Shape();
  wing.moveTo(0.62, 0.18);
  wing.bezierCurveTo(0.7, 0.19, 0.86, 0.26, 0.99, 0.37);
  wing.bezierCurveTo(1.12, 0.48, 1.22, 0.65, 1.25, 0.86);
  wing.quadraticCurveTo(1.26, 0.98, 1.12, 0.97);
  wing.quadraticCurveTo(0.86, 0.91, 0.64, 0.79);
  wing.quadraticCurveTo(0.57, 0.72, 0.62, 0.18);

  const tip = new THREE.Shape();
  tip.moveTo(1.09, 0.5);
  tip.quadraticCurveTo(1.19, 0.63, 1.21, 0.85);
  tip.quadraticCurveTo(1.23, 0.93, 1.15, 0.92);
  tip.lineTo(1.085, 0.9);
  tip.quadraticCurveTo(1.075, 0.69, 1.025, 0.46);
  tip.closePath();

  for (const side of [-1, 1]) {
    const wingGroup = new THREE.Group();
    wingGroup.position.y = -0.24;
    wingGroup.scale.x = side;
    wingGroup.rotation.x = Math.PI / 2;
    parent.add(wingGroup);
    roundedShape(wingGroup, wing, yellow, 0.12, 0.04);
    const inlay = roundedShape(wingGroup, tip, cream, 0.012, 0.014);
    inlay.position.z = -0.034;
  }

  const tail = new THREE.Shape();
  tail.moveTo(0.55, 0.42);
  tail.quadraticCurveTo(0.68, 0.53, 0.77, 0.79);
  tail.quadraticCurveTo(0.84, 0.99, 1.015, 0.98);
  tail.quadraticCurveTo(1.14, 0.97, 1.15, 0.84);
  tail.lineTo(1.2, 0.42);
  tail.closePath();
  const stabilizer = roundedShape(parent, tail, yellow, 0.09, 0.045);
  stabilizer.position.x = 0.045;
  stabilizer.rotation.y = -Math.PI / 2;
  ellipsoid(parent, rubber, 0, 0.9, 1.005, 0.108, 0.11, 0.16);
  ellipsoid(parent, cream, 0, 0.955, 1.0, 0.088, 0.063, 0.117);
}

function cockpit(parent, rubber, cream, yellow, metal, warmLight) {
  const glassY = 0.1;
  torus(parent, rubber, 0.725, 0.105, 0, glassY, -1.245, 0.9);
  torus(parent, cream, 0.713, 0.059, 0, glassY, -1.334, 0.9);
  torus(parent, metal, 0.68, 0.022, 0, glassY, -1.369, 0.9);
  const windowPane = ellipsoid(parent, glazedSurface(), 0, glassY, -1.281, 0.694, 0.623, 0.486, ORB);

  const bolts = [];
  for (let index = 0; index < 8; index++) {
    const angle = ((index + 0.5) * TAU) / 8;
    bolts.push({
      position: [0.721 * Math.cos(angle), glassY + 0.651 * Math.sin(angle), -1.387],
      scale: [0.022, 0.022, 0.012],
    });
  }
  instances(parent, DETAIL_SPHERE, metal, bolts);

  const bumper = [];
  for (let index = 0; index <= 10; index++) {
    const angle = Math.PI + 0.24 + ((Math.PI - 0.48) * index) / 10;
    bumper.push(new THREE.Vector3(Math.cos(angle) * 0.672, glassY + Math.sin(angle) * 0.669, -1.375));
  }
  curveTube(parent, rubber, bumper, 0.065);

  for (const side of [-1, 1]) {
    const x = side * 0.616;
    ellipsoid(parent, yellow, x, -0.364, -1.153, 0.183, 0.184, 0.3);
    axial(parent, rubber, x, -0.355, -1.355, 0.158, 0.113);
    torus(parent, cream, 0.126, 0.019, x, -0.355, -1.428);
    ellipsoid(parent, warmLight, x, -0.355, -1.436, 0.115, 0.115, 0.05);
    const gleam = glow(parent, 0xffd17c, 0.45, 0.42);
    gleam.position.set(x, -0.355, -1.449);
  }
  return windowPane;
}

function stern(parent, rubber, cream, yellow, metal) {
  const engineY = 0.035;
  axial(parent, rubber, 0, engineY, 1.305, 0.48, 0.23);
  axial(parent, metal, 0, engineY, 1.41, 0.455, 0.105);
  axial(parent, enamel(0x0a2633, 0.69), 0, engineY, 1.466, 0.409, 0.034);
  torus(parent, yellow, 0.451, 0.086, 0, engineY, 1.461);
  torus(parent, cream, 0.444, 0.027, 0, engineY, 1.537);

  const bolts = [];
  for (let index = 0; index < 8; index++) {
    const angle = (TAU * (index + 0.5)) / 8;
    bolts.push({
      position: [0.49 * Math.cos(angle), engineY + 0.49 * Math.sin(angle), 1.528],
      scale: [0.022, 0.022, 0.017],
    });
  }
  instances(parent, DETAIL_SPHERE, metal, bolts);

  const rotor = new THREE.Group();
  rotor.position.set(0, engineY, 1.523);
  parent.add(rotor);
  const blade = new THREE.Shape();
  blade.moveTo(-0.048, 0.077);
  blade.bezierCurveTo(-0.119, 0.178, -0.166, 0.286, -0.1, 0.353);
  blade.bezierCurveTo(-0.057, 0.405, 0.021, 0.399, 0.067, 0.345);
  blade.bezierCurveTo(0.114, 0.308, 0.037, 0.167, 0.043, 0.091);
  blade.closePath();
  const firstBlade = roundedShape(rotor, blade, yellow, 0.025, 0.021);
  for (let index = 1; index < 3; index++) {
    const copy = firstBlade.clone();
    copy.rotation.z = (index * TAU) / 3;
    rotor.add(copy);
  }
  ellipsoid(rotor, metal, 0, 0, 0.048, 0.105, 0.105, 0.068);
  ellipsoid(rotor, cream, 0, 0, 0.098, 0.062, 0.062, 0.041);

  const smearing = new THREE.MeshBasicMaterial({
    color: 0xf8c75c,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const blur = mesh(parent, new THREE.RingGeometry(0.255, 0.393, 52), smearing, 0, engineY, 1.55);
  blur.visible = false;

  const port = lamp(0xff7954, 0xff4218);
  const starboard = lamp(0x8ffee7, 0x2bf8d4);
  for (const side of [-1, 1]) {
    const x = side * 0.585;
    ellipsoid(parent, yellow, x, 0.107, 1.053, 0.208, 0.177, 0.325);
    ellipsoid(parent, rubber, x, 0.117, 1.254, 0.158, 0.139, 0.132);
    torus(parent, metal, 0.1, 0.02, x, 0.117, 1.367, 0.83);
    ellipsoid(parent, side < 0 ? port : starboard, x, 0.117, 1.369, 0.086, 0.071, 0.041);
    const gleam = glow(parent, side < 0 ? 0xff6b49 : 0x62ffe1, 0.36, 0.43);
    gleam.position.set(x, 0.117, 1.382);
  }
  return { rotor, blur };
}

function fittings(parent, rubber, cream, yellow, metal) {
  ellipsoid(parent, rubber, -0.24, 0.731, -0.43, 0.242, 0.119, 0.255);
  ellipsoid(parent, cream, -0.24, 0.79, -0.43, 0.176, 0.09, 0.196);

  const snorkel = [
    [-0.249, 0.8, -0.38],
    [-0.249, 0.97, -0.38],
    [-0.249, 1.048, -0.4],
    [-0.249, 1.05, -0.51],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
  curveTube(parent, yellow, snorkel, 0.058);
  axial(parent, rubber, -0.249, 1.05, -0.523, 0.084, 0.089);
  axial(parent, metal, -0.249, 1.05, -0.574, 0.064, 0.025);
  axial(parent, lamp(0x45b1bc, 0x1f6879), -0.249, 1.05, -0.593, 0.041, 0.015);

  const vents = [];
  for (const side of [-1, 1]) {
    const bank = ellipsoid(parent, rubber, side * 0.86, 0.125, -0.025, 0.113, 0.146, 0.308);
    bank.rotation.y = side * 0.105;
    for (let index = 0; index < 4; index++) {
      vents.push({
        position: [side * (0.957 + index * 0.003), 0.125, -0.172 + index * 0.083],
        rotation: [0.17, 0, 0],
        scale: [0.019, 0.08 - index * 0.008, 0.019],
      });
    }
  }
  instances(parent, DETAIL_SPHERE, metal, vents);
  ellipsoid(parent, rubber, 0, -0.655, 0.25, 0.42, 0.175, 0.55);
  ellipsoid(parent, yellow, 0, -0.752, 0.24, 0.31, 0.096, 0.462);

  // The retrieval saddle is visible as a roof fitting on the outbound trip.
  ellipsoid(parent, rubber, 0, 0.705, 0.351, 0.342, 0.12, 0.319);
  const cradle = torus(parent, metal, 0.225, 0.039, 0, 0.803, 0.346);
  cradle.rotation.x = -Math.PI / 2;
  const clamp = [];
  for (let index = 0; index < 3; index++) {
    const angle = (index * TAU) / 3 + Math.PI / 2;
    clamp.push({
      position: [Math.cos(angle) * 0.217, 0.836, 0.346 + Math.sin(angle) * 0.217],
      scale: [0.058, 0.072, 0.058],
    });
  }
  instances(parent, DETAIL_SPHERE, cream, clamp);
}

export function makeSub() {
  const root = new THREE.Group();
  root.name = 'Pearl Rush mini-sub';
  const rubber = enamel(0x092d38, 0.51, 0.05);
  const cream = enamel(0xffe8ae, 0.29);
  const yellow = enamel(0xeeb21e, 0.28);
  const metal = enamel(0x518387, 0.33, 0.36);
  const warmLight = lamp(0xffefb7, 0xffc568, 0.58);
  subHull(root, cream, rubber);
  fins(root, yellow, cream, rubber);
  const windowPane = cockpit(root, rubber, cream, yellow, metal, warmLight);
  const { rotor, blur } = stern(root, rubber, cream, yellow, metal);
  fittings(root, rubber, cream, yellow, metal);
  const cargo = pearlSet(root, 0.26, 4);
  cargo.group.position.set(0, 1.035, 0.346);
  cargo.group.visible = false;
  rotor.rotation.z = 0.18;

  function update(time, dt, power, carrying) {
    windowPane.material.uniforms.blink.value = THREE.MathUtils.smoothstep(
      Math.abs(((time + 2.6) % 5.2) - 4.3),
      0,
      0.124,
    );
    rotor.rotation.z = (rotor.rotation.z + dt * (2.5 + power * 28)) % TAU;
    blur.visible = power > 0.25;
    blur.material.opacity = power * power * 0.18;
    cargo.group.visible = carrying;
    if (carrying) cargo.update(time);
  }

  return { root, update };
}

const SHELL_HINGE = new THREE.Vector3(0, -2.14, -1.53);
const LID = {
  width: 4.46,
  span: 5.62,
  angle: 1.25,
  depth: 0.83,
  rise: 0.965,
  reach: -0.262,
  normalY: 0.262,
  normalZ: 0.965,
  flutes: 11,
  upright: true,
};
const DISH = {
  width: 4.36,
  span: 5.27,
  angle: 1.34,
  depth: 0.48,
  rise: 0.061,
  reach: 0.993,
  normalY: 0.993,
  normalZ: -0.122,
  flutes: 11,
  upright: false,
};

function shellFlute(leaf, fraction) {
  return 0.5 - 0.5 * Math.cos(TAU * leaf.flutes * fraction);
}

function shellPoint(leaf, radius, fraction, offset = 0) {
  const angle = (2 * fraction - 1) * leaf.angle;
  const rib = shellFlute(leaf, fraction);
  const scallop = 1 - 0.064 * radius ** 2 * (1 - rib);
  const x = ((leaf.width * Math.sin(angle)) / Math.sin(leaf.angle)) * radius * scallop;
  const sweep = leaf.span * Math.cos(angle * 0.91) * radius * scallop;
  const cup =
    -leaf.depth * Math.sin(radius * Math.PI) * (0.68 + 0.32 * Math.cos(angle)) +
    (0.22 + 0.016 * leaf.flutes) * radius ** 3 +
    (rib - 0.5) * (0.1 + 0.25 * radius) * radius +
    offset;
  return new THREE.Vector3(
    x,
    SHELL_HINGE.y + leaf.rise * sweep + leaf.normalY * cup,
    SHELL_HINGE.z + leaf.reach * sweep + leaf.normalZ * cup,
  );
}

function shellSkin(parent, leaf, material, outer) {
  const rows = 19;
  const columns = leaf.flutes * 9;
  const positions = [];
  const colors = [];
  const indices = [];
  const center = new THREE.Color(outer ? 0x69476e : 0x8d507f);
  const far = new THREE.Color(outer ? 0x6b84a4 : 0xd08fb3);
  const edge = new THREE.Color(outer ? 0xadbacb : 0xf7d6c9);
  const shadow = new THREE.Color(outer ? 0x344c70 : 0x645798);
  const opal = new THREE.Color(outer ? 0x6ca6aa : 0x8eb9d7);
  const color = new THREE.Color();
  const flip = leaf.upright === outer;

  for (let row = 0; row <= rows; row++) {
    const radius = THREE.MathUtils.lerp(0.035, 1, row / rows);
    for (let column = 0; column <= columns; column++) {
      const fraction = column / columns;
      const rib = shellFlute(leaf, fraction);
      const nacre = 0.5 + 0.5 * Math.cos(radius * 31 - rib * 1.9 + Math.sin(fraction * 12) * 0.55);
      const paleRim = THREE.MathUtils.smoothstep(radius, 0.73, 0.99);
      shellPoint(leaf, radius, fraction, outer ? -0.18 - radius * 0.035 : 0).toArray(
        positions,
        positions.length,
      );
      color.copy(center).lerp(far, THREE.MathUtils.smoothstep(radius, 0.12, 0.75));
      color.lerp(shadow, (1 - rib) * (0.22 + 0.23 * radius));
      color.lerp(opal, nacre * (outer ? 0.28 : 0.2) * radius);
      color.lerp(edge, paleRim * (0.36 + 0.59 * rib));
      colors.push(color.r, color.g, color.b);

      if (row === 0 || column === 0) continue;
      const current = row * (columns + 1) + column;
      const previous = current - columns - 1;
      if (flip) {
        indices.push(previous - 1, current, previous, previous - 1, current - 1, current);
      } else {
        indices.push(previous - 1, previous, current, previous - 1, current, current - 1);
      }
    }
  }
  mesh(parent, indexedGeometry(positions, indices, colors), material);
}

function shellEdge(parent, leaf, material) {
  const outline = [];
  for (let index = 0; index <= 18; index++) {
    outline.push([THREE.MathUtils.lerp(0.035, 1, index / 18), 0]);
  }
  for (let index = 1; index <= 132; index++) outline.push([1, index / 132]);
  for (let index = 1; index <= 18; index++) {
    outline.push([THREE.MathUtils.lerp(1, 0.035, index / 18), 1]);
  }

  const positions = [];
  const indices = [];
  outline.forEach(([radius, fraction], index) => {
    shellPoint(leaf, radius, fraction).toArray(positions, positions.length);
    shellPoint(leaf, radius, fraction, -0.18 - radius * 0.035).toArray(positions, positions.length);
    if (index === 0) return;
    const vertex = index * 2;
    indices.push(vertex - 2, vertex - 1, vertex, vertex, vertex - 1, vertex + 1);
  });
  const band = material.clone();
  band.side = THREE.DoubleSide;
  mesh(parent, indexedGeometry(positions, indices), band);
}

function leafTrim(parent, leaf, gold, bright) {
  const arc = [];
  for (let index = 0; index <= 88; index++) {
    arc.push(shellPoint(leaf, 0.966, index / 88, 0.037));
  }
  curveTube(parent, gold, arc, 0.047);

  for (const fraction of [0, 1]) {
    const border = [];
    for (let index = 0; index <= 16; index++) {
      border.push(shellPoint(leaf, 0.12 + index * 0.053, fraction, 0.025));
    }
    curveTube(parent, gold, border, 0.042);
  }

  const studs = [];
  for (let index = 0; index < leaf.flutes; index++) {
    const fraction = (index + 0.5) / leaf.flutes;
    studs.push({
      position: shellPoint(leaf, 0.918, fraction, 0.047).toArray(),
      scale: [0.092, leaf.upright ? 0.103 : 0.058, leaf.upright ? 0.054 : 0.093],
    });
  }
  instances(parent, new THREE.OctahedronGeometry(1), bright, studs);

  if (leaf.upright) {
    const rays = [0.12, 0.3, 0.5, 0.7, 0.88];
    for (const fraction of rays) {
      const vein = [];
      for (let index = 0; index <= 10; index++) {
        vein.push(shellPoint(leaf, 0.09 + index * 0.031, fraction, 0.036));
      }
      curveTube(parent, gold, vein, 0.032);
    }
  }
}

function molding(parent, material, profile, segments = 24) {
  const points = profile.map(([radius, y]) => new THREE.Vector2(radius, y));
  const object = mesh(parent, new THREE.LatheGeometry(points, segments), material);
  object.scale.z = 0.84;
  return object;
}

function plinth(parent, gold, bright) {
  const darkStone = enamel(0x123d4b, 0.73, 0.09);
  const blueStone = enamel(0x256375, 0.58, 0.11);
  const turquoise = enamel(0x4b9496, 0.46, 0.15);
  const recess = enamel(0x133743, 0.55);
  const jade = lamp(0x68dbbf, 0x297d6b, 0.42);
  molding(
    parent,
    darkStone,
    [
      [0, -6],
      [2.67, -6],
      [3.02, -5.96],
      [3.15, -5.81],
      [3.15, -5.57],
      [3.03, -5.49],
      [2.94, -5.46],
      [2.94, -5.23],
      [2.84, -5.12],
      [2.75, -5.1],
    ],
    16,
  );
  molding(
    parent,
    blueStone,
    [
      [2.78, -5.19],
      [2.78, -5.04],
      [2.64, -4.84],
      [2.3, -4.77],
      [2.12, -4.64],
      [2.03, -4.4],
      [1.84, -4.12],
      [1.71, -3.89],
      [1.67, -3.65],
      [1.72, -3.44],
      [1.88, -3.23],
      [2.31, -3.04],
      [2.5, -2.92],
      [2.55, -2.71],
      [2.39, -2.57],
      [2.16, -2.5],
      [0, -2.47],
    ],
    24,
  );
  molding(parent, turquoise, [
    [2.71, -5.055],
    [2.77, -4.985],
    [2.73, -4.905],
    [2.63, -4.87],
  ]);
  molding(
    parent,
    gold,
    [
      [3.13, -5.73],
      [3.17, -5.69],
      [3.17, -5.63],
      [3.13, -5.59],
    ],
    16,
  );
  molding(parent, gold, [
    [2.42, -3.0],
    [2.52, -2.94],
    [2.54, -2.88],
    [2.52, -2.85],
  ]);
  molding(parent, gold, [
    [1.68, -3.76],
    [1.72, -3.71],
    [1.71, -3.65],
    [1.67, -3.62],
  ]);
  molding(
    parent,
    jade,
    [
      [2.93, -5.42],
      [2.961, -5.39],
      [2.96, -5.34],
      [2.93, -5.32],
    ],
    16,
  );

  const corbels = [];
  const seals = [];
  for (let index = 0; index < 12; index++) {
    const angle = (index * TAU) / 12;
    const x = Math.sin(angle);
    const z = Math.cos(angle) * 0.84;
    corbels.push({
      position: [x * 1.9, -3.58, z * 1.9],
      rotation: [0.18, angle, 0],
      scale: [0.157, 0.55, 0.19],
    });
    seals.push({
      position: [x * 2.79, -5.08, z * 2.79],
      rotation: [0, angle, 0],
      scale: [0.15, 0.14, 0.086],
    });
  }
  instances(parent, new THREE.DodecahedronGeometry(1), turquoise, corbels);
  instances(parent, new THREE.OctahedronGeometry(1), bright, seals);

  // An inset brass seal faces the player's approach.
  ellipsoid(parent, recess, 0, -4.4, 1.78, 0.57, 0.58, 0.323);
  torus(parent, gold, 0.475, 0.077, 0, -4.4, 2.01);
  torus(parent, bright, 0.389, 0.025, 0, -4.4, 2.047);
  ellipsoid(parent, darkStone, 0, -4.4, 2.04, 0.365, 0.365, 0.056);
  ellipsoid(parent, jade, 0, -4.305, 2.107, 0.106, 0.114, 0.05);
  const sealScallop = [];
  for (let index = 0; index <= 12; index++) {
    const angle = (index * Math.PI) / 12;
    sealScallop.push(new THREE.Vector3(0.23 * Math.cos(angle), -4.41 - 0.17 * Math.sin(angle), 2.115));
  }
  curveTube(parent, bright, sealScallop, 0.027);
}

export function makeShrine() {
  const root = new THREE.Group();
  root.name = 'Nacre reliquary';
  const gold = enamel(0xc58b35, 0.35, 0.26);
  const bright = enamel(0xffcd73, 0.31, 0.18);
  const porcelain = enamel(0xffffff, 0.37, 0.07);
  porcelain.vertexColors = true;
  const back = enamel(0xffffff, 0.43, 0.07);
  back.vertexColors = true;
  const lip = enamel(0xd4acba, 0.36, 0.09);

  const base = new THREE.Group();
  root.add(base);
  base.scale.y = 0.91;
  base.position.y = -0.54;
  plinth(base, gold, bright);
  ellipsoid(root, gold, 0, SHELL_HINGE.y - 0.07, SHELL_HINGE.z, 0.7, 0.23, 0.4);
  for (const leaf of [LID, DISH]) {
    shellSkin(root, leaf, porcelain, false);
    shellSkin(root, leaf, back, true);
    shellEdge(root, leaf, lip);
    leafTrim(root, leaf, gold, bright);
  }

  const pearl = pearlSet(root, 1.4, 9);
  function update(time, _dt, taken) {
    pearl.group.visible = !taken;
    if (!taken) pearl.update(time);
  }

  return { root, update };
}
