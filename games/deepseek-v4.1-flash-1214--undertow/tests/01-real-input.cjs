const { boot, info } = require('./lib.cjs');
const assert = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const { browser, page, logs } = await boot();
  await page.waitForTimeout(800);
  // 1. Real click on Begin button
  await page.click('#btn-start');
  await page.waitForTimeout(800);
  let i = await info(page);
  assert(i.state === 'playing', 'click Begin -> state playing');
  assert(i.locked === true, 'pointer lock acquired after click (locked=' + i.locked + ', lockFailed=' + i.lockFailed + ')');
  // 2. Walk with real keyboard: Shift+W from causeway to the altar (poll instead of fixed sleeps: software-GL frame rate varies)
  await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW');
  let mid = null;
  const walkT0 = Date.now();
  while (Date.now() - walkT0 < 40000) {
    await page.waitForTimeout(250);
    i = await info(page);
    if (!mid && i.pos[2] > 4) mid = i;
    if (i.pos[2] > 27.2 || i.prompt === 'Take the Moon Pearl') break;
  }
  if (!mid) mid = i;
  // keep pressing briefly so the player ends up against the pedestal and the prompt is up
  for (let k = 0; k < 12 && i.prompt !== 'Take the Moon Pearl'; k++) { await page.waitForTimeout(200); i = await info(page); }
  await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  await page.waitForTimeout(400);
  i = await info(page);
  console.log('mid', JSON.stringify({ pos: mid.pos.map(v=>+v.toFixed(1)), state: mid.state }), 'end', JSON.stringify({ pos: i.pos.map(v=>+v.toFixed(1)), prompt: i.prompt, state: i.state }));
  assert(i.pos[2] > 20 && i.pos[1] < -4, 'WASD walked down the corridor into the vault');
  assert(i.prompt === 'Take the Moon Pearl', 'interaction prompt appears at the altar');
  await page.screenshot({ path: 'out/real_altar_prompt.png' });
  // 3. Mouse look while pointer-locked
  const yaw0 = i.yaw;
  await page.mouse.move(640, 360); await page.mouse.move(780, 360, { steps: 6 });
  await page.waitForTimeout(200);
  i = await info(page);
  assert(Math.abs(i.yaw - yaw0) > 0.08, `mouse look rotated the camera (dyaw=${(i.yaw - yaw0).toFixed(3)})`);
  // look back at the pearl using arrow keys (keyboard fallback)
  const yawBefore = i.yaw;
  await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(400); await page.keyboard.up('ArrowLeft'); await page.waitForTimeout(150);
  i = await info(page);
  console.log('arrow turn dyaw', (i.yaw - yawBefore).toFixed(3));
  // 4. Take the pearl with E (re-aim by teleport-free: walk backward/forward? Use eval to set yaw? No - simulate mouse back)
  await page.evaluate(() => { const g = window.__game; g.player.yaw = Math.PI; g.player.pitch = 0.1; });
  await page.waitForTimeout(300);
  i = await info(page);
  assert(i.prompt === 'Take the Moon Pearl', 'prompt restored facing the pearl');
  await page.keyboard.press('KeyE');
  for (let k = 0; k < 30; k++) { await page.waitForTimeout(150); i = await info(page); if (i.state === 'escape') break; }
  await page.waitForTimeout(400);
  i = await info(page);
  assert(i.state === 'escape' && i.hasPearl, 'pressing E takes the Moon Pearl and starts the escape');
  assert(i.water > -5.85 && i.water < -4.9, 'tide started rising (water=' + i.water.toFixed(2) + ')');
  // 5. Mute toggle
  await page.keyboard.press('KeyM');
  let muted = await page.evaluate(() => window.__game.audio.muted);
  assert(muted === true, 'M toggles mute on');
  await page.keyboard.press('KeyM');
  // 6. Pointer-lock loss -> pause
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForTimeout(500);
  i = await info(page);
  let pauseVisible = await page.evaluate(() => !document.getElementById('screen-pause').classList.contains('hidden'));
  assert(i.paused === true && pauseVisible, 'losing pointer lock opens the pause screen');
  await page.screenshot({ path: 'out/real_pause.png' });
  const tPause = i.time; await page.waitForTimeout(700); const i2 = await info(page);
  assert(Math.abs(i2.time - tPause) < 1e-6, 'timer is frozen while paused');
  // 7. Resume with click
  await page.click('#btn-resume');
  await page.waitForTimeout(600);
  i = await info(page);
  assert(i.paused === false && i.state === 'escape', 'clicking Resume continues the escape');
  // 8. Pause -> Restart Run
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForTimeout(400);
  await page.click('#btn-restart');
  await page.waitForTimeout(700);
  i = await info(page);
  const post = await page.evaluate(() => { const g = window.__game; return { pearlVisible: g.world.pearl.group.visible, pearlTaken: g.world.pearl.taken, water: g.water.innerLevel, rockfall: g.world.rockfall.group.visible, rockCol: g.world.rockfallColliders.some(c => c.enabled), shards: g.world.shards.filter(s=>s.collected).length, pebble: g.world.beacon.lit, obj: document.getElementById('objective-text').textContent }; });
  console.log('restart state', JSON.stringify(post));
  assert(i.state === 'playing' && Math.abs(i.pos[2] + 10.5) < 0.2 && i.time === 0 && i.hasPearl === false, 'Restart Run resets the player to the causeway and timer to zero');
  assert(post.pearlVisible && !post.pearlTaken && Math.abs(post.water + 5.85) < 0.01 && !post.rockfall && !post.rockCol && post.shards === 0 && !post.pebble, 'world resets: pearl, tide, rockfall, shards, beacon');
  assert(post.obj.includes('Take the Moon Pearl'), 'objective resets');
  // 9. Pause -> Return to Title -> start again
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForTimeout(400);
  await page.click('#btn-quit');
  await page.waitForTimeout(500);
  i = await info(page);
  const titleVisible = await page.evaluate(() => !document.getElementById('screen-title').classList.contains('hidden'));
  assert(i.state === 'title' && titleVisible, 'Return to Title shows the title screen');
  await page.click('#btn-start');
  await page.waitForTimeout(700);
  i = await info(page);
  assert(i.state === 'playing', 'can begin again from the title');
  console.log('LOGS', logs.slice(0, 12).join('\n'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
