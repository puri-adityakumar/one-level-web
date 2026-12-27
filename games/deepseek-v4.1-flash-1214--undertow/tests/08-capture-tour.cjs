const { chromium } = require('playwright');
const PI = Math.PI;
const OUT = 'out/captures/';
async function launch() {
  const browser = await chromium.launch({ args: ['--no-zygote','--single-process','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const logs = [];
  page.on('console', m => logs.push(`[${m.type()}] ${m.text().slice(0, 200)}`));
  page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
  return { browser, page, logs };
}
async function tp(page, x, y, z, yaw, pitch = 0, wait = 500) {
  await page.evaluate(([x, y, z, yaw, pitch]) => { const g = window.__game; g.player.teleport(x, y, z, yaw, pitch); g.G.camSnap = true; }, [x, y, z, yaw, pitch]);
  await page.waitForTimeout(wait);
}
async function snap(page, name) {
  await page.evaluate(() => window.__game.renderOnce());
  await page.waitForTimeout(80);
  await page.screenshot({ path: OUT + name + '.png' });
  console.log('captured', name);
}
(async () => {
  // ---------- full-resolution hero shots (real render loop, shadows on) ----------
  {
    const { browser, page, logs } = await launch();
    await page.goto((process.env.UNDERTOW_URL || 'http://127.0.0.1:8000') + '/', { waitUntil: 'load', timeout: 180000 });
    await page.waitForTimeout(3200);
    await page.screenshot({ path: OUT + '01-title.png' });
    console.log('captured 01-title');
    await page.evaluate(() => { window.__game.startRun(); });
    await page.waitForTimeout(5200);
    await page.screenshot({ path: OUT + '02-causeway.png' });
    console.log('captured 02-causeway');
    console.log('hero logs:', logs.slice(0, 6).join(' | '));
    await browser.close();
  }
  // ---------- gameplay shots via on-demand rendering ----------
  {
    const { browser, page, logs } = await launch();
    await page.goto((process.env.UNDERTOW_URL || 'http://127.0.0.1:8000') + '/?dev=1&lowres=1&norender=1', { waitUntil: 'load', timeout: 180000 });
    await page.waitForTimeout(1000);
    await page.evaluate(() => window.__game.startRun());
    await page.waitForTimeout(4300);
    // Altar pre-theft
    await tp(page, 0, -5.82, 25.6, PI, 0.07, 700);
    await snap(page, '03-altar-vault');
    // Take the pearl (real key), capture the turn
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(1350);
    await tp(page, -1.5, -6.0, 27.2, PI + 0.85, 0.08, 450);
    await snap(page, '04-the-tide-is-turning');
    // Tide Well
    await page.evaluate(() => window.__game.devEscape({ tide: 0.14, cp: 1, time: 6 }));
    await tp(page, -6.9, -6.0, 32.4, PI + 0.12, 0.36, 700);
    await snap(page, '05-tide-well');
    // Drowned Gallery
    await page.evaluate(() => window.__game.devEscape({ tide: 0.30, cp: 2, time: 13 }));
    await tp(page, -6.0, -0.6, 42.9, PI + 0.26, 0.11, 700);
    await snap(page, '06-drowned-gallery');
    // Gallery flooded (late run, underwater)
    await page.evaluate(() => window.__game.devEscape({ tide: 0.84, cp: 3, time: 44 }));
    await tp(page, -6.0, -0.6, 43.2, PI + 0.33, 0.1, 900);
    await snap(page, '07-flooded-gallery');
    // Cistern
    await page.evaluate(() => window.__game.devEscape({ tide: 0.45, cp: 3, time: 22 }));
    await tp(page, 3.5, 3.0, 65.4, PI + 0.28, 0.16, 700);
    await snap(page, '08-cistern');
    // Spillway
    await page.evaluate(() => window.__game.devEscape({ tide: 0.62, cp: 4, time: 30 }));
    await tp(page, 2.2, 5.4, 79.75, PI + 0.28, 0.42, 700);
    await snap(page, '09-spillway');
    // Beacon terrace approach (just after the surge)
    await page.evaluate(() => window.__game.devEscape({ tide: 0.92, cp: 5, time: 51 }));
    await tp(page, 2.2, 12.0, 86.7, PI + 0.1, 0.04, 800);
    await snap(page, '10-beacon-terrace');
    // Ignite beacon -> clean cinematic wide shot
    await tp(page, 1.4, 12.0, 90.4, PI - 0.25, 0.16, 500);
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(300);
    await page.evaluate(() => { const g = window.__game; g.G.victoryT = 2.35; g.G.victoryShown = false; g.ui.showVictory(false); });
    await page.waitForTimeout(200);
    await page.evaluate(() => { const g = window.__game; g.G.victoryT = 2.35; g.G.victoryShown = false; g.ui.showVictory(false); g.renderOnce(); });
    await page.waitForTimeout(60);
    await page.screenshot({ path: OUT + '11-beacon-lit.png' });
    console.log('captured 11-beacon-lit');
    // Victory card (natural flow)
    await page.waitForTimeout(1700);
    await page.evaluate(() => window.__game.renderOnce());
    await page.waitForTimeout(80);
    await page.screenshot({ path: OUT + '12-escaped.png' });
    console.log('captured 12-escaped', JSON.stringify(await page.evaluate(() => ({ shown: window.__game.G.victoryShown, pending: window.__game.G.pendingVictory && window.__game.G.pendingVictory.rank }))));
    console.log('gameplay logs:', logs.slice(0, 6).join(' | '));
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
