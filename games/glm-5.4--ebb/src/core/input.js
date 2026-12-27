// Keyboard + mouse. Pointer lock when the browser grants it, a hold-and-drag fallback when it
// does not, and arrow-key look for keyboard-only play. Held keys are cleared on blur.
export function createInput(canvas) {
  const keys = new Set();
  const st = { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, jump: false, jumpPressed: false, sprint: false, down: false, up: false, interactPressed: false, pausePressed: false, restartPressed: false, anyPressed: false };
  let mdx = 0, mdy = 0, locked = false, dragging = false, lastX = 0, lastY = 0;
  const pressed = new Set(); // edge-triggered codes since the last poll
  let enabled = true;
  const api = {
    st, keys,
    get locked() { return locked; }, get dragging() { return dragging; },
    lockFailed: false,
    setEnabled(v) { enabled = v; if (!v) { keys.clear(); } },
    sensitivity: 1, invertY: false, arrowSpeed: 1.9,
    requestLock() {
      if (locked) return;
      try { const p = canvas.requestPointerLock({ unadjustedMovement: true }); if (p && p.catch) p.catch(() => { try { canvas.requestPointerLock(); } catch (e) { api.lockFailed = true; } }); }
      catch (e) { try { canvas.requestPointerLock(); } catch (e2) { api.lockFailed = true; } }
    },
    exitLock() { if (locked && document.exitPointerLock) document.exitPointerLock(); },
    // Builds the controller input for one step and consumes per-step edges.
    poll(dt) {
      const k = enabled ? keys : EMPTY;
      const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
      const s = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
      st.move.y = f; st.move.x = s;
      let dx = 0, dy = 0;
      const m = api.sensitivity * 0.0022;
      dx += mdx * m; dy -= mdy * m * (api.invertY ? -1 : 1); // mouse right turns right, mouse up looks up
      // arrow keys turn (also the keyboard-only route); Shift+arrows look faster
      const as = api.arrowSpeed * (k.has('ShiftLeft') || k.has('ShiftRight') ? 2.2 : 1);
      if (k.has('ArrowLeft')) dx -= as * dt; if (k.has('ArrowRight')) dx += as * dt;
      if (k.has('ArrowUp')) dy += as * dt * 0.7; if (k.has('ArrowDown')) dy -= as * dt * 0.7;
      st.look.dx = dx; st.look.dy = dy;
      mdx = 0; mdy = 0;
      st.jump = k.has('Space'); st.jumpPressed = enabled && pressed.has('Space');
      st.up = st.jump;
      st.sprint = k.has('ShiftLeft') || k.has('ShiftRight');
      st.down = k.has('KeyC') || k.has('ControlLeft') || k.has('ControlRight');
      st.interactPressed = enabled && pressed.has('KeyE');
      st.pausePressed = pressed.has('Escape');
      st.restartPressed = enabled && pressed.has('KeyR');
      st.anyPressed = pressed.size > 0 || st.jump;
      pressed.clear();
      return st;
    },
  };
  const EMPTY = new Set();
  const block = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'KeyE', 'KeyR', 'KeyC', 'ControlLeft', 'ControlRight']);
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (block.has(e.code)) e.preventDefault();
    if (!keys.has(e.code)) pressed.add(e.code);
    keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => { keys.delete(e.code); if (block.has(e.code)) e.preventDefault(); });
  window.addEventListener('blur', () => { keys.clear(); dragging = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { keys.clear(); dragging = false; api.onHide && api.onHide(); } });
  window.addEventListener('mousemove', (e) => {
    if (locked) { mdx += e.movementX || 0; mdy += e.movementY || 0; }
    else if (dragging) { mdx += e.clientX - lastX; mdy += e.clientY - lastY; lastX = e.clientX; lastY = e.clientY; }
  });
  canvas.addEventListener('mousedown', (e) => {
    if (!enabled) return;
    if (e.button === 0) { api.onPrimary && api.onPrimary(); if (!locked) { dragging = true; lastX = e.clientX; lastY = e.clientY; } }
    else if (e.button === 2) api.onSecondary && api.onSecondary();
  });
  window.addEventListener('mouseup', () => { dragging = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', () => {
    const was = locked; locked = document.pointerLockElement === canvas;
    if (was && !locked) api.onLockLost && api.onLockLost();
    if (locked) api.onLockGained && api.onLockGained();
  });
  document.addEventListener('pointerlockerror', () => { api.lockFailed = true; });
  return api;
}
