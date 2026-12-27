// CPU particle pool + all the little bursts that make the world feel alive.
import * as THREE from '../vendor/three.module.min.js';
import { mulberry32, clamp } from './utils.js';

const MAX = 900;

class ParticlePool {
  constructor(scene) {
    this.positions = new Float32Array(MAX * 3);
    this.colors = new Float32Array(MAX * 3);
    this.sizes = new Float32Array(MAX);
    this.alphas = new Float32Array(MAX);
    this.parts = [];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: `
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
        varying vec3 vColor; varying float vAlpha;
        void main(){
          vColor = aColor; vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (420.0 / max(0.1, -mv.z));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vAlpha;
        void main(){
          float d = length(gl_PointCoord - vec2(0.5));
          float a = smoothstep(0.5, 0.08, d);
          gl_FragColor = vec4(vColor * (0.8 + 0.5 * a), a * vAlpha);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    scene.add(this.points);
    this.geo = geo;
    this.rnd = mulberry32(424242);
  }
  spawn(o) {
    if (this.parts.length >= MAX) return;
    this.parts.push({
      x: o.x, y: o.y, z: o.z,
      vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0,
      life: o.life || 1, age: 0,
      size: o.size || 0.1, grow: o.grow ?? 0,
      r: o.color ? o.color[0] : 1, g: o.color ? o.color[1] : 1, b: o.color ? o.color[2] : 1,
      alpha: o.alpha ?? 0.9, gravity: o.gravity ?? 0, drag: o.drag ?? 0.4,
      fadeIn: o.fadeIn ?? 0.12, wobble: o.wobble ?? 0, phase: this.rnd() * 9,
    });
  }
  clear() { this.parts.length = 0; }
  update(dt) {
    const P = this.parts;
    let n = 0;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.age += dt;
      if (p.age >= p.life) { P[i] = P[P.length - 1]; P.pop(); continue; }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.gravity * dt; p.vz *= k;
      p.x += p.vx * dt + (p.wobble ? Math.sin(p.age * 5 + p.phase) * p.wobble * dt : 0);
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
    n = P.length;
    for (let i = 0; i < n; i++) {
      const p = P[i];
      const t = p.age / p.life;
      const fade = t < p.fadeIn ? t / p.fadeIn : 1 - (t - p.fadeIn) / (1 - p.fadeIn);
      this.positions[i * 3] = p.x; this.positions[i * 3 + 1] = p.y; this.positions[i * 3 + 2] = p.z;
      this.colors[i * 3] = p.r; this.colors[i * 3 + 1] = p.g; this.colors[i * 3 + 2] = p.b;
      this.sizes[i] = Math.max(0.001, p.size * (1 + p.grow * t));
      this.alphas[i] = Math.max(0, p.alpha * (fade < 0 ? 0 : fade));
    }
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}

export class FX {
  constructor(scene) {
    this.pool = new ParticlePool(scene);
    this.rnd = mulberry32(777);
    this.moteAcc = 0;
    this.bubbleAcc = 0;
    this.emberAcc = 0;
    this.sprayAcc = 0;
    this.dripAcc = 0;
  }
  reset() { this.pool.clear(); }

  spawn(o) { this.pool.spawn(o); }
  sparkleBurst(x, y, z, colors, count = 26, speed = 2.6, life = 1.1, size = 0.16) {
    const r = this.rnd;
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2, b = Math.acos(2 * r() - 1), s = speed * (0.35 + r() * 0.9);
      const col = colors[Math.floor(r() * colors.length)];
      this.pool.spawn({
        x, y, z, vx: Math.sin(b) * Math.cos(a) * s, vy: Math.cos(b) * s * 0.9 + 0.5, vz: Math.sin(b) * Math.sin(a) * s,
        life: life * (0.6 + r() * 0.7), size: size * (0.6 + r() * 0.9), color: col, alpha: 1, gravity: 1.2, drag: 1.6, wobble: 0.4,
      });
    }
  }
  splash(x, y, z, big = false) {
    const r = this.rnd;
    const n = big ? 34 : 14;
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, s = (big ? 2.8 : 1.5) * (0.3 + r() * 0.9);
      this.pool.spawn({
        x: x + Math.cos(a) * 0.25, y: y + 0.05, z: z + Math.sin(a) * 0.25,
        vx: Math.cos(a) * s, vy: (big ? 4.4 : 2.6) * (0.4 + r() * 0.8), vz: Math.sin(a) * s,
        life: 0.55 + r() * 0.45, size: 0.1 + r() * 0.12, color: [0.55, 0.85, 1.0], alpha: 0.85, gravity: 9.5, drag: 0.6,
      });
    }
    for (let i = 0; i < (big ? 12 : 4); i++) {
      const a = r() * Math.PI * 2;
      this.pool.spawn({
        x: x + Math.cos(a) * 0.4, y: y + 0.1, z: z + Math.sin(a) * 0.4,
        vx: Math.cos(a) * 0.5, vy: 0.6 + r() * 0.8, vz: Math.sin(a) * 0.5,
        life: 0.9 + r() * 0.6, size: 0.5 + r() * 0.5, color: [0.45, 0.7, 0.9], alpha: 0.14, gravity: 0.3, drag: 1.4, grow: 1.6,
      });
    }
  }
  rockfallDust(x, y, z) {
    const r = this.rnd;
    for (let i = 0; i < 70; i++) {
      this.pool.spawn({
        x: x + (r() - 0.5) * 4.0, y: y + (r() - 0.5) * 3.2, z: z + (r() - 0.5) * 2.2,
        vx: (r() - 0.5) * 2.4, vy: 0.3 + r() * 1.6, vz: (r() - 0.5) * 2.4 - 0.6,
        life: 1.6 + r() * 1.8, size: 0.55 + r() * 0.9, color: [0.42, 0.52, 0.62], alpha: 0.2, gravity: 0.25, drag: 1.1, grow: 1.4,
      });
    }
    for (let i = 0; i < 18; i++) {
      this.pool.spawn({
        x: x + (r() - 0.5) * 3.6, y: y + 1.5 + r() * 1.2, z: z + (r() - 0.5) * 1.4,
        vx: (r() - 0.5) * 2.2, vy: 1 + r() * 2.2, vz: (r() - 0.5) * 1.2,
        life: 1.0 + r() * 0.7, size: 0.16 + r() * 0.14, color: [0.5, 0.58, 0.64], alpha: 0.85, gravity: 10, drag: 0.2,
      });
    }
  }
  surgeBurst(x, y, z) {
    const r = this.rnd;
    for (let i = 0; i < 42; i++) {
      const a = r() * Math.PI * 2, s = 1.2 + r() * 2.6;
      this.pool.spawn({
        x: x + Math.cos(a) * 0.8 * r(), y: y + 0.05, z: z + Math.sin(a) * 0.8 * r(),
        vx: Math.cos(a) * s, vy: 2.2 + r() * 4.2, vz: Math.sin(a) * s,
        life: 0.8 + r() * 0.7, size: 0.12 + r() * 0.2, color: [0.5, 0.85, 1.0], alpha: 0.7, gravity: 8.5, drag: 0.5,
      });
    }
  }
  steam(x, y, z, count = 3, color = [0.7, 0.85, 0.95]) {
    const r = this.rnd;
    for (let i = 0; i < count; i++) {
      this.pool.spawn({
        x: x + (r() - 0.5) * 0.5, y: y, z: z + (r() - 0.5) * 0.5,
        vx: (r() - 0.5) * 0.6, vy: 1.2 + r() * 1.4, vz: (r() - 0.5) * 0.6,
        life: 1.2 + r() * 0.9, size: 0.5 + r() * 0.5, color, alpha: 0.13, gravity: -0.2, drag: 0.7, grow: 1.7,
      });
    }
  }

  update(dt, ctx) {
    const { camPos, player, water, world, state, dtReal } = ctx;
    const r = this.rnd;

    // Ambient drifting motes around the camera.
    this.moteAcc += dt * (state.escape ? 7 : 4);
    while (this.moteAcc > 1) {
      this.moteAcc -= 1;
      const a = r() * Math.PI * 2, d = 1.5 + r() * 7;
      const px = camPos.x + Math.cos(a) * d, pz = camPos.z + Math.sin(a) * d;
      const py = camPos.y + (r() - 0.35) * 4.5;
      const gold = r() < 0.35 && !state.escape;
      this.pool.spawn({
        x: px, y: py, z: pz, vx: (r() - 0.5) * 0.25, vy: 0.08 + r() * 0.22, vz: (r() - 0.5) * 0.25,
        life: 3.5 + r() * 3.5, size: 0.05 + r() * 0.09,
        color: gold ? [1.0, 0.75, 0.4] : state.escape ? [0.45, 0.85, 1.0] : [0.6, 0.85, 1.0],
        alpha: 0.55, gravity: 0, drag: 0.15, wobble: 0.3, fadeIn: 0.3,
      });
    }

    // Bubbles from the camera while submerged.
    if (player.submerged) {
      this.bubbleAcc += dt;
      if (this.bubbleAcc > 0.12) {
        this.bubbleAcc = 0;
        const f = player.forwardVec(new THREE.Vector3());
        this.pool.spawn({
          x: camPos.x + f.x * 0.35 + (r() - 0.5) * 0.3, y: camPos.y + 0.1, z: camPos.z + f.z * 0.35 + (r() - 0.5) * 0.3,
          vx: (r() - 0.5) * 0.3, vy: 1.4 + r() * 1.2, vz: (r() - 0.5) * 0.3,
          life: 1.0 + r() * 0.9, size: 0.05 + r() * 0.09, color: [0.7, 0.92, 1.0], alpha: 0.8, gravity: -2.6, drag: 0.7, wobble: 0.7, fadeIn: 0.08,
        });
      }
    }

    // Water drip / mist from the Tide God fall when powered.
    if (world.fallMat && world.fallMat.uniforms.uPower.value > 0.5) {
      this.sprayAcc += dt * 14;
      while (this.sprayAcc > 1) {
        this.sprayAcc -= 1;
        const a = world.godFallAnchor;
        this.pool.spawn({
          x: a.x + (r() - 0.5) * 1.0, y: a.y + 0.15, z: a.z + (r() - 0.5) * 1.4,
          vx: 0.6 + r() * 1.2, vy: 1.0 + r() * 1.8, vz: (r() - 0.5) * 1.6,
          life: 0.7 + r() * 0.6, size: 0.5 + r() * 0.6, color: [0.5, 0.78, 0.95], alpha: 0.13, gravity: 0.8, drag: 1.0, grow: 1.4,
        });
      }
    }

    // Waterfall-like vents in the vault once the tide rises: occasional bursts at the tide line.
    if (state.escape && !state.victory) {
      this.dripAcc += dt;
      if (this.dripAcc > 0.5) {
        this.dripAcc = 0;
        // Splash ripples along the well shaft and cistern basin if near the player.
        const cands = [[-7.1, 35.5], [4.0, 72.0], [0.0, 48.0], [-2.0, 28.5]];
        for (const [cx, cz] of cands) {
          const dx = cx - camPos.x, dz = cz - camPos.z;
          if (dx * dx + dz * dz < 14 * 14) {
            const wl = water.levelAt(cx, cz);
            this.pool.spawn({
              x: cx + (r() - 0.5) * 2.5, y: wl + 0.05, z: cz + (r() - 0.5) * 2.5,
              vx: (r() - 0.5) * 0.5, vy: 0.7 + r() * 0.9, vz: (r() - 0.5) * 0.5,
              life: 0.6 + r() * 0.5, size: 0.16 + r() * 0.18, color: [0.55, 0.85, 1.0], alpha: 0.55, gravity: 6, drag: 0.4,
            });
          }
        }
      }
    }

    // Beacon embers.
    const B = world.beacon;
    if (B && B.power > 0.15) {
      this.emberAcc += dt * 26 * B.power;
      while (this.emberAcc > 1) {
        this.emberAcc -= 1;
        const a = r() * Math.PI * 2, rad = r() * 0.9;
        this.pool.spawn({
          x: B.pos.x + Math.cos(a) * rad, y: B.pos.y + 0.1, z: B.pos.z + Math.sin(a) * rad,
          vx: (r() - 0.5) * 1.2 - 0.6, vy: 2.4 + r() * 3.6, vz: (r() - 0.5) * 1.2 + 0.5,
          life: 1.4 + r() * 1.6, size: 0.07 + r() * 0.1, color: r() < 0.4 ? [1.0, 0.85, 0.5] : [1.0, 0.55, 0.2], alpha: 1.0, gravity: -1.2, drag: 0.5, wobble: 0.9, fadeIn: 0.05,
        });
      }
    }

    this.pool.update(dt);
  }
}
