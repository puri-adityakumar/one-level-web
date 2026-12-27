// The Ebb Pearl: a world object for the altar and the gate socket, and a first-person
// view model (a hand holding it) rendered in a separate scene so it never clips into walls.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const v = (x, y, z) => new THREE.Vector3(x, y, z);
// A capsule stretched between two points. Fingers are built as short segments that wrap the pearl.
function segment(a, b, r, mat) {
  const dir = new THREE.Vector3().subVectors(b, a), len = dir.length();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.004, len - r * 0.8), 4, 10), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  m.userData.cat = 'vm';
  return m;
}
function chain(points, r, mat) {
  const g = new THREE.Group();
  for (let i = 0; i < points.length - 1; i++) g.add(segment(points[i], points[i + 1], r * (1 - i * 0.08), mat));
  for (let i = 0; i < points.length; i++) { const k = new THREE.Mesh(new THREE.SphereGeometry(r * (1 - i * 0.08), 10, 8), mat); k.position.copy(points[i]); k.userData.cat = 'vm'; g.add(k); }
  return g;
}

export function createPearl(M) {
  const pearlMat = new THREE.MeshStandardMaterial({ color: 0xe8f6ff, emissive: new THREE.Color(0.55, 0.95, 1.0), emissiveIntensity: 2.2, roughness: 0.18, metalness: 0.05 });
  const mkOrb = () => {
    const g = new THREE.Group();
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 32, 24), pearlMat); orb.userData.cat = 'pearl'; g.add(orb);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: M.soft, color: new THREE.Color(0.5, 0.95, 1.0).multiplyScalar(1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 }));
    glow.scale.setScalar(1.25); glow.userData.cat = 'pearl'; g.add(glow);
    const light = new THREE.PointLight(0xcdf2ff, 7, 26, 1.5); light.userData.cat = 'pearl'; g.add(light);
    return g;
  };
  const world = mkOrb();
  world.userData.cat = 'pearl';
  world.visible = false;
  // a light in the real scene for the pearl while it is carried (the view model lives in its own scene)
  const handLight = new THREE.PointLight(0xcdf2ff, 14, 34, 1.5); handLight.visible = false; handLight.userData.cat = 'pearl';

  // ---- view model: a cupped left hand, seen from above and behind ----
  const vm = new THREE.Group();
  const vmOrb = mkOrb(); vmOrb.children[0].userData.cat = 'vm'; vmOrb.children[1].userData.cat = 'vm'; vmOrb.children[2].userData.cat = 'vm'; vmOrb.children[2].intensity = 1.1; vmOrb.children[2].distance = 1.6;
  vm.add(vmOrb);
  const skin = new THREE.MeshStandardMaterial({ color: 0x9c7b62, roughness: 0.78 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x1a2228, roughness: 0.95 });
  // palm: a flat ellipsoid under and a little behind the pearl
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.07, 20, 14), skin);
  palm.scale.set(1.1, 0.45, 1.3); palm.position.set(0, -0.2, 0.06); palm.rotation.set(-0.25, 0, 0.1); palm.userData.cat = 'vm'; vm.add(palm);
  // four fingers wrap the pearl from below-front, up over its top; it stays visible between them
  for (let i = 0; i < 4; i++) {
    const x = -0.062 + i * 0.041, lift = (i === 0 || i === 3) ? -0.014 : 0;
    vm.add(chain([v(x * 1.35, -0.19 + lift, 0.0), v(x * 1.55, -0.115 + lift, -0.155), v(x * 1.5, 0.05 + lift, -0.165), v(x * 1.3, 0.15 + lift, -0.07)], 0.0145 - Math.abs(i - 1.5) * 0.0008, skin));
  }
  // thumb lies along the right side, toward the middle of the screen
  vm.add(chain([v(0.13, -0.19, 0.1), v(0.195, -0.05, 0.12), v(0.155, 0.07, 0.135)], 0.017, skin));
  // wrist and cuff going down and back toward the camera
  vm.add(segment(v(0, -0.22, 0.12), v(-0.06, -0.3, 0.24), 0.042, skin));
  vm.add(segment(v(-0.05, -0.29, 0.23), v(-0.09, -0.37, 0.33), 0.05, cloth));
  vm.position.set(-0.27, -0.24, -0.46);
  vm.rotation.set(0.22, 0.42, -0.3);
  vm.visible = false;

  const api = {
    world, vm, handLight, light: world.children[2], vmLight: vmOrb.children[2], glow: world.children[1], mat: pearlMat,
    showWorld(pos) { api.worldOn = true; world.visible = !vm.visible; world.position.copy(pos); },
    hideWorld() { api.worldOn = false; world.visible = false; },
    showHand(v) { vm.visible = v; handLight.visible = v; world.visible = !v && api.worldOn; },
    pulse(t, speed) { const s = 1 + Math.sin(t * 2.2) * 0.04; world.children[1].scale.setScalar(1.25 * s); vmOrb.children[1].scale.setScalar(1.25 * s * 1.3); pearlMat.emissiveIntensity = 2.0 + Math.sin(t * 2.2) * 0.35 + speed * 0.5; },
  };
  return api;
}
