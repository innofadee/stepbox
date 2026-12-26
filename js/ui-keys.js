import { NOTE_NAMES, SCALES, createStep, getStepNotes, midiToName } from './data.js';
import { $, haptic } from './ui-core.js';

let _ctx = null;
let strumDegreeIdx = 0;
let autoStrumTimer = null;
let autoStrumDir = 1;
let autoStrumOn = false;

export function initKeysUI(ctx) {
  _ctx = ctx;
}

export function stopAutoStrum() {
  autoStrumOn = false;
  if (autoStrumTimer !== null) {
    window.clearInterval(autoStrumTimer);
    autoStrumTimer = null;
  }
}

export function getStrumChordInfo(degIdx = strumDegreeIdx) {
  const state = _ctx.state;
  const { root, type } = state.scale || { root: 0, type: 'minor' };
  const ivs = SCALES[type]?.intervals || SCALES.minor.intervals;
  const baseOct = Math.max(2, Math.min(4, _ctx.getLowerOctave() || 3));
  const deg = ((degIdx % ivs.length) + ivs.length) % ivs.length;
  const noteAt = (d) => {
    const octAdd = Math.floor(d / ivs.length);
    return Math.max(24, Math.min(96, (baseOct + octAdd) * 12 + root + ivs[d % ivs.length]));
  };
  const triad = [noteAt(deg), noteAt(deg + 2), noteAt(deg + 4)];
  const notePc = (root + ivs[deg]) % 12;
  const thirdPc = (root + ivs[(deg + 2) % ivs.length]) % 12;
  const thirdDist = (thirdPc - notePc + 12) % 12;
  const qual = thirdDist === 3 ? 'm' : thirdDist === 4 ? '' : '°';
  const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  return {
    label: `${roman[deg] || deg + 1} ${NOTE_NAMES[notePc]}${qual}`,
    shortLabel: `${NOTE_NAMES[notePc]}${qual}`,
    notes: [
      triad[0],
      triad[2],
      triad[0] + 12,
      triad[1] + 12,
      triad[2] + 12,
      triad[0] + 24
    ].map((n) => Math.max(24, Math.min(96, n)))
  };
}

export function renderStrumPad() {
  if (!_ctx) return;
  const chordBar = $('strum-chord-bar');
  const stringsEl = $('strum-strings');
  if (!chordBar || !stringsEl) return;

  const { root, type } = _ctx.state.scale || { root: 0, type: 'minor' };
  const ivs = SCALES[type]?.intervals || SCALES.minor.intervals;
  const degCount = Math.min(7, ivs.length);
  if (strumDegreeIdx >= degCount) strumDegreeIdx = 0;

  chordBar.innerHTML = '';
  for (let d = 0; d < degCount; d++) {
    const info = getStrumChordInfo(d);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `strum-chord-btn ${d === strumDegreeIdx ? 'active' : ''}`;
    btn.textContent = info.label;
    btn.addEventListener('click', () => {
      strumDegreeIdx = d;
      haptic(6);
      renderStrumPad();
      _ctx.audio.noteEvent(_ctx.getSelectedTrack().id, `STRM ${info.shortLabel}`);
    });
    chordBar.appendChild(btn);
  }

  const autoBtn = document.createElement('button');
  autoBtn.type = 'button';
  autoBtn.className = `strum-chord-btn strum-auto-btn ${autoStrumOn ? 'active' : ''}`;
  autoBtn.textContent = autoStrumOn ? '■ AUTO' : '↻ AUTO';
  autoBtn.title = 'Toggle BPM-synced automatic chord strumming';
  autoBtn.addEventListener('click', () => {
    if (autoStrumOn) {
      stopAutoStrum();
    } else {
      autoStrumOn = true;
      autoStrumDir = 1;
      const fireAutoStrum = () => {
        if (!autoStrumOn) return;
        const curStrEls = Array.from(stringsEl.querySelectorAll('.strum-string'));
        if (!curStrEls.length) return;
        const ordered = autoStrumDir > 0 ? curStrEls : [...curStrEls].reverse();
        const sharedMidiTs = performance.now();
        ordered.forEach((sEl, i) => {
          window.setTimeout(() => pluckString(sEl, 0.72 + (i === 0 ? 0.14 : 0), sharedMidiTs + i * 18), i * 18);
        });
        autoStrumDir *= -1;
      };
      fireAutoStrum();
      const beatMs = Math.max(180, (60000 / Math.max(40, _ctx.state.bpm || 118)));
      autoStrumTimer = window.setInterval(fireAutoStrum, beatMs);
    }
    renderStrumPad();
  });
  chordBar.appendChild(autoBtn);

  const curInfo = getStrumChordInfo(strumDegreeIdx);
  stringsEl.innerHTML = '';
  const weights = [3.6, 3.0, 2.5, 2.0, 1.6, 1.3];

  curInfo.notes.forEach((n, idx) => {
    const el = document.createElement('div');
    el.className = 'strum-string';
    el.dataset.note = String(n);
    el.dataset.strIdx = String(idx);
    el.style.setProperty('--sw', `${weights[idx] || 2}px`);
    el.innerHTML = `<span class="strum-str-note">${idx + 1} · ${midiToName(n)}</span><span class="strum-str-note">${midiToName(n)}</span>`;
    stringsEl.appendChild(el);
  });

  const pluckString = (el, vel = 0.84, tsOverride = null) => {
    const note = Number(el.dataset.note);
    const track = _ctx.getSelectedTrack();
    if (!track || track.isDrum) return;
    _ctx.audio.unlock();
    const sharedTs = tsOverride !== null ? tsOverride : performance.now();
    _ctx.audio.trigger(track, note, vel, _ctx.audio.ctx ? _ctx.audio.ctx.currentTime + 0.002 : null, 0.58);
    _ctx.audio.noteEvent(track.id, `${curInfo.shortLabel} ${midiToName(note)}`);
    if (_ctx.midi.enabled && track.midiEnabled) {
      _ctx.midi.sendNote(track.midiChannel, note + (track.tune || 0), vel, 420, sharedTs);
    }
    el.classList.add('plucked');
    window.setTimeout(() => el.classList.remove('plucked'), 140);
    haptic(5);

    if (_ctx.isRecording()) {
      const ptnLen = _ctx.getCurrentPattern().length || 16;
      const snapped = _ctx.sequencer.isPlaying ? _ctx.sequencer.getNearestStep(ptnLen) : -1;
      const targetStep = snapped >= 0 ? snapped : _ctx.getSelectedStepIdx();
      const recState = _ctx.getLiveRecState();
      const recKey = `${_ctx.state.currentPattern}:${track.id}:${targetStep}`;
      const nowMs = performance.now();
      const existing = _ctx.getCurrentPattern().tracks[track.id][targetStep];
      const shouldMerge = existing?.active && recKey === recState.key && (nowMs - recState.time) <= 320;
      _ctx.pushUndo();
      let mergedNotes = [note];
      if (shouldMerge) {
        mergedNotes = [...new Set([...getStepNotes(existing, note), note])].sort((a, b) => a - b);
      }
      const stepObj = createStep(true, mergedNotes[0], vel, 100);
      if (mergedNotes.length > 1) stepObj.notes = mergedNotes;
      _ctx.getCurrentPattern().tracks[track.id][targetStep] = stepObj;
      _ctx.setLiveRecState(recKey, nowMs, targetStep);
      _ctx.scheduleSave();
      _ctx.renderSeqView();
      _ctx.renderPatternBar();
    }
  };

  const activeStrByPtr = new Map();
  stringsEl.onpointerdown = (e) => {
    e.preventDefault();
    stringsEl.setPointerCapture?.(e.pointerId);
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.strum-string');
    if (hit && stringsEl.contains(hit)) {
      activeStrByPtr.set(e.pointerId, hit);
      pluckString(hit, 0.86);
    } else {
      activeStrByPtr.set(e.pointerId, null);
    }
  };
  stringsEl.onpointermove = (e) => {
    if (!activeStrByPtr.has(e.pointerId)) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.strum-string');
    if (hit && stringsEl.contains(hit) && hit !== activeStrByPtr.get(e.pointerId)) {
      activeStrByPtr.set(e.pointerId, hit);
      const speed = Math.min(1, 0.62 + Math.abs(e.movementY || 0) * 0.025);
      pluckString(hit, speed);
    }
  };
  const endStrum = (e) => {
    activeStrByPtr.delete(e.pointerId);
    if (stringsEl.hasPointerCapture?.(e.pointerId)) stringsEl.releasePointerCapture(e.pointerId);
  };
  stringsEl.onpointerup = endStrum;
  stringsEl.onpointercancel = endStrum;
}
