// The copy a player receives: served over HTTP from a nested path, fresh profile, documented launch steps.
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
(async () => {
  const root = path.join(__dirname, '..');
  const server = http.createServer((req, res) => {
    const file = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, ''));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; res.end('not found'); return; }
    res.setHeader('Content-Type', file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(8000, r));
  const browser = await chromium.launch({ args: ['--no-zygote', '--single-process', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [], requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('request', (r) => requests.push(r.url()));
  // exactly what the README says: open the page with default settings (no test flags)
  await page.goto('http://localhost:8000/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__game && window.__frames >= 3, null, { timeout: 240000, polling: 500 });
  console.log('requests made:', requests.length, requests.filter((u) => !u.startsWith('http://localhost:8000/index.html')).join(' ') || '(only the page itself)');
  console.log('boot', JSON.stringify(await page.evaluate(() => window.__boot)), 'quality', await page.evaluate(() => window.__engine.quality));
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__game.state === 'play', null, { timeout: 20000 });
  await page.keyboard.down('KeyW'); await new Promise((r) => setTimeout(r, 2500)); await page.keyboard.up('KeyW');
  const s = await page.evaluate(() => window.__game.debug.state());
  console.log('after walking:', JSON.stringify(s));
  if (!(s.z > -50.5 && s.z < -40)) throw new Error('did not walk toward the portal: ' + JSON.stringify(s));
  await page.screenshot({ path: path.join(root, 'captures', 'served-default-quality.png') });
  console.log('errors', errors.length, errors.slice(0, 3));
  await browser.close(); server.close();
  console.log(errors.length ? 'SERVED WITH ERRORS' : 'SERVED OK');
})().catch((e) => { console.error('FAIL served', e.message); process.exit(1); });
