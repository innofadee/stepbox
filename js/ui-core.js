import { CHORD_VOICINGS, SCALES, pcToName } from './data.js';

export const $ = (id) => document.getElementById(id);

let toastTimer = null;
export function showToast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 2100);
}

export function showAppDialog({ title = 'CONFIRM', message = '', inputValue = null, confirmText = 'OK', danger = false } = {}) {
  return new Promise((resolve) => {
    const modal = $('app-dialog-modal');
    const titleEl = $('app-dialog-title');
    const msgEl = $('app-dialog-msg');
    const inputEl = $('app-dialog-input');
    const okBtn = $('btn-app-dialog-ok');
    const cancelBtn = $('btn-app-dialog-cancel');
    if (!modal || !okBtn || !cancelBtn) {
      resolve(inputValue !== null ? null : false);
      return;
    }

    const isPrompt = inputValue !== null;
    if (titleEl) titleEl.textContent = title;
    if (msgEl) {
      msgEl.textContent = message;
      msgEl.classList.toggle('hidden', !message);
    }
    if (inputEl) {
      inputEl.classList.toggle('hidden', !isPrompt);
      inputEl.value = isPrompt ? String(inputValue) : '';
    }
    okBtn.textContent = confirmText;
    okBtn.classList.toggle('btn-danger-soft', danger);
    okBtn.classList.toggle('btn-accent', !danger);

    const finish = (val) => {
      modal.classList.add('hidden');
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      modal.onclick = null;
      if (inputEl) inputEl.onkeydown = null;
      resolve(val);
    };

    okBtn.onclick = () => finish(isPrompt ? inputEl.value : true);
    cancelBtn.onclick = () => finish(isPrompt ? null : false);
    modal.onclick = (e) => { if (e.target === modal) finish(isPrompt ? null : false); };
    if (inputEl && isPrompt) {
      inputEl.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(inputEl.value); }
        if (e.key === 'Escape') { e.preventDefault(); finish(null); }
      };
    }

    modal.classList.remove('hidden');
    if (inputEl && isPrompt) {
      window.setTimeout(() => { inputEl.focus(); inputEl.select(); }, 30);
    }
  });
}

export function haptic(ms = 10) {
  try { navigator.vibrate?.(ms); } catch (_) {}
}

let wakeLockSentinel = null;
export async function syncWakeLock(active) {
  if (!('wakeLock' in navigator)) return;
  try {
    if (active) {
      if (!wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
      }
    } else if (wakeLockSentinel) {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch (_) {}
}

export function populateScaleSelects(scale, rootSel, typeSel) {
  if (rootSel) {
    if (!rootSel.options.length) {
      for (let idx = 0; idx < 12; idx++) {
        const opt = document.createElement('option');
        opt.value = String(idx);
        rootSel.appendChild(opt);
      }
    }
    Array.from(rootSel.options).forEach((opt, idx) => {
      opt.textContent = pcToName(idx, { root: idx, type: scale.type });
    });
    rootSel.value = String(scale.root);
  }
  if (typeSel) {
    if (!typeSel.options.length) {
      Object.entries(SCALES).forEach(([id, sc]) => {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = sc.label;
        typeSel.appendChild(opt);
      });
    }
    typeSel.value = scale.type;
  }
}

export function buildChordNotesForMode(scale, rootNote, modeId) {
  if (modeId === 'scale-triad' || modeId === 'scale-7th') {
    const { root, type } = scale;
    const ivs = SCALES[type]?.intervals || SCALES.minor.intervals;
    const pitchClass = ((rootNote - root) % 12 + 12) % 12;
    let degIdx = ivs.indexOf(pitchClass);
    if (degIdx === -1) {
      let best = 0;
      let bestDist = 99;
      ivs.forEach((iv, i) => {
        const d = (pitchClass - iv + 12) % 12;
        if (d < bestDist) { bestDist = d; best = i; }
      });
      degIdx = best;
    }
    const baseOct = Math.floor((rootNote - ivs[degIdx] - root) / 12);
    const degrees = modeId === 'scale-7th' ? [0, 2, 4, 6] : [0, 2, 4];
    return degrees.map((off) => {
      const idx = degIdx + off;
      const octWrap = Math.floor(idx / ivs.length);
      const semi = ivs[idx % ivs.length];
      return Math.max(12, Math.min(108, (baseOct + octWrap) * 12 + root + semi));
    });
  }
  const voicing = CHORD_VOICINGS.find((v) => v.id === modeId);
  const intervals = voicing?.intervals || [0];
  return intervals.map((iv) => Math.max(12, Math.min(108, rootNote + iv)));
}

export function isNoteInScale(scale, midi) {
  const { root, type } = scale;
  const intervals = SCALES[type]?.intervals || SCALES.minor.intervals;
  const pc = ((midi - root) % 12 + 12) % 12;
  return { inScale: intervals.includes(pc), isRoot: pc === 0 };
}

export function calcTouchVelocity(el, clientY, enabled = true) {
  if (!enabled) return 0.85;
  const rect = el.getBoundingClientRect();
  if (!rect.height) return 0.85;
  const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
  return Math.max(0.32, Math.min(1.0, 0.34 + ratio * 0.66));
}
