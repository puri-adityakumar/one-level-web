// One water surface, split into two meshes that share a mask: the open sea and the interior
// (chapel, tunnel, shaft, siphon). Both sit at the same height so the flood is one connected body.
import * as THREE from 'three';
import { MOON_DIR } from './sky.js';

export const INTERIOR_BOX = { minX: -12.7, minZ: -38.8, maxX: 12.8, maxZ: 36.7 };

const vert = /* glsl */`
uniform float uTime, uSwell;
uniform vec4 uBox;
varying vec3 vWorld;
#include <fog_pars_vertex>
void main(){
  vec3 p = position;
  vec2 inside = step(uBox.xy, p.xz) * step(p.xz, uBox.zw);
  float indoor = inside.x * inside.y;
  float s = sin(p.x * 0.09 + uTime * 0.55) * 0.5 + sin(p.z * 0.13 - uTime * 0.4) * 0.35 + sin((p.x + p.z) * 0.21 + uTime * 0.9) * 0.15;
  p.y += s * uSwell * (1.0 - indoor);
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const frag = /* glsl */`
precision highp float;
uniform vec3 uCamPos, uMoonDir, uMoonColor, uZenith, uHorizon, uDeep, uShallow, uMurkColor;
uniform float uTime, uInterior, uMurk, uChurn;
uniform vec4 uBox;
uniform sampler2D uNoise;
varying vec3 vWorld;
#include <fog_pars_fragment>

vec3 sky(vec3 d){
  float h = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(uHorizon, uZenith, pow(h, 0.5));
  float md = max(dot(d, uMoonDir), 0.0);
  c += uMoonColor * (pow(md, 900.0) * 7.0 + pow(md, 36.0) * 0.5 + pow(md, 6.0) * 0.06);
  return c;
}
void main(){
  vec2 xz = vWorld.xz;
  vec2 inside = step(uBox.xy, xz) * step(xz, uBox.zw);
  float indoor = inside.x * inside.y;
  if (uInterior > 0.5 && indoor < 0.5) discard;
  if (uInterior < 0.5 && indoor > 0.5) discard;
  vec3 toCam = uCamPos - vWorld;
  float dist = length(toCam);
  vec3 v = toCam / dist;
  float fade = 1.0 - smoothstep(18.0, 70.0, dist);
  float amp = (0.06 + uChurn * 0.12) * mix(1.0, 1.4, uInterior);
  // analytic waves
  vec2 grad = vec2(0.0);
  vec2 k; float ph;
  k = vec2(0.86, 0.5);   ph = dot(k, xz) * 1.3 + uTime * 1.1; grad += k * cos(ph) * 1.3 * 0.5;
  k = vec2(-0.42, 0.91); ph = dot(k, xz) * 2.1 - uTime * 1.4; grad += k * cos(ph) * 2.1 * 0.3;
  k = vec2(0.2, -0.98);  ph = dot(k, xz) * 3.7 + uTime * 2.0; grad += k * cos(ph) * 3.7 * 0.15 * fade;
  k = vec2(0.98, -0.2);  ph = dot(k, xz) * 6.3 - uTime * 2.6; grad += k * cos(ph) * 6.3 * 0.07 * fade;
  // noise chop (two scrolling samples, finite differences on one scale)
  vec2 uv1 = xz * 0.33 + vec2(uTime * 0.05, uTime * 0.035);
  vec2 uv2 = xz * 0.9 - vec2(uTime * 0.07, uTime * 0.05);
  float e = 0.012;
  float c0 = texture2D(uNoise, uv1).r * 0.65 + texture2D(uNoise, uv2).g * 0.35;
  float cx = texture2D(uNoise, uv1 + vec2(e, 0.0)).r * 0.65 + texture2D(uNoise, uv2 + vec2(e, 0.0)).g * 0.35;
  float cz = texture2D(uNoise, uv1 + vec2(0.0, e)).r * 0.65 + texture2D(uNoise, uv2 + vec2(0.0, e)).g * 0.35;
  grad += vec2(cx - c0, cz - c0) / e * 0.11 * fade;
  grad *= amp;
  float front = gl_FrontFacing ? 1.0 : -1.0;
  vec3 n = normalize(vec3(-grad.x, front, -grad.y));
  float ndv = max(dot(n, v), 0.0);
  float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 body = mix(uDeep, uShallow, 0.5 + 0.5 * c0);
  body = mix(body, uMurkColor, uInterior * uMurk);
  vec3 col;
  float alpha;
  if (front > 0.0) {
    vec3 r = reflect(-v, n);
    r.y = abs(r.y) + 0.02;
    vec3 refl = sky(normalize(r));
    col = mix(body, refl, F);
    alpha = mix(0.62, 0.98, F) + uInterior * uMurk * 0.25;
  } else {
    // seen from underwater: bright where the sky shows through, dark (total reflection) at grazing angles
    vec3 r = refract(-v, n, 0.75);
    vec3 through = sky(normalize(vec3(r.x, abs(r.y) + 0.05, r.z)));
    col = mix(uShallow * 0.35, through, 0.15 + 0.85 * pow(ndv, 1.5));
    alpha = 0.8;
  }
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  #include <fog_fragment>
}`;

export function createWater(noiseTex) {
  const geo = new THREE.PlaneGeometry(420, 420, 256, 256);
  geo.rotateX(-Math.PI / 2);
  const shared = {
    uTime: { value: 0 }, uSwell: { value: 0.16 }, uChurn: { value: 0 },
    uCamPos: { value: new THREE.Vector3() }, uMoonDir: { value: MOON_DIR.clone() },
    uMoonColor: { value: new THREE.Color(1, 0.96, 0.86) },
    uZenith: { value: new THREE.Color(0.012, 0.022, 0.062) }, uHorizon: { value: new THREE.Color(0.10, 0.135, 0.20) },
    uDeep: { value: new THREE.Color(0.004, 0.02, 0.032) }, uShallow: { value: new THREE.Color(0.02, 0.09, 0.11) },
    uMurkColor: { value: new THREE.Color(0.02, 0.07, 0.06) },
    uMurk: { value: 0.55 }, uBox: { value: new THREE.Vector4(INTERIOR_BOX.minX, INTERIOR_BOX.minZ, INTERIOR_BOX.maxX, INTERIOR_BOX.maxZ) },
    uNoise: { value: noiseTex },
  };
  const mk = (interior) => {
    const uniforms = THREE.UniformsUtils.clone(shared);
    Object.assign(uniforms, THREE.UniformsUtils.clone(THREE.UniformsLib.fog));
    uniforms.uNoise = shared.uNoise;
    uniforms.uInterior = { value: interior };
    const m = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, transparent: true, side: THREE.DoubleSide, fog: true, depthWrite: false });
    return m;
  };
  const seaMat = mk(0), inMat = mk(1);
  const sea = new THREE.Mesh(geo, seaMat);
  sea.userData.cat = 'water'; sea.renderOrder = 5; sea.frustumCulled = false;
  const interior = new THREE.Mesh(geo, inMat);
  interior.userData.cat = 'water'; interior.renderOrder = 6; interior.frustumCulled = false;
  interior.visible = false;
  const proxy = {
    mesh: sea, interior,
    uniforms: shared,
    setHeight(y) { sea.position.y = y; interior.position.y = y; },
    update(time, camPos, flood) {
      for (const u of [seaMat.uniforms, inMat.uniforms]) {
        u.uTime.value = time; u.uCamPos.value.copy(camPos); u.uChurn.value = flood;
        u.uMoonDir.value.copy(shared.uMoonDir.value);
      }
    },
    setInteriorVisible(v) { interior.visible = v; },
  };
  return proxy;
}
