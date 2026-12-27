const { boot, info } = require('./lib.cjs');
const assert = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const { browser, page, logs } = await boot((process.env.UNDERTOW_URL || 'http://127.0.0.1:8000') + '/?dev=1&lowres=1&norender=1&nolock=1');
  await page.click('#btn-start');
  await page.waitForTimeout(900);
  let i = await info(page);
  assert(i.state === 'playing' && i.locked === false && i.lockFailed === true, 'running without pointer lock (drag fallback mode)');
  const yaw0 = i.yaw;
  await page.mouse.move(600, 350); await page.mouse.down(); await page.mouse.move(760, 350, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(150);
  i = await info(page);
  assert(Math.abs(i.yaw - yaw0) > 0.15, 'dragging with the mouse turns the camera (dyaw=' + (i.yaw - yaw0).toFixed(3) + ')');
  assert(i.paused === false, 'no spurious pause when pointer lock is unavailable');
  // arrow keys turn and walk
  const yaw1 = i.yaw;
  await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(250); await page.keyboard.up('ArrowLeft');
  await page.keyboard.down('ArrowUp'); await page.waitForTimeout(500); await page.keyboard.up('ArrowUp');
  i = await info(page);
  assert(i.yaw > yaw1 + 0.2, 'ArrowLeft turns the camera');
  assert(i.pos[2] > -10.4, 'ArrowUp walks forward');
  // Escape toggles pause when not pointer-locked
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  i = await info(page);
  assert(i.paused === true, 'Esc opens the pause menu when pointer lock is not active');
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  i = await info(page);
  assert(i.paused === false, 'Esc again resumes');
  console.log('LOGS', logs.slice(0, 8).join('\n'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
