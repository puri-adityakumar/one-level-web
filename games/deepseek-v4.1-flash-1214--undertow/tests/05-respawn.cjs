const { boot, info } = require('./lib.cjs');
const assert = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function waitFor(page, pred, timeout = 5000, step = 80) {
  const t0 = Date.now(); let i;
  while (Date.now() - t0 < timeout) { i = await info(page); if (pred(i)) return i; await page.waitForTimeout(step); }
  return i;
}
(async () => {
  const { browser, page, logs } = await boot();
  await page.evaluate(() => window.__game.startRun());
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const g = window.__game;
    g.devEscape({ tide: 0.85, cp: 2, time: 46 });
    g.player.teleport(-6.0, -0.6, 40.5, Math.PI, 0);
    g.G.camSnap = true;
  });
  let i = await waitFor(page, (s) => s.submerged && s.swimming, 2000);
  console.log('flooded corridor', JSON.stringify({ pos: i.pos.map(v=>+v.toFixed(1)), water: +i.water.toFixed(2), submerged: i.submerged, swimming: i.swimming }));
  assert(i.submerged && i.swimming, 'player is submerged and swimming inside the flooded corridor');
  await page.evaluate(() => { window.__game.player.breath = 0.35; });
  i = await waitFor(page, (s) => s.fade === true, 2000);
  assert(i.fade === true, 'breath hitting zero starts the drowning fade');
  // wait through out-fade (0.85s) and until teleport happened
  i = await waitFor(page, (s) => Math.abs(s.pos[0] + 6) < 0.4 && s.pos[2] < 41 && s.pos[2] > 38.5 && s.breath > 25, 4000);
  console.log('after respawn', JSON.stringify({ pos: i.pos.map(v=>+v.toFixed(1)), water: +i.water.toFixed(2), breath: +i.breath.toFixed(1), cp: i.cp, fade: i.fade, state: i.state }));
  assert(Math.abs(i.pos[0] + 6) < 0.4 && i.pos[2] < 41 && i.pos[2] > 38.5, 'respawned at the gallery-door checkpoint');
  assert(i.water < -0.8 && i.water > -2.0, 'tide receded to the checkpoint safe level (water=' + i.water.toFixed(2) + ')');
  assert(i.breath > 25, 'breath restored');
  i = await waitFor(page, (s) => s.fade === false, 6000);
  assert(i.fade === false && !i.submerged, 'checkpoint is dry after the tide recedes and fade completes');
  const w1 = i.water; i = await waitFor(page, (s) => s.water > w1 + 0.15, 6000);
  assert(i.water > w1 + 0.1, `tide resumes rising after respawn (${w1.toFixed(2)} -> ${i.water.toFixed(2)})`);
  // Dive with C in deep water: breath drains
  await page.evaluate(() => { const g = window.__game; g.G.checkpoint = g.world.checkpoints[3]; g.G.cpIndex = 3; g.water.surgeTarget = 0; g.water.innerLevel = 6.2; g.water.outerLevel = 7.0; g.player.teleport(0.0, 3.2, 50.0, Math.PI, 0.2); g.player.breath = 20; g.G.camSnap = true; });
  await page.waitForTimeout(250);
  const before = await info(page);
  await page.keyboard.down('KeyC'); await page.waitForTimeout(1600); await page.keyboard.up('KeyC');
  const after = await info(page);
  console.log('dive test', JSON.stringify({ before: { y: +before.pos[1].toFixed(1), breath: +before.breath.toFixed(1), sub: before.submerged }, after: { y: +after.pos[1].toFixed(1), breath: +after.breath.toFixed(1), sub: after.submerged } }));
  assert(after.breath < before.breath - 0.4 && after.submerged, 'holding C dives and drains breath');
  // Fall out of bounds -> fell respawn to checkpoint 3
  await page.evaluate(() => { window.__game.player.teleport(0, -19, 20, Math.PI, 0); });
  i = await waitFor(page, (s) => s.fade === true, 1500);
  assert(i.fade === true, 'falling out of the world triggers a respawn');
  i = await waitFor(page, (s) => s.fade === false && Math.abs(s.pos[2] - 61.9) < 1.2, 5000);
  console.log('after fall', JSON.stringify({ pos: i.pos.map(v=>+v.toFixed(1)), water: +i.water.toFixed(2), cp: i.cp, fade: i.fade, state: i.state }));
  assert(i.fade === false && i.cp === 3 && Math.abs(i.pos[2] - 61.9) < 1.2, 'fell -> respawned at the viaduct crest checkpoint');
  console.log('LOGS', logs.slice(0, 10).join('\n'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
