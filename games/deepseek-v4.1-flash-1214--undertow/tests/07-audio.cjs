const { boot, info } = require('./lib.cjs');
const assert = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const { browser, page, logs } = await boot();
  await page.click('#btn-start');
  await page.waitForTimeout(1200);
  const a1 = await page.evaluate(() => { const a = window.__game.audio; return { ready: a.ready, state: a.ctx && a.ctx.state, mode: a.mode, muted: a.muted, step: a.step }; });
  console.log('audio after start', JSON.stringify(a1));
  assert(a1.ready === true, 'AudioContext initialised after the Begin click');
  // invoke every SFX once and make sure none throws
  const sfx = await page.evaluate(async () => {
    const a = window.__game.audio; const out = {};
    const calls = { footstep: [0.3, true], jump: [true], land: [8], splash: [true], swim: [], heartbeat: [0.8], pickupPearl: [], startTide: [], rockfall: [], shard: [], checkpoint: [], drown: [], respawn: [], surge: [], igniteBeacon: [], uiClick: [], uiHover: [], denied: [] };
    for (const [k, args] of Object.entries(calls)) { try { a[k](...args); out[k] = 'ok'; } catch (e) { out[k] = 'ERR ' + e.message; } }
    try { a.setMode('escape'); a.setProgress(0.5); a.setSubmerged(true); a.setWind(0.2); a.setPaused(true); a.setPaused(false); a.setSubmerged(false); a.setMode('victory'); a.setMode('calm'); out.setters = 'ok'; } catch (e) { out.setters = 'ERR ' + e.message; }
    return out;
  });
  console.log('sfx', JSON.stringify(sfx));
  assert(Object.values(sfx).every(v => v === 'ok'), 'all audio SFX + setters run without throwing');
  await page.waitForTimeout(1800);
  const a2 = await page.evaluate(() => { const a = window.__game.audio; return { state: a.ctx.state, step: a.step, next: +(a.nextStepTime - a.ctx.currentTime).toFixed(2) }; });
  console.log('audio scheduler', JSON.stringify(a2));
  await page.waitForTimeout(1300); const a2b = await page.evaluate(() => window.__game.audio.step); assert(a2b > a2.step, 'music scheduler keeps advancing steps (' + a2.step + ' -> ' + a2b + ')');
  // real flow: take pearl -> mode escape; victory -> mode victory
  await page.evaluate(() => { const g = window.__game; g.player.teleport(0, -6, 26.2, Math.PI, 0.1); });
  await page.waitForTimeout(300);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(600);
  const mode1 = await page.evaluate(() => window.__game.audio.mode);
  assert(mode1 === 'escape', 'music switches to escape mode on pearl pickup');
  await page.evaluate(() => { const g = window.__game; g.devEscape({ tide: 0.95, cp: 5, time: 50 }); g.player.teleport(1.4, 12.0, 90.6, Math.PI - 0.2, 0.15); });
  await page.waitForTimeout(400);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(600);
  const a3 = await page.evaluate(() => ({ mode: window.__game.audio.mode, state: window.__game.G.state }));
  assert(a3.mode === 'victory' && a3.state === 'victory', 'music switches to victory mode on beacon ignition');
  console.log('LOGS', logs.slice(0, 10).join('\n'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
