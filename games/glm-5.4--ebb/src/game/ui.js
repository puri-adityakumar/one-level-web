// Menus and settings screens. Keyboard reachable, focus moved inside on open.
const $ = (id) => document.getElementById(id);

export function createUI({ settings, endings, onBegin, onResume, onRestart, onQuit, onSettings, onAgain }) {
  const screens = { title: $('screen-title'), pause: $('screen-pause'), settings: $('screen-settings'), ending: $('screen-ending') };
  let current = null, settingsBack = 'title';
  const ui = {
    show(name) {
      for (const k in screens) screens[k].classList.toggle('show', k === name);
      const prev = current; current = name;
      // focus follows the menu: an element that is still transitioning out of visibility:hidden
      // refuses focus, so the hand-off happens on the next frame
      const ae = document.activeElement;
      if (!name || (ae && ae.closest && ae.closest('.screen') && !ae.closest('.screen').classList.contains('show'))) { if (ae && ae.blur && ae !== document.body) ae.blur(); }
      if (name) {
        const target = screens[name].querySelector('button.primary, button');
        const give = () => { if (current === name && target) target.focus(); };
        give(); requestAnimationFrame(give);
      }
      return prev;
    },
    get current() { return current; },
    hidden() { return current === null; },
  };
  const click = (id, fn) => $(id).addEventListener('click', () => { fn(); });
  const hover = (sel) => document.querySelectorAll(sel).forEach((b) => b.addEventListener('mouseenter', () => onSettings && 0));
  click('btn-start', () => onBegin());
  click('btn-controls', () => { const c = $('title-controls'); c.style.display = c.style.display === 'none' ? 'grid' : 'none'; });
  click('btn-settings', () => { settingsBack = 'title'; ui.show('settings'); });
  click('btn-settings-back', () => { ui.show(settingsBack); });
  click('btn-resume', () => onResume());
  click('btn-restart', () => onRestart());
  click('btn-pause-settings', () => { settingsBack = 'pause'; ui.show('settings'); });
  click('btn-quit', () => onQuit());
  click('btn-again', () => onAgain());
  click('btn-ending-title', () => onQuit());
  hover('.screen button');

  // ---- settings controls ----
  const sens = $('set-sens'), vol = $('set-vol'), inv = $('set-invert'), fov = $('set-fov'), motion = $('set-motion'), quality = $('set-quality');
  const seg = (root, key, parse) => {
    root.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { settings[key] = parse(b.dataset.v); sync(); onSettings(); }));
  };
  const sync = () => {
    sens.value = settings.sensitivity; vol.value = settings.volume; inv.checked = !!settings.invert; fov.value = settings.fov;
    motion.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === settings.motion));
    quality.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === settings.quality));
  };
  sens.addEventListener('input', () => { settings.sensitivity = parseFloat(sens.value); onSettings(); });
  vol.addEventListener('input', () => { settings.volume = parseFloat(vol.value); onSettings(); });
  inv.addEventListener('change', () => { settings.invert = inv.checked; onSettings(); });
  fov.addEventListener('input', () => { settings.fov = parseFloat(fov.value); onSettings(); });
  seg(motion, 'motion', (v) => v); seg(quality, 'quality', (v) => v);
  sync();
  ui.syncSettings = sync;

  // ---- endings ----
  const NAMES = { A: 'The Custodian', B: 'The Thief', C: 'The Penitent' };
  const ORDER = ['A', 'B', 'C'];
  ui.refreshEndings = () => {
    const all = ORDER.every((k) => endings.includes(k));
    $('title-endings').innerHTML = ORDER.map((k) => `<span class="${endings.includes(k) ? 'found' : ''}">${endings.includes(k) ? NAMES[k] : '???'}</span>`).join('')
      + (all ? '<span class="found" style="border-style:dashed">The sea knows all three of you</span>' : '');
  };
  ui.showEnding = (key, text, stats, best) => {
    $('ending-tag').textContent = `Ending ${ORDER.indexOf(key) + 1} of 3`;
    $('ending-title').textContent = NAMES[key];
    $('ending-text').innerHTML = text;
    $('ending-stats').innerHTML = stats.map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('') + (best !== undefined ? `<div>Best escape<b>${best}</b></div>` : '');
    $('ending-list').innerHTML = ORDER.map((k) => `<span class="${endings.includes(k) ? 'found' : ''}">${endings.includes(k) ? NAMES[k] : '???'}</span>`).join('');
    $('btn-again').focus();
    ui.show('ending');
  };
  return ui;
}
