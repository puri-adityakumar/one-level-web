const { boot, info } = require('./lib.cjs');
(async () => {
  const { browser, page, logs } = await boot();
  await page.evaluate(() => window.__game.startRun());
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const g = window.__game;
    g.devEscape({ tide: 1.0, cp: 0, time: 55 });
    g.player.teleport(0.0, -5.0, 30.0, Math.PI, 0.1);
    g.G.camSnap = true;
    const add = (x, y, z, extra = {}) => ({ x, y, z, ...extra });
    const wp = [];
    // swim across the flooded vault to the well, up through the well & corridor, surface in gallery
    wp.push(add(-4.4, -4.0, 32.0, { r: 0.9 }));
    wp.push(add(-6.0, -3.2, 35.0, { r: 0.8 }));
    wp.push(add(-6.0, -0.2, 39.4, { r: 0.7 }));
    wp.push(add(-6.0, 1.0, 40.8, { r: 0.7 }));
    wp.push(add(-6.0, 4.0, 43.4, { r: 0.8 }));
    wp.push(add(-4.5, 8.0, 44.5, { r: 0.9, sprint: false }));
    wp.push({ act: 'wait', t: 2.2 });
    // dive to the gallery exit arch (submerged 1.2m below the surface)
    wp.push(add(0.0, 6.6, 52.0, { r: 1.0 }));
    wp.push(add(3.5, 5.6, 58.5, { r: 0.9 }));
    wp.push(add(3.5, 5.0, 61.5, { r: 0.7 }));
    wp.push(add(3.5, 5.0, 63.9, { r: 0.7 }));
    wp.push(add(3.5, 5.4, 65.8, { r: 0.8 }));
    // surface in the cistern and breathe
    wp.push(add(2.0, 8.4, 66.6, { r: 1.0, sprint: false }));
    wp.push({ act: 'wait', t: 2.2 });
    // float through the cistern exit arch at the surface
    wp.push(add(-1.4, 7.5, 72.0, { r: 0.9 }));
    wp.push(add(-1.4, 7.5, 77.0, { r: 0.7 }));
    wp.push(add(-1.4, 7.5, 79.6, { r: 0.7 }));
    wp.push(add(2.0, 7.2, 80.2, { r: 0.7, sprint: false }));
    // stairs of the spillway (swim-up / climb out)
    const sp = g.world.spillSteps;
    for (let i = 0; i < 7; i++) wp.push(add(sp[i].x, sp[i].y, sp[i].z, { r: 0.45, sprint: false }));
    wp.push(add(2.2, 7.6, 84.75, { r: 0.55, sprint: false }));
    wp.push(add(-0.9, 7.6, 84.75, { r: 0.55, sprint: false }));
    for (let i = 7; i < 14; i++) wp.push(add(sp[i].x, sp[i].y, sp[i].z, { r: 0.45, sprint: false }));
    wp.push(add(-1.4, 9.8, 79.65, { r: 0.55, sprint: false }));
    wp.push(add(0.9, 9.8, 79.65, { r: 0.55, sprint: false }));
    for (let i = 14; i < 21; i++) wp.push(add(sp[i].x, sp[i].y, sp[i].z, { r: 0.45, sprint: false }));
    wp.push(add(2.2, 12.0, 84.75, { r: 0.55, sprint: false }));
    wp.push(add(2.2, 12.0, 86.4, { r: 0.9 }));
    wp.push(add(1.6, 12.0, 88.8, { r: 0.9 }));
    wp.push(add(1.0, 12.0, 90.6, { r: 0.7 }));
    wp.push({ act: 'wait', t: 0.25 });
    wp.push({ act: 'interact', t: 0.6 });
    window.__route = wp;
    window.__autoResult = null;
    g.startAutopilot(wp, (A) => { window.__autoResult = { i: A.i, n: wp.length, failed: A.failed, info: g.info() }; });
  });
  const t0 = Date.now(); let last = -1; let lastLog = 0;
  while (Date.now() - t0 < 90000) {
    await page.waitForTimeout(400);
    const st = await page.evaluate(() => { const i = window.__game.info(); i.res = window.__autoResult; i.wp = window.__game.G.autopilot ? window.__game.G.autopilot.waypoints[window.__game.G.autopilot.i] : null; return i; });
    const now = Date.now();
    if ((st.auto && st.auto.i !== last) || now - lastLog > 3000) {
      last = st.auto ? st.auto.i : last; lastLog = now;
      console.log(`[${((now - t0) / 1000).toFixed(1)}s] ${st.state} wp=${st.auto ? st.auto.i + '/' + st.auto.n : '-'} pos=[${st.pos.map(v => v.toFixed(1)).join(',')}] water=${st.water.toFixed(2)} breath=${st.breath.toFixed(1)} sub=${st.submerged} sw=${st.swimming} fade=${st.fade} next=${st.wp ? JSON.stringify(st.wp).slice(0, 90) : 'none'}`);
    }
    if (st.state === 'victory' || st.res || (st.auto && st.auto.failed) || st.fade) { if (st.fade) { console.log('FADED/DROWNED at', st.pos, 'wp', st.auto && st.auto.i); break; } if (st.state === 'victory') { console.log('SUCCESS', JSON.stringify(st.res && st.res.info ? { time: st.res.info.time, cp: st.res.info.cp } : {})); break; } if (st.res) { console.log('AUTOPILOT DONE', JSON.stringify(st.res.failed)); break; } }
  }
  console.log('LOGS', logs.slice(0, 10).join('\n'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
