// x, distance along ridge, altitude, width, length, surface, seal offset
export const route = [
  [0, 0, 0, 16, 12, 'home'],
  [0, 14, 1, 7, 9, 'bridge', 0],
  [-3, 23, 2, 8, 7, 'rock', -1.4],
  [1, 35, 4.5, 9, 8, 'roof', 1],
  [5, 46, 5.5, 7, 6, 'bridge', 1],
  [2, 57, 7, 13, 11, 'shrine'],
  [-5, 70, 9.5, 8, 7, 'roof', -1.5],
  [-7, 81, 10, 6, 6, 'rock', -1.5],
  [-1, 93, 12.5, 8, 7, 'roof', 1.8],
  [5, 105, 14, 7, 7, 'rock', 1.5],
  [6, 117, 16, 14, 11, 'shrine'],
  [0, 130, 18.5, 8, 7, 'bridge', -2],
  [-7, 141, 20, 7, 7, 'rock', -1.5],
  [-3, 153, 22.5, 8, 7, 'roof', -1],
  [4, 164, 24, 8, 6, 'bridge', 1.6],
  [5, 176, 26, 8, 8, 'roof', 1.6],
  [0, 190, 28, 17, 15, 'summit'],
].map(([x, s, y, w, d, type, coin], i) => ({
  x,
  s,
  y,
  w,
  d,
  type,
  coin,
  i,
  save: ['home', 'shrine'].includes(type),
}))
export const seals = route.filter((p) => p.coin != null)
export const gates = [
  [0, 0],
  [-5, 3],
  [-8, -2],
  [0, -4],
  [6, 2],
  [2, 5],
  [-6, 1],
  [1, -4],
  [6, 2],
].map(([x, h], i) => ({ x, h, s: 169 - i * 19, i }))
export const glideY = (s) => 4 + s * 0.15
export const needed = 5
