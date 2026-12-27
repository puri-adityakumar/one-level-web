import * as T from 'three';
const random = Math.random;
// Screen-facing soap-film bubbles, and gold or hot-pink collection bursts.
export function effects(scene) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(59, 57, 13, 64, 64, 63);
  for (const [r, a] of [
    [0, 0.01],
    [0.58, 0.085],
    [0.8, 0.22],
    [0.93, 0.68],
    [1, 0.14],
  ])
    grad.addColorStop(r, 'rgba(172,246,255,' + a + ')');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 63, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = 'white';
  ctx.beginPath();
  ctx.ellipse(36, 29, 19, 9, -0.59, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(92, 103, 11, 4, -0.5, 0, Math.PI * 2);
  ctx.fill();
  const bubbles = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.MeshBasicMaterial({
      map: new T.CanvasTexture(c),
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
    }),
    140,
  );
  const stars = new T.InstancedMesh(new T.OctahedronGeometry(), new T.MeshBasicMaterial(), 80);
  scene.add(bubbles, stars);
  stars.frustumCulled = bubbles.frustumCulled = false;
  let queue = [],
    mist = [],
    remainder = 0;
  // A thin stream of flecks just outside the steering area gives boost a sense of speed.
  const lines = new T.BufferGeometry(),
    streaks = new Float32Array(36 * 6);
  const seeds = Array.from({ length: 36 }, (_, i) => [i * 2.39996, 3.25 + random() * 3, random() * 14]);
  lines.setAttribute('position', new T.BufferAttribute(streaks, 3));
  const wake = new T.LineSegments(
    lines,
    new T.LineBasicMaterial({
      color: 0xb6faff,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  scene.add(wake);
  wake.frustumCulled = false;
  const obj = new T.Object3D(),
    v = new T.Vector3();
  function burst(point, color, power = 1) {
    for (let i = 0; i < 42; i++) {
      let dir = new T.Vector3().randomDirection();
      dir.z *= 0.75;
      queue.push({
        p: point.clone().addScaledVector(dir, 0.9),
        vel: dir.clone().multiplyScalar((3 + random() * 7) * power),
        life: 0.42 + random() * 0.56,
        color: new T.Color(i % 3 ? color : 0xffffbd),
        size: (0.09 + random() * 0.13) * power,
      });
    }
  }
  function clear() {
    mist = [];
    queue = [];
  }
  function render(dt, sub, camera, title, power, stopped) {
    let n = 0;
    wake.visible = power > 0.68 && !stopped;
    if (wake.visible) {
      wake.position.copy(camera.position);
      wake.quaternion.copy(camera.quaternion);
      wake.material.opacity = (power - 0.68) * 0.74;
      for (const [i, seed] of seeds.entries()) {
        seed[2] = (seed[2] + dt * 17 * power) % 14;
        const [a, r, d] = seed;
        const x = Math.cos(a) * r * 1.4,
          y = Math.sin(a) * r;
        streaks.set([x, y, -d, x, y, -d - 0.85], i * 6);
      }
      lines.attributes.position.needsUpdate = true;
    }
    obj.quaternion.copy(camera.quaternion);
    remainder += dt * (title ? 9 : stopped ? 2 : 30 + power * 30);
    while (remainder >= 1) {
      remainder--;
      v.set((random() - 0.5) * 0.54, (random() - 0.5) * 0.54, 1.68).applyQuaternion(sub.quaternion);
      mist.push({
        p: v.clone().add(sub.position),
        vel: v
          .clone()
          .multiplyScalar(0.45 + random())
          .add(new T.Vector3(0, 0.55 + random(), 0)),
        age: 0,
        life: (title ? 2.5 : 0.4) + random() * 0.45,
        size: 0.055 + random() ** 2 * (title ? 0.49 : 0.19),
      });
    }
    mist = mist.filter((b) => (b.age += dt) < b.life);
    for (const b of mist) {
      b.p.addScaledVector(b.vel, dt);
      obj.position.copy(b.p);
      obj.scale.setScalar(b.size * (1 - (b.age / b.life) * 0.78));
      if (camera.position.distanceToSquared(b.p) < 4) continue;
      obj.updateMatrix();
      bubbles.setMatrixAt(n++, obj.matrix);
    }
    bubbles.count = n;
    bubbles.instanceMatrix.needsUpdate = true;
    queue = queue.filter((b) => (b.life -= dt) > 0);
    n = 0;
    for (const b of queue) {
      b.p.addScaledVector(b.vel, dt);
      b.vel.multiplyScalar(Math.exp(-dt * 2.35));
      b.vel.y += dt * 1.5;
      v.copy(b.p).applyMatrix4(camera.matrixWorldInverse);
      const s = Math.min(b.life * 2, 1) * b.size * T.MathUtils.smoothstep(-v.z, 2.5, 7.5);
      obj.position.copy(b.p);
      obj.rotation.set(b.p.y * 2, b.life * 7, b.p.x);
      obj.scale.set(s * 0.55, s, s * 0.48);
      obj.updateMatrix();
      stars.setColorAt(n, b.color);
      stars.setMatrixAt(n++, obj.matrix);
      if (n === 80) break;
    }
    stars.count = n;
    stars.instanceMatrix.needsUpdate = true;
    if (stars.instanceColor) stars.instanceColor.needsUpdate = true;
  }
  return { burst, render, clear };
}
