// Simulation runs in small independent steps. z is negative seaward, positive homeward.
export const LENGTH = 304,
  MAX_CHARGE = 6;
const layout = [
  [0, 0],
  [4.8, 1.9],
  [-3.3, 3.1],
  [-5.6, -2.25],
  [3.9, -2.8],
  [5.4, 2.95],
  [-4.6, 0.55],
  [2.8, -2.2],
];
const clamp = (v, limit) => Math.max(-limit, Math.min(limit, v));
export class Dive {
  constructor(event) {
    this.event = event;
    this.gates = layout.map(([cx, cy], i) => ({ cx, cy, x: cx, y: cy, z: -34 * (i + 1), r: 4 }));
    this.reset();
  }
  reset(retry = false) {
    this.x = this.y = this.vx = this.vy = this.shift = this.t = this.fly = 0;
    this.z = retry ? -LENGTH + 5 : 0;
    this.hp = 3;
    this.combo = 0;
    this.mode = retry ? 'escape' : 'dive';
    if (!retry) this.checkpoint = { count: 0, charge: 2, elapsed: 0 };
    Object.assign(this, this.checkpoint);
    this.gates.forEach((g) => {
      g.passed = null;
      g.taken = false;
    });
    this.moveGates();
  }
  get back() {
    return this.mode === 'turn' || this.mode === 'escape' || this.mode === 'win' || this.mode === 'loss';
  }
  get near() {
    return this.z <= -LENGTH + 6.01;
  }
  get aligned() {
    return Math.hypot(this.x, this.y + 2) < 3.15;
  }
  collect() {
    if (this.mode !== 'dive' || !this.near || !this.aligned) return;
    this.checkpoint = { count: this.count, charge: this.charge, elapsed: this.elapsed };
    this.mode = 'turn';
    this.t = 0;
    this.shift = this.vx = this.vy = 0;
    this.event('turn');
  }
  leave() {
    this.mode = 'escape';
    this.t = this.fly = 0;
    this.z = -LENGTH + 5;
    this.x = this.y = 0;
    this.gates.forEach((g) => {
      g.passed = null;
      g.taken = false;
    });
    this.moveGates();
    this.event('escape');
  }
  moveGates() {
    for (const [i, g] of this.gates.entries()) {
      const phase = i * 1.75 + this.fly * (1.34 + 0.07 * i);
      const amp = 1 - i * 0.092;
      g.x = g.cx + (this.back ? Math.sin(phase) * 2.15 * amp : 0);
      g.y = g.cy + (this.back ? Math.cos(phase) * 1.42 * amp : 0);
      g.r = this.back ? 3.56 + 0.08 * i + 0.24 * Math.cos(phase) : 4;
    }
  }
  cross(g) {
    const distance = Math.hypot(g.x - this.x, g.y - this.y);
    const clear = distance < g.r - (this.back ? 0.48 : 0);
    const perfect = distance < 1.94;
    g.passed = clear;
    if (perfect) {
      this.count++;
      g.taken = true;
      this.charge = Math.min(MAX_CHARGE, this.charge + (this.back ? 0.35 : 0.5));
      this.combo++;
      this.event('coin');
    } else {
      this.combo = 0;
      if (!clear && this.back) {
        this.hp--;
        this.event('hit');
        if (!this.hp) {
          this.mode = 'loss';
          this.t = 0;
          this.event('loss');
        }
      } else this.event(clear ? 'clear' : 'miss');
    }
  }
  step(dt, input) {
    this.t += dt;
    if (this.mode === 'turn') {
      this.x *= Math.exp(-dt * 3.5);
      this.y *= Math.exp(-dt * 3);
      if (this.t > 3.5) this.leave();
      return;
    }
    if (this.mode !== 'dive' && this.mode !== 'escape') return;
    this.elapsed += dt;
    const back = this.back,
      sign = back ? -1 : 1;
    const boost = input.boost && (!back || this.charge > 0) && (!this.near || back);
    if (back && boost) this.charge = Math.max(0, this.charge - dt);
    this.shift += (Number(boost) - this.shift) * (1 - Math.exp(-dt * 10));
    const speed = back ? (16 + 4 * (1 + this.z / LENGTH)) * (1 - 0.64 * this.shift) : 10 + 9 * this.shift;
    this.fly += dt * (back ? 1 - this.shift * 0.64 : 1);
    this.moveGates();
    const axis = 9.85 / Math.max(1, Math.hypot(input.x, input.y));
    const accel = 1 - Math.exp(-dt * (input.x || input.y ? 11.8 : 16.5));
    this.vx += (input.x * axis * sign - this.vx) * accel;
    this.vy += (input.y * axis - this.vy) * accel;
    this.x = clamp(this.x + this.vx * dt, 8.75);
    this.y = clamp(this.y + this.vy * dt, 5);
    const braking = back ? 1 : Math.max(0.32, Math.min(1, (this.z + LENGTH - 5) / 11));
    this.z = Math.max(-LENGTH + 6, this.z - dt * speed * sign * braking);
    for (const g of this.gates) {
      if (g.passed === null && sign * (this.z - g.z) <= 0) this.cross(g);
    }
    if (this.z >= 0 && back) {
      this.z = 0;
      this.mode = 'win';
      this.t = 0;
      this.event('win');
    }
  }
  next() {
    const idx = this.gates.filter((g) => g.passed !== null).length;
    return this.gates[this.back ? this.gates.length - 1 - idx : idx];
  }
}
