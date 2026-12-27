// Shared Playwright helpers: real keyboard/mouse input only, state read through the debug API.
// The software renderer runs at a few frames per second, so key taps would be missed between frames;
// while a real key is held the harness therefore advances simulated time in fixed steps.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

async function launch({ width = 960, height = 540, query = 'test=1' } = {}) {
  const browser = await chromium.launch({ args: ['--no-zygote', '--single-process', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width, height } });
  const log = { errors: [], warnings: [] };
  page.on('crash', () => { log.errors.push('PAGE CRASHED'); console.log('PAGE CRASHED'); });
  page.on('pageerror', (e) => { log.errors.push(e.message); console.log('PAGEERROR ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 5).join('\n')); });
  page.on('console', (m) => { if (m.type() === 'error') { log.errors.push(m.text().slice(0, 300)); console.log('CONSOLE.ERROR ' + m.text().slice(0, 300)); } else if (m.type() === 'warning' && !/GL Driver|GPU stall/.test(m.text())) { log.warnings.push(m.text().slice(0, 200)); console.log('WARN ' + m.text().slice(0, 200)); } });
  const url = 'file://' + path.join(__dirname, '..', 'index.html') + '?' + query;
  await page.goto(url, { timeout: 120000, waitUntil: 'domcontentloaded' }).catch((e) => console.log('goto note: ' + e.message.split('\n')[0]));
  await page.waitForFunction(() => window.__game && window.__game.debug, null, { timeout: 120000 });
  await page.waitForFunction(() => window.__frames >= 2, null, { timeout: 240000, polling: 500 });
  // software rendering blocks the page for a quarter of a second per frame; the harness drives keys between
  // frames, so it pauses rendering (the first real frames have already been drawn). Captures are made separately.
  await page.evaluate(() => { window.__noRender = true; });
  return { browser, page, log };
}
const st = (page) => page.evaluate(() => window.__game.debug.state());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const advance = (page, seconds) => page.evaluate((s) => window.__game.debug.advance(s), seconds);
async function hold(page, code, ms) { await page.keyboard.down(code); await sleep(ms); await page.keyboard.up(code); }
// real key, held for a given amount of simulated time
async function tap(page, code, seconds = 0.1) { await page.keyboard.down(code); await advance(page, seconds); await page.keyboard.up(code); }
async function waitFor(page, pred, { timeout = 120, label = '' } = {}) {
  // timeout is in seconds of simulated time
  let s = await st(page), t = 0;
  while (t < timeout) { s = await st(page); if (pred(s)) return s; await advance(page, 0.5); t += 0.5; }
  throw new Error('waitFor timeout ' + label + ' ' + JSON.stringify(s));
}
// steer toward a point: turn with the arrow keys, walk with W, all in simulated time
async function nav(page, tx, tz, { tol = 0.6, timeout = 90, sprint = false, label = '', yaw = null, stopWhen = null, trace = null } = {}) {
  let t = 0, s = await st(page), it = 0, shifted = false;
  try {
    while (t < timeout) {
      const dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz);
      if (d < tol || (stopWhen && stopWhen(s))) return s;
      if (s.state !== 'play') return s; // an ending took over; input is no longer the player's
      const desired = yaw === null ? Math.atan2(-dx, -dz) : yaw;
      let err = desired - s.yaw; err = Math.atan2(Math.sin(err), Math.cos(err));
      // Shift is held only while moving: in the game it makes the arrow keys turn 2.2 times faster
      if (Math.abs(err) > 0.05) { if (shifted) { await page.keyboard.up('ShiftLeft'); shifted = false; } const dt = Math.min(Math.abs(err) / 1.9, 1.5); await tap(page, err > 0 ? 'ArrowLeft' : 'ArrowRight', dt); t += dt; }
      else { if (sprint && !shifted) { await page.keyboard.down('ShiftLeft'); shifted = true; } const dt = Math.min(d / 4.2 * 0.9, 1.0); await page.keyboard.down('KeyW'); await advance(page, dt); await page.keyboard.up('KeyW'); t += dt; }
      s = await st(page);
      if (trace && (it++ % 3 === 0 || t > 6)) trace(`  [${label}] t=${t.toFixed(1)} y=${s.y.toFixed(2)} z=${s.z.toFixed(2)} x=${s.x.toFixed(2)} yaw=${(((s.yaw % 6.283) + 6.283) % 6.283).toFixed(2)} pitch=${s.pitch.toFixed(2)} mode=${s.mode} g=${s.grounded ? 1 : 0} breath=${s.breath.toFixed(2)}`);
    }
    throw new Error('nav timeout ' + label + ' ' + JSON.stringify(s));
  } finally { if (shifted) await page.keyboard.up('ShiftLeft'); }
}
async function lookYaw(page, yaw, { tol = 0.04, timeout = 6 } = {}) {
  let t = 0, s = await st(page);
  while (t < timeout) { let err = yaw - s.yaw; err = Math.atan2(Math.sin(err), Math.cos(err)); if (Math.abs(err) < tol) return s; const dt = Math.min(Math.abs(err) / 1.9, 1.0); await tap(page, err > 0 ? 'ArrowLeft' : 'ArrowRight', dt); t += dt; s = await st(page); }
  return s;
}
async function lookPitch(page, pitch, { tol = 0.03, timeout = 6 } = {}) {
  let t = 0;
  const get = () => page.evaluate(() => window.__game.player.pitch);
  while (t < timeout) { const p = await get(), err = pitch - p; if (Math.abs(err) < tol) return p; const dt = Math.min(Math.abs(err) / 1.33, 1.0); await tap(page, err > 0 ? 'ArrowUp' : 'ArrowDown', dt); t += dt; }
  return get();
}
async function shot(page, name) { fs.mkdirSync(path.join(__dirname, '..', 'captures'), { recursive: true }); await page.screenshot({ path: path.join(__dirname, '..', 'captures', name + '.png') }); }
module.exports = { launch, st, advance, sleep, hold, tap, waitFor, nav, lookYaw, lookPitch, shot };
