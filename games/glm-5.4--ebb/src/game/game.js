// Game flow: approach, theft, flood, three endings, restart. Owns the player, the water level,
// the pearl, the gate, prompts, subtitles and the camera.
import * as THREE from 'three';
import { createWorld, box as cbox, cylinder as ccyl, heightfield as chf, raycast } from '../core/collision.js';
import { createPlayer } from '../core/player.js';
import { buildWorld, FOG_AIR, FOG_WATER } from '../world/world.js';
import { L } from '../world/level.js';
import { MOON_DIR } from '../world/sky.js';
import { createInput } from '../core/input.js';
import { createHUD, fmtTime } from './hud.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const START_YAW = 2.65, START_PITCH = 0.14;

export const ENDINGS = {
  A: ['You got in. You took it. You got out.<br>You just didn’t <i>keep</i> it.', 'The chapel has its pearl again, set a little higher than before. Someone will find it there and call it a miracle. You got a story nobody will believe.'],
  B: ['You got in. You took it. You got out —<br>and you <i>kept it</i>.', 'Somewhere under the cliff the sea is still looking for its heart. From up here you can hear every wave it sends looking.'],
  C: ['You got in. You put it back. You got out.', 'The water went home. So did you. The sea will not remember you. The chapel will.'],
};

export function createGame({ engine, M, settings, audio }) {
  const { scene, camera } = engine;
  const input = createInput(engine.renderer.domElement);
  const hud = createHUD();
  const world = buildWorld(engine, M);
  const level = world.level;
  const G = { state: 'title', phase: 'approach', pearl: 'stand', time: 0, floodT: 0, escapeT: 0, waterY: L.seaLow, flags: {}, blackout: false, lastTorchCount: 0 };
  const V = { eye: { x: 0, y: 0, z: 0 }, fwd: new THREE.Vector3(), right: new THREE.Vector3(), bob: 0, roll: 0, fov: settings.fov, underA: 0, lowA: 0, swayX: 0, swayY: 0 };
  const readJSON = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return Array.isArray(v) || (v && typeof v === 'object') ? v : d; } catch (e) { return d; } };
  const save = { endings: readJSON('ebb.endings', []), best: readJSON('ebb.best', {}) };

  // ---------- physics ----------
  const cw = createWorld({ cell: 4 });
  for (const d of [...level.solids, ...world.terrain.solids]) {
    d.collider = d.kind === 'box'
      ? cbox({ x: d.cx - d.sx / 2, y: d.cy - d.sy / 2, z: d.cz - d.sz / 2 }, { x: d.cx + d.sx / 2, y: d.cy + d.sy / 2, z: d.cz + d.sz / 2 }, { yaw: d.yaw || 0, tag: d.tag, id: d.id })
      : ccyl(d.x, d.z, d.y0, d.y1, d.r, { tag: d.tag, id: d.id });
    cw.add(d.collider);
  }
  const hf = chf(level.heightfield.fn, level.heightfield.min, level.heightfield.max, { tag: 'terrain' });
  cw.add(hf);
  const boxes = level.interiorBoxes;
  const inside = (p) => { for (const b of boxes) if (p.x > b.min.x && p.x < b.max.x && p.y > b.min.y && p.y < b.max.y && p.z > b.min.z && p.z < b.max.z) return true; return false; };
  const player = createPlayer(cw, { filter: (c) => c !== hf || !inside(player.pos) });
  player.eye(V.eye);
  const gateSolid = level.solids.find((d) => d.id === 'gateDoor');
  const grateSolid = level.solids.find((d) => d.id === 'grate');

  // ---------- pearls ----------
  const pearl = world.pearl;
  const home = new THREE.Vector3(L.pearlHome.x, L.pearlHome.y, L.pearlHome.z);
  const socketPos = new THREE.Vector3(L.socket.x, L.socket.y, L.socket.z);
  world.pearlSources = () => {
    if (G.pearl === 'hand') return [V.eye];
    if (G.pearl === 'socket') return [socketPos];
    return [home];
  };
  world.onTorchOut = (t) => { audio.event('torchOut', { pos: t.pos, vol: 0.8 }); if (t.loop) { t.loop.stop(0.4); t.loop = null; } };
  let humLoop = null;
  const humAt = (pos, vol) => { if (humLoop) humLoop.stop(0.6); humLoop = pos ? audio.loop('hum', { pos, vol }) : null; };
  world.onGlyph = (g) => { audio.event('glyph', { pos: g.pos, vol: 0.35, pitch: 0.8 + clamp(g.pos.y / 14, 0, 1) * 0.9 }); };

  // ---------- audio hooks ----------
  const env = { last: '' };
  function updateAudio(dt) {
    const p = player.pos;
    let e = 'outside';
    if (Math.abs(p.x) < 1.8 && p.z > 14 && p.y < 4) e = 'siphon';
    else if (inside(p)) e = 'chapel';
    if (e !== env.last) { env.last = e; audio.setEnvironment(e); }
    const f = V.fwd;
    audio.setListener(V.eye, { x: f.x, y: f.y, z: f.z }, { x: 0, y: 1, z: 0 });
    audio.setUnderwater(player.headUnder);
    const flood01 = G.phase === 'flood' ? clamp((G.waterY - L.seaLow) / (7 - L.seaLow), 0, 1) : G.phase === 'drain' ? clamp((G.waterY - L.seaLow) / (7 - L.seaLow), 0, 1) * 0.5 : 0;
    audio.setFlood(flood01);
    audio.setTension(player.headUnder && player.breath < 0.4 ? 1 - player.breath / 0.4 : 0);
  }
  let heartT = 0;
  function heartbeat(dt) {
    if (player.headUnder && player.breath < 0.45) {
      heartT -= dt;
      if (heartT <= 0) { heartT = 0.45 + player.breath * 1.6; audio.event('heartbeat', { vol: 1 - player.breath * 1.2 }); }
    } else heartT = 0;
  }

  // ---------- flow ----------
  function setObjective() {
    const hudK = G.phase === 'approach' ? 'Goal' : 'Get out';
    let text;
    if (G.phase === 'approach') text = 'Get in · find the Ebb Pearl';
    else if (G.phase === 'drain') text = 'The water is going · leave the way you came';
    else if (G.phase === 'calm') text = 'Leave · or take it again';
    else if (level.gate.state !== 'closed') text = 'Climb the Moonwell · up';
    else text = 'The sea is coming in · go up';
    hud.setObjective(hudK, text);
  }
  function say(key, text, hold = 0) { if (G.flags[key]) return; G.flags[key] = true; hud.say(text, hold); }
  function once(key, fn) { if (G.flags[key]) return; G.flags[key] = true; fn(); }

  function takePearl() {
    G.pearl = 'hand'; G.phase = 'flood'; G.floodT = 0; G.escapeT = 0;
    pearl.hideWorld(); pearl.showHand(true); humAt(null);
    world.glyphAwakeAt = G.time + 1.6;
    audio.event('pickup'); audio.setMusic('flood');
    hud.say('Got it.');
    G.flags.pickupAt = G.time;
    setObjective();
  }
  function returnPearl() {
    G.pearl = 'stand'; G.phase = 'drain'; G.flags.returned = true;
    pearl.showHand(false); pearl.showWorld(home); humAt(home, 0.45);
    audio.event('socketOut'); audio.setMusic('explore');
    hud.say('…There. The sea forgets. So will I.');
    setObjective();
  }
  function socketPearl() {
    G.pearl = 'socket'; pearl.showHand(false); pearl.showWorld(socketPos); humAt(socketPos, 0.5);
    level.gate.state = 'opening'; level.gate.t = 0;
    audio.event('socketIn'); audio.event('gateOpen', { pos: socketPos, vol: 0.8 });
    hud.say('…It wants to keep it. I can take it back any time.');
    setObjective();
  }
  function unsocketPearl() {
    G.pearl = 'hand'; pearl.hideWorld(); pearl.showHand(true); humAt(null);
    level.gate.state = 'closing'; level.gate.t = 0;
    audio.event('socketOut'); audio.event('gateClose', { pos: socketPos });
    setObjective();
  }

  function resetRun() {
    G.phase = 'approach'; G.pearl = 'stand'; G.floodT = 0; G.escapeT = 0; G.flags = {}; G.blackout = false;
    G.waterY = L.seaLow;
    for (const d of [gateSolid, grateSolid]) if (d && d.removed) { cw.add(d.collider); d.removed = false; }
    const gate = level.gate; gate.state = 'closed'; gate.t = 0; gate.door.position.y = L.gate.y + 0.25; moveDoorGlyphs(0); gate.socketMesh.visible = true;
    const grate = level.grate; grate.broken = false; grate.t = 0; grate.group.rotation.set(0, 0, 0); grate.bars.forEach((b) => b.rotation.set(0, 0, 0));
    for (const t of level.torches) { t.lit = true; t.flame.visible = true; t.light.intensity = t.base; }
    level.lampFlame.visible = true; level.lamp.intensity = 9;
    pearl.showHand(false); pearl.showWorld(home);
    world.glyphAwakeAt = null; world.glyphs.list.forEach((g) => { g.glow = 0; g.chimeAt = -99; });
    world.water.setInteriorVisible(false); world.water.setHeight(G.waterY);
    const s = L.start; player.teleport(s.x, terrainY(s.x, s.z), s.z, { yaw: START_YAW, pitch: START_PITCH });
    player.headUnder = false; player.depth = 0; // teleport judges the water by its previous level; the start is always in air
    hud.clearSay(); hud.hidePrompt(); hud.hideHint(); hud.setTimer(null); hud.setBreath(1, false, false); hud.setFlash(0); hud.setLowBreath(0);
    setObjective();
    audio.stopAll(0.3); audio.setMusic('explore'); env.last = '';
    for (const t of level.torches) { if (t.loop) t.loop.stop(0.05); t.loop = audio.loop('torch', { pos: t.pos, vol: t.candle ? 0.22 : 0.45 }); }
    humAt(home, 0.45);
    audio.event('respawn', { vol: 0.5 });
    G.flags.began = false;
  }

  function startRun() {
    resetRun();
    G.state = 'play';
    hud.show(true);
    hud.setCrosshair(true);
    input.setEnabled(true); input.keys.clear();
    input.requestLock();
    once('begin', () => {
      hud.say('Low tide. The Low Chapel is open until the sea remembers it.');
      hud.say('They say a pearl in there holds the water back. I’m here to rob it.', 0.5);
      hud.hint(hud.hintHTML(['W', 'A', 'S', 'D'], 'move'), 7);
    });
  }
  function pause(auto) {
    if (G.state !== 'play') return;
    G.state = 'paused';
    input.setEnabled(false); input.exitLock();
    ui.show('pause');
    audio.pause();
  }
  function resume() {
    if (G.state !== 'paused') return;
    G.state = 'play';
    ui.show(null);
    input.setEnabled(true); input.requestLock();
    audio.resume();
  }
  let ui;
  function setUI(u) { ui = u; }

  // ---------- water, gate, grate ----------
  function updateWater(dt) {
    if (G.phase === 'flood') {
      G.floodT += dt; G.escapeT += dt;
      const rate = 0.05 + 0.035 * Math.min(1, G.floodT / 150);
      G.waterY = Math.min(L.seaMax, G.waterY + rate * dt);
    } else if (G.phase === 'drain') {
      G.waterY = Math.max(L.seaLow, G.waterY - 0.7 * dt);
      if (G.waterY <= L.seaLow + 1e-4) { G.phase = 'calm'; G.escapeT += dt; setObjective(); }
    }
    world.waterY = G.waterY; world.water.setHeight(G.waterY);
    world.water.setInteriorVisible(G.waterY > L.seaLow + 0.01);
    world.flood = clamp((G.waterY - L.seaLow) / 6, 0, 1);
  }
  function moveDoorGlyphs(k) { for (const gl of world.doorGlyphs) { gl.pos.y = L.gate.y - 0.2 + 4.45 * k; gl.dirty = true; } }
  function updateGate(dt) {
    const gate = level.gate;
    if (gate.state === 'opening') {
      gate.t += dt / 4.2; const k = smooth(Math.min(1, gate.t));
      gate.door.position.y = L.gate.y + 0.25 + 4.45 * k; moveDoorGlyphs(k);
      if (gate.t >= 1) { gate.state = 'open'; if (!gateSolid.removed) { cw.remove(gateSolid.collider); gateSolid.removed = true; } }
    } else if (gate.state === 'closing') {
      if (gateSolid.removed) { cw.add(gateSolid.collider); gateSolid.removed = false; }
      gate.t += dt / 2.5; const k = smooth(Math.min(1, gate.t));
      gate.door.position.y = L.gate.y + 0.25 + 4.45 * (1 - k); moveDoorGlyphs(1 - k);
      if (gate.t >= 1) gate.state = 'closed';
    }
  }
  function updateGrate(dt) {
    const g = level.grate;
    if (!g.broken && G.phase === 'flood' && G.floodT > 5.5) {
      g.broken = true; cw.remove(grateSolid.collider); grateSolid.removed = true;
      audio.event('gateClose', { pos: new THREE.Vector3(0, -1.3, L.pit.z1), vol: 0.6 }); audio.event('stoneFall', { pos: new THREE.Vector3(0, -1.5, 8), vol: 0.8 });
      hud.say('The grate just gave way.');
    }
    if (g.broken && g.t < 1) { g.t += dt / 0.6; const k = smooth(Math.min(1, g.t)); g.bars.forEach((b, i) => { b.rotation.x = -1.35 * k; b.position.z = -0.45 * k * (0.7 + (i % 3) * 0.15); b.position.y = -0.2 * k; }); }
  }

  // ---------- interaction ----------
  const tmp = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  // line of sight from the eye to a point: no interacting through walls (the socket sits in a doorway)
  function canSee(x, y, z, slack = 0.12) {
    rayDir.set(x - V.eye.x, y - V.eye.y, z - V.eye.z);
    const d = rayDir.length(); if (d < 0.3) return true;
    rayDir.divideScalar(d);
    const hit = raycast(cw, V.eye, rayDir, d, { filter: player.filterOpts.filter });
    return !hit || hit.dist > d - slack;
  }
  function facing(x, y, z, minDot = 0.55) { tmp.set(x - V.eye.x, y - V.eye.y, z - V.eye.z).normalize(); return tmp.dot(V.fwd) > minDot; }
  function updateInteraction() {
    const p = player.pos;
    const dStand = Math.hypot(p.x - home.x, p.z - home.z), dSock = Math.hypot(p.x - socketPos.x, p.z - socketPos.z);
    let prompt = null;
    const nearStandY = Math.abs(p.y - L.dais.y) < 2.0, nearSockY = Math.abs(p.y - L.cornice.y) < 2.5;
    const seeStand = dStand < 3.2 && canSee(home.x, home.y + 0.05, home.z, 0.6), seeSocket = dSock < 3.2 && canSee(socketPos.x, socketPos.y, socketPos.z, 0.1);
    if (G.pearl === 'stand' && dStand < 2.7 && nearStandY && seeStand && facing(home.x, home.y, home.z, 0.35)) prompt = { text: 'Take the Ebb Pearl', fn: takePearl };
    else if (G.pearl === 'hand' && G.phase === 'flood' && dStand < 2.7 && nearStandY && seeStand && facing(home.x, home.y, home.z, 0.3)) prompt = { text: 'Put the Ebb Pearl back on the altar', fn: returnPearl, warn: true };
    else if (G.pearl === 'hand' && dSock < 2.6 && nearSockY && seeSocket) prompt = { text: 'Set the pearl in the Moon Gate · you will let go of it', fn: socketPearl, warn: true };
    else if (G.pearl === 'socket' && dSock < 2.6 && nearSockY && seeSocket) prompt = { text: 'Take the pearl back', fn: unsocketPearl };
    if (prompt) { hud.showPrompt(prompt.text, { warn: prompt.warn }); if (input.st.interactPressed) prompt.fn(); }
    else hud.hidePrompt();
  }

  // ---------- respawn ----------
  // which air the player may return to: never through a closed door or a wall of rock
  function zoneOf(p) {
    const SH = L.shaft;
    if (Math.abs(p.x) < SH.x1 + 0.6 && p.z > SH.z0 - 0.6 && p.z < SH.z1 + 0.6 && p.y > SH.y0 - 0.6) return 'shaft';
    if ((Math.abs(p.x) < 1.9 && p.z > L.pit.z1 - 0.6 && p.z < L.siphon.z1 + 0.7 && p.y < 3.4) || (Math.abs(p.x) < 1.6 && p.z > L.pit.z0 && p.z < L.pit.z1 && p.y < -0.6)) return 'siphon';
    if (p.z > L.siphon.z1 - 0.3 && p.y < 9) return 'terrace';
    return 'hall';
  }
  function respawn() {
    const p = player.pos, w = G.waterY;
    let best = null, bd = 1e9;
    const zone = zoneOf(p);
    for (const n of level.airNodes) {
      if (n.zone && n.zone !== zone && !(zone === 'siphon' && n.dive)) continue;
      const d = dist2(p.x, p.z, n.x, n.z) + Math.abs(p.y - n.y) * 0.3;
      if (d < bd) { bd = d; best = n; }
    }
    if (!best) best = level.airNodes.find((n) => n.dive) || level.airNodes[0];
    const float = w > best.y + 1.3 && best.float;
    const y = float ? w - 1.45 : Math.max(best.y, w - 1.45);
    player.teleport(best.x, y, best.z);
    if (float) { player.vel.y = 0; }
    G.blackout = false;
    audio.event('respawn', { vol: 0.7 });
  }

  // ---------- endings ----------
  const cine = { t: 0, from: null, to: null, key: null };
  function startEnding(key) {
    G.state = 'ending'; G.phase = 'ending'; cine.key = key; cine.t = 0;
    input.setEnabled(false);
    hud.hidePrompt(); hud.hideHint(); hud.setBreath(1, false, false); hud.setTimer(null); hud.setLowBreath(0);
    if (!save.endings.includes(key)) save.endings.push(key);
    const t = G.escapeT;
    if (save.best[key] === undefined || t < save.best[key]) save.best[key] = t;
    try { localStorage.setItem('ebb.endings', JSON.stringify(save.endings)); localStorage.setItem('ebb.best', JSON.stringify(save.best)); } catch (e) { /* storage unavailable */ }
    audio.event('ending' + key); audio.setMusic('ending' + key);
    const p = V.eye;
    const mh = new THREE.Vector3(MOON_DIR.x, 0, MOON_DIR.z).normalize();
    const base = key === 'A' ? new THREE.Vector3(0, L.plateau, 15.8) : key === 'B' ? new THREE.Vector3(world.terrain.crown.x, world.terrain.crown.top, world.terrain.crown.z) : new THREE.Vector3(p.x, p.y - 1.6, p.z);
    const to = { pos: base.clone().add(new THREE.Vector3(0, key === 'C' ? 5 : 5.5, 0)).addScaledVector(mh, -13), yaw: Math.atan2(-mh.x, -mh.z), pitch: 0.16 };
    cine.from = { pos: new THREE.Vector3(p.x, p.y, p.z), yaw: player.yaw, pitch: player.pitch };
    cine.to = to;
    cine.t = settings.motion === 'reduced' ? 6.9 : 0;
    if (cine.t > 90) applyCine();
  }
  function applyCine() {
    const a = cine.from, b = cine.to, k = smooth(clamp(cine.t / 7, 0, 1));
    camera.position.lerpVectors(a.pos, b.pos, k);
    let dy = b.yaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    camera.rotation.set(a.pitch + (b.pitch - a.pitch) * k, a.yaw + dy * k, 0, 'YXZ');
  }
  function finishEnding() {
    G.state = 'ended';
    hud.show(false);
    input.exitLock(); // give the mouse back before asking for a click
    const nudge = cine.key === 'A' && !save.endings.includes('B') ? '<br><br><i>There is another way out. The water came in from somewhere.</i>' : cine.key === 'C' ? '<br><br><i>Next time, keep it.</i>' : '';
    ui.showEnding(cine.key, ENDINGS[cine.key].join('<br><br>') + nudge, [['Escape', fmtTime(G.escapeT)], ['Endings found', `${save.endings.length} / 3`]], save.best[cine.key] !== undefined ? fmtTime(save.best[cine.key]) : undefined);
    audio.pause();
  }

  function checkEndings() {
    const p = player.pos;
    const crown = world.terrain.crown;
    if (G.pearl === 'hand' && G.state === 'play') {
      const onCrown = Math.abs(p.x - crown.x) < crown.sx / 2 + 0.4 && Math.abs(p.z - crown.z) < crown.sz / 2 + 0.4 && p.y > crown.top - 0.6 && p.y < crown.top + 1.5;
      const onPlateau = p.y > L.plateau - 0.6 && p.z > 11 && p.z < 21 && p.x > -12 && p.x < 12 && !(Math.abs(p.x) < 2.6 && p.z > 13.9 && p.z < L.shaft.z1 + 0.3);
      if (onCrown || onPlateau) { startEnding('B'); return; }
    }
    if (G.pearl === 'socket' && p.y > L.plateau - 0.6 && p.z > 11 && p.z < 21 && p.x > -12 && p.x < 12 && !(Math.abs(p.x) < 2.6 && p.z > 13.9 && p.z < L.shaft.z1 + 0.3)) { startEnding('A'); return; }
    if (G.pearl === 'stand' && (G.phase === 'drain' || G.phase === 'calm') && G.flags.returned && p.z < -39.6 && G.waterY < 0.2) { startEnding('C'); }
  }

  // ---------- narrative triggers ----------
  function updateStory() {
    const p = player.pos, t = G.time;
    if (p.z > -41.5) say('portal', 'A moon over the door. The Keepers were afraid of the sea. I’m here to rob them of the reason.');
    if (p.z > -29.4) { say('hall', 'Dry as a bone, at the bottom of the sea.'); once('hallHint', () => hud.hint(hud.hintHTML(['E'], 'interact'), 6)); }
    if (p.z > -14) say('gateSee', 'A gate up there, with a lock that wants a light. Not my problem yet.');
    if (G.pearl === 'stand' && dist2(p.x, p.z, home.x, home.z) < 6) say('nearPearl', 'There you are.');
    if (G.flags.pickupAt !== undefined) {
      const e = t - G.flags.pickupAt;
      if (e > 1.6) once('bell', () => { audio.event('bell', { pos: new THREE.Vector3(0, 11, -8.5), vol: 0.8 }); level.bellSwing = 1; });
      if (e > 3.0) once('rumble', () => { audio.event('rumble', { vol: 0.8 }); });
      if (e > 4.2) once('realise', () => { hud.say('…That’s the sea. That’s the sea coming in.', 0.3); hud.toast('Get out', 2.4); setObjective(); hud.setTimer('0:00.0'); });
    }
    if (G.phase === 'flood') {
      if (G.floodT > 17) say('wet', 'Up. Everything worth standing on is up.');
      if (G.floodT > 58) say('high', 'It isn’t stopping.');
      if (G.floodT > 130) say('veryHigh', 'The air’s going thin up here. Decide.');
      if (dist2(p.x, p.z, 0, 5) < 7 && G.floodT > 40) say('grateThink', 'Water’s coming out of that hole. It came from somewhere.');
      if (player.mode === 'swim' && !G.flags.swim) { G.flags.swim = true; hud.hint(hud.hintHTML(['W', 'A', 'S', 'D', 'C', 'Space'], 'swim · dive down · rise'), 8); hud.say('Deep enough to float. Good.'); }
      if (player.headUnder && !G.flags.dove) { G.flags.dove = true; hud.hint(hud.hintHTML(['C', 'Space'], 'dive · rise · watch your breath'), 7); }
      if (player.headUnder && p.z > 7 && p.z < 14 && !G.flags.tunnelTip) { G.flags.tunnelTip = true; hud.hint(hud.hintHTML(['C'], 'hold to dive · the tunnel dips, then climbs'), 6); }
      if (p.z < -31 && p.z > -38 && p.y < G.waterY + 1.6) say('tunnelWet', 'No. Not that way. Not anymore.');
      if (player.headUnder && p.z > 14.5 && Math.abs(p.x) < 1.8 && p.y < 3) say('siphon', 'Through. Keep going. Don’t stop.');
      if (p.z > 37 && p.y < 8 && !G.flags.terrace) { G.flags.terrace = true; hud.say('Out. Under the moon. Still holding it.'); hud.hint(hud.hintHTML(['Space'], 'jump the ledges · climb'), 6); }
      if (dist2(p.x, p.z, socketPos.x, socketPos.z) < 5 && Math.abs(p.y - L.cornice.y) < 2.5 && G.pearl === 'hand') say('socketSee', 'A lock that wants a light. Mine, as it happens.');
    }
  }

  // Depth costs breath: shallow water is free, a late dive through a full hall needs a sprint to survive
  const breathMult = (d) => (d < 3 ? 1 : d < 7 ? 1.4 : d < 12 ? 2.0 : 2.6);
  // ---------- player events ----------
  function handleEvents() {
    const evs = player.events;
    for (const e of evs) {
      switch (e.type) {
        case 'step': audio.event(e.wading ? 'wade' : G.waterY > pY() + 0.3 ? 'stepWet' : 'stepStone', { vol: e.wading ? 0.5 : 0.42 }); break;
        case 'swimStroke': audio.event('swimStroke', { vol: 0.5 }); break;
        case 'jump': audio.event('jump', { vol: 0.35 }); break;
        case 'land': audio.event('land', { vol: clamp(e.impact / 10, 0.3, 1) }); break;
        case 'splash': audio.event('splash', { vol: clamp(e.impact / 8, 0.35, 1) }); world.fx.splash(player.pos.x, G.waterY, player.pos.z, 18, 1); break;
        case 'dive': audio.event('dive', { vol: 0.7 }); world.fx.bubble(V.eye.x, V.eye.y, V.eye.z, 0.08, 0.3); break;
        case 'surface': audio.event('surface', { vol: 0.6 }); break;
        case 'mantle': audio.event('stepStone', { vol: 0.6, pitch: 0.8 }); break;
        case 'bump': audio.event('stepStone', { vol: 0.5, pitch: 0.6 }); break;
        case 'blackout': G.blackout = true; audio.event('blackout'); break;
        case 'revive': respawn(); break;
      }
    }
    evs.length = 0;
  }
  const pY = () => player.pos.y;

  // ---------- camera ----------
  function updateCamera(dt) {
    player.eye(V.eye);
    if (G.state === 'ending') { cine.t += dt; applyCine(); if (cine.t > 7.6) finishEnding(); }
    else if (G.state === 'title' || G.state === 'ended') {
      const s = L.start; const y = terrainY(s.x, s.z) + 1.7;
      camera.position.set(s.x + Math.sin(world.time * 0.13) * 0.35, y + Math.sin(world.time * 0.21) * 0.06, s.z);
      camera.rotation.set(START_PITCH + Math.sin(world.time * 0.09) * 0.01, START_YAW + Math.sin(world.time * 0.07) * 0.02, 0, 'YXZ');
      return;
    } else {
      camera.position.set(V.eye.x, V.eye.y, V.eye.z);
      const full = settings.motion !== 'reduced';
      const sp = Math.hypot(player.vel.x, player.vel.z);
      let bob = 0, roll = 0;
      if (full) {
        if (player.grounded && sp > 0.5) { V.bob += dt * sp * 1.85; bob = Math.sin(V.bob) * 0.028 * clamp(sp / 4, 0, 1.2); }
        if (player.mode === 'swim') { bob = Math.sin(world.time * 1.7) * 0.035; roll = Math.sin(world.time * 1.1) * 0.015; }
        const lat = player.vel.x * V.right.x + player.vel.z * V.right.z;
        roll += clamp(lat * -0.009, -0.03, 0.03);
        const targetFov = settings.fov + (player.sprinting && sp > 5 ? 4 : 0);
        V.fov += (targetFov - V.fov) * (1 - Math.exp(-dt * 6));
        if (Math.abs(camera.fov - V.fov) > 0.01) { camera.fov = V.fov; camera.updateProjectionMatrix(); }
      }
      camera.position.y += bob;
      camera.rotation.set(player.pitch, player.yaw, roll, 'YXZ');
    }
    camera.getWorldDirection(V.fwd);
    V.right.set(V.fwd.z, 0, -V.fwd.x).multiplyScalar(-1);
    // the carried pearl: a little lantern in the left hand
    if (pearl.vm.visible) {
      const swx = clamp(-player.vel.x * 0.006, -0.03, 0.03), swy = clamp(player.vel.y * 0.008, -0.04, 0.04);
      V.swayX += (swx - V.swayX) * (1 - Math.exp(-dt * 8)); V.swayY += (swy - V.swayY) * (1 - Math.exp(-dt * 8));
      pearl.vm.position.set(-0.27 + V.swayX, -0.24 + V.swayY + Math.sin(world.time * 1.6) * 0.006, -0.46);
      pearl.handLight.position.copy(camera.position).addScaledVector(V.fwd, 0.4).addScaledVector(V.right, -0.25); pearl.handLight.position.y -= 0.25;
      pearl.vmLight.position.copy(pearl.vm.children[0].position);
    }
  }

  // ---------- overlays ----------
  function updateOverlays(dt) {
    const under = G.state === 'play' && player.headUnder;
    V.underA += ((under ? 1 : 0) - V.underA) * (1 - Math.exp(-dt * 9));
    hud.setUnderwater(V.underA.toFixed(3));
    const low = under ? clamp((0.4 - player.breath) / 0.4, 0, 1) : 0;
    const pulse = low > 0 ? low * (0.45 + 0.3 * Math.sin(world.time * 7)) : 0;
    hud.setLowBreath(pulse.toFixed(3));
    if (G.blackout) V.flashA = Math.min(1, V.flashA + dt * 2.5);
    else if (G.state === 'play' && V.flashA > 0) V.flashA = Math.max(0, V.flashA - dt * 1.8);
    if (hud.flash !== V.flashA && (G.blackout || V.flashA > 0 || hud.flash > 0)) hud.setFlash(V.flashA.toFixed(3));
  }
  V.flashA = 0;

  // ---------- tick ----------
  let lockHintShown = false;
  function step(dt) {
    G.time += dt;
    hud.update(dt);
    if (G.state === 'play') {
      const inp = input.poll(dt);
      if (inp.pausePressed) { pause(); }
      else {
        input.sensitivity = settings.sensitivity; input.invertY = !!settings.invert;
        player.update(dt, inp, { waterY: G.waterY, depthBreathMult: breathMult });
        handleEvents();
        updateWater(dt); updateGate(dt); updateGrate(dt);
        if (player.pos.y < -30 && !G.blackout) { G.blackout = true; audio.event('blackout'); player.events.push({ type: 'revive' }); }
        updateInteraction(); updateStory(); checkEndings();
        heartbeat(dt);
        hud.setBreath(player.breath, player.headUnder || player.breath < 0.995, player.breath < 0.35);
        if (G.flags.pickupAt !== undefined && G.time - G.flags.pickupAt > 4.2) hud.setTimer(fmtTime(G.escapeT));
      }
    }
    updateCamera(G.state === 'play' || G.state === 'ending' ? dt : 0);
    const l = level.bell;
    if (l.userData.swing === undefined) l.userData.swing = 0;
    if (level.bellSwing > 0) { level.bellSwing = Math.max(0, level.bellSwing - dt); l.userData.swing += dt * 6; l.rotation.z = Math.sin(l.userData.swing) * 0.05 * level.bellSwing; }
    else l.rotation.z *= 0.98;
    world.pixelScale = 300 * engine.renderer.getPixelRatio() * (innerHeight / 720);
    world.update(dt, camera.position, null);
    world.updateOverlays(dt);
    updateOverlays(dt);
    updateAudio(dt);
    if (G.state === 'play' && input.lockFailed && !lockHintShown && !input.locked) { lockHintShown = true; hud.hint('Hold the mouse button and drag to look · or use the arrow keys', 9); }
  }
  // fog switches with the camera's head
  world.updateOverlays = (dt) => {
    const under = player.headUnder && G.state !== 'title';
    const target = under ? FOG_WATER : FOG_AIR;
    scene.fog.color.lerp(target.color, 1 - Math.exp(-dt * 6));
    scene.fog.density += (target.density - scene.fog.density) * (1 - Math.exp(-dt * 6));
  };
  world.updateOverlays(0);

  function terrainY(x, z) { return level.heightfield.fn(x, z); }

  input.onLockLost = () => { if (G.state === 'play' && !G.flags.endingLock) pause(); };
  input.onPrimary = () => { if (G.state === 'play' && !input.locked && !input.lockFailed) input.requestLock(); };
  input.onSecondary = () => { if (G.state === 'play') pause(); };
  input.onHide = () => { if (G.state === 'play') pause(); };

  const game = {
    G, player, world, level, input, hud, save, engine,
    setUI, startRun, pause, resume, resetRun, step,
    get state() { return G.state; },
    quitToTitle() {
      G.state = 'title'; input.setEnabled(false); input.exitLock(); resetRun(); G.state = 'title';
      hud.show(false); hud.setCrosshair(false); hud.hidePrompt(); hud.hideHint(); hud.setTimer(null);
      if (ui) { ui.refreshEndings(); ui.show('title'); }
      audio.resume().then(() => { audio.stopAll(0.5); audio.setMusic('title'); });
    },
    debug: {
      teleport(x, z, y = null, yaw = null) { player.teleport(x, y === null ? terrainY(x, z) : y, z, { yaw: yaw === null ? player.yaw : yaw }); if (y !== null) player.grounded = false; },
      setWater(y) { G.waterY = y; G.phase = 'flood'; },
      givePearl() { takePearl(); },
      openGate() { socketPearl(); level.gate.t = 0.99; },
      // advance simulated time in fixed steps (the test harness drives real key events but cannot rely
      // on frame timing under software rendering; input still goes through the normal input pipeline)
      advance(seconds) { const n = Math.max(1, Math.round(seconds * 60)); for (let i = 0; i < n; i++) step(1 / 60); },
      state: () => ({ state: G.state, phase: G.phase, pearl: G.pearl, waterY: +G.waterY.toFixed(3), x: +player.pos.x.toFixed(2), y: +player.pos.y.toFixed(2), z: +player.pos.z.toFixed(2), mode: player.mode, grounded: player.grounded, headUnder: player.headUnder, breath: +player.breath.toFixed(3), yaw: +player.yaw.toFixed(3), pitch: +player.pitch.toFixed(3), floodT: +G.floodT.toFixed(1), escapeT: +G.escapeT.toFixed(1), gate: level.gate.state, grateBroken: level.grate.broken, litGlyphs: world.glyphs.litCount() }),
    },
  };
  resetRun();
  G.state = 'title';
  return game;
}
