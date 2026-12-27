// Night sky dome: gradient, stars, a large low moon with a halo. Purely analytic, HDR values for bloom.
import * as THREE from 'three';

export const MOON_DIR = new THREE.Vector3(-0.72, 0.27, 0.42).normalize(); // where the moon is seen: north-west, low over the sea
export const LIGHT_DIR = new THREE.Vector3(-0.42, 0.80, -0.42).normalize(); // where moonlight travels FROM (steeper, so oculi cast beams inside)
export const SKY_ZENITH = new THREE.Color(0.012, 0.022, 0.062);
export const SKY_HORIZON = new THREE.Color(0.10, 0.135, 0.20);
export const MOON_COLOR = new THREE.Color(1.0, 0.96, 0.86);

const vert = /* glsl */`
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}`;

const frag = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uMoonDir, uMoonColor, uZenith, uHorizon;
uniform float uTime;
float hash(vec3 p){ p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1,0)), f.x), mix(hash2(i + vec2(0,1)), hash2(i + vec2(1,1)), f.x), f.y); }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.42));
  // sea haze and a faint warm band on the horizon
  col *= mix(0.9, 1.0, smoothstep(-0.1, 0.3, h));
  vec2 fl = normalize(d.xz + vec2(1e-5));
  vec2 flMoon = normalize(uMoonDir.xz + vec2(1e-5));
  float toward = pow(max(dot(fl, flMoon), 0.0), 2.5);
  col += vec3(0.10, 0.085, 0.065) * toward * exp(-abs(h) * 7.0);
  // thin cloud haze near the horizon
  float n = vnoise(d.xz / (h + 0.35) * 2.2 + vec2(uTime * 0.004, 0.0)) * 0.65 + vnoise(d.xz / (h + 0.35) * 5.1 - vec2(uTime * 0.006, 0.0)) * 0.35;
  col += vec3(0.05, 0.06, 0.08) * smoothstep(0.45, 0.9, n) * exp(-abs(h) * 5.0) * (0.4 + toward);
  // stars: three layers of hashed cells
  float stars = 0.0;
  for (int i = 0; i < 3; i++) {
    float sc = 90.0 + float(i) * 70.0;
    vec3 q = d * sc;
    vec3 id = floor(q);
    float f = hash(id);
    if (f > 0.90) {
      vec3 sp = id + vec3(hash(id + 1.7), hash(id + 3.1), hash(id + 5.3));
      float dist = length(q - sp);
      float tw = 0.65 + 0.35 * sin(uTime * (0.8 + f * 6.0) + f * 40.0);
      stars += smoothstep(0.09, 0.0, dist) * (f - 0.90) / 0.10 * tw * (1.0 - float(i) * 0.35);
    }
  }
  stars *= smoothstep(0.0, 0.12, h);
  col += vec3(0.9, 0.95, 1.0) * stars * 1.6;
  // moon: disc with soft maria, then a two-scale halo
  float ang = acos(clamp(dot(d, uMoonDir), -1.0, 1.0));
  float R = 0.036;
  float disc = 1.0 - smoothstep(R - 0.0008, R + 0.0008, ang);
  vec3 mt = normalize(d - uMoonDir * dot(d, uMoonDir));
  float maria = vnoise(mt.xy * 60.0 + mt.z * 30.0 + 3.0) * 0.5 + vnoise(mt.yz * 23.0 + 9.0) * 0.5;
  float limb = 1.0 - 0.25 * smoothstep(R * 0.55, R, ang);
  float edge = smoothstep(0.0, R * 0.9, ang);
  vec3 moon = uMoonColor * (2.6 + 0.9 * limb) * (1.0 - 0.22 * smoothstep(0.35, 0.7, maria) * edge);
  float halo = exp(-ang * 26.0) * 0.55 + exp(-ang * 7.0) * 0.10;
  col = mix(col, moon, disc);
  col += uMoonColor * halo * (0.6 + 0.4 * toward);
  gl_FragColor = vec4(col, 1.0);
}`;

export function createSky() {
  const uniforms = {
    uMoonDir: { value: MOON_DIR.clone() }, uMoonColor: { value: MOON_COLOR.clone() },
    uZenith: { value: SKY_ZENITH.clone() }, uHorizon: { value: SKY_HORIZON.clone() }, uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: true });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(820, 48, 24), mat);
  mesh.userData.cat = 'sky';
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}
