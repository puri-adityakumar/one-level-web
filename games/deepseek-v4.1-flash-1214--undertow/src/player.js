// First-person character controller: walking, sprinting, jumping, wading,
// 3D swimming with buoyancy + breath, and AABB collision with stair step-up.
import * as THREE from '../vendor/three.module.min.js';
import { clamp, damp, lerp } from './utils.js';

export const PLAYER = {
  radius: 0.34,
  height: 1.8,
  eye: 1.62,
  walk: 4.9,
  sprint: 7.1,
  gravity: 29,
  jumpVel: 8.6,       // apex ~1.28m
  stepHeight: 0.56,
  swimSpeed: 4.2,
  swimSprint: 5.0,
  breathMax: 30,
  swimDepth: 1.15,
  floatDepth: 1.42,
};

export class Player {
  constructor() {
    this.pos = new THREE.Vector3(0, 0, -10.5);
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI;
    this.pitch = 0;
    this.onGround = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.jumping = false;
    this.swimming = false;
    this.submerged = false;
    this.depth = 0;         // water depth at feet
    this.wading = 1;        // speed multiplier from water depth
    this.breath = PLAYER.breathMax;
    this.bobTime = 0;
    this.bobAmp = 0;
    this.landDip = 0;
    this.landVel = 0;
    this.stepAccum = 0;
    this.swimStroke = 0;
    this.events = [];
    this.reducedMotion = false;
    this.wasGround = false;
    this.fallPeak = 0;
    this.inWater = false;
    this.time = 0;
    this.lastYawVel = 0;
    this.camRoll = 0;
  }

  teleport(x, y, z, yaw = this.yaw, pitch = 0) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw; this.pitch = pitch;
    this.onGround = false; this.coyote = 0; this.jumpBuffer = 0; this.jumping = false;
    this.swimming = false; this.submerged = false; this.depth = 0; this.breath = PLAYER.breathMax;
    this.bobTime = 0; this.landDip = 0; this.landVel = 0; this.wasGround = false; this.fallPeak = 0;
    this.events.length = 0;
  }

  queueJump() { this.jumpBuffer = 0.14; }
  look(dx, dy, sens) {
    this.yaw -= dx * sens;
    this.pitch = clamp(this.pitch - dy * sens, -1.48, 1.48);
  }

  forwardVec(out = new THREE.Vector3()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }
  eyePos(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + PLAYER.eye + this.landDip, this.pos.z);
  }
  centerPos(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + PLAYER.height * 0.5, this.pos.z);
  }

  // AABB overlap test against collider list.
  _hit(x, y, z, cols) {
    const R = PLAYER.radius, H = PLAYER.height;
    const x0 = x - R, x1 = x + R, y0 = y + 0.002, y1 = y + H - 0.002, z0 = z - R, z1 = z + R;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (x0 < c.x1 && x1 > c.x0 && y0 < c.y1 && y1 > c.y0 && z0 < c.z1 && z1 > c.z0) return c;
    }
    return null;
  }

  _support(x, y, z, cols, maxBelow, minBelow = -0.08) {
    // Highest collider top in [y - maxBelow, y + 0.03] whose footprint overlaps the player.
    const R = PLAYER.radius - 0.04;
    const x0 = x - R, x1 = x + R, z0 = z - R, z1 = z + R;
    let best = -Infinity;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (x0 < c.x1 && x1 > c.x0 && z0 < c.z1 && z1 > c.z0) {
        if (c.y1 <= y + 0.03 && c.y1 >= y - maxBelow && c.y1 > best) best = c.y1;
      }
    }
    return best > -Infinity ? best : null;
  }

  update(dt, intent, cols, water) {
    const P = PLAYER;
    this.time += dt;
    this.events.length = 0;
    const waterY = water.levelAt(this.pos.x, this.pos.z);
    const depth = waterY - this.pos.y;
    this.inWater = depth > 0.05;
    this.depth = Math.max(0, depth);
    const wasSwimming = this.swimming;
    this.swimming = depth > P.swimDepth;
    const canSurvive = waterY;
    this.breath = clamp(this.breath, 0, P.breathMax);

    // Jump buffer & coyote timers.
    if (this.jumpBuffer > 0) this.jumpBuffer -= dt;
    if (this.onGround) this.coyote = 0.12; else this.coyote = Math.max(0, this.coyote - dt);

    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const fwdX = -sy, fwdZ = -cy, rightX = cy, rightZ = -sy;
    let mx = (intent.right ? 1 : 0) - (intent.left ? 1 : 0);
    let mz = (intent.forward ? 1 : 0) - (intent.back ? 1 : 0);
    const mLen = Math.hypot(mx, mz);
    if (mLen > 1) { mx /= mLen; mz /= mLen; }
    const wishX = fwdX * mz + rightX * mx;
    const wishZ = fwdZ * mz + rightZ * mx;

    let jumpedThisStep = false;

    if (this.swimming) {
      // ---------------- SWIMMING ----------------
      const eyeAbove = this.pos.y + P.eye > waterY + 0.02;
      const speed = intent.sprint ? P.swimSprint : P.swimSpeed;
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      // 3D forward along view when pressing forward/back, horizontal strafe.
      let wx = fwdX * cp * mz + rightX * mx;
      let wy = sp * mz;
      let wz = fwdZ * cp * mz + rightZ * mx;
      if (intent.jumpHeld && !eyeAbove) wy += 0.95;
      if (intent.downHeld) wy -= 1.0;
      const wl = Math.hypot(wx, wy, wz);
      const moving = wl > 0.01;
      if (wl > 1) { wx /= wl; wy /= wl; wz /= wl; }
      // Drag toward target velocity.
      const drag = 3.4;
      const k = 1 - Math.exp(-drag * dt);
      this.vel.x = lerp(this.vel.x, wx * speed, k);
      this.vel.z = lerp(this.vel.z, wz * speed, k);
      this.vel.y = lerp(this.vel.y, wy * speed, k);
      if (!intent.downHeld && !intent.jumpHeld && wy <= 0.01) {
        // Natural buoyancy: an idle swimmer drifts back up to the surface (capped so it stays gentle).
        this.vel.y = clamp(this.vel.y + 2.6 * dt, -6.0, 0.95);
      }
      // Floating at the surface.
      if (eyeAbove && !intent.downHeld) {
        const targetY = waterY - P.floatDepth;
        if (!intent.jumpHeld) {
          const spring = (targetY - this.pos.y);
          if (this.pos.y < targetY || this.vel.y < 0.6) {
            this.vel.y += clamp(spring * 34, -14, 22) * dt;
            this.vel.y *= Math.exp(-5.5 * dt);
          }
        }
        if (this.pos.y + P.eye > waterY + 0.55) this.pos.y = waterY + 0.55 - P.eye;
      }
      // Hop out of the water onto ledges.
      if (this.jumpBuffer > 0 && eyeAbove) {
        this.vel.y = P.jumpVel;
        this.vel.x += fwdX * 2.4; this.vel.z += fwdZ * 2.4;
        this.jumpBuffer = 0; jumpedThisStep = true;
        this.swimming = false;
        this.events.push({ type: 'jump', water: true });
      }
      this.jumping = false;
      this.onGround = false;
      // swim stroke sounds
      if (moving && eyeAbove === false) {
        this.swimStroke += dt;
        if (this.swimStroke > 0.85) { this.swimStroke = 0; this.events.push({ type: 'swim' }); }
      } else this.swimStroke = Math.min(this.swimStroke, 0.7);

      // Move with collisions; allow step-up when in/near water.
      const dx = this.vel.x * dt, dy = this.vel.y * dt, dz = this.vel.z * dt;
      this._moveVertical(dy, cols, false);
      this._moveHorizontal('x', dx, cols, true);
      this._moveHorizontal('z', dz, cols, true);
      // If auto-step raised us onto ground out of swim depth, support probe handles transition next tick.
      const sup = this._support(this.pos.x, this.pos.y, this.pos.z, cols, 0.12);
      if (sup !== null && this.vel.y <= 0.05 && !jumpedThisStep) { this.pos.y = Math.max(this.pos.y, sup); this.onGround = true; }
      if (this.pos.y + 0.05 < waterY && this.vel.y < -6) { /* sinking */ }
      // splash when crossing the surface with speed
      if (!wasSwimming && depth > P.swimDepth + 0.2 && this.vel.y < -3) this.events.push({ type: 'splash', x: this.pos.x, y: waterY, z: this.pos.z, big: true });
      this.bobAmp = damp(this.bobAmp, 0, 5, dt);
      this.bobTime += dt * 1.4;
      this.stepAccum = 0;
    } else {
      // ---------------- WALK / AIR / WADE ----------------
      const wadeFactor = depth > 0.12 ? 1 - 0.42 * clamp((depth - 0.12) / 1.0, 0, 1) : 1;
      this.wading = wadeFactor;
      const targetSpeed = (intent.sprint ? P.sprint : P.walk) * wadeFactor;
      if (this.onGround) {
        const accel = 56;
        this.vel.x = _approach(this.vel.x, wishX * targetSpeed, accel * dt);
        this.vel.z = _approach(this.vel.z, wishZ * targetSpeed, accel * dt);
        if (mLen < 0.01) {
          const fr = Math.exp(-11 * dt);
          this.vel.x *= fr; this.vel.z *= fr;
        }
      } else {
        const accel = 20;
        this.vel.x = _approach(this.vel.x, wishX * targetSpeed, accel * dt);
        this.vel.z = _approach(this.vel.z, wishZ * targetSpeed, accel * dt);
      }
      // Jump / variable height.
      if (this.jumpBuffer > 0 && this.coyote > 0) {
        this.vel.y = P.jumpVel;
        this.onGround = false; this.coyote = 0; this.jumpBuffer = 0; this.jumping = true;
        this.events.push({ type: 'jump', water: this.inWater });
        if (this.inWater && depth > 0.3) this.events.push({ type: 'splash', x: this.pos.x, y: waterY, z: this.pos.z, big: false });
      }
      if (this.jumping && !intent.jumpHeld && this.vel.y > 2.4) {
        this.vel.y -= P.gravity * 1.35 * dt;
      }
      this.vel.y -= P.gravity * dt;
      if (this.vel.y < -32) this.vel.y = -32;

      const wasGround = this.onGround;
      const vyBefore = this.vel.y;
      this.onGround = false;
      const dx = this.vel.x * dt, dy = this.vel.y * dt, dz = this.vel.z * dt;
      this._moveVertical(dy, cols, true);
      const canStep = wasGround || depth > 0.7;
      this._moveHorizontal('x', dx, cols, canStep);
      this._moveHorizontal('z', dz, cols, canStep);
      // Support probe + stair snap-down.
      let sup = this._support(this.pos.x, this.pos.y, this.pos.z, cols, wasGround && !jumpedThisStep ? 0.48 : 0.08);
      if (sup !== null && this.vel.y <= 0.01) {
        if (wasGround && !this.onGround && this.vel.y <= 0) {
          // walking down steps: snap if within 0.48
          if (this.pos.y - sup <= 0.49) { this.pos.y = sup; }
        }
        if (Math.abs(this.pos.y - sup) < 0.06 || this.pos.y <= sup) {
          this.pos.y = Math.max(this.pos.y, sup);
          if (!this.onGround && vyBefore < -3.5) {
            this.events.push(this.inWater && depth > 0.25 ? { type: 'splash', x: this.pos.x, y: waterY, z: this.pos.z, big: Math.abs(vyBefore) > 8 } : { type: 'land', speed: -vyBefore });
            this.landVel -= Math.min(6, -vyBefore * 0.35);
          }
          if (this.vel.y < 0) this.vel.y = 0;
          this.onGround = true;
          this.jumping = false;
        }
      }
      // If we walked off an edge, snap-down handled above. If no support and depth > 0.2, wading splash steps only.
      // Head bump while jumping is handled in _moveVertical.
      // Landing splash if dropping into water.
      if (!wasGround && !this.onGround && this.vel.y < -2 && depth > P.swimDepth && !this.events.some(e => e.type === 'splash')) {
        this.events.push({ type: 'splash', x: this.pos.x, y: waterY, z: this.pos.z, big: true });
      }
      // Footsteps.
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (this.onGround && hs > 0.6) {
        this.stepAccum += hs * dt;
        const stepLen = intent.sprint ? 2.7 : 2.1;
        if (this.stepAccum >= stepLen) {
          this.stepAccum = 0;
          this.events.push({ type: 'step', depth: this.depth, sprint: !!intent.sprint });
        }
      } else if (!this.onGround) this.stepAccum = Math.min(this.stepAccum, 1.2);
      // Bob.
      this.bobAmp = damp(this.bobAmp, this.onGround && hs > 0.5 ? Math.min(1, hs / P.walk) : 0, 8, dt);
      this.bobTime += dt * (intent.sprint ? 11.5 : 8.8) * (this.onGround ? 1 : 0.3);
    }

    // Land dip spring.
    this.landVel += (-this.landDip * 90 - this.landVel * 12) * dt;
    this.landDip += this.landVel * dt;
    if (this.reducedMotion) { this.landDip *= 0.3; this.bobAmp *= 0.35; }

    // Breath.
    const eyeY = this.pos.y + P.eye + this.landDip;
    this.submerged = eyeY < canSurvive - 0.06;
    if (this.submerged) this.breath -= dt;
    else this.breath = Math.min(P.breathMax, this.breath + dt * 4.2);
    if (this.breath <= 0) { this.breath = 0; this.events.push({ type: 'drown' }); }

    // Out-of-bounds safety.
    if (this.pos.y < -16) this.events.push({ type: 'fell' });
  }

  _moveVertical(dy, cols, allowGround) {
    const P = PLAYER;
    const prevY = this.pos.y;
    this.pos.y += dy;
    const R = P.radius;
    const x0 = this.pos.x - R, x1 = this.pos.x + R, z0 = this.pos.z - R, z1 = this.pos.z + R;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (x0 < c.x1 && x1 > c.x0 && z0 < c.z1 && z1 > c.z0) {
        const y0 = this.pos.y + 0.002, y1 = this.pos.y + P.height - 0.002;
        if (y0 < c.y1 && y1 > c.y0) {
          if (dy <= 0) {
            // Falling onto the top of this collider (only if we came from above it).
            if (prevY >= c.y1 - 0.03 && this.pos.y < c.y1) {
              this.pos.y = c.y1;
              if (allowGround) this.onGround = true;
            }
          } else {
            this.pos.y = c.y0 - P.height;
            this.vel.y = 0;
          }
        }
      }
    }
  }

  _moveHorizontal(axis, d, cols, canStep) {
    if (d === 0) return;
    const P = PLAYER;
    const orig = this.pos[axis];
    this.pos[axis] = orig + d;
    if (!this._hit(this.pos.x, this.pos.y, this.pos.z, cols)) return;
    // Try step-up.
    if (canStep) {
      // Highest blocker top that we're overlapping.
      const R = P.radius;
      const x0 = this.pos.x - R, x1 = this.pos.x + R, z0 = this.pos.z - R, z1 = this.pos.z + R;
      const y0 = this.pos.y + 0.002, y1 = this.pos.y + P.height;
      let top = -Infinity;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        if (x0 < c.x1 && x1 > c.x0 && y0 < c.y1 && y1 > c.y0 && z0 < c.z1 && z1 > c.z0) {
          if (c.y1 > top) top = c.y1;
        }
      }
      const rise = top - this.pos.y;
      if (rise > 0.001 && rise <= P.stepHeight + 0.001) {
        const newY = top + 0.002;
        // Must have headroom at the raised position and not be inside anything else.
        if (!this._hit(this.pos.x, newY, this.pos.z, cols)) {
          this.pos.y = newY;
          return;
        }
      }
    }
    // Blocked.
    this.pos[axis] = orig;
    if (axis === 'x') this.vel.x = 0; else this.vel.z = 0;
  }
}

function _approach(v, target, maxDelta) {
  const d = target - v;
  if (d > maxDelta) return v + maxDelta;
  if (d < -maxDelta) return v - maxDelta;
  return target;
}
