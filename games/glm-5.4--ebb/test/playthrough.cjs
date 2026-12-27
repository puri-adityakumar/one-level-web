// Full playthroughs through the real entry point with real keyboard input.
// usage: node test/playthrough.cjs A|B|C
// Keys are real keyboard events; simulated time is advanced in fixed steps while they are held,
// because the software renderer of the test machine runs at only a few frames per second.
const { launch, st, advance, tap, waitFor, nav, lookYaw, lookPitch, shot } = require('./lib.cjs'); // shot is used for the ending card only
const route = process.argv[2] || 'A';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
// centre line of the siphon (mirrors the curve in level.js), used to look along the tunnel
function siphonY(z) {
  if (z <= 13) return -2.0;
  if (z <= 17.5) return -2.0 - (z - 13) * (0.9 / 4.5);
  if (z <= 21.5) return -2.9 - (z - 17.5) * (0.9 / 4);
  if (z <= 25.5) return -3.8;
  if (z <= 31.5) return -3.8 + (z - 25.5) * (3.4 / 6);
  return -0.4 + (z - 31.5) * (3.3 / 4.7);
}
async function jumpStep(page, holdForward = true) { if (holdForward) await page.keyboard.down('KeyW'); await tap(page, 'Space', 0.5); if (holdForward) await page.keyboard.up('KeyW'); }
async function mantleTo(page, x, z, { yaw, timeout = 25 } = {}) {
  // from the water: face the ledge, swim at it, keep trying to climb out
  let t = 0;
  while (t < timeout) {
    const s = await st(page);
    if (s.mode !== 'swim' && s.grounded && s.y > 4.5) return s;
    await lookYaw(page, yaw === undefined ? Math.atan2(-(x - s.x), -(z - s.z)) : yaw);
    await jumpStep(page); t += 0.6;
  }
  return st(page);
}
async function climbTo(page, x, z, top, { timeout = 14 } = {}) {
  // walk/jump toward a higher ledge until standing on it
  let t = 0;
  while (t < timeout) {
    const s = await st(page);
    if (s.state !== 'play') return s;
    if (s.grounded && s.y > top - 0.12 && Math.hypot(s.x - x, s.z - z) < 2.4) return s;
    await lookYaw(page, Math.atan2(-(x - s.x), -(z - s.z)));
    await jumpStep(page); t += 0.6;
  }
  return st(page);
}
async function swimLeg(page, z, tol = 0.6) {
  // look along the tunnel, then swim to a depth station. An idle swimmer floats up, so a person holds the
  // dive key where the tunnel goes down and the up key where it climbs.
  const slope = siphonY(z + 0.5) - siphonY(z - 0.5);
  const key = z <= 21.5 ? 'KeyC' : 'Space'; // the first half of the tunnel is at or below the entry level: stay down
  if (key) await page.keyboard.down(key); // held before the camera moves: an idle swimmer floats up
  await lookPitch(page, Math.atan2(slope, 1));
  try { return await nav(page, 0, z, { tol, timeout: 30, sprint: true, label: 'siphon ' + z, trace: (m) => console.log(m) }); } finally { if (key) await page.keyboard.up(key); }
}
(async () => {
  const { browser, page, log: lg } = await launch();
  await page.waitForFunction(() => document.getElementById('screen-title').classList.contains('show'));
  await page.click('#btn-start');
  await advance(page, 0.5);
  log('begin', JSON.stringify(await st(page)));
  // ---- get in ----
  for (const [x, z, name] of [[0.8, -45, 'beach'], [0, -40.5, 'portal'], [0, -34, 'tunnel'], [0, -27.5, 'hall west'], [0, -14, 'hall centre'], [4.6, 0.6, 'east of the pit'], [4.6, 7.9, 'pit north rim'], [2.0, 8.3, 'dais foot']]) {
    await nav(page, x, z, { label: name });
    log('at ' + name, JSON.stringify(await st(page)));
  }
  await lookYaw(page, Math.PI); await lookPitch(page, 0.0);
  // ---- take it ----
  await tap(page, 'KeyE', 0.1);
  let s = await st(page);
  log('after E', JSON.stringify(s));
  if (s.pearl !== 'hand') { await nav(page, 1.6, 9.6, { tol: 0.4, label: 'closer' }); await lookYaw(page, Math.PI); await tap(page, 'KeyE', 0.1); s = await st(page); log('after E2', JSON.stringify(s)); }
  if (s.pearl !== 'hand') throw new Error('could not take the pearl ' + JSON.stringify(s));
  await advance(page, 4.5);
  if (route === 'C') {
    await advance(page, 1.5); await tap(page, 'KeyE', 0.1); s = await st(page);
    log('returned', JSON.stringify(s));
    if (s.pearl !== 'stand') throw new Error('return failed');
    await waitFor(page, (q) => q.phase === 'calm', { label: 'drain' });
    log('drained', JSON.stringify(await st(page)));
    for (const [x, z, name] of [[4.6, 7.9, 'pit north rim'], [4.6, 0.6, 'east of the pit'], [0, -14, 'hall'], [0, -27.5, 'west'], [0, -34, 'tunnel'], [0, -40.5, 'portal'], [0, -46, 'beach']]) await nav(page, x, z, { label: name });
    s = await waitFor(page, (q) => q.state === 'ending' || q.state === 'ended', { timeout: 30, label: 'ending C' });
    log('ENDING C', JSON.stringify(s));
  } else if (route === 'A') {
    await waitFor(page, (q) => q.waterY > 4.5, { label: 'water 4.5' });
    log('water high', JSON.stringify(await st(page)));
    await nav(page, 2.3, 11.6, { tol: 0.9, label: 'to cornice' });
    s = await mantleTo(page, 2.3, 13.2, { yaw: Math.PI });
    log('after mantle', JSON.stringify(s));
    if (!(s.grounded && s.y > 4.5)) throw new Error('could not reach the cornice ' + JSON.stringify(s));
    await nav(page, 1.3, 13.3, { tol: 0.5, label: 'socket' });
    await lookYaw(page, Math.PI); await lookPitch(page, 0.05);
    await tap(page, 'KeyE', 0.1); s = await st(page);
    log('socket', JSON.stringify(s));
    if (s.pearl !== 'socket') { await nav(page, 1.3, 13.2, { tol: 0.4, timeout: 15, label: 'socket2' }); await tap(page, 'KeyE', 0.1); s = await st(page); log('socket2', JSON.stringify(s)); }
    if (s.pearl !== 'socket') throw new Error('could not socket the pearl');
    await advance(page, 1.0);
    await waitFor(page, (q) => q.gate === 'open', { label: 'gate open' });
    await nav(page, 0.4, 15.3, { tol: 0.8, label: 'into shaft' });
    log('in shaft', JSON.stringify(await st(page)));
    for (let k = 1; k < 50; k++) { const a = k * (Math.PI * 2 / 15) + Math.PI; await nav(page, Math.cos(a) * 1.05, 16.3 + Math.sin(a) * 1.05, { tol: 0.5, timeout: 8 }); if (k % 12 === 0) log('stair ' + k, JSON.stringify(await st(page))); }
    log('stair top', JSON.stringify(await st(page)));
    for (const [x, z] of [[-0.3, 13.9], [-0.6, 12.6], [-1.5, 11.6]]) await nav(page, x, z, { tol: 0.7, timeout: 14 });
    s = await waitFor(page, (q) => q.state === 'ending' || q.state === 'ended', { timeout: 30, label: 'ending A' });
    log('ENDING A', JSON.stringify(s));
  } else {
    // B: dive through the siphon, out to the terrace, up the rocks
    await waitFor(page, (q) => q.waterY > 2.3 && q.grateBroken, { label: 'water 2.3' });
    await nav(page, 0, 5.2, { tol: 0.8, label: 'over the pit' });
    await lookYaw(page, Math.PI); await lookPitch(page, -1.5);
    await page.keyboard.down('KeyW'); await page.keyboard.down('KeyC');
    for (let i = 0; i < 16 && (await st(page)).y > -2.3; i++) await advance(page, 0.5);
    await page.keyboard.up('KeyC'); await page.keyboard.up('KeyW');
    log('dove', JSON.stringify(await st(page)));
    for (const z of [9, 14, 20, 26, 31, 34, 36.4]) { await swimLeg(page, z, 0.6); log('leg ' + z, JSON.stringify(await st(page))); }
    log('siphon end', JSON.stringify(await st(page)));
    await lookPitch(page, 0.3); await nav(page, 0, 39, { tol: 1.0, label: 'terrace' }); await lookPitch(page, 0.0);
    log('on terrace', JSON.stringify(await st(page)));
    for (const ld of [{ x: -2.4, z: 42.3, top: 2.3 }, { x: 0.6, z: 43.4, top: 3.0 }, { x: 3.4, z: 44.4, top: 3.7 }, { x: 1.6, z: 46.3, top: 4.4 }, { x: -1.6, z: 48.0, top: 5.1 }]) { s = await climbTo(page, ld.x, ld.z, ld.top); log('rock ' + ld.top, JSON.stringify(s)); }
    s = await waitFor(page, (q) => q.state === 'ending' || q.state === 'ended', { timeout: 30, label: 'ending B' });
    log('ENDING B', JSON.stringify(s));
  }
  await advance(page, 9);
  const ending = await page.evaluate(() => ({ shown: document.getElementById('screen-ending').classList.contains('show'), title: document.getElementById('ending-title').textContent, stats: document.getElementById('ending-stats').textContent, list: document.getElementById('ending-list').textContent, text: document.getElementById('ending-text').textContent }));
  log('ending screen', JSON.stringify(ending));
  await shot(page, 'play-ending-' + route);
  if (!ending.shown) throw new Error('ending screen not shown');
  // restart from the ending screen with the button, then check the world came back
  const lay = await page.evaluate(() => { const q = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), Math.round(b.left), Math.round(b.right)]; }; const b = document.querySelector('#btn-again').getBoundingClientRect(); const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { again: q('#btn-again'), text: q('#ending-text'), stats: q('#ending-stats'), top: el && (el.id || el.className), scroll: document.getElementById('screen-ending').scrollTop, vh: innerHeight, w: innerWidth }; });
  log('ending layout', JSON.stringify(lay));
  try { await page.click('#btn-again', { timeout: 8000 }); } catch (e) { await page.keyboard.press('Enter'); log('click on Play again failed (' + e.message.split('\n')[0] + '); activated with Enter'); }
  await advance(page, 0.5);
  s = await st(page);
  log('after play again', JSON.stringify(s));
  if (s.state !== 'play' || s.pearl !== 'stand' || Math.abs(s.waterY + 1.2) > 0.01 || s.gate !== 'closed' || s.grateBroken || s.x < 0 || s.z > -49) throw new Error('restart did not restore the world ' + JSON.stringify(s));
  console.log('errors', lg.errors.length, 'warnings', lg.warnings.length, [...new Set(lg.errors)].slice(0, 5));
  await browser.close();
  console.log('PLAYTHROUGH ' + route + ' OK');
})().catch((e) => { console.error('FAIL route', route, e.message); process.exit(1); });
