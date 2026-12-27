// Carved glyphs that wake near the pearl. One InstancedMesh, unlit: dark engraving when asleep,
// coloured light (HDR, so bloom catches it) when the pearl is close.
import * as THREE from 'three';

const CELLS = { tide: [0, 0], moon: [1, 0], spiral: [2, 0], chevron: [3, 0], ripple: [0, 1], gate: [1, 1], eye: [2, 1], ladder: [3, 1] };
const COLORS = {
  tide: [0.5, 0.92, 1.0], moon: [1.0, 0.9, 0.66], chevron: [1.0, 0.9, 0.66], gate: [1.0, 0.88, 0.6],
  spiral: [0.45, 1.0, 0.78], ripple: [0.45, 1.0, 0.78], eye: [0.95, 0.98, 1.0], ladder: [1.0, 0.9, 0.66],
};

const vert = /* glsl */`
attribute vec2 aCell; attribute float aGlow; attribute vec3 aColor;
varying vec2 vUv; varying float vGlow; varying vec3 vColor;
void main(){
  vUv = uv * vec2(0.25, 0.5) + aCell;
  vGlow = aGlow; vColor = aColor;
  vec4 p = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * p;
}`;
const frag = /* glsl */`
uniform sampler2D uAtlas;
varying vec2 vUv; varying float vGlow; varying vec3 vColor;
void main(){
  vec4 t = texture2D(uAtlas, vUv);
  if (t.a < 0.03) discard;
  vec3 carved = vec3(0.010, 0.014, 0.018);
  vec3 lit = vColor * (0.9 + vGlow * 3.2) + vec3(0.25) * vGlow;
  vec3 col = mix(carved, lit, smoothstep(0.0, 0.35, vGlow));
  float edge = 1.0 - pow(abs(t.a * 2.0 - 1.0), 0.5);
  gl_FragColor = vec4(col, t.a * mix(0.5, 0.95, vGlow) * mix(0.75, 1.0, edge));
}`;

export function createGlyphs(atlas) {
  const list = [];
  const api = {
    list,
    add(type, x, y, z, facing, size = 0.9, opts = {}) {
      // facing: 'n' (+z), 's' (-z), 'e' (+x), 'w' (-x), 'up' (floor/ceiling), or a number yaw
      let rot;
      if (facing === 'up') rot = new THREE.Euler(-Math.PI / 2, opts.roll || 0, 0);
      else if (facing === 'down') rot = new THREE.Euler(Math.PI / 2, 0, opts.roll || 0);
      else { const yaw = typeof facing === 'number' ? facing : { n: 0, s: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 }[facing]; rot = new THREE.Euler(0, yaw, opts.roll || 0, 'YXZ'); }
      const rec = { type, pos: new THREE.Vector3(x, y, z), rot, size, glow: 0, chimeAt: -99, silent: !!opts.silent, range: opts.range || 9.5, dirty: false };
      list.push(rec);
      return rec;
    },
    build() {
      const geo = new THREE.PlaneGeometry(1, 1);
      const n = list.length;
      const cell = new Float32Array(n * 2), glow = new Float32Array(n), color = new Float32Array(n * 3);
      const mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: { uAtlas: { value: atlas } }, transparent: true, depthWrite: false, side: THREE.DoubleSide }), n);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      api._m = m; api._q = q; api._s = s;
      list.forEach((g, i) => {
        q.setFromEuler(g.rot); s.set(g.size, g.size, 1);
        m.compose(g.pos, q, s); mesh.setMatrixAt(i, m);
        const c = CELLS[g.type] || CELLS.tide;
        cell[i * 2] = c[0] * 0.25; cell[i * 2 + 1] = 1 - (c[1] + 1) * 0.5;
        const col = COLORS[g.type] || COLORS.tide;
        color[i * 3] = col[0]; color[i * 3 + 1] = col[1]; color[i * 3 + 2] = col[2];
      });
      geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 2));
      geo.setAttribute('aGlow', new THREE.InstancedBufferAttribute(glow, 1));
      geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(color, 3));
      mesh.userData.cat = 'glyph';
      mesh.frustumCulled = false;
      api.mesh = mesh;
      api.glowAttr = geo.attributes.aGlow;
      return mesh;
    },
    // sources: array of THREE.Vector3 (pearl in hand, on stand, in socket). awakeAt: game time of awakening, or null.
    update(dt, sources, awakeAt, now, onChime) {
      if (!api.mesh || !sources) return;
      const arr = api.glowAttr.array;
      const { _m: m, _q: q, _s: s } = api;
      const k = 1 - Math.exp(-dt * 7);
      let matrixDirty = false;
      for (let i = 0; i < list.length; i++) {
        const g = list[i];
        if (g.dirty) { // moved by the game (carvings on the rising gate door)
          q.setFromEuler(g.rot); s.set(g.size, g.size, 1); m.compose(g.pos, q, s); api.mesh.setMatrixAt(i, m); g.dirty = false; matrixDirty = true;
        }
        let target = 0;
        if (awakeAt !== null && sources.length) {
          let d = 1e9;
          for (const s of sources) d = Math.min(d, g.pos.distanceTo(s));
          const wave = awakeAt < 0 ? 1 : Math.min(1, Math.max(0, (now - awakeAt) - d / 16));
          target = (1 - Math.min(1, Math.max(0, (d - g.range * 0.35) / (g.range * 0.65)))) * (0.4 + 0.6 * wave);
          target = Math.min(target, wave * 1.2);
        }
        g.glow += (target - g.glow) * k;
        arr[i] = g.glow;
        if (!g.silent && g.glow > 0.5 && target > 0.5 && now - g.chimeAt > 3.0) { g.chimeAt = now; onChime && onChime(g); }
      }
      api.glowAttr.needsUpdate = true;
      if (matrixDirty) api.mesh.instanceMatrix.needsUpdate = true;
    },
    litCount() { return list.filter((g) => g.glow > 0.5).length; },
  };
  return api;
}
