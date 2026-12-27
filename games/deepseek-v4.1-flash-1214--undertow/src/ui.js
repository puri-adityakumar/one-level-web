// DOM overlay: HUD, title, pause, victory, toasts, fades.
import { fmtTime, clamp } from './utils.js';

const $ = (id) => document.getElementById(id);
const toSea = (s) => (s >= 10 ? `${Math.ceil(s)}s` : `${Math.max(0, s).toFixed(1)}s`);

export class UI {
  constructor() {
    this.el = {
      hud: $('hud'), objective: $('objective-text'), eyebrow: $('objective-eyebrow'),
      shardNum: $('shard-num'), shardIcons: [...document.querySelectorAll('.shard-ico')],
      timer: $('timer'), tideBlock: $('tide-block'), tideFill: $('tide-fill'), tideEta: $('tide-eta'), tideLabel: $('tide-label'),
      toast: $('toast'), prompt: $('prompt'), promptText: $('prompt-text'), crosshair: $('crosshair'),
      breathWrap: $('breath-wrap'), breathFill: $('breath-fill'), breathNum: $('breath-num'),
      controlsHint: $('controls-hint'),
      title: $('screen-title'), pause: $('screen-pause'), victory: $('screen-victory'),
      titleBest: $('title-best'),
      fade: $('fade'), fadeText: $('fade-text'), flash: $('flash'), hurt: $('hurt-tint'),
      vTime: $('v-time'), vRecord: $('v-record'), vShards: $('v-shards'), vShardNames: $('v-shard-names'), vRank: $('v-rank'), vBest: $('v-best'),
      btnMute: $('btn-mute'), btnMotion: $('btn-motion'),
      loading: $('loading'),
    };
    this._toastTimer = null;
    this._lastTimer = '';
    this._lastObjective = '';
    this.cache = {};
  }

  doneLoading() { this.el.loading.classList.add('done'); setTimeout(() => this.el.loading.remove(), 700); }

  showHUD(v) { this.el.hud.classList.toggle('visible', v); this.el.hud.classList.toggle('hidden', !v); }
  showTitle(v) { this.el.title.classList.toggle('hidden', !v); }
  showPause(v) { this.el.pause.classList.toggle('hidden', !v); }
  showVictory(v) { this.el.victory.classList.toggle('hidden', !v); }

  setObjective(eyebrow, text, warn = false) {
    const key = eyebrow + '|' + text + '|' + warn;
    if (this._lastObjective === key) return;
    this._lastObjective = key;
    this.el.eyebrow.textContent = eyebrow;
    this.el.objective.textContent = text;
    this.el.objective.classList.toggle('warn', warn);
  }

  setShards(n, total, animate = false) {
    if (this.cache.shards === n && !animate) return;
    this.cache.shards = n;
    this.el.shardNum.textContent = `${n} / ${total}`;
    this.el.shardIcons.forEach((ico, i) => ico.classList.toggle('on', i < n));
  }

  setTimer(t) {
    const s = fmtTime(t);
    if (s !== this._lastTimer) { this._lastTimer = s; this.el.timer.textContent = s; }
  }

  setTide(progress, toPeak, active) {
    this.el.tideBlock.classList.toggle('active', active);
    const p = clamp(progress, 0, 1);
    this.el.tideFill.style.width = (p * 100).toFixed(1) + '%';
    const peak = p >= 0.999;
    this.el.tideBlock.classList.toggle('peak', peak);
    if (!active) {
      this.el.tideLabel.textContent = 'Tide';
      this.el.tideEta.textContent = 'LOW TIDE';
      return;
    }
    this.el.tideLabel.textContent = peak ? 'High water' : 'Tide rising';
    this.el.tideEta.textContent = peak ? 'PEAK' : `PEAK IN ${toSea(toPeak)}`;
  }

  setPrompt(text, hot = false) {
    if (text) {
      if (this.cache.prompt !== text) { this.cache.prompt = text; this.el.promptText.textContent = text; }
      this.el.prompt.classList.remove('hidden');
    } else {
      if (this.cache.prompt !== null) { this.cache.prompt = null; this.el.prompt.classList.add('hidden'); }
    }
    this.el.crosshair.classList.toggle('hot', !!text);
  }

  setBreath(ratio, show, low) {
    this.el.breathWrap.classList.toggle('show', show);
    this.el.breathWrap.classList.toggle('low', !!low);
    this.el.breathFill.style.width = (clamp(ratio, 0, 1) * 100).toFixed(1) + '%';
    const n = Math.ceil(ratio * 30);
    if (this.cache.breath !== n) { this.cache.breath = n; this.el.breathNum.textContent = String(n); }
  }

  setControlsHint(water) {
    if (this.cache.hint === water) return;
    this.cache.hint = water;
    this.el.controlsHint.innerHTML = water
      ? '<span><b>WASD</b> swim</span><span><b>Space</b> up / hop out</span><span><b>C</b> dive</span><span><b>Mouse</b> aim</span><span><b>Esc</b> pause</span>'
      : '<span><b>WASD</b> move</span><span><b>Shift</b> sprint</span><span><b>Space</b> jump</span><span><b>E</b> interact</span><span><b>Esc</b> pause</span>';
  }

  toast(title, sub = '', kind = '', duration = 2800) {
    const t = this.el.toast;
    t.innerHTML = `<div class="toast-title">${title}</div>${sub ? `<div class="toast-sub">${sub}</div>` : ''}`;
    t.className = 'toast show ' + kind;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { t.className = 'toast ' + kind; }, duration);
  }
  hideToast() { clearTimeout(this._toastTimer); this.el.toast.className = 'toast'; }

  fade(on, text = '', instant = false) {
    this.el.fade.style.opacity = on ? '1' : '0';
    if (instant) { this.el.fade.style.transition = 'none'; requestAnimationFrame(() => { this.el.fade.style.transition = ''; }); }
    this.el.fadeText.textContent = text;
    this.el.fadeText.classList.toggle('show', !!text && on);
  }

  flash(strength = 1) {
    const f = this.el.flash;
    f.style.transition = 'none';
    f.style.opacity = String(clamp(strength, 0, 1));
    requestAnimationFrame(() => { f.style.transition = 'opacity 0.7s ease-out'; f.style.opacity = '0'; });
  }

  setHurt(v) { this.el.hurt.style.opacity = String(clamp(v, 0, 1)); }
  setUnderwater(on) { document.body.classList.toggle('underwater', on); }

  setTitleBest(best) {
    if (!best) { this.el.titleBest.textContent = 'No escape recorded yet.'; return; }
    this.el.titleBest.innerHTML = `Best escape <b>${fmtTime(best.time)}</b> · ${best.shards}/3 driftglass · ${best.rank}`;
  }

  showVictoryScreen({ time, shards, totalShards, shardNames, rank, best, newRecord, previousBest }) {
    this.el.vTime.textContent = fmtTime(time);
    this.el.vRecord.textContent = newRecord ? '★ New record' : (previousBest ? `Personal best ${fmtTime(previousBest)}` : '');
    this.el.vRecord.className = 'stat-note' + (newRecord ? ' new' : '');
    this.el.vShards.textContent = `${shards} / ${totalShards}`;
    this.el.vShardNames.textContent = shardNames.length ? shardNames.join(' · ') : 'None recovered';
    this.el.vRank.textContent = rank;
    this.el.vBest.textContent = `Best escape: ${fmtTime(best)}`;
    this.showVictory(true);
  }

  setMuteLabel(m) { this.el.btnMute.textContent = `Sound: ${m ? 'Off' : 'On'}`; }
  setMotionLabel(m) { this.el.btnMotion.textContent = `Reduced Motion: ${m ? 'On' : 'Off'}`; }
}
