// LAST RIDE — first-person player controller.
// Kinematic capsule (square radius) with: gravity, jump (coyote + buffer),
// step-up stairs, one-way walkable tops, solid pushout, head bumps,
// moving-platform carry (gondolas), ladder climb volumes, fall tracking.

import * as THREE from '../vendor/three.module.js';

export const PLAYER = {
  radius: 0.35,
  height: 1.7,
  eye: 1.62,
  walkSpeed: 5.0,
  sprintSpeed: 7.2,
  accelGround: 45,
  accelAir: 14,
  friction: 12,
  gravity: 22,
  jumpV: 8.0,
  stepUp: 0.35,
  stepDown: 0.45,
  climbSpeed: 3.0,
  wipeoutFall: 2.0,   // landing on the ground plane from higher than this hurts
};

export function createPlayer(camera, world, callbacks = {}) {
  const p = {
    pos: new THREE.Vector3(0, 0, 20),   // feet position
    vel: new THREE.Vector3(),
    yaw: 0, pitch: 0,
    onGround: false,
    groundRef: null,       // AABB currently stood on (may be a gondola floor/roof)
    climbing: null,        // ladder volume
    airborneMaxY: 0,
    coyote: 0,
    jumpBuffer: 0,
    walkPhase: 0,
    landDip: 0,
    stepTimer: 0,
    ladderCooldown: 0,
    enabled: true,
  };

  const forward = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  p.getForward = function (target = forward) {
    return target.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
  };

  p.look = function (dx, dy, sensitivity = 0.0022) {
    p.yaw -= dx * sensitivity;
    p.pitch -= dy * sensitivity;
    p.pitch = THREE.MathUtils.clamp(p.pitch, -1.45, 1.45);
  };

  p.respawn = function (x, y, z, yaw = p.yaw) {
    p.pos.set(x, y, z);
    p.vel.set(0, 0, 0);
    p.yaw = yaw; p.pitch = 0;
    p.onGround = false; p.groundRef = null; p.climbing = null;
    p.airborneMaxY = y; p.coyote = 0; p.jumpBuffer = 0; p.landDip = 0; p.ladderCooldown = 0;
  };

  // all collision AABBs: static world + dynamic gondola floors/roofs
  function eachAABB(fn) {
    for (const a of world.statics) fn(a);
    for (const g of world.gondolas) { fn(g.aabbFloor); fn(g.aabbRoof); }
  }

  function circleOverlaps(a, x, z, r) {
    return x + r > a.minX && x - r < a.maxX && z + r > a.minZ && z - r < a.maxZ;
  }

  // highest walkable top under the player, within [maxTopBelow, ...]
  function sampleGround(x, z, feetY, maxAbove) {
    let best = 0, ref = null; // ground plane y=0
    eachAABB((a) => {
      if (!a.walkable) return;
      if (a.top > feetY + maxAbove) return;
      if (!circleOverlaps(a, x, z, PLAYER.radius * 0.5)) return;
      if (a.top > best) { best = a.top; ref = a; }
    });
    return { top: best, ref };
  }

  function resolveAxis(axis, delta) {
    // push the player out of solid STATIC AABBs along one axis after moving.
    // Gondola floors/roofs are one-way platforms: they never push sideways.
    const r = PLAYER.radius;
    for (const a of world.statics) {
      if (a.walkable && a.top <= p.pos.y + PLAYER.stepUp) continue; // low enough to step onto
      if (a.bottom > p.pos.y + PLAYER.height - 0.05) continue;      // above the head
      if (a.top <= p.pos.y + 0.02) continue;                        // below the feet
      if (!circleOverlaps(a, p.pos.x, p.pos.z, r)) continue;
      if (axis === 'x') {
        if (delta > 0) p.pos.x = Math.min(p.pos.x, a.minX - r - 0.001);
        else if (delta < 0) p.pos.x = Math.max(p.pos.x, a.maxX + r + 0.001);
      } else {
        if (delta > 0) p.pos.z = Math.min(p.pos.z, a.minZ - r - 0.001);
        else if (delta < 0) p.pos.z = Math.max(p.pos.z, a.maxZ + r + 0.001);
      }
    }
  }

  function tryEngageLadder(input) {
    if (p.ladderCooldown > 0) return false;
    const f = p.getForward(tmp);
    for (const l of world.ladders) {
      if (p.pos.x < l.minX - PLAYER.radius * 0.5 || p.pos.x > l.maxX + PLAYER.radius * 0.5) continue;
      if (p.pos.z < l.minZ - PLAYER.radius * 0.5 || p.pos.z > l.maxZ + PLAYER.radius * 0.5) continue;
      const dx = l.cx - p.pos.x, dz = l.cz - p.pos.z;
      const distC = Math.hypot(dx, dz);
      // horizontal speed toward the ladder center (negative = moving away)
      const toward = distC > 0.001 ? (p.vel.x * dx + p.vel.z * dz) / distC : 0;
      const facing = f.x * l.faceX + f.z * l.faceZ;
      // climb up only from the ladder's lower half, deliberately heading into it
      // (prevents grabbing the ladder while walking around on the platform at its top)
      const wantUp = input.forward && facing > 0.1 && p.pos.y < l.top - 0.15
        && p.pos.y < l.bottom + (l.top - l.bottom) * 0.5
        && (toward > 0.3 || (distC < 0.45 && facing > 0.5));
      const wantDown = input.back && p.pos.y > l.bottom + 0.05;
      if (wantUp || wantDown) {
        p.climbing = l;
        p.vel.set(0, 0, 0);
        p.onGround = false;
        p.groundRef = null;
        return true;
      }
    }
    return false;
  }

  p.update = function (dt, input) {
    if (!p.enabled) return;
    dt = Math.min(dt, 0.05);
    p.ladderCooldown = Math.max(0, p.ladderCooldown - dt);

    // ---- look (arrow keys); mouse deltas are applied by main via p.look
    const lookSpeed = 2.1;
    if (input.lookLeft) p.yaw += lookSpeed * dt;
    if (input.lookRight) p.yaw -= lookSpeed * dt;
    if (input.lookUp) p.pitch = Math.min(p.pitch + 1.5 * dt, 1.45);
    if (input.lookDown) p.pitch = Math.max(p.pitch - 1.5 * dt, -1.45);

    // ---- climbing
    if (p.climbing) {
      const l = p.climbing;
      let dy = 0;
      if (input.forward) dy += PLAYER.climbSpeed;
      if (input.back) dy -= PLAYER.climbSpeed;
      p.pos.y += dy * dt;
      // ease XZ toward the ladder center
      p.pos.x += (l.cx - p.pos.x) * Math.min(1, dt * 10);
      p.pos.z += (l.cz - p.pos.z) * Math.min(1, dt * 10);
      // strafe a little
      const strafe = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      if (strafe) {
        const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
        p.pos.x += rx * strafe * 1.5 * dt;
        p.pos.z += rz * strafe * 1.5 * dt;
        p.pos.x = THREE.MathUtils.clamp(p.pos.x, l.minX - 0.2, l.maxX + 0.2);
        p.pos.z = THREE.MathUtils.clamp(p.pos.z, l.minZ - 0.2, l.maxZ + 0.2);
      }
      if (input.jump) { // detach with a small hop away from the ladder
        p.climbing = null;
        p.ladderCooldown = 0.5;
        p.vel.set(-l.faceX * 2.5, 3.5, -l.faceZ * 2.5);
        input.jump = false;
        if (callbacks.onJump) callbacks.onJump();
      } else if (p.pos.y >= l.top) {
        p.climbing = null;
        p.ladderCooldown = 0.6;
        p.pos.set(l.exitTop.x, l.exitTop.y, l.exitTop.z);
        p.vel.set(0, 0, 0);
        p.onGround = true;
      } else if (p.pos.y <= l.bottom) {
        p.climbing = null;
        p.ladderCooldown = 0.6;
        p.pos.set(l.exitBottom.x, l.exitBottom.y, l.exitBottom.z);
        p.vel.set(0, 0, 0);
        p.onGround = true;
      }
      p.updateCamera(dt, 0);
      return;
    }

    // ---- carry by moving platform
    if (p.onGround && p.groundRef && p.groundRef.gondola !== undefined) {
      const g = world.gondolas[p.groundRef.gondola];
      p.pos.x += g.delta.x; p.pos.y += g.delta.y; p.pos.z += g.delta.z;
    }

    // ---- desired horizontal velocity
    const f = p.getForward(tmp);
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw); // right vector
    let wx = 0, wz = 0;
    if (input.forward) { wx += f.x; wz += f.z; }
    if (input.back) { wx -= f.x; wz -= f.z; }
    if (input.right) { wx += rx; wz += rz; }
    if (input.left) { wx -= rx; wz -= rz; }
    const wlen = Math.hypot(wx, wz);
    if (wlen > 0) { wx /= wlen; wz /= wlen; }
    const speed = input.sprint ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
    const accel = p.onGround ? PLAYER.accelGround : PLAYER.accelAir;
    if (wlen > 0) {
      p.vel.x += (wx * speed - p.vel.x) * Math.min(1, accel * dt / speed);
      p.vel.z += (wz * speed - p.vel.z) * Math.min(1, accel * dt / speed);
    } else if (p.onGround) {
      const damp = Math.max(0, 1 - PLAYER.friction * dt);
      p.vel.x *= damp; p.vel.z *= damp;
    }

    // ---- jump (buffer + coyote)
    if (input.jump) { p.jumpBuffer = 0.15; input.jump = false; }
    p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
    p.coyote = p.onGround ? 0.12 : Math.max(0, p.coyote - dt);
    if (p.jumpBuffer > 0 && p.coyote > 0) {
      p.vel.y = PLAYER.jumpV;
      p.onGround = false; p.groundRef = null; p.coyote = 0; p.jumpBuffer = 0;
      p.airborneMaxY = p.pos.y;
      if (callbacks.onJump) callbacks.onJump();
    }

    // ---- gravity
    p.vel.y = Math.max(p.vel.y - PLAYER.gravity * dt, -32);

    // ---- horizontal move + pushout
    const dx = p.vel.x * dt, dz = p.vel.z * dt;
    p.pos.x += dx; resolveAxis('x', dx);
    p.pos.z += dz; resolveAxis('z', dz);

    // ---- vertical move
    const prevFeet = p.pos.y;
    p.pos.y += p.vel.y * dt;

    if (p.vel.y <= 0) {
      // landing / ground snap
      const wasAir = !p.onGround;
      const maxAbove = wasAir ? 0.02 : PLAYER.stepUp;
      const g = sampleGround(p.pos.x, p.pos.z, wasAir ? prevFeet : p.pos.y, maxAbove);
      if (wasAir) {
        if (p.pos.y <= g.top && prevFeet >= g.top - 0.02) {
          const impact = -p.vel.y;
          const fallDist = p.airborneMaxY - g.top;
          p.pos.y = g.top; p.vel.y = 0; p.onGround = true; p.groundRef = g.ref;
          p.landDip = Math.min(0.16, impact * 0.012);
          if (callbacks.onLand) callbacks.onLand(impact, g.ref === null, fallDist);
          if (g.ref === null && fallDist > PLAYER.wipeoutFall) {
            if (callbacks.onWipeout) callbacks.onWipeout(fallDist);
          }
        }
      } else {
        // walking: snap up steps / down small ledges
        if (g.top >= p.pos.y - PLAYER.stepDown && g.top <= p.pos.y + PLAYER.stepUp) {
          p.pos.y = g.top; p.groundRef = g.ref;
          p.vel.y = 0;
        } else if (g.top < p.pos.y - PLAYER.stepDown) {
          p.onGround = false; p.groundRef = null; p.airborneMaxY = p.pos.y;
        }
      }
    } else {
      // head bump against static ceilings only (gondola roofs are one-way platforms)
      for (const a of world.statics) {
        if (a.walkable && a.bottom < p.pos.y + 0.1) continue;
        if (!circleOverlaps(a, p.pos.x, p.pos.z, PLAYER.radius * 0.8)) continue;
        const head = p.pos.y + PLAYER.height;
        if (head > a.bottom && prevFeet + PLAYER.height <= a.bottom + 0.05 && a.bottom > p.pos.y) {
          p.pos.y = a.bottom - PLAYER.height;
          p.vel.y = 0;
        }
      }
      p.onGround = false; p.groundRef = null;
      p.airborneMaxY = Math.max(p.airborneMaxY, p.pos.y);
    }
    if (!p.onGround) p.airborneMaxY = Math.max(p.airborneMaxY, p.pos.y);

    // ---- ladders
    if (tryEngageLadder(input)) { p.updateCamera(dt, 0); return; }

    // ---- footsteps
    if (p.onGround && wlen > 0) {
      p.walkPhase += dt * (input.sprint ? 11 : 8);
      p.stepTimer -= dt;
      if (p.stepTimer <= 0) { p.stepTimer = input.sprint ? 0.30 : 0.42; if (callbacks.onStep) callbacks.onStep(); }
    }

    // ---- safety net
    if (p.pos.y < -8) { if (callbacks.onWipeout) callbacks.onWipeout(99); }

    p.updateCamera(dt, wlen > 0 && p.onGround ? (input.sprint ? 1.4 : 1) : 0);
  };

  p.updateCamera = function (dt, moveAmount) {
    p.landDip = Math.max(0, p.landDip - dt * 0.9);
    const bob = Math.sin(p.walkPhase) * 0.032 * moveAmount;
    camera.position.set(p.pos.x, p.pos.y + PLAYER.eye + bob - p.landDip, p.pos.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = p.yaw;
    camera.rotation.x = p.pitch;
    camera.rotation.z = 0;
  };

  return p;
}
