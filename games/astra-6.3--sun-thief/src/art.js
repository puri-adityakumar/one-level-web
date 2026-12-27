import * as T from 'three'
export const { PI, sin, cos, abs, sqrt, pow, min, max, atan2 } = Math,
  TAU = PI * 2
export const mix = (a, b, t) => a + (b - a) * t,
  clamp = (x, a = 0, b = 1) => max(a, min(x, b))
export const smooth = (x) => ((x = clamp(x)), x * x * (3 - 2 * x))
let seed = 815
export function rand(a = 0, b = 1) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return mix(a, b, seed / 4294967296)
}
export const pick = (a) => a[Math.floor(rand(0, a.length))]
export const v = (x, y, z) => new T.Vector3(x, y, z)
export function group(parent, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  parent?.add(g)
  g.position.set(x, y, z)
  return g
}
export const uni = { night: { value: 0 }, time: { value: 0 }, flare: { value: 0 } }
const vert = `
attribute vec3 color;
varying vec3 paint;
varying float mistFactor;
uniform float night;
uniform float flare;
void main(){
 #ifdef USE_INSTANCING
 vec4 wp=modelMatrix*instanceMatrix*vec4(position,1.);
 #else
 vec4 wp=modelMatrix*vec4(position,1.);
 #endif
 vec3 N=normalize(mat3(modelMatrix)*normal);
 vec3 V=normalize(cameraPosition-wp.xyz);
 vec3 L=normalize(vec3(-.6,.92,.38));
 float k=dot(N,L);
 float lit=smoothstep(-.18,.22,k)*.34+max(0.,k)*.34;
 vec3 light=vec3(.44,.46,.63)+vec3(.14,.15,.14)*N.y+vec3(.64,.55,.39)*lit;
 float rim=clamp(1.-dot(V,N),0.,1.);
 rim=rim*rim*rim;
 vec3 sun=vec3(1.,.72,.39)*rim*max(k,0.)*.32;
 vec3 moon=vec3(.26,.27,.52)+vec3(.07,.08,.16)*N.y+vec3(.25,.24,.32)*lit;
 vec3 edge=vec3(.18,.36,.7)*rim*max(N.y+.3,0.);
 paint=color*mix(light,moon,night)+mix(sun,edge,night);
 #ifdef BRIGHT
 paint=color;
 #endif
 #ifdef CLOUD
 paint=mix(mix(vec3(.72,.77,.90),vec3(1.,.966,.887),N.y*.72+.36),mix(vec3(.109,.103,.282),vec3(.406,.46,.80),N.y*.65+.39),night);
 #endif
 #ifdef HERO
 paint=color*mix(light,light*vec3(.94,.86,.95),night)+mix(sun,edge*.45,night);
 #endif
 vec3 pos=wp.xyz-cameraPosition;
 float mist=max(length(pos)-9.,0.)*.009+max(0.,-pos.y-8.)*.024;
 mistFactor=1.-exp(-mist*sqrt(.16+mist));
 gl_Position=projectionMatrix*viewMatrix*wp;
}`
const frag = `
varying vec3 paint;
varying float mistFactor;
uniform float night;
uniform float flare;
void main(){
 float amount=mistFactor;
 vec3 fog=mix(vec3(.845,.921,.968),vec3(.28,.32,.62),night);
 vec3 col=mix(paint,fog,amount*.96);
 #ifdef BRIGHT
 col=mix(paint,fog,min(.28,amount*.36));
 #endif
 gl_FragColor=vec4(col+flare*vec3(1.,.78,.52),1.);
}`
const materials = {}
function material(key) {
  return (materials[key] ??= new T.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: uni,
    defines: { [key]: 1 },
    side: T.DoubleSide,
  }))
}
const shapes = new Map(),
  get = (key, cb) => {
    if (!shapes.has(key)) {
      let g = cb()
      if (g.index) g = g.toNonIndexed()
      shapes.set(key, g)
    }
    return shapes.get(key)
  }
const cube = get('box', () => new T.BoxGeometry()),
  q = new T.Quaternion(),
  mat = new T.Matrix4(),
  norm = new T.Matrix3(),
  tmp = v(),
  up = v(0, 1, 0)
const colors = new Map()
export function rgb(c) {
  if (Array.isArray(c)) return c
  if (!colors.has(c)) {
    let n = typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c
    colors.set(c, [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255])
  }
  return colors.get(c)
}
export const shade = (c, t) => rgb(c).map((k) => k * t)
export class Art {
  constructor() {
    this.p = []
    this.n = []
    this.c = []
  }
  geo(g, c, x, y, z, w, h, d, r = 0, ry = 0, rz = 0) {
    const { position: P, normal: N } = g.attributes
    mat.compose(v(x, y, z), r.isQuaternion ? r : q.setFromEuler(new T.Euler(r, ry, rz, 'YXZ')), v(w, h, d))
    norm.getNormalMatrix(mat)
    c = rgb(c)
    for (let i = 0; i < P.count; i++) {
      tmp.fromBufferAttribute(P, i).applyMatrix4(mat)
      this.p.push(tmp.x, tmp.y, tmp.z)
      tmp.fromBufferAttribute(N, i).applyMatrix3(norm).normalize()
      this.n.push(tmp.x, tmp.y, tmp.z)
      this.c.push(...c)
    }
    return this
  }
  box(c, x, y, z, w, h, d, ...r) {
    return this.geo(cube, c, x, y, z, w, h, d, ...r)
  }
  ball(c, x, y, z, w, h = w, d = w, detail = 0, ...r) {
    return this.geo(
      get('i' + detail, () => new T.IcosahedronGeometry(1, detail)),
      c,
      x,
      y,
      z,
      w,
      h,
      d,
      ...r,
    )
  }
  cyl(c, x, y, z, a, b, h, n = 10, ...r) {
    let t = Math.round((1000 * a) / (a + b)) / 1000
    return this.geo(
      get('c' + n + '-' + t, () => new T.CylinderGeometry(t, 1 - t, 1, n)),
      c,
      x,
      y,
      z,
      a + b,
      h,
      a + b,
      ...r,
    )
  }
  ring(c, x, y, z, R, r, n = 32, ...rot) {
    return this.geo(
      get('r' + n + '-' + r / R, () => new T.TorusGeometry(1, r / R, 4, n)),
      c,
      x,
      y,
      z,
      R,
      R,
      R,
      ...rot,
    )
  }
  line(c, a, b, w, h = w, n = 7) {
    let dir = v(...b).sub(v(...a)),
      l = dir.length()
    return this.cyl(
      c,
      (a[0] + b[0]) / 2,
      (a[1] + b[1]) / 2,
      (a[2] + b[2]) / 2,
      h,
      w,
      l,
      n,
      q.setFromUnitVectors(up, dir.normalize()),
    )
  }
  tri(c, a, b, d) {
    const k = v(...b)
      .sub(v(...a))
      .cross(v(...d).sub(v(...a)))
      .normalize()
    this.p.push(...a, ...b, ...d)
    for (let i = 0; i < 3; i++) {
      this.c.push(...rgb(c))
      this.n.push(k.x, k.y, k.z)
    }
    return this
  }
  quad(c, a, b, d, e) {
    this.tri(c, a, b, d)
    this.tri(c, a, d, e)
    return this
  }
  mesh(parent, key = 'WORLD', x = 0, y = 0, z = 0) {
    const g = new T.BufferGeometry()
    for (let [name, data] of [
      ['position', this.p],
      ['color', this.c],
      ['normal', this.n],
    ])
      g.setAttribute(name, new T.Float32BufferAttribute(data, 3))
    const o = new T.Mesh(g, typeof key === 'string' ? material(key) : key)
    parent?.add(o)
    o.position.set(x, y, z)
    return o
  }
}
function radial(stops) {
  const cvs = document.createElement('canvas')
  cvs.width = cvs.height = 128
  let ctx = cvs.getContext('2d'),
    g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  stops.forEach(([i, a]) => g.addColorStop(i, 'rgba(255,255,255,' + a + ')'))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  return new T.CanvasTexture(cvs)
}
const glowMap = radial([
    [0, 1],
    [0.15, 0.72],
    [0.38, 0.28],
    [0.7, 0.065],
    [1, 0],
  ]),
  shadowMap = radial([
    [0, 1],
    [0.6, 0.8],
    [1, 0],
  ])
export function glow(p, c, x, y, z, size, opacity = 0.7) {
  const o = new T.Sprite(
    new T.SpriteMaterial({
      map: glowMap,
      color: c,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      opacity,
    }),
  )
  p.add(o)
  o.position.set(x, y, z)
  o.scale.setScalar(size)
  return o
}
const shadowMat = new T.MeshBasicMaterial({
    map: shadowMap,
    color: 0x201632,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  }),
  plane = new T.PlaneGeometry()
export function shadow(p, x, y, z, w, d) {
  const o = new T.Mesh(plane, shadowMat)
  p.add(o)
  o.rotation.x = -PI / 2
  o.position.set(x, y + 0.022, z)
  o.scale.set(w, d, 1)
  return o
}
export function sky(scene) {
  const obj = new T.Mesh(
    new T.SphereGeometry(450, 36, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: uni,
      vertexShader: `
 varying vec3 dir;
 void main(){dir=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}`,
      fragmentShader: `
 uniform float night;
 uniform float flare;
 varying vec3 dir;
 void main(){
 vec3 p=normalize(dir);
 float u=clamp(p.y,0.,1.);
 vec3 day=mix(vec3(.66,.81,.953),vec3(.985,.926,.81),smoothstep(-.6,-.005,p.y));
 day=mix(day,vec3(.39,.809,.90),smoothstep(-.06,.21,p.y));
 day=mix(day,vec3(.095,.49,.82),smoothstep(.13,.66,u));
 vec3 dark=mix(vec3(.12,.166,.395),vec3(.53,.356,.628),smoothstep(-.61,-.13,p.y));
 dark=mix(dark,vec3(.128,.143,.357),smoothstep(-.15,.19,p.y));
 dark=mix(dark,vec3(.032,.037,.15),smoothstep(.1,.56,u));
 vec3 cell=floor(p*255.);
 float stars=fract(sin(dot(cell,vec3(46.12,77.39,9.35)))*674.17);
 dark+=smoothstep(.993,1.,stars)*(1.-smoothstep(.08,.49,length(fract(p*255.)-.5)))*smoothstep(-.04,.15,p.y);
 float m=length(p-normalize(vec3(-.354,.125,1.)));
 dark+=vec3(.50,.86,1.)*(.35*exp(-m*8.)+1.-smoothstep(.073,.074,m));
 gl_FragColor=vec4(mix(day,dark,night)+flare*vec3(1.,.78,.52),1.);
 }`,
    }),
  )
  obj.frustumCulled = false
  obj.renderOrder = 5
  scene.add(obj)
}

// Sunlight is fixed during the climb. Project the nearby geometry once, then
// carry the resulting silhouette with its platform as the sky caves in.
export function bakeShade(parent, width, depth, casters) {
  const mask = document.createElement('canvas')
  mask.width = Math.round(width * 24)
  mask.height = Math.round(depth * 24)
  const ctx = mask.getContext('2d')
  ctx.translate(mask.width / 2, mask.height / 2)
  ctx.scale(24, 24)
  ctx.fillStyle = '#221448'
  for (const [art, dz] of casters) {
    const points = art.p
    for (let i = 0; i < points.length; i += 9) {
      if (Math.max(points[i + 1], points[i + 4], points[i + 7]) < 0.36) continue
      ctx.beginPath()
      for (let j = i; j < i + 9; j += 3) {
        const h = points[j + 1]
        ctx.lineTo(points[j] + 0.65 * h, points[j + 2] - 0.41 * h + dz)
      }
      ctx.fill()
    }
  }
  const dye = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(mask),
    color: 0xffffff,
    transparent: true,
    depthWrite: false,
    opacity: 0.198,
  })
  const o = new T.Mesh(plane, dye)
  parent.add(o)
  o.rotation.x = -PI / 2
  o.position.y = 0.023
  o.scale.set(width, depth, 1)
}
