// The tide: two matching water surfaces (inside the mountain and the open sea)
// driven by one rising sea level. One GLSL shader paints both.
import * as THREE from '../vendor/three.module.min.js';

export const TIDE = {
  innerLow: -5.85,
  outerLow: -3.5,
  max: 7.6,
  riseTime: 55,          // seconds from theft to peak tide
};

function makeWaterMaterial(moonDir, stormUniform) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      uTime: { value: 0 },
      uLevel: { value: 0 },
      uStorm: stormUniform,
      uMoonDir: { value: moonDir.clone() },
      uFogColor: { value: new THREE.Color(0x07131f) },
      uCam: { value: new THREE.Vector3() },
      uDeep: { value: new THREE.Color(0x04202e) },
      uShallow: { value: new THREE.Color(0x1b6a80) },
      uGlow: { value: new THREE.Color(0x7fe8ff) },
    },
    vertexShader: `
      varying vec3 vWorld;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      precision highp float;
      varying vec3 vWorld;
      uniform float uTime, uLevel, uStorm;
      uniform vec3 uMoonDir, uFogColor, uCam, uDeep, uShallow, uGlow;

      float waveH(vec2 p, float t){
        float h = 0.0;
        h += sin(p.x * 0.38 + t * 0.9) * 0.5;
        h += sin(p.y * 0.31 - t * 0.7 + p.x * 0.12) * 0.5;
        h += sin((p.x + p.y) * 0.75 + t * 1.6) * 0.25;
        h += sin((p.x - p.y * 0.6) * 1.9 + t * 2.3) * 0.12;
        return h;
      }
      void main(){
        vec2 p = vWorld.xz;
        float t = uTime;
        float amp = mix(0.10, 0.24, uStorm) * mix(1.0, 1.8, smoothstep(0.0, 6.0, 6.0 - abs(uLevel - 0.0) * 0.0 + 1.0));
        float e = 0.18;
        float h0 = waveH(p, t);
        float hx = waveH(p + vec2(e, 0.0), t);
        float hz = waveH(p + vec2(0.0, e), t);
        vec3 n = normalize(vec3(-(hx - h0) * amp * 2.2, 1.0, -(hz - h0) * amp * 2.2));
        vec3 V = normalize(uCam - vWorld);
        vec3 L = normalize(uMoonDir);
        float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
        // Base colour: deep water, brighter toward grazing angles.
        vec3 col = mix(uDeep, uShallow, clamp(0.25 + fres * 0.85, 0.0, 1.0));
        // Stylised caustic veins drifting on the surface.
        float vein = sin((p.x * 1.25 + sin(p.y * 0.9 + t * 0.8) * 1.6) * 1.4 + t * 0.9);
        vein = smoothstep(0.86, 1.0, vein) * smoothstep(0.86, 1.0, sin(p.y * 1.1 - t * 0.6 + sin(p.x * 0.7) * 1.3));
        col += uGlow * vein * (0.10 + 0.22 * uStorm);
        // Moon glitter path.
        vec3 R = reflect(-L, n);
        float spec = pow(max(dot(R, V), 0.0), mix(90.0, 55.0, uStorm));
        vec2 toMoon = normalize(L.xz);
        float path = pow(max(dot(normalize(p), toMoon), 0.0), 1.0);
        col += vec3(0.85, 0.92, 1.0) * spec * mix(1.1, 2.2, uStorm);
        // Soft sparkle noise.
        float sp = sin(p.x * 7.3 + t * 1.7) * sin(p.y * 6.1 - t * 1.3);
        col += vec3(0.55, 0.8, 1.0) * smoothstep(0.93, 1.0, sp) * 0.35;
        // Distance fog.
        float dist = length(uCam - vWorld);
        float fogF = 1.0 - exp(-pow(dist * 0.012, 2.0));
        col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
        float alpha = mix(0.82, 0.95, fres);
        alpha = mix(alpha, 1.0, clamp(fogF, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
      }`,
  });
}

export class WaterSystem {
  constructor(scene, moonDir) {
    this.scene = scene;
    this.storm = { value: 0 };
    this.mat = makeWaterMaterial(moonDir, this.storm);
    this.group = new THREE.Group();
    this.group.name = 'water';
    scene.add(this.group);

    // Inner water: inside the mountain footprint.
    const inner = new THREE.Mesh(new THREE.PlaneGeometry(48, 84, 1, 1), this.mat);
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(0, 0, 47);
    inner.renderOrder = 4;
    this.group.add(inner);
    this.innerMesh = inner;

    // Outer sea: four slabs framing the mountain footprint (x -24..24, z 5..89).
    const mk = (x0, x1, z0, z1, y) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), this.mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
      m.renderOrder = 4;
      this.group.add(m);
      return m;
    };
    this.outerMeshes = [
      mk(-280, 280, -280, 5, 0),
      mk(-280, 280, 89, 280, 0),
      mk(-280, -24, 5, 89, 0),
      mk(24, 280, 5, 89, 0),
    ];

    this.innerLevel = TIDE.innerLow;
    this.outerLevel = TIDE.outerLow;
    this.rising = false;
    this.time = 0;
    this.surgeTarget = 0;
    this.surgeRate = 0;
  }

  reset() {
    this.innerLevel = TIDE.innerLow;
    this.outerLevel = TIDE.outerLow;
    this.rising = false;
    this.surgeTarget = 0;
    this.surgeRate = 0;
    this.storm.value = 0;
    this._apply();
  }

  // Scripted set piece: a surge pushes the sea up to `level` at `rate` m/s (if it is not there yet).
  surgeTo(level, rate = 1.3) {
    if (level > this.innerLevel) { this.surgeTarget = level; this.surgeRate = rate; }
  }

  startRise() {
    this.rising = true;
  }

  // Returns the water surface height above the given ground plane (for gameplay).
  levelAt(x, z) {
    const inside = x > -24 && x < 24 && z > 5 && z < 89;
    return inside ? this.innerLevel : this.outerLevel;
  }
  insideFootprint(x, z) { return x > -24 && x < 24 && z > 5 && z < 89; }

  progress() { return Math.max(0, Math.min(1, (this.innerLevel - TIDE.innerLow) / (TIDE.max - TIDE.innerLow))); }
  toPeak() { return Math.max(0, (TIDE.max - this.innerLevel)); }

  // Called when the player drowns: the tide is pushed back to the safe level of the checkpoint.
  recedeTo(level) {
    if (level == null) return;
    this.innerLevel = Math.min(this.innerLevel, Math.max(TIDE.innerLow, level));
    const p = (this.innerLevel - TIDE.innerLow) / (TIDE.max - TIDE.innerLow);
    this.outerLevel = Math.min(TIDE.max, TIDE.outerLow + p * (TIDE.max - TIDE.outerLow));
  }

  update(dt, time, camPos) {
    this.time = time;
    if (this.rising) {
      if (this.innerLevel < TIDE.max) {
        let rate = (TIDE.max - TIDE.innerLow) / TIDE.riseTime;
        if (this.innerLevel < this.surgeTarget) rate = Math.max(rate, this.surgeRate);
        this.innerLevel = Math.min(TIDE.max, this.innerLevel + rate * dt);
        const p = this.progress();
        this.outerLevel = TIDE.outerLow + p * (TIDE.max - TIDE.outerLow);
      }
    }
    this.storm.value += ((this.rising ? 1 : 0) - this.storm.value) * Math.min(1, dt * 0.5);
    this._apply();
    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uStorm.value = this.storm.value;
    this.mat.uniforms.uCam.value.copy(camPos);
  }

  _apply() {
    this.mat.uniforms.uLevel.value = this.innerLevel;
    for (const m of this.outerMeshes) m.position.y = this.outerLevel;
    this.innerMesh.position.y = this.innerLevel;
  }
}
