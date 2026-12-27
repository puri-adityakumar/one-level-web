// player.js — deterministic first-person capsule controller: walk, jump, step-up, mantle,
// swim, breath. Pure simulation: no DOM, no rendering, no randomness.
//
//   const player = createPlayer(world, opts);
//   player.teleport(x, y, z);
//   player.update(dt, { move:{x,y}, look:{dx,dy}, jump, jumpPressed, sprint, down, up }, { waterY });
//   player.eye(camera.position);       // the game drains player.events itself
//
// Coordinate conventions: yaw is a rotation about +Y (three.js camera.rotation.y with the
// 'YXZ' order), pitch positive looks up, +Y is up. forward = (-sin yaw·cos p, sin p, -cos yaw·cos p).

import { resolveCapsule, pointFree, groundHeightBelow, groundBelowIn } from './collision.js';

export const DEFAULTS = {
  radius: 0.35, height: 1.75, eyeHeight: 1.62,
  walkSpeed: 4.2, sprintSpeed: 6.4, accel: 45, decel: 55, airControl: 0.7,
  jumpSpeed: 6.0, jumpGravity: 20, fallGravity: 27, jumpCut: 0.45, coyoteTime: 0.12, jumpBufferTime: 0.15,
  stepHeight: 0.5, maxFallSpeed: 30, mantle: true, mantleUpMin: 0.5, mantleUpMax: 1.15, mantleForward: 0.75, mantleTime: 0.35,
  wadeDepth: 0.45, swimDepth: 1.05, swimSpeed: 2.8, swimSprint: 4.0, swimAccel: 9, swimDrag: 3.0, diveSpeed: 2.4, riseSpeed: 2.2,
  floatEyeOffset: 0.12, surfaceHysteresis: 0.07, breathMax: 45, breathRecover: 0.35 /* per second, fraction */, blackoutTime: 2.2,
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (t) => t * t * (3 - 2 * t);
const finite = Number.isFinite;

const MAX_DT = 0.25; // a single update never simulates more than this (a stalled tab)
const STEP_EASE = 14; // 1/s, exponential decay of stepSmooth
const BUOY_ACCEL = 4; // m/s²: acceleration toward the buoyancy rise speed (gentle)
const BUOY_GAIN = 5; // 1/s: rise speed per metre below the float line
const BUOY_RISE = 1.8; // m/s: fastest buoyant rise from deep water
const SWIM_REACH = 0.5; // m above the eye that a hand reaches when afloat (mantle search from the water)
const HEADROOM = 0.25; // m: how far the eye can be lifted above the float line by holding `up`
const HOP_SPEED = 3.5; // m/s: upward hop from a swim when there is no ledge to mantle
const STEP_LEN = 2.1; // m of grounded travel between step events
const STROKE_LEN = 1.2; // m of swim travel between swimStroke events
const MANTLE_DISTS = [1, 0.7, 0.5]; // fractions of mantleForward probed for a ledge
const ZERO2 = { x: 0, y: 0 };
const NO_LOOK = { dx: 0, dy: 0 };

/** Eye height above the feet for the current eye convention. */
function eyeOffset(p) {
  return p.eyeMode === 'swim' ? p.cfg.height * 0.82 : p.cfg.eyeHeight;
}

/** Switches mode, easing the eye across any change of eye convention so the camera never pops. */
function setMode(p, mode) {
  const eye = mode === 'swim' ? 'swim' : mode === 'blackout' ? p.eyeMode : 'ground';
  if (eye !== p.eyeMode) {
    const was = eyeOffset(p);
    p.eyeMode = eye;
    p.stepSmooth += was - eyeOffset(p);
  }
  p.mode = mode;
}

/** True when a blocked capsule could be facing something steppable: a touched solid whose top is within a
 *  step of the feet, or a heightfield (a terrain rise, whose height is only known by probing). A cheap
 *  rejection that saves the full step-up probe while pushing against a tall wall. */
function stepCandidate(out, feetY, stepHeight) {
  for (const c of out.touched) {
    if (c.type === 'heightfield') return true;
    const top = c.type === 'box' ? c.max.y : c.type === 'cylinder' ? c.y1 : c.y + c.r;
    if (top <= feetY + stepHeight + 1e-4) return true; // something low enough to step onto
  }
  return false; // only tall solids were touched: nothing to step onto
}

/** Moves (vel.x, vel.z) toward (tx, tz), never faster than `step` per call. */
function approach2(vel, tx, tz, step) {
  const dx = tx - vel.x, dz = tz - vel.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d <= step || d < 1e-9) { vel.x = tx; vel.z = tz; }
  else { vel.x += (dx / d) * step; vel.z += (dz / d) * step; }
}

export function createPlayer(world, opts = {}) {
  // opts: any DEFAULTS override, plus filter(c) → bool (collider filter) and ignoreAbove (see collision.js:
  // by default a heightfield surface far above the feet is solid; ignoreAbove makes it an ignored overhead).
  const cfg = Object.assign({}, DEFAULTS, opts);
  const filter = opts.filter || null;
  const player = {
    cfg, world,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
    yaw: 0, pitch: 0, mode: 'air', grounded: false, groundNormal: { x: 0, y: 1, z: 0 },
    sprinting: false, headUnder: false, depth: 0, breath: 1, events: [],
    stepSmooth: 0, time: 0, travel: 0,
    mantleFrom: { x: 0, y: 0, z: 0 }, mantleTo: { x: 0, y: 0, z: 0 }, mantleT: 0,
    lastGroundY: 0, jumpHeld: false, waterDepthAtFeet: 0,
    // internal state
    eyeMode: 'ground', coyote: 0, jumpBuffer: 0, jumpCutDone: true, bumpCd: 0, grav: 0,
    lastDir: { x: 0, z: 0 }, // last horizontal direction of travel (footprint front for ground-keeping)
    mantleDur: 0,
    blackoutT: 0, blackoutSwim: false, wasInWater: false, waterY: null, lastSplash: -10,
    // reusable scratch (no allocation inside update)
    out: {
      grounded: false, groundNormal: { x: 0, y: 1, z: 0 }, groundId: null,
      ceiling: false, ceilingId: null, wallNormal: { x: 0, y: 0, z: 0 },
      touched: new Set(), penetration: 0,
    },
    resolveOpts: { stepUp: cfg.stepHeight, filter, ignoreAbove: opts.ignoreAbove },
    freeOpts: { filter, stepUp: cfg.stepHeight, ignoreAbove: opts.ignoreAbove },
    filterOpts: { filter },
    list: [], // scratch: one broadphase result shared by the ground probes of a step
    qbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } }, // scratch: their query box
  };
  const p = player;

  /** Eye position for the camera: feet + eye height + the eased step offset. */
  p.eye = (out) => {
    if (!out) out = { x: 0, y: 0, z: 0 };
    out.x = p.pos.x; out.y = p.pos.y + eyeOffset(p) + p.stepSmooth; out.z = p.pos.z;
    return out;
  };

  /** Places the player and clears all motion and timers. `events` is left for the game to drain. */
  p.teleport = (x, y, z, { yaw = p.yaw, pitch = p.pitch } = {}) => {
    p.pos.x = x; p.pos.y = y; p.pos.z = z;
    p.vel.x = 0; p.vel.y = 0; p.vel.z = 0;
    p.yaw = yaw; p.pitch = clamp(pitch, -1.52, 1.52);
    p.coyote = 0; p.jumpBuffer = 0; p.jumpCutDone = true; p.bumpCd = 0; p.blackoutT = 0;
    p.stepSmooth = 0; p.travel = 0; p.mantleT = 0; p.breath = 1;
    p.lastDir.x = 0; p.lastDir.z = 0; p.grav = 0;
    p.grounded = false; p.groundNormal.x = 0; p.groundNormal.y = 1; p.groundNormal.z = 0;
    p.lastGroundY = y;
    setMode(p, 'air');
    // Water flags follow the new place at once, without emitting dive/splash events.
    const w = p.waterY;
    p.headUnder = w !== null && y + eyeOffset(p) < w - p.cfg.surfaceHysteresis * 0.5;
    p.depth = p.headUnder ? w - (y + eyeOffset(p)) : 0;
    p.wasInWater = w !== null && w - y > 0;
    p.waterDepthAtFeet = w !== null ? w - y : 0;
  };

  /** Mantle search: a walkable, free spot ahead within reach. Returns true when a mantle starts. */
  function tryMantle(dirx, dirz) {
    const c = p.cfg, pos = p.pos;
    const dl = Math.sqrt(dirx * dirx + dirz * dirz);
    if (dl < 1e-4) return false;
    dirx /= dl; dirz /= dl;
    let upMax = c.mantleUpMax;
    const w = p.waterY;
    if (p.mode === 'swim' && w !== null) {
      // Afloat, the feet hang ~1.3 m below the surface, so "feet + mantleUpMax" cannot reach a ledge
      // at the waterline. Near the surface the reach is measured from the eye instead.
      const eyeY = pos.y + c.height * 0.82;
      if (Math.abs(eyeY - w) < 0.5) upMax = Math.max(upMax, w + c.floatEyeOffset + SWIM_REACH - pos.y);
    }
    // Cheap rejection before any query: a solid wall is being touched and every such wall has its top out of
    // reach. (With no solid touched — e.g. the last resolve found no penetration — nothing is rejected.)
    let lowTop = Infinity, anySolid = false;
    for (const c of p.out.touched) {
      if (c.type === 'box') { if (c.max.y < lowTop) lowTop = c.max.y; }
      else if (c.type === 'cylinder') { if (c.y1 < lowTop) lowTop = c.y1; }
      else if (c.type === 'sphere') { if (c.y + c.r < lowTop) lowTop = c.y + c.r; }
      else lowTop = -Infinity; // a heightfield: its height is only known by probing
      anySolid = true;
    }
    if (anySolid && lowTop > pos.y + upMax) return false;
    const minG = pos.y + c.mantleUpMin - 0.6; // lowest acceptable ledge top (groundHeightBelow drops up to 0.6)
    for (let k = 0; k < MANTLE_DISTS.length; k++) {
      const fx = pos.x + dirx * c.mantleForward * MANTLE_DISTS[k];
      const fz = pos.z + dirz * c.mantleForward * MANTLE_DISTS[k];
      let probeY = pos.y + upMax;
      for (let n = 0; n < 3 && probeY >= minG; n++) {
        const g = groundHeightBelow(world, fx, probeY, fz, probeY - minG + 0.05, p.filterOpts);
        if (g === null) break;
        if (g >= minG - 1e-3 && pointFree(world, fx, g, fz, c.radius, c.height, p.freeOpts)) {
          const a = p.mantleFrom, b = p.mantleTo;
          a.x = pos.x; a.y = pos.y; a.z = pos.z;
          b.x = fx; b.y = g; b.z = fz;
          p.mantleT = 0;
          // mantleTime is the duration of a typical ~0.9 m climb; short mantles are snappier, tall ones less rushed.
          const dist = Math.sqrt((fx - pos.x) * (fx - pos.x) + (g - pos.y) * (g - pos.y) + (fz - pos.z) * (fz - pos.z));
          p.mantleDur = c.mantleTime * clamp(dist / 0.9, 0.5, 1.5);
          p.vel.x = 0; p.vel.y = 0; p.vel.z = 0;
          p.grounded = false; p.jumpBuffer = 0;
          setMode(p, 'mantle');
          p.events.push({ type: 'mantle', from: { x: a.x, y: a.y, z: a.z }, to: { x: b.x, y: b.y, z: b.z } });
          return true;
        }
        probeY = g - 0.02; // no headroom above this spot: look for a lower ledge
      }
    }
    return false;
  }

  /** Advances a mantle by h seconds; collisions are skipped (the target was verified free). */
  function advanceMantle(h) {
    const c = p.cfg, pos = p.pos, a = p.mantleFrom, b = p.mantleTo;
    p.mantleT = Math.min(1, p.mantleT + h / p.mantleDur);
    const t = p.mantleT;
    // The climb leads and the move onto the ledge follows, so the body clears the edge instead of cutting through it.
    const rise = smooth(clamp(t / 0.7, 0, 1));
    const across = smooth(clamp((t - 0.3) / 0.7, 0, 1));
    pos.x = a.x + (b.x - a.x) * across;
    pos.z = a.z + (b.z - a.z) * across;
    pos.y = a.y + (b.y - a.y) * rise;
    if (t >= 1) {
      pos.x = b.x; pos.y = b.y; pos.z = b.z;
      p.grounded = true;
      p.groundNormal.x = 0; p.groundNormal.y = 1; p.groundNormal.z = 0;
      p.lastGroundY = b.y; p.coyote = c.coyoteTime; p.travel = 0;
      setMode(p, 'ground');
    }
  }

  function substep(h, input, env, first) {
    const c = p.cfg, pos = p.pos, vel = p.vel, out = p.out;
    const blackout = p.mode === 'blackout';
    const active = !blackout; // input is frozen during a blackout
    const move = active && input.move ? input.move : ZERO2;
    const mx = move.x || 0, my = move.y || 0;
    // Input is ignored while mantling, so a jump key held through the mantle cannot queue a jump for its end.
    const jumpPressed = active && first && p.mode !== 'mantle' && !!input.jumpPressed;
    const jumpHeld = active && !!input.jump;
    const sprint = active && !!input.sprint;
    const inDown = active && !!input.down, inUp = active && !!input.up;

    // ── timers ──
    if (jumpPressed) p.jumpBuffer = c.jumpBufferTime;
    if (p.jumpBuffer > 0) p.jumpBuffer = Math.max(0, p.jumpBuffer - h);
    if (p.bumpCd > 0) p.bumpCd -= h;
    p.stepSmooth *= Math.exp(-STEP_EASE * h);
    if (p.grounded) p.coyote = c.coyoteTime; else if (p.coyote > 0) p.coyote = Math.max(0, p.coyote - h);

    // ── water at the feet ──
    const w = p.waterY;
    const depth = w !== null ? w - pos.y : 0;
    p.waterDepthAtFeet = depth;

    if (blackout) {
      p.blackoutT -= h;
      if (p.blackoutT <= 0) { // the game teleports to safety on `revive`; until then the body just drifts
        p.breath = 1;
        setMode(p, p.blackoutSwim ? 'swim' : 'air');
        p.events.push({ type: 'revive' });
      }
    }
    if (p.mode === 'mantle') {
      advanceMantle(h);
      waterState(h, env);
      return;
    }

    // ── mode transitions ──
    if (w !== null && p.mode !== 'blackout') {
      // Water deeper than standDepth makes a swimmer; shallower water with the floor under the feet is wading.
      const standDepth = c.height * 0.82 - c.floatEyeOffset; // depth at which a standing eye reaches the float line
      if (p.mode === 'swim') {
        if (p.grounded && depth < standDepth) setMode(p, 'ground'); // wading again
        else if (depth < c.swimDepth && pos.y > w - 0.05) setMode(p, 'air'); // climbed out at the surface
      } else {
        // A body rising from a swim hop stays airborne until it starts falling back into the water.
        const wantSwim = depth >= c.swimDepth && !(p.grounded && depth < standDepth);
        if (wantSwim && !(p.mode === 'air' && vel.y > 0)) {
          setMode(p, 'swim');
          vel.x *= 0.5; vel.z *= 0.5; vel.y *= 0.2; // entering water kills most of the momentum
          // One splash per entry: skip if the feet just broke the surface (waterState already announced it).
          if (p.time - p.lastSplash > 0.5) p.events.push({ type: 'splash', impact: Math.abs(vel.y) });
        }
      }
    }
    const swimming = p.mode === 'swim' || (p.mode === 'blackout' && p.blackoutSwim);
    // Wading: standing on the bottom in any water shallow enough to stand in (the swim threshold is 1.05 m;
    // standing is possible up to the float line, ~1.3 m). It slows the walk to 70 %.
    const wading = !swimming && w !== null && depth > 0 && p.grounded;

    // ── intention → velocity ──
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    const hasMove = mx * mx + my * my > 1e-4;
    p.grav = 0; // vertical acceleration applied this step (set by gravity; zero in the water)
    if (swimming) {
      p.sprinting = sprint;
      const speed = sprint ? c.swimSprint : c.swimSpeed;
      const cp = Math.cos(p.pitch);
      // Camera-relative in 3D: forward follows the look direction (pitch included), strafe stays horizontal.
      let wx = -sy * cp * my + cy * mx;
      let wy = Math.sin(p.pitch) * my;
      let wz = -cy * cp * my - sy * mx;
      let inUpNow = inUp;
      const wl = Math.sqrt(wx * wx + wy * wy + wz * wz);
      if (wl > 1) { wx /= wl; wy /= wl; wz /= wl; }
      const eyeY = pos.y + c.height * 0.82;
      if (inUp && w !== null && eyeY > w + c.floatEyeOffset + HEADROOM) {
        // You can lift your head a little out of the water, not fly out of it.
        inUpNow = false;
      }
      if (wl > 1e-4 || inDown || inUpNow) {
        const k = c.swimAccel * h;
        // Horizontal: the camera-relative wish. Vertical: the dive / rise keys when held, else the look direction.
        approach2(vel, wx * speed, wz * speed, k);
        const tv = inDown ? -c.diveSpeed : inUpNow ? c.riseSpeed : wy * speed;
        const dy = tv - vel.y;
        vel.y += Math.abs(dy) <= k ? dy : Math.sign(dy) * k;
      } else {
        const k = Math.exp(-c.swimDrag * h); // idle: drag brings the body to rest
        vel.x *= k; vel.z *= k;
      }
      if (!inDown && !inUpNow && w !== null) {
        // Buoyancy: an idle body rises toward the float line at a speed scaled by how far below it is
        // (capped), pushed by a gentle acceleration. The same law pulls an emerged part back down, so the
        // eye comes to rest exactly on the line instead of bobbing around it. Water drag only helps when it
        // acts against that motion, so it never slows the rise.
        const d = w + c.floatEyeOffset - eyeY;
        const tv = clamp(d * BUOY_GAIN, -BUOY_RISE, BUOY_RISE);
        if (vel.y * tv < 0) vel.y *= Math.exp(-c.swimDrag * h);
        const dy = tv - vel.y, k = BUOY_ACCEL * h;
        vel.y += Math.abs(dy) <= k ? dy : Math.sign(dy) * k;
      }
      if (!blackout && p.jumpBuffer > 0 && !inDown && w !== null && Math.abs(eyeY - w) <= 0.35) {
        // Jump at the surface: climb onto a ledge if one is in reach, otherwise hop out of the water.
        p.jumpBuffer = 0;
        const dl = Math.sqrt(wx * wx + wz * wz);
        const dx = dl > 1e-4 ? wx : -sy, dz = dl > 1e-4 ? wz : -cy;
        if (!c.mantle || !tryMantle(dx, dz)) {
          vel.y = HOP_SPEED; p.jumpCutDone = true;
          setMode(p, 'air');
          p.events.push({ type: 'jump', swim: true });
        }
      }
    } else {
      p.sprinting = sprint && my > 0.1; // sprint only while moving forward-ish
      let wx = -sy * my + cy * mx, wz = -cy * my - sy * mx;
      const wl = Math.sqrt(wx * wx + wz * wz);
      if (wl > 1) { wx /= wl; wz /= wl; }
      const speed = (p.sprinting ? c.sprintSpeed : c.walkSpeed) * (wading ? 0.7 : 1);
      if (p.grounded) {
        if (hasMove) approach2(vel, wx * speed, wz * speed, c.accel * h);
        else approach2(vel, 0, 0, c.decel * h);
      } else if (hasMove) {
        approach2(vel, wx * speed, wz * speed, c.accel * c.airControl * h);
      }
      if (!blackout && p.jumpBuffer > 0 && (p.grounded || p.coyote > 0)) {
        const coyote = !p.grounded;
        p.jumpBuffer = 0; p.coyote = 0;
        vel.y = c.jumpSpeed; p.grounded = false; p.jumpCutDone = false; p.lastGroundY = pos.y;
        setMode(p, 'air');
        p.events.push({ type: 'jump', coyote });
      }
      if (vel.y > 0 && !jumpHeld && !p.jumpCutDone) { vel.y *= c.jumpCut; p.jumpCutDone = true; } // released early: a shorter jump
      if (!p.grounded) {
        p.grav = -(vel.y > 0 && jumpHeld ? c.jumpGravity : c.fallGravity);
        vel.y += p.grav * h;
        if (vel.y < -c.maxFallSpeed) vel.y = -c.maxFallSpeed;
        if (depth > 0 && vel.y < 0) { // plunging into water: drag before the swim takes over
          const k = Math.exp(-3 * h);
          vel.x *= k; vel.y *= k; vel.z *= k;
        }
      }
    }

    // ── horizontal move ──
    const ox = pos.x, oz = pos.z;
    const mvx = vel.x * h, mvz = vel.z * h;
    pos.x += mvx; pos.z += mvz;
    resolveCapsule(world, pos, c.radius, c.height, p.resolveOpts, out);
    const gx = pos.x - ox, gz = pos.z - oz;
    const blocked = mvx * mvx + mvz * mvz > 1e-10 && gx * gx + gz * gz < mvx * mvx + mvz * mvz - 1e-10;
    const wn = out.wallNormal;
    const wallHit = wn.x !== 0 || wn.y !== 0 || wn.z !== 0;
    if (wallHit && !blackout) {
      const into = -(vel.x * wn.x + vel.z * wn.z); // speed toward the wall
      if (into > 4 && p.bumpCd <= 0) {
        p.bumpCd = 0.5;
        p.events.push({ type: 'bump', speed: into, normal: { x: wn.x, y: wn.y, z: wn.z } });
      }
      // Mantle: in the air when pushing into a wall, or in the water near the surface.
      const nearSurface = w === null || Math.abs(pos.y + c.height * 0.82 - w) <= 0.35;
      if (c.mantle && hasMove && (p.mode === 'air' || (p.mode === 'swim' && nearSurface))) {
        tryMantle(-sy * my + cy * mx, -cy * my - sy * mx);
      }
    }
    if (p.mode === 'mantle') { waterState(h, env); return; }
    if (blocked && p.grounded && !swimming && !blackout && stepCandidate(out, pos.y, c.stepHeight)) {
      // Step-up: blocked by something low, with room for the whole capsule one step higher. The ground is
      // probed at the front of the footprint, because the capsule's radius keeps its centre short of the face.
      const tx = ox + mvx, tz = oz + mvz, lifted = pos.y + c.stepHeight;
      const ml = Math.sqrt(mvx * mvx + mvz * mvz);
      const fx = tx + (mvx / ml) * c.radius, fz = tz + (mvz / ml) * c.radius;
      if (pointFree(world, tx, lifted, tz, c.radius, c.height, p.freeOpts)) {
        const g = groundHeightBelow(world, fx, lifted, fz, c.stepHeight + 0.06, p.filterOpts);
        if (g !== null && g > pos.y + 1e-4 && g <= pos.y + c.stepHeight + 1e-4 && pointFree(world, tx, g, tz, c.radius, c.height, p.freeOpts)) {
          p.stepSmooth -= g - pos.y; // the camera eases up to the new height
          pos.x = tx; pos.z = tz; pos.y = g;
          if (vel.y < 0) vel.y = 0;
          p.lastGroundY = g;
        }
      }
    }

    // ── vertical: keep to the floor, or move and resolve ──
    if (p.grounded && !swimming && vel.y <= 0) {
      // Follow the floor. The ground under the front of the footprint counts too: right after a step-up
      // the capsule's centre still hangs over the lower floor, and must not be dragged back down.
      const drop = c.stepHeight + 0.05;
      const hs2 = vel.x * vel.x + vel.z * vel.z;
      if (hs2 > 1e-6) { const il = 1 / Math.sqrt(hs2); p.lastDir.x = vel.x * il; p.lastDir.z = vel.z * il; }
      const fx = pos.x + p.lastDir.x * c.radius, fz = pos.z + p.lastDir.z * c.radius;
      // One grid query serves both probe points.
      const qb = p.qbox;
      qb.min.x = Math.min(pos.x, fx); qb.max.x = Math.max(pos.x, fx);
      qb.min.z = Math.min(pos.z, fz); qb.max.z = Math.max(pos.z, fz);
      qb.min.y = pos.y - drop; qb.max.y = pos.y + 0.05;
      world.query(qb, p.list);
      let g = groundBelowIn(p.list, pos.x, pos.y, pos.z, drop, p.filter);
      if (p.lastDir.x !== 0 || p.lastDir.z !== 0) {
        const gf = groundBelowIn(p.list, fx, pos.y, fz, drop, p.filter);
        if (gf !== null && (g === null || gf > g)) g = gf;
      }
      if (g !== null) {
        if (g < pos.y - 1e-5) { p.stepSmooth += pos.y - g; pos.y = g; } // follow the floor down a slope or stair
        else if (g > pos.y + 1e-5) { p.stepSmooth -= g - pos.y; pos.y = g; }
        vel.y = 0; p.lastGroundY = pos.y;
      } else {
        // Nothing within a step below. Try a micro-fall: a capsule still resting on an edge stays grounded,
        // otherwise the player has walked off a ledge.
        vel.y = -c.fallGravity * h;
        pos.y += vel.y * h;
        resolveCapsule(world, pos, c.radius, c.height, p.resolveOpts, out);
        if (out.grounded) { vel.y = 0; p.lastGroundY = pos.y; }
        else { p.grounded = false; setMode(p, 'air'); }
      }
    } else {
      const wasGrounded = p.grounded;
      p.grounded = false;
      // Gravity already acted on vel.y this step, so undo half a step of it: the move is the exact
      // ballistic x += v·h + ½g·h², which keeps the jump apex on its analytic height at any frame rate.
      pos.y += vel.y * h - 0.5 * p.grav * h * h;
      resolveCapsule(world, pos, c.radius, c.height, p.resolveOpts, out);
      if (out.grounded) {
        if (vel.y < 0) {
          const impact = -vel.y;
          vel.y = 0;
          p.grounded = true; p.coyote = c.coyoteTime; p.jumpCutDone = true;
          p.lastGroundY = pos.y; p.travel = 0;
          if (out.groundCollider) { p.groundNormal.x = out.groundNormal.x; p.groundNormal.y = out.groundNormal.y; p.groundNormal.z = out.groundNormal.z; }
          if (!wasGrounded && impact > 3) p.events.push({ type: 'land', impact, wading });
          if (!swimming) setMode(p, 'ground');
        }
      }
      if (out.ceiling && vel.y > 0) vel.y = 0;
    }

    // ── travel events ──
    if (swimming) {
      p.travel += Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z) * h;
      if (p.travel >= STROKE_LEN) { p.travel -= STROKE_LEN; p.events.push({ type: 'swimStroke', under: p.headUnder }); }
    } else if (p.grounded) {
      const hs = Math.sqrt(vel.x * vel.x + vel.z * vel.z);
      if (hs > 0.5) {
        p.travel += hs * h;
        if (p.travel >= STEP_LEN) { p.travel -= STEP_LEN; p.events.push({ type: 'step', wading }); }
      }
    } else {
      p.travel = 0;
    }
    waterState(h, env);
  }

  /** Splash on entry, head-under hysteresis, breath and blackout. */
  function waterState(h, env) {
    const w = p.waterY, c = p.cfg, pos = p.pos, vel = p.vel;
    const eyeY = pos.y + eyeOffset(p);
    const inWater = w !== null && w - pos.y > 0;
    if (inWater && !p.wasInWater) {
      const impact = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
      if (impact > 2) { p.lastSplash = p.time; p.events.push({ type: 'splash', impact }); }
    }
    p.wasInWater = inWater;
    const hs = c.surfaceHysteresis * 0.5;
    if (w !== null) {
      if (!p.headUnder && eyeY < w - hs) { p.headUnder = true; p.events.push({ type: 'dive' }); }
      else if (p.headUnder && eyeY > w + hs) { p.headUnder = false; p.events.push({ type: 'surface' }); }
      p.depth = p.headUnder ? w - eyeY : 0;
    } else {
      p.depth = 0;
      if (p.headUnder) { p.headUnder = false; p.events.push({ type: 'surface' }); }
    }
    if (p.mode === 'blackout') return;
    if (p.headUnder) {
      const mult = env.depthBreathMult ? env.depthBreathMult(p.depth) : 1;
      p.breath -= (h * mult) / c.breathMax;
      if (p.breath <= 0) {
        p.breath = 0;
        p.blackoutSwim = p.mode === 'swim';
        p.blackoutT = c.blackoutTime;
        p.vel.x = 0; p.vel.y = 0; p.vel.z = 0;
        p.jumpBuffer = 0;
        setMode(p, 'blackout');
        p.events.push({ type: 'blackout' });
      }
    } else {
      p.breath = Math.min(1, p.breath + c.breathRecover * h);
    }
  }

  /** Advances the simulation by exactly dt seconds (sub-stepped so nothing moves more than radius/2 per step). */
  p.update = (dt, input = {}, env = {}) => {
    if (!(dt > 0) || !finite(dt)) return;
    if (dt > MAX_DT) dt = MAX_DT;
    const c = p.cfg, vel = p.vel;
    if (p.mode !== 'blackout') {
      const look = input.look || NO_LOOK;
      p.yaw -= look.dx || 0;
      p.pitch = clamp(p.pitch + (look.dy || 0), -1.52, 1.52);
    }
    p.jumpHeld = !!input.jump;
    p.waterY = finite(env.waterY) ? env.waterY : null;
    const speed = Math.max(Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z), c.sprintSpeed, c.swimSprint);
    let n = clamp(Math.ceil((dt * speed) / (c.radius * 0.5)), 1, 60);
    const h = dt / n;
    for (let i = 0; i < n; i++) substep(h, input, env, i === 0);
    p.time += dt;
  };

  return player;
}
