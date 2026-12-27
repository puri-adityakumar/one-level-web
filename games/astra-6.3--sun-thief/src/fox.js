import { Art, group, v, cos, sin, abs, PI, mix, clamp, glow } from './art.js'
const cream = 0xfff2cc,
  orange = 0xff751a,
  honey = 0xffa523,
  brown = 0x452334,
  black = 0x200f24,
  navy = 0x133048,
  teal = 0x008b9b,
  cyan = 0x26e6d3,
  gold = 0xffc238
export function fox(scene) {
  // The model faces its local -Z. The root pivot is on the soles.
  const root = group(scene),
    body = group(root),
    head = group(body, 0, 1.38, -0.055),
    legs = [],
    arms = [],
    tail = [],
    ribbon = [],
    wings = [],
    eyes = []
  let a = new Art()
  a.ball(navy, 0, 0.765, 0, 0.392, 0.488, 0.32, 2)
  a.ball(cream, 0, 0.882, -0.17, 0.26, 0.368, 0.21, 1)
  a.cyl(0x782d21, 0, 0.694, 0, 0.411, 0.402, 0.156, 14)
  a.box(gold, 0, 0.68, -0.398, 0.18, 0.155, 0.058)
  a.cyl(teal, 0, 1.117, 0, 0.468, 0.42, 0.236, 14)
  a.ring(0x17baba, 0, 1.13, 0, 0.432, 0.055, 18, PI / 2)
  a.line(0x6d3229, [-0.278, 1.097, 0.24], [0.315, 0.712, 0.24], 0.072)
  a.cyl(0x743724, 0, 0.872, 0.342, 0.254, 0.254, 0.143, 12, PI / 2)
  a.ring(gold, 0, 0.874, 0.418, 0.206, 0.032, 12)
  a.box(gold, 0, 0.874, 0.434, 0.178, 0.178, 0.028, 0, 0, PI / 4)
  a.mesh(body, 'HERO')
  a = new Art()
  a.ball(orange, 0, 0.117, 0, 0.654, 0.562, 0.538, 2)
  a.ball(cream, 0, -0.027, -0.17, 0.607, 0.346, 0.445, 2)
  a.ball(orange, 0, 0.227, -0.111, 0.61, 0.426, 0.442, 2)
  for (let s of [-1, 1]) {
    a.line(orange, [0.38 * s, -0.007, -0.03], [0.764 * s, 0.099, -0.112], 0.248, 0.028, 5)
    a.line(cream, [0.362 * s, -0.117, -0.112], [0.733 * s, -0.086, -0.18], 0.205, 0.01, 5)
    eyes.push(
      new Art()
        .ball(black, 0, 0, 0, 0.069, 0.115, 0.044, 1)
        .ball(cream, -s * 0.015, 0.04, -0.04, 0.023)
        .mesh(head, 'HERO', 0.285 * s, 0.106, -0.529),
    )
    a.line(brown, [0, -0.075, -0.718], [s * 0.058, -0.101, -0.714], 0.009, 0.011, 6)
    a.line(brown, [s * 0.058, -0.101, -0.714], [s * 0.108, -0.077, -0.697], 0.011, 0.008, 6)
    a.ball(cream, 0.308 * s, 0.304, -0.478, 0.081, 0.028, 0.028, 1, 0, 0, s * 0.25)
    for (let i = 0; i < 2; i++)
      a.ball(0xb43727, (0.365 + i * 0.08) * s, 0.003, -0.51 + i * 0.044, 0.038, 0.021, 0.017)
    const p = (x, y, z) => [x * s, y, z]
    const tip = p(0.583, 1.009, 0.099),
      l = p(0.114, 0.461, -0.221),
      r = p(0.626, 0.262, -0.172),
      b = p(0.466, 0.32, 0.307)
    a.tri(orange, b, tip, l).tri(orange, b, r, tip).tri(brown, l, tip, r)
    a.tri(0xff8760, p(0.249, 0.491, -0.23), p(0.554, 0.842, -0.027), p(0.553, 0.405, -0.192))
    a.line(brown, p(0.547, 0.84, 0.074), tip, 0.104, 0.014, 4)
    let leg = group(body, s * 0.193, 0.54, 0),
      arm = group(body, s * 0.366, 1, 0)
    legs.push(leg)
    arms.push(arm)
    new Art()
      .ball(brown, 0, -0.227, 0, 0.149, 0.239, 0.153, 1)
      .ball(black, 0, -0.427, -0.066, 0.175, 0.135, 0.236, 1)
      .cyl(orange, 0, -0.279, 0, 0.168, 0.161, 0.066, 9)
      .mesh(leg, 'HERO')
    new Art()
      .ball(teal, 0, -0.109, 0, 0.144, 0.206, 0.167, 1)
      .ball(brown, 0, -0.361, 0, 0.114, 0.182, 0.125, 1)
      .cyl(gold, 0, -0.227, 0, 0.137, 0.12, 0.061, 8)
      .mesh(arm, 'HERO')
    let wing = group(body, s * 0.264, 0.98, 0.2)
    wings.push(wing)
    let bld = new Art()
    for (let i = 0; i < 6; i++) {
      const base = [0.06 * s, 0, 0.06 * i],
        p = [(3.25 - i * 0.32) * s, 0.37 - i * 0.066, -0.19 + 0.352 * i],
        p2 = [(3.06 - i * 0.31) * s, 0.24 - i * 0.06, 0.18 + 0.36 * i],
        mid = [p[0] * 0.61, p[1] * 0.78 + 0.13, p[2] * 0.6 + 0.16]
      bld
        .tri(i % 2 ? 0xffb32f : 0xffe577, base, mid, p)
        .tri(0xfff1aa, p, mid, p2)
        .tri(0xff8f22, base, p2, mid)
      bld.line(0xffe551, base, p, 0.049, 0.013)
    }
    bld.tri(0x159294, [0, 0.093, 0], [2.06 * s, 0.442, 0.04], [0.612 * s, 0.244, 1.23])
    bld.line(gold, [0, 0.053, 0], [2.465 * s, 0.459, -0.089], 0.094, 0.038)
    bld.mesh(wing, 'BRIGHT')
  }
  a.ball(cream, 0, -0.068, -0.517, 0.236, 0.157, 0.201, 1)
  a.ball(black, 0, 0.012, -0.685, 0.092, 0.067, 0.062, 1)
  a.line(brown, [0, 0, -0.718], [0, -0.079, -0.718], 0.011)
  a.mesh(head, 'HERO')
  let joint = group(body, 0, 0.58, 0.207)
  for (let i = 0; i < 8; i++) {
    let n = group(joint, 0, 0, i === 0 ? 0 : 0.166)
    let r = [0.132, 0.203, 0.268, 0.291, 0.292, 0.264, 0.204, 0.126, 0.008]
    new Art()
      .cyl(i >= 5 ? cream : i === 4 ? honey : orange, 0, 0, 0.077, r[i + 1], r[i], 0.21, 9, PI / 2)
      .mesh(n, 'HERO')
    tail.push(n)
    joint = n
  }
  joint = group(body, -0.326, 1.069, 0.16)
  for (let i = 0; i < 7; i++) {
    let n = group(joint, 0, 0, i === 0 ? 0 : 0.224)
    new Art()
      .box(i === 5 ? gold : i % 2 ? 0x03aaaf : 0x04c0bd, 0, 0, 0.12, 0.217, 0.048, 0.264)
      .mesh(n, 'HERO')
    ribbon.push(n)
    joint = n
  }
  const prize = group(body, 0, 0.92, 0.526)
  new Art()
    .ball(0xfff8a9, 0, 0, 0, 0.315, 0.315, 0.315, 2)
    .ring(gold, 0, 0, 0, 0.387, 0.048, 16)
    .mesh(prize, 'BRIGHT')
  glow(prize, 0xff9a14, 0, 0, 0.21, 2.55, 0.92)
  return {
    root,
    body,
    head,
    wings,
    pose(t, phase, run, air, fly, bank, tilt, stolen, intro) {
      for (let eye of eyes) eye.scale.y = 0.087 + 0.913 * clamp(abs((t % 3.61) - 2.85) * 12)
      const stride = sin(phase)
      body.position.y = run * abs(stride) * 0.105 + sin(t * 3.6) * 0.024 + 0.4 * fly
      body.rotation.set(-0.15 * run - 0.99 * fly + tilt * 0.32, 0, -bank * 0.51)
      head.rotation.set(
        0.16 * run + 0.74 * fly + 0.03 * sin(t * 3),
        0.16 * sin(t * 2) * (1 - run),
        0.047 * cos(t * 2.3),
      )
      for (let i = 0; i < 2; i++) {
        let s = i * 2 - 1
        legs[i].rotation.x = mix(s * stride * run * 0.94, (-0.32 + 0.54 * s) * (1 - fly), air)
        arms[i].rotation.x = -s * stride * run * 0.96
        arms[i].rotation.z = s * (0.16 + air * (1 + 0.2 * fly))
        wings[i].visible = fly > 0.01
        wings[i].scale.setScalar(fly)
        wings[i].rotation.set(0.92, 0, s * (0.091 * sin(t * 6) - 0.2 * bank))
      }
      tail.forEach((n, i) => {
        n.rotation.x = i === 0 ? 0.24 + fly * 1.26 : -0.14 + 0.047 * sin(t * 5 - i * 0.64)
        n.rotation.y = i === 0 ? (intro ? 1.05 : 0.43) + 0.32 * sin(t * 3) : 0.071 * sin(t * 4.5 - i * 0.51)
      })
      ribbon.forEach((n, i) => {
        n.rotation.x = i === 0 ? 0.69 * (1 - run) + fly * 0.55 : 0.14 * sin(t * 8 - i * 0.61)
        n.rotation.y = i === 0 ? -0.51 : 0.114 * sin(t * 6 - i)
      })
      prize.visible = stolen
    },
  }
}
