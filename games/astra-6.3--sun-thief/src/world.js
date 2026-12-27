import { Art, group, glow, shadow, sky, bakeShade, rand, pick, abs, sin, cos, PI, TAU } from './art.js'
import { route, seals, gates, glideY } from './course.js'
const red = 0xea4123,
  dark = 0x34273a,
  verm = 0xff6432,
  gold = 0xffbc44,
  pale = 0xffecaa,
  ink = 0x16354a,
  aqua = 0x1d6473
const both = [-1, 1],
  stones = [0x536274, 0x57596c, 0x484860, 0x39485b, 0x6d6d79],
  grass = [0x99bf4b, 0x86ad43, 0xafcc53, 0x619847]
function cliff(a, x, y, z, r, h, detail = 1) {
  a.cyl(0x405064, x, y - h * 0.5, z, r * 0.91, r * 0.18, h, 8)
  const n = detail ? 11 : 6
  for (let i = 0; i < n; i++) {
    const t = (i * TAU) / n,
      w = rand(0.22, 0.47) * r,
      b = rand(0.38, 1) * h
    a.cyl(
      pick(stones),
      x + cos(t) * r * 0.67,
      y - b * 0.5 - 0.1,
      z + sin(t) * r * 0.67,
      w,
      w * 0.43,
      b,
      5,
      rand(-0.12, 0.12),
      t,
      rand(-0.12, 0.12),
    )
    if (detail) a.ball(0x598550, x + cos(t) * r * 0.81, y - 0.2, z + sin(t) * r * 0.81, w, 0.17 * r, w)
  }
  a.cyl(0x7cab51, x, y, z, r, r * 0.94, 0.48, 10)
}
function tree(a, x, y, z, k = 1, pine = false) {
  const trunk = 0x4b2b33,
    leaf = pine ? [0x12616a, 0x177177, 0x2b8875, 0x58a262] : [0xcf2523, 0xef361f, 0xff5920, 0xff8e1b]
  const pt = (i, j, l) => [x + i * k, y + j * k, z + l * k]
  const b = pt(0.34, 1.36, 0.15)
  a.line(trunk, pt(0, -0.16, 0), b, 0.35 * k, 0.24 * k)
  a.line(trunk, b, pt(-0.26, 3.74, 0), 0.25 * k, 0.1 * k)
  for (let i = 0; i < 5; i++) {
    const t = i * 2.4 + 0.2,
      r = i === 4 ? 0 : rand(1.1, 1.75),
      p = pt(cos(t) * r, 2.15 + i * 0.53, sin(t) * r),
      size = (i === 4 ? 1.52 : 1.26) * k
    a.line(trunk, b, p, 0.17 * k, 0.07 * k)
    a.ball(leaf[0], ...p, size * 1.16, size * 0.49, size)
    for (let j = 0; j < 3; j++) {
      const m = (j * TAU) / 3
      a.ball(
        leaf[i > 2 ? 2 : 1],
        p[0] + cos(m) * 0.67 * size,
        p[1] + 0.19 * size,
        p[2] + sin(m) * 0.63 * size,
        size * 0.76,
        size * 0.48,
        size * 0.74,
      )
    }
    a.ball(
      leaf[i >= 3 ? 3 : 2],
      p[0] - 0.25 * size,
      p[1] + size * 0.48,
      p[2],
      size * 1.16,
      0.54 * size,
      size * 0.92,
      1,
    )
  }
}
function roof(a, x, y, z, w, d, h, detail = true) {
  // Tiled eaves sweep up at the four corners.
  for (let i = 0; i < 4; i++) {
    const along = i % 2 === 0,
      sign = i < 2 ? 1 : -1,
      W = (along ? w : d) / 2,
      D = (along ? d : w) / 2
    function pt(t, f, off = 0) {
      const u = t * W * (1 - f * 0.62),
        k = D * sign * (1 - f * 0.62)
      return [
        x + (along ? u : k),
        y + off + h * (f * f * 0.7 + f * 0.3 + Math.pow(abs(t), 4) * 0.24 * (1 - f)),
        z + (along ? k : u),
      ]
    }
    const n = detail ? 8 : 4
    for (let j = 0; j < n; j++) {
      const l = (j / n) * 2 - 1,
        r = l + 2 / n
      for (let m = 0; m < (detail ? 2 : 1); m++) {
        const f = m / 2,
          g = f + (detail ? 0.5 : 1)
        let ps = [pt(l, f), pt(r, f), pt(r, g), pt(l, g)]
        if ((along ? 1 : -1) * sign < 0) ps.reverse()
        a.quad(j % 2 ? 0x1d4b60 : 0x22566a, ...ps)
        if (detail)
          a.quad(
            0x327186,
            pt(l, f, 0.024),
            pt(l, g, 0.024),
            pt(l + 0.024, g, 0.024),
            pt(l + 0.024, f, 0.024),
          )
      }
      a.quad(ink, pt(l, 0), pt(r, 0), pt(r, 0, -0.19), pt(l, 0, -0.19))
      a.quad(gold, pt(l, 0, -0.19), pt(r, 0, -0.19), pt(r, 0, -0.28), pt(l, 0, -0.28))
    }
    a.ball(gold, ...pt(1, 0), 0.15, 0.31, 0.15)
  }
  a.box(ink, x, y + h - 0.08, z, w * 0.4, 0.16, d * 0.4)
}
function tower(a, x, y, z, w, floors, detail = false) {
  for (let i = 0; i < floors; i++) {
    let r = w * (1 - i * 0.09),
      h = r * 0.45
    a.box(dark, x, y + h * 0.48, z, r * 0.56, h, r * 0.56)
    a.box(i % 2 ? 0xff9a43 : 0xe56c3d, x, y + h * 0.56, z, r * 0.58, h * 0.55, r * 0.58)
    for (let s of both)
      for (let j = -1; j <= 1; j += detail ? 1 : 2) {
        a.box(red, x + r * 0.31 * s, y + h / 2, z + r * 0.29 * j, 0.09 * r, h, 0.05 * r)
        a.box(red, x + r * 0.29 * j, y + h / 2, z + r * 0.31 * s, 0.05 * r, h, 0.09 * r)
      }
    a.box(0x992b27, x, y + h * 0.88, z, r * 0.84, h * 0.16, r * 0.84)
    roof(a, x, y + h, z, r, r, h * 0.72, detail)
    y += h * 1.62
  }
  a.cyl(dark, x, y + w * 0.31, z, 0.04, w * 0.13, w * 0.76, 8)
  for (let i = 0; i < 5; i += 2)
    a.cyl(gold, x, y + w * (0.13 + i * 0.086), z, w * (0.084 - 0.008 * i), w * 0.035, w * 0.045)
  a.ball(gold, x, y + w * 0.7, z, 0.16, 0.28, 0.16)
}
function lamp(a, b, x, y, z, k = 1) {
  const bar = (c, h, t, r) => a.cyl(c, x, y + h * k, z, r * k, r * k, t * k, 6)
  bar(dark, -0.36, 0.55, 0.045)
  bar(gold, -0.68, 0.34, 0.08)
  a.ball(red, x, y, z, 0.38 * k, 0.5 * k, 0.38 * k, 1)
  b.cyl(0xffce63, x, y, z, 0.39 * k, 0.39 * k, 0.33 * k, 10)
  for (let s of both) {
    bar(dark, s * 0.46, 0.12, 0.24)
    bar(gold, s * 0.38, 0.05, 0.26)
  }
}
function gate(a, b, x, y, z, k) {
  function beam(c, h, l, t, w) {
    a.box(c, x, y + h * k, z, l * k, t * k, w * k)
  }
  for (let s of both) {
    let u = x + s * 3.35 * k
    a.cyl(red, u, y + 3.18 * k, z, 0.25 * k, 0.35 * k, 6.36 * k, 10, 0, 0, s * 0.04)
    for (let [h, r, t, c] of [
      [0.35, 0.5, 0.7, ink],
      [0.78, 0.416, 0.14, gold],
      [4.8, 0.35, 0.16, dark],
      [5.95, 0.46, 0.32, dark],
      [5.76, 0.36, 0.09, gold],
    ])
      a.cyl(c, u + (3.18 - h) * k * s * 0.04, y + h * k, z, r * k, r * k, t * k, 10)
    a.box(verm, x + s * 4.15 * k, y + 6.48 * k, z, 2.25 * k, 0.42 * k, 0.65 * k, 0, 0, s * 0.17)
    a.box(ink, x + s * 4.18 * k, y + 6.78 * k, z, 2.33 * k, 0.23 * k, 0.83 * k, 0, 0, s * 0.17)
    a.box(gold, x + s * 5.24 * k, y + 6.85 * k, z, 0.12 * k, 0.49 * k, 0.86 * k, 0, 0, s * 0.17)
    a.line(dark, [x + s * 4 * k, y + 5.18 * k, z], [x + s * 4 * k, y + 4.2 * k, z], 0.035 * k)
    lamp(a, b, x + s * 4 * k, y + 4.08 * k, z, 1.13 * k)
  }
  beam(red, 5.12, 9, 0.31, 0.34)
  beam(red, 6.3, 6.42, 0.45, 0.66)
  beam(ink, 6.6, 6.46, 0.22, 0.84)
  beam(gold, 5.72, 0.96, 1.28, 0.69)
  beam(ink, 5.72, 0.82, 1.14, 0.72)
  for (let s of both) a.ring(gold, x, y + 5.72 * k, z + s * 0.38 * k, 0.245 * k, 0.065 * k, 12)
  let prev
  for (let i = -8; i <= 8; i++) {
    let p = [x + 0.39 * i * k, y + (4.33 + i * i * 0.01) * k, z]
    if (prev) a.line(0xbd7936, prev, p, 0.049 * k, 0.049 * k, 5)
    if (i % 3 === 0)
      for (let t = 0; t < 3; t++)
        a.box(
          0xfff6d7,
          p[0] + 0.08 * (t % 2) * k,
          p[1] - (0.095 + 0.124 * t) * k,
          z,
          0.147 * k,
          0.205 * k,
          0.024 * k,
          0,
          0,
          -0.3,
        )
    prev = p
  }
}
function rails(a, x, y, z, d) {
  a.box(red, x, y + 0.63, z, 0.136, 0.15, d)
  a.box(0x9c3024, x, y + 0.32, z, 0.085, 0.097, d)
  const n = Math.ceil(d / 2)
  for (let i = 0; i <= n; i++) {
    const u = z + d * (i / n - 0.5)
    a.box(red, x, y + 0.33, u, 0.22, 0.96, 0.22)
    a.box(dark, x, y + 0.82, u, 0.27, 0.11, 0.27)
    a.ball(gold, x, y + 0.94, u, 0.102, 0.17, 0.102)
  }
}
function buildPad(p) {
  const { w, d, type, i } = p,
    a = new Art(),
    b = new Art(),
    g = p.near,
    x = w / 2,
    z = d / 2
  const casters = [[a, 0]]
  if (type === 'bridge') {
    a.box(0x562a2e, 0, -0.36, 0, w - 0.3, 0.48, d)
    for (let j = 0; j < 10; j++)
      a.box(j % 2 ? 0xd65532 : 0xe26a3b, 0, -0.113, d * (j / 10 - 0.45), w, 0.225, d / 10 - 0.026)
    for (let s of both) {
      a.box(gold, s * (x - 0.62), 0.006, 0, 0.051, 0.02, d)
      rails(a, s * (x - 0.14), 0, 0, d - 0.32)
      for (let u of both) lamp(a, b, s * (x - 0.18), -1.04, u * (z - 0.35), 0.86)
    }
  } else if (type === 'roof') {
    a.box(0x71302a, 0, -2.28, 0, w * 0.67, 2.7, d * 0.67)
    for (let m = -2; m <= 2; m++) a.box(0xffb458, m * w * 0.135, -2.55, 0, w * 0.08, 1.12, d * 0.69)
    roof(a, 0, -1.54, 0, w + 0.5, d + 0.5, 1.36)
    a.box(ink, 0, -0.56, 0, w, 1, d)
    a.box(gold, 0, -0.25, 0, w + 0.08, 0.078, d + 0.08)
    for (let j = 0; j < 16; j++) {
      let u = w * (j / 16 - 0.46875)
      a.box(j % 2 ? aqua : 0x246378, u, -0.092, 0, w / 16, 0.18, d)
      a.line(0x32808c, [u, 0.006, z], [u, 0.006, -z], 0.064, 0.064, 6)
    }
    for (let s of both) a.box(gold, 0, 0.018, s * (z - 0.23), w, 0.055, 0.078)
  } else {
    cliff(a, 0, -0.99, 0, (w + d) * 0.247, rand(7, 15))
    a.box(0x524b59, 0, -0.84, 0, w - 0.2, 1.15, d - 0.2)
    a.box(0x778b41, 0, -0.3, 0, w, 0.47, d)
    a.box(0xa8c952, 0, -0.1, 0, w, 0.16, d)
    let width = type === 'rock' ? w * 0.61 : 5.8,
      n = Math.round(d / 1.24)
    for (let j = 0; j < n; j++)
      for (let k = -1; k <= 1; k++) {
        let u = (k * width) / 3
        a.box(
          pick([0xe9c399, 0xfadbaa, 0xf3d5ac, 0xefcc9f]),
          u,
          -0.069,
          d * ((j + 0.5) / n - 0.5),
          width / 3 - 0.035,
          0.14,
          d / n - 0.043,
        )
      }
    for (let s of both) {
      for (let j = 0; j < 9; j++)
        a.box(
          pick(stones),
          w * ((j + 0.5) / 9 - 0.5),
          -0.61,
          s * (z - 0.07),
          w / 9 - 0.05,
          rand(0.39, 0.7),
          0.28,
        )
      for (let j = 0; j < d * 4; j++) {
        let u = s * rand(width / 2 + 0.15, x),
          l = rand(-z, z)
        if (j % 4 === 0) a.ball(pick(grass), u, -0.03, l, rand(0.3, 0.7), rand(0.12, 0.42), 0.52)
        for (let t = -1; t <= 1; t++)
          a.tri(
            pick(grass),
            [u - 0.102, 0.002, l],
            [u + 0.102, 0.002, l],
            [u + t * 0.22, rand(0.16, 0.54), l + 0.12],
          )
        if (j % 3 === 0) a.ball(j % 2 ? 0xfff7c1 : 0xff9933, u, 0.29, l, 0.096)
      }
      if (type !== 'rock') {
        tree(
          a,
          s * (x - 0.28),
          0,
          s * (type === 'home' ? -2.6 : 2.1),
          type === 'home' ? 1.38 : 1.07,
          s === 1 && i > 0,
        )
        shadow(g, s * (x - 1.46), 0.01, s * (type === 'home' ? -2.6 : 2.1), 2.9, 3.55)
        rails(a, s * (x - 1.76), 0, 0, d * 0.88)
        for (let t of both) {
          let u = s * (x - 2.28),
            l = t * (z - 1)
          a.box(ink, u, 0.56, l, 0.37, 1.15, 0.37)
          b.box(0xffdc83, u, 1.39, l, 0.62, 0.66, 0.62)
          a.cyl(ink, u, 1.82, l, 0.12, 0.71, 0.36, 4, 0, PI / 4)
          a.ball(gold, u, 2.1, l, 0.12, 0.24, 0.12)
          shadow(g, u, 0.01, l, 1.46, 1.46)
        }
      }
    }
    if (p.save) {
      const r = new Art(),
        l = new Art()
      p.arch = group(g, 0, 0, type === 'home' ? -3.46 : 0)
      gate(r, l, 0, 0, 0, type === 'home' ? 1.16 : 1)
      r.mesh(p.arch)
      l.mesh(p.arch, 'BRIGHT')
      casters.push([r, p.arch.position.z])
    }
    if (type === 'summit') {
      gate(a, b, 0, 0, -4.7, 1.48)
      for (let j = 0; j < 3; j++)
        a.cyl([ink, red, gold][j], 0, 0.12 + j * 0.24, 0, 2.7 - j * 0.38, 2.7 - j * 0.38, 0.24, 12)
      a.cyl(dark, 0, 0.77, 0, 1.83, 1.83, 0.09, 12)
    }
  }
  if (type !== 'home') {
    for (let s of both) a.box(gold, s * 0.235, 0.074, -z + 0.52, 0.58, 0.045, 0.114, 0, -s * 0.51)
  }
  a.mesh(g)
  b.p.length && b.mesh(g, 'BRIGHT')
  if (type !== 'roof') bakeShade(g, w, d, casters)
}
// Distant outlines keep the landmarks readable without individual tiles and lanterns.
function distantPad(p) {
  const { w, d, type } = p,
    a = new Art(),
    g = (p.far = group(p.g))
  a.box(type === 'bridge' ? 0xde5030 : type === 'roof' ? 0x206074 : 0x9abb52, 0, -0.35, 0, w, 0.7, d)
  if (type === 'roof') {
    a.cyl(0x923829, 0, -1.9, 0, w * 0.48, w * 0.48, 2.8, 4, 0, PI / 4)
    a.box(ink, 0, -1.13, 0, w + 0.8, 0.65, d + 0.67)
  } else if (type === 'bridge') {
    for (let s of both) a.box(red, s * (w * 0.5 - 0.12), 0.56, 0, 0.15, 0.22, d)
  } else {
    a.cyl(0x525161, 0, -5.7, 0, w * 0.57, 0.74, 10.5, 6)
    a.box(0xeac18a, 0, -0.06, 0, w * 0.54, 0.15, d)
    if (p.arch || type === 'summit') {
      for (let s of both) {
        const h = type === 'summit' ? 8 : 6,
          u = s * w * 0.25
        a.box(red, u, h * 0.5, 0, 0.5, h, 0.5)
        a.ball(s > 0 ? 0x126970 : 0xea471b, s * (w * 0.5 - 0.6), 3.4, s * 2, 2.84, 2, 2)
        a.box(dark, s * (w * 0.5 - 0.6), 1.29, s * 2, 0.42, 2.84, 0.43)
        a.box(ink, s * 3.71, h + 0.27, 0, 2.7, 0.32, 1, 0, 0, s * 0.16)
      }
      const y = type === 'summit' ? 8 : 6
      a.box(ink, 0, y + 0.12, 0, 6, 0.34, 0.88)
      a.box(red, 0, y - 0.21, 0, 9, 0.4, 0.64)
      a.box(red, 0, y - 1.32, 0, 8.4, 0.29, 0.4)
    }
  }
  a.mesh(g)
}
function backdrop(scene, cheap) {
  for (let j = 0; j < 2; j++)
    for (let s of both) {
      let a = new Art()
      for (let i = 0; i < 9; i++) {
        let x = rand(53, 128) * s,
          z = rand(-315, 127),
          y = rand(-23, 18)
        let w = rand(9, 29)
        a.cyl(
          pick([0x347083, 0x215277, 0x336280]),
          x,
          y - 41,
          z,
          w * 0.2,
          w,
          82,
          7,
          rand(-0.14, 0.14),
          0,
          rand(-0.14, 0.14),
        )
        a.ball(0x397886, x, y - 6, z, w * 0.37, 8, w * 0.39)
      }
      a.mesh(scene)
    }
  for (let s of both)
    for (let j = -2; j < 12; j += 2) {
      let a = new Art(),
        z = -(j * 21 + rand(-4, 4) + (s > 0 ? 17 : 0)),
        x = s * rand(24, 39),
        r = rand(4.3, 8),
        y = -12 + rand(-4, 12) - z * 0.15
      if (j === 0 || j === 10) y += 7
      cliff(a, x, y, z, r, rand(16, 32), 0)
      if ((j + (s === 1 ? 1 : 0)) % 3 === 0) tower(a, x, y, z, r * 1.29, j % 2 ? 4 : 3)
      else {
        a.line(0x532637, [x, y, z], [x, y + 6, z], 0.52, 0.24)
        for (let i = 0; i < 4; i++)
          a.ball(0x257671, x + cos(i * 2) * 1.8, y + 3 + i * 1.26, z + sin(i * 2), 3.85, 1.59, 3.15)
      }
      for (let i = 0; i < 3; i++)
        a.ball(0x237866, x + rand(-0.69, 0.69) * r, y + 0.35, z + pick(both) * 0.63 * r, 1.65, 1.37, 1.32)
      a.mesh(scene)
      const b = new Art()
      b.cyl(0x475b70, x, y - 12, z, r, r * 0.18, 24, 6)
      b.cyl(0x729042, x, y, z, r, r, 0.33, 7)
      if ((j + (s === 1 ? 1 : 0)) % 3 === 0) {
        for (let i = 0; i < 4; i++) {
          let w = r * (1.2 - i * 0.135)
          b.box(0xb53b26, x, y + r * (0.2 + i * 0.55), z, w * 0.56, r * 0.45, w * 0.56)
          b.cyl(ink, x, y + r * (0.49 + i * 0.55), z, w * 0.27, w * 0.86, r * 0.27, 4, 0, PI / 4)
        }
        b.cyl(gold, x, y + r * 2.35, z, 0.08, 0.58, r * 0.75, 5)
      } else
        for (let i = 0; i < 4; i++)
          b.ball(0x257671, x + cos(i * 2) * 1.8, y + 3 + i * 1.26, z + sin(i * 2), 3.85, 1.59, 3.15)
      b.mesh(cheap)
    }
  for (let j = 0; j < 2; j++) {
    const a = new Art()
    for (let i = 0; i < 61; i++) {
      let x = rand(-86, 86),
        z = rand(-270, 65),
        y = -21 - z * 0.15 + rand(-5, 5),
        r = rand(5, 15)
      if (j) {
        x = pick(both) * rand(48, 115)
        y = rand(13, 65)
        if (i > 13) break
      }
      const cloud = 0xfff7e4
      a.ball(cloud, x, y, z, r * 2, r * 0.32, r)
      for (let t = 0; t < 3; t++) {
        let q = rand(0.43, 0.91) * r
        a.ball(cloud, x + r * (t - 1) * 0.82, y + 0.23 * r, z + rand(-3, 3), q, q * rand(0.56, 1), q, 0)
      }
    }
    const full = a.mesh(scene, 'CLOUD')
    const l = full.clone()
    l.geometry = full.geometry.clone()
    l.geometry.setDrawRange(0, Math.floor(l.geometry.attributes.position.count / 240 / 2) * 240)
    cheap.add(l)
  }
  for (const s of both) {
    let a = new Art()
    cliff(a, s * 12, 26, -196, 6, 43)
    tower(a, s * 12, 26, -196, 9, 4, true)
    cliff(a, s * 14, -6, 8, 7, 25)
    tower(a, s * 14, -6, 8, 8, 4)
    a.mesh(scene)
    const b = new Art()
    b.cyl(0x505665, s * 12, 4, -196, 6, 2, 44, 7)
    for (let i = 0; i < 4; i++) {
      let w = 10 - i * 1.32
      b.box(red, s * 12, 28 + 5 * i, -196, w * 0.6, 5, w * 0.6)
      b.cyl(ink, s * 12, 30 + 5 * i, -196, w * 0.15, w * 0.82, 2.43, 4, 0, PI / 4)
    }
    b.mesh(cheap)
  }
}
function makeSeal(p) {
  const a = new Art(),
    g = (p.seal = group(p.g, p.coin, 1.14, 0))
  a.ring(0xff9827, 0, 0, 0, 0.427, 0.119, 12)
  for (let s of both) {
    a.ring(0xffed79, 0, 0, 0.075 * s, 0.431, 0.056, 12)
    a.box(0xffdf4b, 0, 0, 0.06 * s, 0.36, 0.36, 0.1, 0, 0, PI / 4)
  }
  a.mesh(g, 'BRIGHT')
  glow(g, 0xffae1a, 0, 0, 0, 2.61, 0.72)
  p.coinShadow = shadow(p.g, p.coin, 0.081, 0, 1, 0.65)
}
function makeSun(scene) {
  let g = group(scene, 0, 31, -190),
    a = new Art()
  a.ball(0xfffbca, 0, 0, 0, 1.38, 1.38, 1.38, 3)
  a.ring(0xffb51e, 0, 0, 0, 1.55, 0.096, 48)
  for (let i = 0; i < 16; i++) {
    const t = (i * TAU) / 16
    a.ball(
      i % 2 ? 0xffc81e : 0xffe553,
      2.16 * cos(t),
      2.16 * sin(t),
      0,
      i % 2 ? 0.4 : 0.67,
      0.17,
      0.17,
      0,
      0,
      0,
      t,
    )
  }
  a.ring(0xffd03d, 0, 0, 0, 3, 0.028, 64)
  a.mesh(g, 'BRIGHT')
  glow(g, 0xffab0c, 0, 0, 0.9, 15, 0.67)
  glow(g, 0xff9d00, 0, 0, 1, 7, 0.55)
  return g
}
function makeRing(p, scene) {
  let g = (p.g = group(scene, -p.x, glideY(p.s) + p.h, -p.s)),
    a = new Art()
  a.ring(0xff9926, 0, 0, 0, 3.06, 0.165, 48)
  a.ring(0xfff7ac, 0, 0, -0.02, 3, 0.104, 48)
  a.ring(0xffdb67, 0, 0, 0, 3.4, 0.032, 48)
  for (let i = 0; i < 12; i++) {
    let t = (i * PI) / 6
    a.ball(0xffec68, 3.45 * cos(t), 3.45 * sin(t), 0, i % 3 ? 0.21 : 0.54, 0.163, 0.16, 0, 0, 0, t)
    if (i % 3 === 0) glow(g, 0xffa217, 3 * cos(t), 3 * sin(t), 0, 3, 0.8)
  }
  a.mesh(g, 'BRIGHT')
  g.rotation.x = -0.15
  p.lock = new Art().ring(0x6afff1, 0, 0, -0.08, 2.83, 0.14, 36).mesh(g, 'BRIGHT')
  glow(p.lock, 0x05ffdb, 0, 0, -0.22, 8, 0.43)
}
export function world(scene) {
  sky(scene)
  const full = group(scene),
    cheap = group(scene)
  backdrop(full, cheap)
  for (let p of route) {
    p.g = group(scene, p.x, p.y, -p.s)
    p.near = group(p.g)
    buildPad(p)
    distantPad(p)
    if (p.coin != null) makeSeal(p)
  }
  for (let p of gates) makeRing(p, scene)
  let exit = group(scene, 0, 3.6, 4),
    a = new Art()
  for (let j = 0; j < 4; j++) a.ring(0x80fff5, 0, 0, j * 0.6, 5.3 - j * 0.68, 0.088, 48)
  a.mesh(exit, 'BRIGHT')
  glow(exit, 0x40cfff, 0, 0, 1, 24, 1)
  return { sun: makeSun(scene), exit, full, cheap }
}
