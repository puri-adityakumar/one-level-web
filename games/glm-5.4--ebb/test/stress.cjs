// Menus, pause, restart, resize, hidden tab, draw calls and resource growth across restarts.
const { launch, st, sleep, hold, tap, shot } = require('./lib.cjs');
(async () => {
  const { browser, page, log } = await launch({ width: 1280, height: 720, query: 'test=1&quality=test' });
  const info = () => page.evaluate(() => { const r = window.__engine.renderer.info, li = window.__engine.lastInfo || r.render; return { calls: li.calls, tris: li.tris, geos: r.memory.geometries, tex: r.memory.textures, programs: r.programs.length, voices: window.__audio.debug ? window.__audio.debug.activeVoices() : -1 }; });
  await page.click('#btn-controls'); await page.click('#btn-settings');
  if (!(await page.evaluate(() => document.getElementById('screen-settings').classList.contains('show')))) throw new Error('settings screen not shown');
  await page.click('#set-motion button[data-v="reduced"]');
  const focus = await page.evaluate(() => document.activeElement && document.activeElement.id);
  await page.click('#btn-settings-back');
  console.log('settings ok; focus on open:', focus, 'motion:', await page.evaluate(() => window.__settings.motion));
  await page.click('#btn-start'); await sleep(1200);
  const i0 = await info();
  console.log('play info', JSON.stringify(i0), JSON.stringify(await st(page)));
  await hold(page, 'KeyW', 1500);
  // resize during play
  await page.setViewportSize({ width: 800, height: 500 }); await sleep(700);
  await page.setViewportSize({ width: 1280, height: 720 }); await sleep(500);
  console.log('resized; canvas', await page.evaluate(() => { const c = document.getElementById('view'); return c.width + 'x' + c.height + ' css ' + c.clientWidth + 'x' + c.clientHeight; }));
  // pause with Escape (keyboard only), resume with the button
  await tap(page, 'Escape'); await sleep(400);
  console.log('after Esc', (await st(page)).state, await page.evaluate(() => document.activeElement && document.activeElement.id));
  await shot(page, 'stress-pause');
  await page.click('#btn-resume'); await sleep(400);
  console.log('after resume', (await st(page)).state);
  // hidden tab pauses
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(300);
  console.log('after hidden', (await st(page)).state);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.click('#btn-resume'); await sleep(300);
  // R while paused restarts
  await tap(page, 'Escape'); await sleep(300); await tap(page, 'KeyR'); await sleep(500);
  const s1 = await st(page); console.log('after R restart', s1.state, 'pearl', s1.pearl, 'pos', s1.x, s1.z);
  // give the pearl, flood, then restart mid-flood through the pause menu
  await page.evaluate(() => { window.__game.debug.givePearl(); window.__game.debug.setWater(5.2); });
  await sleep(1500);
  console.log('mid-flood', JSON.stringify(await st(page)));
  await tap(page, 'Escape'); await sleep(300); await page.click('#btn-restart'); await sleep(800);
  const s2 = await st(page); console.log('after menu restart', JSON.stringify(s2));
  if (s2.pearl !== 'stand' || Math.abs(s2.waterY + 1.2) > 0.01 || s2.gate !== 'closed' || s2.grateBroken) throw new Error('restart did not restore the world');
  // quit to title and begin again five times: resources must not grow
  const mem = [];
  for (let i = 0; i < 5; i++) {
    await tap(page, 'Escape'); await sleep(250); await page.click('#btn-quit'); await sleep(350);
    await page.click('#btn-start'); await sleep(900);
    mem.push(await info());
  }
  console.log('memory over 5 restarts', JSON.stringify(mem));
  const first = mem[0], last = mem[mem.length - 1];
  if (last.geos > first.geos + 2 || last.tex > first.tex + 2 || last.programs > first.programs + 2) throw new Error('resource growth across restarts ' + JSON.stringify(mem));
  // take the pearl through a wall? stand behind the altar wall side and try
  console.log('endings row after none:', await page.evaluate(() => document.getElementById('title-endings').textContent));
  console.log('errors', log.errors.length, [...new Set(log.errors)].slice(0, 4), 'warnings', log.warnings.length);
  await browser.close();
  console.log('STRESS OK');
})().catch((e) => { console.error('FAIL stress', e.message); process.exit(1); });
