// No renderer or external test libraries required. Exercise the same input axes as the game.
import assert from 'node:assert/strict';
import { Dive, MAX_CHARGE } from './dive.js';

const idle = { x: 0, y: 0, boost: false };
const step = (d, input = idle, frames = 1) => {
  for (let i = 0; i < frames; i++) for (let j = 0; j < 12; j++) d.step(1 / 120, input);
};
const axis = (d) => (Math.abs(d) > 0.54 ? Math.sign(d) : 0);
function steer(d, boost) {
  const target = d.next() || { x: 0, y: -2 };
  step(d, {
    boost,
    x: axis(target.x - d.x - 0.056 * d.vx) * (d.back ? -1 : 1),
    y: axis(target.y - d.y - 0.056 * d.vy),
  });
}
for (const boost of [false, true]) {
  const events = [],
    d = new Dive((name) => events.push(name));
  d.collect();
  assert.equal(d.mode, 'dive');
  for (let i = 0; i < 400 && !d.near; i++) steer(d, boost);
  assert.ok(d.near && d.aligned);
  assert.equal(d.count, 8);
  assert.equal(d.charge, MAX_CHARGE);
  d.collect();
  d.collect();
  assert.equal(events.filter((e) => e === 'turn').length, 1);
  step(d, idle, 36);
  assert.equal(d.mode, 'escape');
  for (let i = 0; i < 350 && d.mode === 'escape'; i++) steer(d, boost && d.t > 4 && d.t < 5.2);
  assert.equal(d.mode, 'win');
  assert.equal(d.hp, 3);
  assert.equal(d.count, 16);
  step(d, idle, 50);
  assert.equal(events.filter((e) => e === 'win').length, 1);
  d.reset();
  assert.equal(d.count, 0);
  assert.equal(d.mode, 'dive');
  assert.equal(d.z, 0);
  assert.ok(d.gates.every((g) => g.passed === null && !g.taken));
}
const d = new Dive(() => {});
step(d, { x: 1, y: 1, boost: true }, 200);
assert.equal(d.x, 8.75);
assert.equal(d.y, 5);
assert.ok(d.near && !d.aligned);
d.collect();
assert.equal(d.mode, 'dive');
for (let i = 0; i < 22; i++) steer(d, false);
assert.ok(d.aligned);
d.collect();
const count = d.count,
  charge = d.charge;
step(d, idle, 36);
step(d, { ...idle, boost: true }, 300);
assert.equal(d.mode, 'loss');
assert.equal(d.hp, 0);
assert.equal(d.charge, 0);
d.reset(true);
assert.equal(d.mode, 'escape');
assert.equal(d.hp, 3);
assert.equal(d.count, count);
assert.equal(d.charge, charge);
for (let i = 0; i < 300 && d.mode === 'escape'; i++) steer(d, false);
assert.equal(d.mode, 'win');
console.log(
  'Passed cruise, boost, steering bounds, pickup, moving gates, time control, loss, retry and restart.',
);
