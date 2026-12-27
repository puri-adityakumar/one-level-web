// Route defined inside the page. Returned as an array of waypoints for __game.startAutopilot.
window.__buildRoute = function (opts = {}) {
  const g = window.__game; const PI = Math.PI;
  const wp = [];
  const add = (x, y, z, extra = {}) => wp.push({ x, y, z, ...extra });
  // --- Causeway -> corridor ---
  add(0, 0, 4.6, { r: 0.8 });
  add(0, 0, 8.2, { r: 0.6 });
  // stairs: straight down the middle
  add(0, -0.8, 9.8, { r: 0.8 });
  add(0, -6.0, 17.0, { r: 0.8 });
  add(0, -6.0, 19.5, { r: 0.8 });
  add(0, -6.0, 24.4, { r: 0.8 });
  add(0, -5.82, 26.5, { r: 0.45, walk: true, sprint: false });
  wp.push({ act: 'wait', t: 0.25 });
  wp.push({ act: 'interact', t: 0.6 });
  wp.push({ act: 'wait', t: 0.8 });
  // to the Tide Well
  add(-2.6, -6.0, 26.2, { r: 0.6, walk: true });
  add(-4.6, -6.0, 30.0, { r: 0.8 });
  add(-6.6, -6.0, 32.0, { r: 0.8 });
  add(-5.9, -6.0, 34.2, { r: 0.5, sprint: false });
  // Well corner-landing stair
  for (const st of g.world.wellSteps) add(st.x, st.y, st.z, { r: 0.42, sprint: false });
  add(-6.0, -0.6, 38.8, { r: 0.6 });
  add(-6.0, -0.6, 41.6, { r: 0.7 });
  // Gallery
  add(-5.6, -0.6, 43.4, { r: 0.8 });
  add(-1.2, -0.6, 45.4, { r: 0.9 });
  add(3.6, -0.6, 46.2, { r: 0.7 });
  add(3.8, 0.3, 48.3, { r: 0.8 });
  add(3.8, 1.4, 51.4, { r: 0.7 });
  add(3.8, 1.4, 53.2, { r: 0.6 });
  add(6.1, 1.4, 55.0, { r: 0.6 });
  add(6.1, 2.4, 56.95, { r: 0.42, sprint: false });
  add(6.1, 2.4, 58.05, { r: 0.35, gapJump: true, jumpDist: 1.5, walk: true, sprint: false });
  add(6.1, 2.4, 59.65, { r: 0.65, walk: true, sprint: false });
  add(3.5, 2.4, 59.9, { r: 0.6, sprint: false });
  add(3.5, 3.0, 61.6, { r: 0.6 });
  add(3.5, 3.0, 62.8, { r: 0.6 });
  add(3.5, 3.0, 64.9, { r: 0.8 });
  // Cistern
  add(1.4, 3.0, 66.1, { r: 0.8 });
  add(-1.7, 3.0, 67.4, { r: 0.6, sprint: false });
  add(-2.6, 3.8, 69.6, { r: 0.75, jump: true, jumpDist: 1.95, walk: true, sprint: false });
  add(-2.6, 3.8, 70.45, { r: 0.5, walk: true, sprint: false });
  add(-2.6, 4.6, 73.1, { r: 0.75, jump: true, jumpDist: 2.65, walk: true, sprint: false });
  add(-2.6, 4.6, 73.85, { r: 0.5, walk: true, sprint: false });
  add(-1.9, 5.4, 76.4, { r: 0.8, jump: true, jumpDist: 2.65, walk: true, sprint: false });
  add(-1.4, 5.4, 78.4, { r: 0.6 });
  add(-1.4, 5.4, 79.7, { r: 0.55 });
  add(2.2, 5.4, 79.7, { r: 0.5, sprint: false });
  // Spillway switchback: flight 1 (7), landing N, flight 2 (7), landing S, flight 3 (7), exit landing
  const sp = g.world.spillSteps;
  const spAdd = (st) => add(st.x, st.y, st.z, { r: 0.42, sprint: false });
  for (let i = 0; i < 7; i++) spAdd(sp[i]);
  add(2.2, 7.6, 84.75, { r: 0.5, sprint: false });
  add(-0.9, 7.6, 84.75, { r: 0.5, sprint: false });
  for (let i = 7; i < 14; i++) spAdd(sp[i]);
  add(-1.4, 9.8, 79.65, { r: 0.5, sprint: false });
  add(0.9, 9.8, 79.65, { r: 0.5, sprint: false });
  for (let i = 14; i < 21; i++) spAdd(sp[i]);
  add(2.2, 12.0, 84.75, { r: 0.5, sprint: false });
  // Terrace -> beacon
  add(2.2, 12.0, 86.4, { r: 0.8 });
  add(1.6, 12.0, 88.6, { r: 0.8 });
  add(0.6, 12.0, 90.7, { r: 0.6 });
  wp.push({ act: 'wait', t: 0.25 });
  wp.push({ act: 'interact', t: 0.7 });
  return wp;
};
