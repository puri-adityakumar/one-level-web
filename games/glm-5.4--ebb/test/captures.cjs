// Captures from the real build at full quality. Scenes are staged with the debug API for stills only;
// playability is checked separately by playthrough.cjs with ordinary input.
const { chromium } = require('playwright');
const path = require('path'); const fs = require('fs');
(async () => {
  const dir = path.join(__dirname, '..', 'captures'); fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ args: ['--no-zygote', '--single-process', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html') + '?quality=medium', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__game && window.__frames >= 2, null, { timeout: 300000, polling: 1000 });
  const frames = () => page.evaluate(() => window.__frames);
  const settle = async (n = 2) => { const f = await frames(); await page.waitForFunction((t) => window.__frames >= t, f + n, { timeout: 300000, polling: 500 }); };
  const shot = async (name) => { await settle(2); await page.screenshot({ path: path.join(dir, name + '.png') }); console.log('captured', name); };
  const stage = async (name, fn) => { await page.evaluate(fn); await shot(name); };
  await shot('01-title');
  await page.click('#btn-start'); await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 60000 });
  await page.evaluate(() => { window.__game.input.lockFailed = true; }); // keep pointer lock out of the way in headless
  await stage('02-approach', () => { const g = window.__game; g.debug.teleport(0.8, -50, null, 2.65); g.player.pitch = 0.14; });
  await stage('03-nave', () => { const g = window.__game; g.debug.teleport(0, -27.5, null, Math.PI); g.player.pitch = 0.05; });
  await stage('04-altar', () => { const g = window.__game; g.debug.teleport(0, 7.6, null, Math.PI); g.player.pitch = 0.1; });
  await stage('05-theft', () => { const g = window.__game; g.debug.teleport(0, 9.6, null, Math.PI); g.debug.givePearl(); g.debug.setWater(-0.9); g.debug.advance(3); g.player.pitch = 0.08; });
  await stage('06-flood', () => { const g = window.__game; g.debug.setWater(6.2); g.debug.advance(2); g.debug.teleport(0, -8, 6.0, Math.PI); g.player.pitch = 0.0; });
  await stage('07-gate', () => { const g = window.__game; g.debug.setWater(5.2); g.debug.teleport(2.2, 12.9, 5.0, 3.14); g.debug.advance(0.5); g.debug.openGate(); g.debug.advance(5); g.player.pitch = 0.25; });
  await stage('08-siphon', () => { const g = window.__game; g.debug.setWater(6); g.debug.teleport(0, 20, -2.6, Math.PI); g.player.pitch = 0.0; });
  await stage('09-terrace', () => { const g = window.__game; g.debug.teleport(0, 39.2, 1.6, 3.5); g.player.pitch = 0.2; });
  await stage('10-plateau', () => { const g = window.__game; g.debug.teleport(-4, 10, null, 2.9); g.player.pitch = 0.12; });
  await browser.close();
  console.log('captures done');
})().catch((e) => { console.error('FAIL captures', e.message); process.exit(1); });
