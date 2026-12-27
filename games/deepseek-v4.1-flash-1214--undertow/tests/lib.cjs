const { chromium } = require('playwright');
async function boot(url = 'http://127.0.0.1:8000/?dev=1&lowres=1', viewport = { width: 1280, height: 720 }) {
  const browser = await chromium.launch({ args: ['--no-zygote','--single-process','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding'] });
  const page = await browser.newPage({ viewport });
  const logs = [];
  page.on('console', m => { const t = m.text(); if (!t.includes('GPU stall')) logs.push(`[${m.type()}] ${t.slice(0, 400)}`); });
  page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.bringToFront();
  await page.waitForTimeout(1200);
  return { browser, page, logs };
}
async function info(page) { return await page.evaluate(() => window.__game.info()); }
module.exports = { boot, info };
