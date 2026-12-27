// DOM overlay: objective, prompts, subtitles, hints, breath, timer, fades. All text lives in the
// experience; nothing here needs a manual.
const $ = (id) => document.getElementById(id);

export function createHUD() {
  const el = {
    objectiveK: $('objective-k'), objectiveText: $('objective-text'), prompt: $('prompt'), promptKey: $('prompt-key'), promptText: $('prompt-text'),
    subtitle: $('subtitle'), hint: $('hint'), breath: $('breath'), breathFill: document.querySelector('#breath .fill'), breathLabel: document.querySelector('#breath .label'),
    timer: $('timer'), timerText: $('timer-text'), toast: $('toast'), under: $('fx-under'), low: $('fx-low'), flash: $('fx-flash'), crosshair: $('crosshair'),
  };
  let subT = 0, subQ = [], hintT = 0, toastT = 0, flashA = 0;
  const hudEl = $('hud');
  const hud = {
    el,
    show(v) { hudEl.classList.toggle('on', !!v); },
    setObjective(k, text) { if (el.objectiveK.textContent !== k) el.objectiveK.textContent = k; if (el.objectiveText.textContent !== text) el.objectiveText.textContent = text; },
    showPrompt(text, { key = 'E', warn = false } = {}) {
      if (el.promptText.textContent !== text) el.promptText.textContent = text;
      if (el.promptKey.textContent !== key) el.promptKey.textContent = key;
      el.prompt.classList.toggle('warn', !!warn); el.prompt.classList.add('show');
    },
    hidePrompt() { el.prompt.classList.remove('show'); },
    say(text, hold = 0) { subQ.push({ text, hold }); if (subT <= 0) hud.next(); },
    next() { const s = subQ.shift(); if (!s) { el.subtitle.style.opacity = 0; subT = 0; return; } el.subtitle.textContent = s.text; el.subtitle.style.opacity = 1; subT = Math.max(2.4, s.text.length * 0.058) + s.hold; },
    clearSay() { subQ.length = 0; subT = 0.01; },
    hint(html, seconds = 6) { el.hint.innerHTML = html; el.hint.style.opacity = 1; hintT = seconds; },
    hintHTML: (keys, text) => keys.map((k) => `<kbd>${k}</kbd>`).join('') + ' ' + text,
    hideHint() { el.hint.style.opacity = 0; hintT = 0; },
    setBreath(v, visible, low) {
      el.breath.style.opacity = visible ? 1 : 0;
      el.breathFill.style.transform = `scaleX(${Math.max(0, Math.min(1, v))})`;
      el.breath.classList.toggle('low', !!low);
      el.breathLabel.textContent = low ? 'air running out' : 'breath';
    },
    setTimer(text) { if (text === null) { el.timer.style.opacity = 0; return; } el.timer.style.opacity = 1; if (el.timerText.textContent !== text) el.timerText.textContent = text; },
    toast(text, seconds = 2.6) { el.toast.textContent = text; el.toast.style.opacity = 1; toastT = seconds; },
    setUnderwater(v) { el.under.style.opacity = v; },
    setLowBreath(v) { el.low.style.opacity = v; },
    setFlash(a) { flashA = a; el.flash.style.opacity = a; },
    get flash() { return flashA; },
    setCrosshair(v) { el.crosshair.style.opacity = v ? 0.55 : 0; },
    update(dt) {
      if (subT > 0) { subT -= dt; if (subT <= 0) hud.next(); }
      if (hintT > 0) { hintT -= dt; if (hintT <= 0) el.hint.style.opacity = 0; }
      if (toastT > 0) { toastT -= dt; if (toastT <= 0) el.toast.style.opacity = 0; }
    },
  };
  return hud;
}

export const fmtTime = (t) => { t = Math.max(0, t); const m = Math.floor(t / 60), s = Math.floor(t % 60), d = Math.floor((t % 1) * 10); return `${m}:${String(s).padStart(2, '0')}.${d}`; };
