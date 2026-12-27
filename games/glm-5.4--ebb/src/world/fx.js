// Pooled particles: water spray, drips, steam, embers, dust motes and bubbles.
import * as THREE from 'three';

const vert = /* glsl */`
attribute float aSize; attribute vec4 aColor;
varying vec4 vColor; uniform float uScale;
void main(){
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.5, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const frag = /* glsl */`
uniform sampler2D uMap; varying vec4 vColor;
void main(){ vec4 t = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(vColor.rgb, vColor.a * t.a); if (gl_FragColor.a < 0.004) discard; }`;

function makeSystem(count, map, blending) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3), size = new Float32Array(count), color = new Float32Array(count * 4);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aColor', new THREE.BufferAttribute(color, 4).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: { uMap: { value: map }, uScale: { value: 300 } }, transparent: true, depthWrite: false, blending });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false; points.userData.cat = 'particles'; points.renderOrder = 20;
  const P = { x: new Float32Array(count), y: new Float32Array(count), z: new Float32Array(count), vx: new Float32Array(count), vy: new Float32Array(count), vz: new Float32Array(count), life: new Float32Array(count), age: new Float32Array(count), size0: new Float32Array(count), grow: new Float32Array(count), grav: new Float32Array(count), drag: new Float32Array(count), r: new Float32Array(count), g: new Float32Array(count), b: new Float32Array(count), a: new Float32Array(count), fadeIn: new Float32Array(count) };
  let next = 0;
  return {
    points, count, P,
    spawn(o) {
      const i = next; next = (next + 1) % count;
      P.x[i] = o.x; P.y[i] = o.y; P.z[i] = o.z; P.vx[i] = o.vx || 0; P.vy[i] = o.vy || 0; P.vz[i] = o.vz || 0;
      P.life[i] = o.life || 1; P.age[i] = 0; P.size0[i] = o.size || 0.1; P.grow[i] = o.grow || 0; P.grav[i] = o.gravity || 0; P.drag[i] = o.drag || 0;
      P.r[i] = o.color ? o.color[0] : 1; P.g[i] = o.color ? o.color[1] : 1; P.b[i] = o.color ? o.color[2] : 1; P.a[i] = o.alpha === undefined ? 1 : o.alpha; P.fadeIn[i] = o.fadeIn || 0.05;
    },
    update(dt, scale) {
      mat.uniforms.uScale.value = scale;
      for (let i = 0; i < count; i++) {
        if (P.age[i] >= P.life[i]) { size[i] = 0; color[i * 4 + 3] = 0; continue; }
        P.age[i] += dt;
        const t = P.age[i] / P.life[i];
        P.vy[i] += P.grav[i] * dt;
        const d = 1 - P.drag[i] * dt;
        P.vx[i] *= d; P.vy[i] *= d; P.vz[i] *= d;
        P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.z[i] += P.vz[i] * dt;
        pos[i * 3] = P.x[i]; pos[i * 3 + 1] = P.y[i]; pos[i * 3 + 2] = P.z[i];
        size[i] = P.size0[i] * (1 + P.grow[i] * t);
        const f = Math.min(1, P.age[i] / P.fadeIn[i]) * (1 - t) * (1 - t);
        color[i * 4] = P.r[i]; color[i * 4 + 1] = P.g[i]; color[i * 4 + 2] = P.b[i]; color[i * 4 + 3] = P.a[i] * f;
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.aSize.needsUpdate = true; geo.attributes.aColor.needsUpdate = true;
    },
  };
}

export function createFX(M) {
  const soft = makeSystem(1600, M.soft, THREE.NormalBlending);
  const glow = makeSystem(600, M.soft, THREE.AdditiveBlending);
  const bubbles = makeSystem(500, M.bubble, THREE.NormalBlending);
  const rng = Math.random;
  const api = {
    soft, glow, bubbles,
    group: new THREE.Group(),
    splash(x, y, z, n = 14, strength = 1) {
      for (let i = 0; i < n; i++) { const a = rng() * 6.283, s = (0.6 + rng() * 1.6) * strength; soft.spawn({ x, y: y + 0.05, z, vx: Math.cos(a) * s, vy: 1.2 * strength + rng() * 2.2 * strength, vz: Math.sin(a) * s, life: 0.5 + rng() * 0.5, size: 0.06 + rng() * 0.08, gravity: -9, drag: 1.5, color: [0.75, 0.9, 1.0], alpha: 0.55, grow: 0.6 }); }
    },
    drip(x, y, z) { soft.spawn({ x, y, z, vy: -0.4, life: 4, size: 0.035, gravity: -9, color: [0.8, 0.92, 1.0], alpha: 0.6, fadeIn: 0.01 }); },
    dripSplash(x, y, z) { for (let i = 0; i < 3; i++) { const a = rng() * 6.283; soft.spawn({ x, y: y + 0.02, z, vx: Math.cos(a) * 0.5, vy: 0.9 + rng() * 0.6, vz: Math.sin(a) * 0.5, life: 0.35, size: 0.04, gravity: -9, color: [0.8, 0.92, 1.0], alpha: 0.5 }); } },
    steam(x, y, z, n = 10) { for (let i = 0; i < n; i++) soft.spawn({ x: x + (rng() - 0.5) * 0.2, y, z: z + (rng() - 0.5) * 0.2, vx: (rng() - 0.5) * 0.3, vy: 0.5 + rng() * 0.6, vz: (rng() - 0.5) * 0.3, life: 1.4 + rng(), size: 0.18, grow: 2.2, drag: 1.2, color: [0.75, 0.78, 0.8], alpha: 0.3 }); },
    ember(x, y, z) { glow.spawn({ x, y, z, vx: (rng() - 0.5) * 0.4, vy: 0.8 + rng() * 0.8, vz: (rng() - 0.5) * 0.4, life: 0.6 + rng() * 0.7, size: 0.05, drag: 1.5, color: [3, 1.3, 0.4], alpha: 0.9, gravity: -0.6 }); },
    spray(x, y, z, strength = 1) {
      const a = rng() * 6.283, s = rng() * 1.1 * strength;
      soft.spawn({ x: x + (rng() - 0.5) * 0.8, y, z: z + (rng() - 0.5) * 0.2, vx: Math.cos(a) * s, vy: 3.2 * strength + rng() * 3 * strength, vz: Math.sin(a) * s * 0.6 + 1.4 * strength, life: 0.7 + rng() * 0.5, size: 0.06 + rng() * 0.07, gravity: -9, drag: 0.6, color: [0.8, 0.93, 1.0], alpha: 0.55 });
    },
    bubble(x, y, z, size = 0.06, vy = 0.5) { bubbles.spawn({ x, y, z, vx: (rng() - 0.5) * 0.25, vy: vy * (0.6 + rng() * 0.8), vz: (rng() - 0.5) * 0.25, life: 2.5 + rng() * 2, size, drag: 0.8, color: [0.7, 0.95, 1.0], alpha: 0.55, fadeIn: 0.1 }); },
    mote(x, y, z, life = 9) { soft.spawn({ x, y, z, vx: (rng() - 0.5) * 0.06, vy: -0.05 - rng() * 0.06, vz: (rng() - 0.5) * 0.06, life, size: 0.028, color: [1.0, 1.0, 0.95], alpha: 0.35, fadeIn: 1.5 }); },
    update(dt, pixelScale, waterY = -100) {
      // bubbles burst at the surface; falling drops vanish on the floor or on water
      const kill = (sys, pred) => {
        const P = sys.P, a = sys.points.geometry.attributes.position.array;
        for (let i = 0; i < sys.count; i++) if (P.age[i] < P.life[i] && pred(a[i * 3 + 1], P)) P.age[i] = P.life[i];
      };
      kill(bubbles, (y) => y > waterY - 0.02);
      kill(soft, (y, P) => y < Math.max(waterY, -0.02) && P.grav < -1);
      soft.update(dt, pixelScale); glow.update(dt, pixelScale); bubbles.update(dt, pixelScale);
    },
  };
  api.group.add(soft.points, glow.points, bubbles.points);
  return api;
}
