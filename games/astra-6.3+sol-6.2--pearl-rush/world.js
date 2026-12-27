import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2,
  { sin, cos } = Math;
const standard = (color, props) => new T.MeshPhongMaterial({ color, shininess: 12, ...props });
const flat = (color, props) => new T.MeshBasicMaterial({ color, ...props });
function mesh(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new T.Mesh(geo, mat);
  parent.add(m);
  m.position.set(x, y, z);
  return m;
}
const group = (parent) => {
  const g = new T.Group();
  parent.add(g);
  return g;
};
function batch(g) {
  const batches = new Map();
  for (const m of [...g.children]) {
    if (!m.isMesh) continue;
    m.updateMatrix();
    let a = batches.get(m.material) || [];
    a.push((m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix));
    batches.set(m.material, a);
    g.remove(m);
  }
  for (const [mat, geos] of batches) {
    mesh(g, mergeGeometries(geos), mat);
    geos.forEach((geo) => geo.dispose());
  }
  return g;
}
function texture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
const glow = texture(128, (c, n) => {
  const grad = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [k, a] of [
    [0, 1],
    [0.2, 0.62],
    [0.48, 0.23],
    [0.76, 0.05],
    [1, 0],
  ])
    grad.addColorStop(k, 'rgba(255,255,255,' + a + ')');
  c.fillStyle = grad;
  c.fillRect(0, 0, n, n);
});
export function halo(parent, size, color, opacity, x = 0, y = 0, z = 0) {
  const sprite = new T.Sprite(
    new T.SpriteMaterial({
      map: glow,
      color,
      opacity,
      blending: T.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  parent.add(sprite);
  sprite.scale.setScalar(size);
  sprite.position.set(x, y, z);
  return sprite;
}
const gold = standard(0xf9a836, { emissive: 0x984211, emissiveIntensity: 0.36 }),
  cream = flat(0xfff7b5),
  sea = standard(0x195676),
  rim = standard(0x48b5aa),
  jade = flat(0x74ffed);
const box = new T.BoxGeometry(),
  oct = new T.OctahedronGeometry(1);
function block(p, mat, x, y, z, w, h, d, angle = 0, geo = box) {
  const o = mesh(p, geo, mat, x, y, z);
  o.scale.set(w, h, d);
  o.rotation.z = angle;
  return o;
}
function columns(scene, length) {
  const pairs = [];
  for (let i = -1; i < 11; i++) {
    const p = group(scene);
    p.position.z = -i * 34 - 9;
    for (let k of [-1, 1]) {
      const x = (11.3 + sin(i * 3 + k) * 1.3) * k,
        h = 8.7 + 5 * cos(i * 13.78 + k * 7.3),
        z = 4 * sin(i * 7 + k);
      mesh(p, new T.CylinderGeometry(0.82, 1.22, h, 8), sea, x, -8 + h * 0.5, z);
      const collar = (height, r1, r2, d, mat) =>
        mesh(p, new T.CylinderGeometry(r1, r2, d, 8), mat, x, -8 + height, z);
      collar(h, 1.42, 0.8, 1, rim);
      collar(h + 0.55, 1.45, 1.45, 0.18, gold);
      collar(h + 0.77, 1.1, 1.4, 0.32, sea);
      collar(h - 1, 0.91, 0.91, 0.18, gold);
      collar(h - 1.38, 0.93, 0.95, 0.24, rim);
      collar(1.4, 1.28, 1.6, 2.35, rim);
      for (let q = 0; q < 8; q++) {
        let a = ((q + 0.5) * TAU) / 8;
        const relief = block(
          p,
          rim,
          x + sin(a) * 0.96,
          -8 + (h - 0.25) * 0.5,
          z + cos(a) * 0.96,
          0.3,
          h - 2.9,
          0.22,
        );
        relief.rotation.y = a;
        relief.rotateX(-0.4 / h);
      }
      if ((i + 10) % 3 === 0) {
        block(p, gold, x, -8 + h + 1.65, z, 0.64, 0.98, 0.64, 0, oct);
        halo(p, 3.4, 0xffc55b, 0.56, x, -8 + h + 1.75, z);
      }
    }
    batch(p);
    pairs.push(p);
  }
  return (z) => {
    for (const p of pairs) p.visible = Math.abs(p.position.z - z) < 83;
  };
}
// Carved, double-sided tidewheels. All eight reuse the same batched geometry.
function wheel() {
  const g = new T.Group();
  const arc = (r, w, mat, angle = 0, span = TAU) => {
    const m = mesh(g, new T.TorusGeometry(r, w, 5, Math.ceil((72 * span) / TAU), span), mat);
    m.rotation.z = angle;
    return m;
  };
  arc(4.2, 0.25, sea);
  arc(4.02, 0.082, jade);
  arc(4.39, 0.075, gold);
  for (let j = 0; j < 12; j++) {
    let a = (j * TAU) / 12;
    arc(4.19, 0.28, gold, a - 0.152, 0.3);
    arc(4.2, 0.294, cream, a - 0.094, 0.188);
    const x = cos(a),
      y = sin(a);
    block(g, gold, 4.55 * x, 4.55 * y, 0, j % 3 === 0 ? 0.87 : 0.48, 0.36, 0.34, a, oct);
    block(g, sea, 4.48 * x, 4.48 * y, 0, 0.46, 0.24, 0.39, a, oct);
    for (let side of [-1, 1]) {
      block(g, jade, 4.43 * x, 4.43 * y, 0.32 * side, 0.23, 0.14, 0.115, a, oct);
    }
    arc(4.2, 0.263, rim, a + 0.173, TAU / 12 - 0.346);
  }
  return batch(g);
}
function shell() {
  const g = new T.Group();
  const enamel = flat(0xffbc12),
    edge = flat(0xfff184),
    shade = flat(0xd66508);
  mesh(g, new T.CylinderGeometry(0.865, 0.865, 0.23, 32), gold).rotation.x = TAU / 4;
  mesh(g, new T.TorusGeometry(0.8, 0.094, 8, 40), edge);
  for (let side of [-1, 1]) {
    mesh(g, new T.CircleGeometry(0.746, 40), shade, 0, 0, 0.123 * side).rotation.y = side === 1 ? 0 : Math.PI;
    mesh(g, new T.CircleGeometry(0.67, 40), enamel, 0, 0, 0.13 * side).rotation.y = side === 1 ? 0 : Math.PI;
    for (let k = -2; k <= 2; k++) {
      let a = k * 0.39;
      const m = mesh(
        g,
        new T.SphereGeometry(1, 8, 6),
        cream,
        0.36 * sin(a),
        -0.245 + 0.36 * cos(a),
        0.14 * side,
      );
      m.scale.set(0.101, 0.37 - 0.018 * Math.abs(k), 0.063);
      m.rotation.z = -a;
    }
    block(g, cream, 0, -0.37, 0.14 * side, 0.47, 0.112, 0.04);
  }
  batch(g);
  halo(g, 4.7, 0xffbc34, 0.58);
  return g;
}
const panelVert = `varying vec2 v;
void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
function curtain() {
  const m = new T.ShaderMaterial({
    transparent: true,
    side: T.DoubleSide,
    depthWrite: false,
    uniforms: { t: { value: 0 }, alpha: { value: 0 } },
    vertexShader: panelVert,
    fragmentShader: `
  uniform float t, alpha;varying vec2 v;
  void main(){
    float r=length(v);if(r<4.19)discard;
    float a=atan(v.y,v.x);
    float flow=sin(a*12.+sin(t*1.9)+r*1.6)*.42 +sin(a*19.-r*3.-t*2.)*.16;
    float wave=pow(.5+.5*cos(r*4.+flow*3.+t*6.),6.);
    vec3 c=mix(vec3(.76,.018,.14),vec3(1.,.13,.15),wave);
    float line=1.-smoothstep(4.34,4.56,r);
    c+=vec3(.54,.49,.24)*line;
    float hatch=pow(.5+.5*cos(r*25.+t*4.),10.);
    gl_FragColor=vec4(c,alpha*(.24+.29*wave+.04*hatch+.52*line+.19*exp(4.2-r)));
    #include <colorspace_fragment>
  }`,
  });
  m.forceSinglePass = true;
  return m;
}
export function makeCourse(scene, course, length) {
  const updatePillars = columns(scene, length);
  const base = wheel(),
    medal = shell();
  for (const obj of [...medal.children, ...base.children])
    if (obj.isMesh) {
      obj.material = obj.material.clone();
      obj.material.fog = false;
    }
  const plane = new T.PlaneGeometry(100, 78);
  const rings = course.map((data) => {
    const root = group(scene),
      hoop = base.clone(),
      coin = medal.clone();
    root.add(hoop, coin);
    for (const m of hoop.children) {
      m.material = m.material.clone();
      m.material.transparent = true;
    }
    const field = mesh(root, plane, curtain(), 0, 0, -0.02);
    const soft = halo(root, 12, 0x10ebd5, 0.21);
    return { root, hoop, coin, field, soft, data };
  });
  const finish = base.clone();
  finish.position.z = 0;
  finish.scale.setScalar(2.45);
  scene.add(finish);
  const sun = halo(finish, 17, 0xfeffdc, 0.98);
  return (t, z, back, pulse, title) => {
    updatePillars(z);
    finish.visible = back && z > -85;
    sun.material.opacity = 0.75 + sin(t * 4) * 0.19;
    for (let { root, hoop, coin, field, soft, data: g } of rings) {
      const d = (g.z - z) * (back ? 1 : -1);
      root.visible = !title && d > -4.9 && d < 58;
      if (!root.visible) continue;
      root.position.set(g.x, g.y, g.z);
      let k = (back ? g.r / 4 : 1) * (1 + T.MathUtils.smoothstep(-d, 0.12, 4.9) * 1.4);
      root.scale.setScalar(Math.max(k, 0.001));
      hoop.rotation.z = (back ? 0.48 : 0.12) * t + g.z;
      coin.visible = d < 55 && !g.taken && d > -0.2;
      coin.rotation.y = 0.44 * sin(t * 3 + g.z);
      coin.rotation.z = 0.095 * sin(t * 2);
      coin.scale.setScalar((1 + 0.06 * cos(t * 3)) * (1 - T.MathUtils.smoothstep(d, 46, 55)));
      const fade = 1 - T.MathUtils.smoothstep(d, 29, 58) * 0.99;
      for (const m of hoop.children) m.material.opacity = fade;
      soft.material.opacity = 0.17 + 0.065 * sin(t * 2);
      field.visible = back && d > -0.25 && d < 50;
      if (field.visible) {
        field.material.uniforms.alpha.value = (1 - T.MathUtils.smoothstep(d, 22, 52)) * (0.95 - pulse * 0.28);
        field.material.uniforms.t.value = t;
      }
    }
  };
}
// Tileable caustic map from the distance to the nearest cell boundaries.
function waterMap() {
  const tex = texture(256, (c, n) => {
    const img = c.createImageData(n, n),
      pixels = img.data,
      a = [];
    for (let i = 0; i < 64; i++) a.push([Math.random() * n, Math.random() * n]);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let f = 1e6,
          s = 1e6;
        for (const pt of a) {
          let u = Math.abs(x - pt[0]),
            v = Math.abs(y - pt[1]);
          u = Math.min(u, n - u);
          v = Math.min(v, n - v);
          let d = u * u + v * v;
          if (d < f) {
            s = f;
            f = d;
          } else if (d < s) s = d;
        }
        let i = (x + n * y) * 4;
        pixels[i] = pixels[i + 1] = pixels[i + 2] = 255 * Math.exp(-0.4 * (Math.sqrt(s) - Math.sqrt(f)));
        pixels[i + 3] = 255;
      }
    c.putImageData(img, 0, 0);
  });
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}
export function ocean(scene) {
  const tint = new T.Color(0x007fad),
    danger = new T.Color(0x452477);
  scene.background = tint.clone();
  scene.fog = new T.FogExp2(tint, 0.026);
  const hemi = new T.HemisphereLight(0xe0fcff, 0x5787c7, 2.04);
  const key = new T.DirectionalLight(0xfff3d6, 2.5);
  key.position.set(-8, 14, 6);
  const blue = new T.DirectionalLight(0x60e7ff, 1.35);
  blue.position.set(4, 5, -10);
  scene.add(hemi, key, blue);
  const clk = { value: 0 },
    map = { value: waterMap() },
    skyColor = { value: scene.background };
  const surface = mesh(
    scene,
    new T.SphereGeometry(105, 20, 14),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { clock: clk, foam: map, skyColor },
      vertexShader: `
      varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
      fragmentShader: `
      varying vec3 ray;uniform float clock;uniform sampler2D foam;uniform vec3 skyColor;
      void main(){
        vec3 dir=normalize(ray);
        float h=max(0.,dir.y);
        vec2 p=dir.xz/(h+.055)*.79;
        vec2 uv=p+vec2(clock*.012,.06*sin(p.y*3.+clock*.46))+.06*sin(p.yx*4.1+clock*.46);
        float n=texture2D(foam,uv).r+texture2D(foam,uv*.78+clock*.018).r;
        float sun=pow(max(0.,dot(dir,normalize(vec3(.29,.61,-1.)))),9.);
        vec3 c=skyColor*(.75+.25*smoothstep(-.4,.0,dir.y));
        c=mix(c,vec3(.17,.93,1.),smoothstep(.02,.72,h)*.95);
        c+=vec3(.41,.55,.5)*(n*.47+sun*.76)*smoothstep(.05,.48,h);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
    }),
  );
  surface.renderOrder = 10;
  const rays = group(scene);
  const shaft = texture(128, (c, n) => {
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const u = i / n,
          v = j / n;
        c.fillStyle = 'rgba(255,255,255,' + 0.7 * Math.pow(sin(u * Math.PI), 2) * Math.pow(1 - v, 0.85) + ')';
        c.fillRect(i, j, 1, 1);
      }
  });
  const mat = flat(0x9ffaff, {
    map: shaft,
    transparent: true,
    opacity: 0.177,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    fog: false,
  });
  mat.forceSinglePass = true;
  for (let i = 0; i < 34; i++) {
    const r = mesh(
      rays,
      new T.PlaneGeometry(0.45 + Math.random() ** 2 * 5.6, 26),
      mat,
      Math.random() * 32 - 16,
      6 + Math.random() * 3,
      Math.random() * 76 - 38,
    );
    r.rotation.z = -0.32;
  }
  const dots = new T.BufferGeometry(),
    p = [];
  for (let i = 0; i < 1900; i++)
    p.push(Math.random() * 46 - 23, Math.random() * 32 - 16, Math.random() * 90 - 45);
  dots.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  const dust = new T.Points(
    dots,
    new T.PointsMaterial({
      map: glow,
      size: 0.17,
      color: 0xe5ffff,
      transparent: true,
      opacity: 0.83,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  scene.add(dust);
  return (camera, t, alarm) => {
    surface.position.copy(camera.position);
    scene.background.copy(tint).lerp(danger, alarm);
    scene.fog.color.copy(scene.background);
    clk.value = t;
    rays.position.x = 0.69 * sin(t * 0.38);
    dust.position.y = sin(t * 0.29) * 1.8;
    for (let m of rays.children) {
      const d = m.position.z + rays.position.z - camera.position.z;
      m.position.z -= 76 * Math.round(d / 76);
      m.visible = Math.abs(d) > 5;
    }
    const attr = dots.attributes.position;
    for (let i = 2; i < attr.array.length; i += 3) {
      const d = attr.array[i] + dust.position.z - camera.position.z;
      attr.array[i] -= 90 * Math.round(d / 90);
    }
    attr.needsUpdate = true;
  };
}
