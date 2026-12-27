const fs = require('fs');
const { boot, info } = require('./lib.cjs');
(async () => {
  const { browser, page, logs } = await boot();
  await page.addScriptTag({ content: fs.readFileSync('route.js', 'utf8') });
  await page.evaluate(() => window.__game.startRun());
  await page.waitForTimeout(600);
  const n = await page.evaluate(() => { const wp = window.__buildRoute(); window.__route = wp; window.__game.startAutopilot(wp, (A) => { window.__autoResult = { done: A.done, failed: A.failed, i: A.i, n: wp.length, time: window.__game.info().time }; }); return wp.length; });
  console.log('waypoints:', n);
  const t0 = Date.now();
  let last = -1;
  while (Date.now() - t0 < 150000) {
    await page.waitForTimeout(1000);
    const st = await page.evaluate(() => { const i = window.__game.info(); return { ...i, auto: i.autopilot, res: window.__autoResult || null, wp: window.__game.G.autopilot ? window.__game.G.autopilot.waypoints[window.__game.G.autopilot.i] : null }; });
    const tag = `${st.state} wp=${st.auto ? st.auto.i + '/' + st.auto.n : '-'} pos=[${st.pos.map(v => v.toFixed(2)).join(',')}] water=${st.water.toFixed(2)} t=${st.time.toFixed(1)} breath=${st.breath.toFixed(0)} shards=${st.shards} cp=${st.cp} fade=${st.fade} prompt=${st.prompt}`;
    if (st.auto && st.auto.i !== last) { console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, tag, '-> next:', st.wp ? JSON.stringify(st.wp) : 'none'); last = st.auto.i; }
    if (st.state === 'victory' || st.res || st.fade) { console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, tag); if (st.state === 'victory') break; }
    if (st.auto && st.auto.failed) { console.log('FAILED', JSON.stringify(st.auto.failed)); break; }
  }
  const fin = await page.evaluate(() => ({ info: window.__game.info(), res: window.__autoResult || null, failed: window.__game.G.autopilot && window.__game.G.autopilot.failed }));
  console.log('FINAL', JSON.stringify(fin));
  await page.waitForTimeout(2600);
  await page.evaluate(() => window.__game.renderOnce());
  await page.screenshot({ path: 'out/auto_end.png' });
  console.log('LOGS', logs.slice(0, 15).join('\n'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
