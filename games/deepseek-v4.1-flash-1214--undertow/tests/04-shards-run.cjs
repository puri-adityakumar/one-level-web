const { boot, info } = require('./lib.cjs');
(async () => {
  const { browser, page, logs } = await boot();
  await page.evaluate(() => window.__game.startRun());
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const g = window.__game; const PI = Math.PI;
    const wp = [];
    const add = (x, y, z, extra = {}) => wp.push({ x, y, z, ...extra });
    // ---- Stairwell Shard (alcove on the way down) ----
    add(0, 0, 4.6, { r: 0.8 }); add(0, 0, 8.2, { r: 0.6 });
    add(0, -0.8, 9.4, { r: 0.7 }); add(0, -1.6, 10.8, { r: 0.7 }); add(0, -2.4, 11.7, { r: 0.7 });
    add(0, -3.2, 12.6, { r: 0.45, walk: true });
    add(-3.0, -3.2, 13.0, { r: 0.45, walk: true, sprint: false });
    wp.push({ act: 'wait', t: 0.2 });
    add(-1.2, -3.2, 12.4, { r: 0.5, walk: true, sprint: false });
    add(0, -3.6, 13.3, { r: 0.5, walk: true, sprint: false });
    add(0, -6.0, 17.0, { r: 0.8 });
    add(0, -6.0, 19.5, { r: 0.8 }); add(0, -6.0, 24.4, { r: 0.8 });
    add(0, -5.82, 26.5, { r: 0.45, walk: true, sprint: false });
    wp.push({ act: 'wait', t: 0.25 }); wp.push({ act: 'interact', t: 0.6 }); wp.push({ act: 'wait', t: 0.8 });
    // ---- Vault -> Well ----
    add(-2.6, -6.0, 26.2, { r: 0.6, walk: true }); add(-4.6, -6.0, 30.0, { r: 0.8 }); add(-6.6, -6.0, 32.0, { r: 0.8 });
    add(-5.9, -6.0, 34.2, { r: 0.5, sprint: false });
    for (const st of g.world.wellSteps) add(st.x, st.y, st.z, { r: 0.42, sprint: false });
    add(-6.0, -0.6, 38.8, { r: 0.6 }); add(-6.0, -0.6, 41.6, { r: 0.7 });
    // ---- Gallery: go to the parkour ledge for the Tide God shard ----
    add(-6.0, -0.6, 43.4, { r: 0.7 });
    add(-6.3, -0.6, 46.0, { r: 0.7 });
    add(-6.7, -0.6, 48.5, { r: 0.6 });
    add(-8.0, -0.6, 48.85, { r: 0.45, walk: true, sprint: false });
    add(-8.0, 0.3, 50.0, { r: 0.5, jump: true, jumpDist: 0.98, walk: true, sprint: false });
    add(-8.42, 0.3, 50.25, { r: 0.32, walk: true, sprint: false });
    add(-9.05, 1.1, 51.95, { r: 0.55, jump: true, jumpDist: 1.18, walk: true, sprint: false });
    add(-9.1, 1.9, 54.7, { r: 0.6, jump: true, jumpDist: 1.55, walk: true, sprint: false });
    wp.push({ act: 'wait', t: 0.25 });
    // drop back down and return to the stairs
    add(-6.4, -0.6, 56.6, { r: 0.9, sprint: false });
    add(-5.6, -0.6, 51.2, { r: 0.9 });
    add(-2.0, -0.6, 45.8, { r: 0.9 });
    add(3.6, -0.6, 46.2, { r: 0.7 });
    add(3.8, 0.3, 48.3, { r: 0.8 }); add(3.8, 1.4, 51.4, { r: 0.7 }); add(3.8, 1.4, 53.2, { r: 0.6 });
    add(6.1, 1.4, 55.0, { r: 0.6 }); add(6.1, 2.4, 56.95, { r: 0.42, sprint: false });
    add(6.1, 2.4, 58.05, { r: 0.35, gapJump: true, jumpDist: 1.5, walk: true, sprint: false });
    add(6.1, 2.4, 59.65, { r: 0.65, walk: true, sprint: false });
    add(3.5, 2.4, 59.9, { r: 0.6, sprint: false }); add(3.5, 3.0, 61.6, { r: 0.6 }); add(3.5, 3.0, 62.8, { r: 0.6 }); add(3.5, 3.0, 64.9, { r: 0.8 });
    // ---- Cistern: drop into the basin for the Sunken shard, climb the blocks out ----
    add(3.5, 3.0, 66.6, { r: 0.6 });
    add(4.2, 3.0, 67.1, { r: 0.5, sprint: false });
    add(4.2, -1.5, 70.6, { r: 0.6, sprint: false });
    wp.push({ act: 'wait', t: 0.25 });
    add(1.75, -1.5, 73.9, { r: 0.5, walk: true, sprint: false });
    add(1.75, -0.5, 75.2, { r: 0.45, jump: true, jumpDist: 1.65, walk: true, sprint: false });
    add(3.25, 0.5, 75.3, { r: 0.45, jump: true, jumpDist: 1.15, walk: true, sprint: false });
    add(4.75, 1.5, 75.3, { r: 0.45, jump: true, jumpDist: 1.15, walk: true, sprint: false });
    add(6.25, 2.5, 75.3, { r: 0.45, jump: true, jumpDist: 1.15, walk: true, sprint: false });
    add(6.25, 3.0, 76.7, { r: 0.5, walk: true, sprint: false });
    add(8.4, 3.0, 76.9, { r: 0.6 }); add(8.4, 3.0, 66.6, { r: 0.6 }); add(1.6, 3.0, 66.0, { r: 0.7 });
    add(-1.7, 3.0, 67.4, { r: 0.6, sprint: false });
    add(-2.6, 3.8, 69.6, { r: 0.75, jump: true, jumpDist: 1.95, walk: true, sprint: false });
    add(-2.6, 3.8, 70.45, { r: 0.5, walk: true, sprint: false });
    add(-2.6, 4.6, 73.1, { r: 0.75, jump: true, jumpDist: 2.65, walk: true, sprint: false });
    add(-2.6, 4.6, 73.85, { r: 0.5, walk: true, sprint: false });
    add(-1.9, 5.4, 76.4, { r: 0.8, jump: true, jumpDist: 2.65, walk: true, sprint: false });
    add(-1.4, 5.4, 78.4, { r: 0.6 }); add(-1.4, 5.4, 79.7, { r: 0.55 }); add(2.2, 5.4, 79.7, { r: 0.5, sprint: false });
    const sp = g.world.spillSteps;
    const spAdd = (st) => add(st.x, st.y, st.z, { r: 0.42, sprint: false });
    for (let i = 0; i < 7; i++) spAdd(sp[i]);
    add(2.2, 7.6, 84.75, { r: 0.5, sprint: false }); add(-0.9, 7.6, 84.75, { r: 0.5, sprint: false });
    for (let i = 7; i < 14; i++) spAdd(sp[i]);
    add(-1.4, 9.8, 79.65, { r: 0.5, sprint: false }); add(0.9, 9.8, 79.65, { r: 0.5, sprint: false });
    for (let i = 14; i < 21; i++) spAdd(sp[i]);
    add(2.2, 12.0, 84.75, { r: 0.5, sprint: false });
    add(2.2, 12.0, 86.4, { r: 0.8 }); add(1.6, 12.0, 88.6, { r: 0.8 }); add(1.0, 12.0, 90.6, { r: 0.6 });
    wp.push({ act: 'wait', t: 0.25 }); wp.push({ act: 'interact', t: 0.7 });
    window.__route = wp; window.__autoResult = null;
    g.startAutopilot(wp, (A) => { window.__autoResult = { i: A.i, n: wp.length, failed: A.failed, info: g.info() }; });
  });
  const t0 = Date.now(); let last = -1; let lastLog = 0;
  while (Date.now() - t0 < 110000) {
    await page.waitForTimeout(300);
    const st = await page.evaluate(() => { const i = window.__game.info(); i.res = window.__autoResult; i.wp = window.__game.G.autopilot ? window.__game.G.autopilot.waypoints[window.__game.G.autopilot.i] : null; return i; });
    const now = Date.now();
    if ((st.auto && st.auto.i !== last) || now - lastLog > 4000) {
      last = st.auto ? st.auto.i : last; lastLog = now;
      console.log(`[${((now - t0) / 1000).toFixed(1)}s] ${st.state} wp=${st.auto ? st.auto.i + '/' + st.auto.n : '-'} pos=[${st.pos.map(v => v.toFixed(1)).join(',')}] water=${st.water.toFixed(2)} shards=${st.shards} t=${st.time.toFixed(1)} next=${st.wp ? JSON.stringify(st.wp).slice(0, 100) : 'none'}`);
    }
    if (st.state === 'victory' || (st.auto && st.auto.failed) || st.fade) {
      console.log('END', JSON.stringify({ state: st.state, shards: st.shards, time: st.time, failed: st.auto && st.auto.failed, wp: st.auto && st.auto.i, pos: st.pos }));
      break;
    }
  }
  await page.waitForTimeout(400);
  console.log('FINAL', JSON.stringify(await page.evaluate(() => ({ shards: window.__game.world.shards.map(s => ({ id: s.id, collected: s.collected })), count: window.__game.G.shards, best: window.__game.G.best, pending: window.__game.G.pendingVictory }))));
  console.log('LOGS', logs.slice(0, 8).join('\n'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
