import { SCALES, createStep, getStepNotes, midiToName, pcToName } from './data.js';
import { $, haptic } from './ui-core.js';

let _ctx = null;
let strumDegreeIdx = 0;
let strumFlipped = true; // true = high string on top, low bass string on bottom (standard TAB view)
let autoStrumTimer = null;
let autoStrumTick = 0;
let autoStrumOn = false;
let autoStrumPatternId = 'd-du';
let melodicPadOct = 3;
let melodicPadScaleLock = true;
let hexPadOct = 3;
let hexLayoutMode = 'harmonic'; // 'harmonic' | 'wicki'
let hexDimOutScale = true;
const FRET_OFFSETS = [3, 2, 1, 0]; // Right-handed layout: F3 | F2 | F1 | OPEN (OPEN right under right thumb)

// Standard guitar open tuning: E2 A2 D3 G3 B3 E4
const GUITAR_OPEN = [40, 45, 50, 55, 59, 64];
const STRING_NAMES = ['E', 'A', 'D', 'G', 'B', 'e'];

// 8th-note strum patterns: 'D' downstrum, 'U' upstrum, 'p0'..'p5' pick string, null = rest
const STRUM_PATTERNS = [
  { id: 'd-u', label: 'D / U', steps: ['D', null, 'U', null] },
  { id: 'd-du', label: 'D-DU', steps: ['D', null, 'D', 'U', null, 'U', 'D', 'U'] },
  { id: 'pop', label: 'POP', steps: ['D', null, 'D', 'U', null, 'U', 'D', null] },
  { id: 'ballad', label: 'BALLAD', steps: ['D', null, null, 'U', null, 'U', 'D', 'U'] },
  { id: 'bossa', label: 'BOSSA', steps: ['D', null, null, 'U', null, null, 'D', null] },
  { id: 'reggae', label: 'REGGAE', steps: [null, null, 'U', null, null, null, 'U', null] },
  { id: 'rock8', label: 'ROCK 8', steps: ['D', 'D', 'D', 'D', 'D', 'D', 'D', 'D'] },
  { id: 'calypso', label: 'CALYPSO', steps: ['D', null, 'D', 'U', 'D', null, 'D', 'U'] },
  { id: 'waltz', label: 'WALTZ', steps: ['D', null, 'U', 'U', 'D', null] },
  { id: 'indie', label: 'INDIE', steps: ['D', 'U', null, 'U', 'D', 'U', null, 'U'] },
  { id: 'country', label: 'COUNTRY', steps: ['p0', null, 'D', 'U', 'p1', null, 'D', 'U'] },
  { id: 'latin', label: 'LATIN', steps: ['D', null, 'U', 'D', null, 'U', 'D', null] },
  { id: 'rnb', label: 'R&B', steps: ['D', null, null, 'U', null, 'D', null, 'U'] },
  { id: 'shuffle', label: 'SHUFFLE', steps: ['D', null, 'D', 'U', 'D', null, 'D', 'U'] },
  { id: 'syncop', label: 'SYNCOP', steps: ['D', null, 'U', null, null, 'U', 'D', 'U'] },
  { id: 'arp', label: 'PICK', steps: ['p0', 'p2', 'p3', 'p5', 'p4', 'p3', 'p2', 'p3'] },
  { id: 'travis', label: 'TRAVIS', steps: ['p0', 'p3', 'p1', 'p4', 'p0', 'p3', 'p2', 'p5'] },
  { id: 'pluck8', label: 'PLUCK 8', steps: ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p4', 'p3'] }
];

export function initKeysUI(ctx) {
  _ctx = ctx;
}

export function isAutoStrumOn() {
  return autoStrumOn;
}

let _externalTickFn = null;
function clearAutoStrumTimer() {
  if (autoStrumTimer !== null) {
    window.clearTimeout(autoStrumTimer);
    autoStrumTimer = null;
  }
}

function startStandaloneAutoStrumTimer() {
  clearAutoStrumTimer();
  const scheduleNextTick = () => {
    if (!autoStrumOn || _ctx?.sequencer?.isPlaying) {
      clearAutoStrumTimer();
      return;
    }
    if (typeof _externalTickFn === 'function') _externalTickFn();
    const eighthMs = Math.max(95, (60000 / Math.max(40, _ctx?.state?.bpm || 118)) * 0.5);
    autoStrumTimer = window.setTimeout(scheduleNextTick, eighthMs);
  };
  scheduleNextTick();
}

export function syncAutoStrumTransport(isPlaying) {
  if (!autoStrumOn) {
    clearAutoStrumTimer();
    return;
  }
  if (isPlaying) {
    clearAutoStrumTimer();
    autoStrumTick = 0;
  } else {
    startStandaloneAutoStrumTimer();
  }
}

export function fireAutoStrumStepFromSeq(whenTime = null, stepIdx = null) {
  if (!autoStrumOn || typeof _externalTickFn !== 'function') return;
  clearAutoStrumTimer();
  if (typeof stepIdx === 'number' && stepIdx >= 0) {
    autoStrumTick = Math.floor(stepIdx / 2);
  }
  _externalTickFn(whenTime);
}

export function stopAutoStrum() {
  autoStrumOn = false;
  autoStrumTick = 0;
  _externalTickFn = null;
  clearAutoStrumTimer();
}

// Always returns exactly 6 entries (null = muted string X) so the fretboard never jumps height!
function buildGuitarVoicing6(rootPc, qual = '') {
  const pc = ((rootPc % 12) + 12) % 12;
  const openMap = {
    '0:':  [-1, 3, 2, 0, 1, 0], // C
    '2:':  [-1, -1, 0, 2, 3, 2], // D
    '4:':  [0, 2, 2, 1, 0, 0], // E
    '5:':  [1, 3, 3, 2, 1, 1], // F
    '7:':  [3, 2, 0, 0, 0, 3], // G
    '9:':  [-1, 0, 2, 2, 2, 0], // A
    '2:m': [-1, -1, 0, 2, 3, 1], // Dm
    '4:m': [0, 2, 2, 0, 0, 0], // Em
    '9:m': [-1, 0, 2, 2, 1, 0] // Am
  };

  const exact = openMap[`${pc}:${qual}`];
  if (exact) {
    return exact.map((fret, sIdx) => (fret < 0 ? null : GUITAR_OPEN[sIdx] + fret));
  }

  const eOff = ((pc - 4) % 12 + 12) % 12;
  const aOff = ((pc - 9) % 12 + 12) % 12;
  if (qual === '°') {
    const off = aOff <= 6 ? aOff : aOff - 12;
    return [null, 45 + off, 51 + off, 56 + off, 59 + off, null].map((n) =>
      n === null ? null : Math.max(36, Math.min(84, n))
    );
  }
  const useE = eOff <= aOff && eOff <= 7;
  const off = useE ? eOff : aOff;
  const shape = useE
    ? (qual === 'm' ? [0, 2, 2, 0, 0, 0] : [0, 2, 2, 1, 0, 0])
    : (qual === 'm' ? [-1, 0, 2, 2, 1, 0] : [-1, 0, 2, 2, 2, 0]);
  return shape.map((fret, sIdx) => (fret < 0 ? null : GUITAR_OPEN[sIdx] + fret + off));
}

export function getStrumChordInfo(degIdx = strumDegreeIdx) {
  const state = _ctx.state;
  const { root, type } = state.scale || { root: 0, type: 'minor' };
  const ivs = SCALES[type]?.intervals || SCALES.minor.intervals;
  const deg = ((degIdx % ivs.length) + ivs.length) % ivs.length;
  const notePc = (root + ivs[deg]) % 12;
  const thirdPc = (root + ivs[(deg + 2) % ivs.length]) % 12;
  const fifthPc = (root + ivs[(deg + 4) % ivs.length]) % 12;
  const thirdDist = (thirdPc - notePc + 12) % 12;
  const fifthDist = (fifthPc - notePc + 12) % 12;
  const qual = thirdDist === 3 ? (fifthDist === 6 ? '°' : 'm') : (thirdDist === 4 ? '' : '°');
  const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  return {
    label: `${roman[deg] || deg + 1} ${pcToName(notePc, state.scale)}${qual}`,
    shortLabel: `${pcToName(notePc, state.scale)}${qual}`,
    notes: buildGuitarVoicing6(notePc, qual)
  };
}

export function renderStrumPad() {
  if (!_ctx) return;
  const chordBar = $('strum-chord-bar');
  const stringsEl = $('strum-strings');
  if (!chordBar || !stringsEl) return;

  const { type } = _ctx.state.scale || { root: 0, type: 'minor' };
  const ivs = SCALES[type]?.intervals || SCALES.minor.intervals;
  const degCount = Math.min(7, ivs.length);
  if (strumDegreeIdx >= degCount) strumDegreeIdx = 0;

  chordBar.innerHTML = '';
  const ctrlRow = document.createElement('div');
  ctrlRow.className = 'strum-ctrl-row';

  const patSel = document.createElement('select');
  patSel.className = 'compact-select';
  patSel.setAttribute('aria-label', 'Auto strum pattern');
  STRUM_PATTERNS.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    if (p.id === autoStrumPatternId) opt.selected = true;
    patSel.appendChild(opt);
  });
  patSel.addEventListener('change', (e) => {
    autoStrumPatternId = e.target.value;
    autoStrumTick = 0;
  });
  ctrlRow.appendChild(patSel);

  const autoBtn = document.createElement('button');
  autoBtn.type = 'button';
  autoBtn.className = `btn-chip strum-auto-btn ${autoStrumOn ? 'active' : ''}`;
  autoBtn.textContent = autoStrumOn ? '■ STOP AUTO' : '↻ AUTO STRUM';
  autoBtn.title = 'Toggle BPM-synced automatic chord strumming pattern';
  const fireTick = (whenTime = null) => {
    if (!autoStrumOn) return;
    const pat = STRUM_PATTERNS.find((p) => p.id === autoStrumPatternId) || STRUM_PATTERNS[0];
    const act = pat.steps[autoStrumTick % pat.steps.length];
    autoStrumTick++;
    if (!act) return;
    const openCells = Array.from(stringsEl.querySelectorAll('.strum-fret-cell[data-fret="0"]:not(.is-muted)'));
    if (!openCells.length) return;
    const baseAudioT = typeof whenTime === 'number'
      ? whenTime
      : (_ctx.audio.ctx ? _ctx.audio.ctx.currentTime + 0.002 : null);
    if (act === 'D' || act === 'U') {
      const byPitch = [...openCells].sort((a, b) => Number(a.dataset.strIdx) - Number(b.dataset.strIdx));
      const ordered = act === 'D' ? byPitch : byPitch.reverse();
      const sharedMidiTs = performance.now();
      ordered.forEach((cEl, i) => {
        const vel = act === 'D' ? 0.72 + (i === 0 ? 0.14 : 0) : 0.64;
        const t = typeof baseAudioT === 'number' ? baseAudioT + i * 0.016 : null;
        pluckCell(cEl, vel, sharedMidiTs + i * 16, t);
      });
    } else if (act.startsWith('p')) {
      const targetIdx = Number(act.slice(1));
      const match = openCells.find((c) => Number(c.dataset.strIdx) === targetIdx) || openCells[targetIdx % openCells.length];
      if (match) pluckCell(match, 0.78, null, baseAudioT);
    }
  };
  if (autoStrumOn) _externalTickFn = fireTick;

  autoBtn.addEventListener('click', () => {
    if (autoStrumOn) {
      stopAutoStrum();
    } else {
      autoStrumOn = true;
      autoStrumTick = 0;
      _externalTickFn = fireTick;
      // When sequencer is playing, let onStepAudio drive exact metronome-synced 8th notes!
      if (!_ctx.sequencer.isPlaying) {
        startStandaloneAutoStrumTimer();
      } else {
        clearAutoStrumTimer();
      }
    }
    renderStrumPad();
  });
  ctrlRow.appendChild(autoBtn);

  const flipBtn = document.createElement('button');
  flipBtn.type = 'button';
  flipBtn.className = 'btn-chip strum-flip-btn';
  flipBtn.textContent = strumFlipped ? '⇅ HI↑' : '⇅ LO↑';
  flipBtn.title = 'Flip string order (High-on-top TAB view vs Low-on-top)';
  flipBtn.addEventListener('click', () => {
    strumFlipped = !strumFlipped;
    haptic(6);
    renderStrumPad();
  });
  ctrlRow.appendChild(flipBtn);

  chordBar.appendChild(ctrlRow);

  // Build left-hand vertical chord column + fretboard + right-hand 456/123 quick strum buttons
  const strumWrap = $('strum-wrap');
  let mainSplit = strumWrap?.querySelector('.strum-main-split');
  let degCol = strumWrap?.querySelector('.strum-deg-col');
  let quickCol = strumWrap?.querySelector('.strum-quick-col');
  if (strumWrap && !mainSplit) {
    mainSplit = document.createElement('div');
    mainSplit.className = 'strum-main-split';
    degCol = document.createElement('div');
    degCol.className = 'strum-deg-col';
    quickCol = document.createElement('div');
    quickCol.className = 'strum-quick-col';
    mainSplit.appendChild(degCol);
    mainSplit.appendChild(stringsEl);
    mainSplit.appendChild(quickCol);
    strumWrap.appendChild(mainSplit);
  }
  if (degCol) {
    degCol.innerHTML = '';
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
        // Audition the selected chord immediately with a gentle downstrum
        const openCells = Array.from(stringsEl.querySelectorAll('.strum-fret-cell[data-fret="0"]:not(.is-muted)'))
          .sort((a, b) => Number(a.dataset.strIdx) - Number(b.dataset.strIdx));
        const sharedMidiTs = performance.now();
        const baseT = _ctx.audio.ctx ? _ctx.audio.ctx.currentTime + 0.002 : null;
        openCells.forEach((cEl, i) => {
          pluckCell(cEl, 0.68 + (i === 0 ? 0.1 : 0), sharedMidiTs + i * 14, typeof baseT === 'number' ? baseT + i * 0.014 : null);
        });
      });
      degCol.appendChild(btn);
    }
  }

  // Helper to strum a subset of string indices (0=low E .. 5=high e)
  const triggerStrumGroup = (strIndices, dir = 1) => {
    const openCells = Array.from(stringsEl.querySelectorAll('.strum-fret-cell[data-fret="0"]:not(.is-muted)'))
      .filter((c) => strIndices.includes(Number(c.dataset.strIdx)));
    if (!openCells.length) return;
    openCells.sort((a, b) => Number(a.dataset.strIdx) - Number(b.dataset.strIdx));
    const ordered = dir >= 0 ? openCells : openCells.reverse();
    const sharedMidiTs = performance.now();
    haptic(8);
    ordered.forEach((cEl, i) => {
      const vel = dir >= 0 ? (0.76 + (i === 0 ? 0.14 : 0)) : 0.68;
      window.setTimeout(() => pluckCell(cEl, vel, sharedMidiTs + i * 16), i * 16);
    });
  };

  if (quickCol) {
    quickCol.innerHTML = '';
    const groups = [
      { label: '1-2-3 ↓', sub: 'HI DN', idxs: [3, 4, 5], dir: 1, cls: 'is-hi' },
      { label: '1-2-3 ↑', sub: 'HI UP', idxs: [3, 4, 5], dir: -1, cls: 'is-hi' },
      { label: 'ALL ↓', sub: 'FULL', idxs: [0, 1, 2, 3, 4, 5], dir: 1, cls: 'is-all' },
      { label: 'ALL ↑', sub: 'FULL', idxs: [0, 1, 2, 3, 4, 5], dir: -1, cls: 'is-all' },
      { label: '4-5-6 ↓', sub: 'LO DN', idxs: [0, 1, 2], dir: 1, cls: 'is-lo' },
      { label: '4-5-6 ↑', sub: 'LO UP', idxs: [0, 1, 2], dir: -1, cls: 'is-lo' }
    ];
    groups.forEach((g) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `strum-quick-btn ${g.cls}`;
      b.innerHTML = `<span class="sq-lbl">${g.label}</span><span class="sq-sub">${g.sub}</span>`;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.classList.add('pressed');
        triggerStrumGroup(g.idxs, g.dir);
        window.setTimeout(() => b.classList.remove('pressed'), 120);
      });
      quickCol.appendChild(b);
    });
  }

  const curInfo = getStrumChordInfo(strumDegreeIdx);
  stringsEl.innerHTML = '';
  const weights = [3.6, 3.0, 2.5, 2.0, 1.6, 1.3];

  // Fret header row (F3, F2, F1, OPEN)
  const headRow = document.createElement('div');
  headRow.className = 'strum-fret-head';
  FRET_OFFSETS.forEach((off) => {
    const lbl = document.createElement('span');
    lbl.className = 'strum-fret-lbl';
    lbl.textContent = off === 0 ? 'OPEN' : `F${off}`;
    headRow.appendChild(lbl);
  });
  stringsEl.appendChild(headRow);

  const indices = strumFlipped ? [5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5];
  indices.forEach((strIdx) => {
    const baseNote = curInfo.notes[strIdx];
    const isMuted = baseNote === null;
    const row = document.createElement('div');
    row.className = `strum-string ${isMuted ? 'is-muted' : ''}`;
    row.dataset.strIdx = String(strIdx);
    row.style.setProperty('--sw', `${weights[strIdx] || 2}px`);

    FRET_OFFSETS.forEach((off) => {
      const isOpen = off === 0;
      const cell = document.createElement('div');
      cell.className = `strum-fret-cell ${isOpen ? 'is-open' : ''} ${isMuted ? 'is-muted' : ''}`;
      cell.dataset.strIdx = String(strIdx);
      cell.dataset.fret = String(off);
      if (isMuted) {
        cell.innerHTML = isOpen ? `<span class="strum-str-note muted">${STRING_NAMES[strIdx]} ✕</span>` : '';
      } else {
        const n = Math.max(24, Math.min(96, baseNote + off));
        cell.dataset.note = String(n);
        cell.innerHTML = `<span class="strum-str-note">${isOpen ? `${STRING_NAMES[strIdx]} · ` : ''}${midiToName(n, _ctx.state.scale)}</span>`;
      }
      row.appendChild(cell);
    });

    stringsEl.appendChild(row);
  });

  const pluckCell = (cellEl, vel = 0.84, tsOverride = null, timeOverride = null) => {
    if (!cellEl || cellEl.classList.contains('is-muted')) return;
    const note = Number(cellEl.dataset.note);
    if (!Number.isFinite(note)) return;
    const fret = Number(cellEl.dataset.fret) || 0;
    const track = _ctx.getSelectedTrack();
    if (!track || track.isDrum) return;
    _ctx.audio.unlock();
    const sharedTs = tsOverride !== null ? tsOverride : performance.now();
    const audioT = typeof timeOverride === 'number'
      ? timeOverride
      : (_ctx.audio.ctx ? _ctx.audio.ctx.currentTime + 0.002 : null);
    _ctx.audio.trigger(track, note, vel, audioT, 0.58);
    _ctx.audio.noteEvent(track.id, `${curInfo.shortLabel}${fret ? `+${fret}` : ''} ${midiToName(note, _ctx.state.scale)}`);
    if (_ctx.midi.enabled && track.midiEnabled) {
      _ctx.midi.sendNote(track.midiChannel, note + (track.tune || 0), vel, 420, sharedTs);
    }
    const rowEl = cellEl.closest('.strum-string');
    if (rowEl) {
      rowEl.classList.add('plucked');
      window.setTimeout(() => rowEl.classList.remove('plucked'), 140);
    }
    cellEl.classList.add('hit');
    window.setTimeout(() => cellEl.classList.remove('hit'), 160);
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
      let strumMs = 0;
      let strumDir = 1;
      if (shouldMerge) {
        const prevNotes = getStepNotes(existing, note);
        mergedNotes = [...new Set([...prevNotes, note])].sort((a, b) => a - b);
        const dt = Math.max(8, Math.min(45, Math.round((nowMs - recState.time) / Math.max(1, mergedNotes.length - prevNotes.length))));
        strumMs = existing.strumMs ? Math.round((existing.strumMs + dt) / 2) : dt;
        const prevAvg = prevNotes.reduce((a, b) => a + b, 0) / prevNotes.length;
        strumDir = note >= prevAvg ? 1 : -1;
      }
      const stepObj = createStep(true, mergedNotes[0], vel, 100);
      if (mergedNotes.length > 1) {
        stepObj.notes = mergedNotes;
        if (strumMs > 0) {
          stepObj.strumMs = strumMs;
          stepObj.strumDir = strumDir;
        }
      }
      _ctx.getCurrentPattern().tracks[track.id][targetStep] = stepObj;
      _ctx.setLiveRecState(recKey, nowMs, targetStep);
      _ctx.scheduleSave();
      _ctx.renderSeqView();
      _ctx.renderPatternBar();
    }
  };

  const activeCellByPtr = new Map();
  stringsEl.onpointerdown = (e) => {
    e.preventDefault();
    stringsEl.setPointerCapture?.(e.pointerId);
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.strum-fret-cell:not(.is-muted)');
    if (hit && stringsEl.contains(hit)) {
      activeCellByPtr.set(e.pointerId, hit);
      pluckCell(hit, 0.86);
    } else {
      activeCellByPtr.set(e.pointerId, null);
    }
  };
  stringsEl.onpointermove = (e) => {
    if (!activeCellByPtr.has(e.pointerId)) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.strum-fret-cell:not(.is-muted)');
    if (hit && stringsEl.contains(hit) && hit !== activeCellByPtr.get(e.pointerId)) {
      activeCellByPtr.set(e.pointerId, hit);
      const speed = Math.min(1, 0.62 + (Math.abs(e.movementY || 0) + Math.abs(e.movementX || 0)) * 0.02);
      pluckCell(hit, speed);
    }
  };
  const endStrum = (e) => {
    activeCellByPtr.delete(e.pointerId);
    if (stringsEl.hasPointerCapture?.(e.pointerId)) stringsEl.releasePointerCapture(e.pointerId);
  };
  stringsEl.onpointerup = endStrum;
  stringsEl.onpointercancel = endStrum;
}

const ROMAN_DEG = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

function triggerAltPadNote(note, vel = 0.84, el = null, tag = 'PAD') {
  const track = _ctx?.getSelectedTrack?.();
  if (!track || track.isDrum) return;
  const clamped = Math.max(24, Math.min(96, Math.round(note)));
  _ctx.audio.unlock();
  const audioT = _ctx.audio.ctx ? _ctx.audio.ctx.currentTime + 0.002 : null;
  _ctx.audio.trigger(track, clamped, vel, audioT, 0.56);
  _ctx.audio.noteEvent(track.id, `${tag} ${midiToName(clamped, _ctx.state.scale)}`);
  if (_ctx.midi.enabled && track.midiEnabled) {
    _ctx.midi.sendNote(track.midiChannel, clamped + (track.tune || 0), vel, 380, performance.now());
  }
  if (el) {
    el.classList.add('hit');
    window.setTimeout(() => el.classList.remove('hit'), 150);
  }
  haptic(6);

  if (_ctx.isRecording()) {
    const ptnLen = _ctx.getCurrentPattern().length || 16;
    const snapped = _ctx.sequencer.isPlaying ? _ctx.sequencer.getNearestStep(ptnLen) : -1;
    const targetStep = snapped >= 0 ? snapped : _ctx.getSelectedStepIdx();
    const recState = _ctx.getLiveRecState();
    const recKey = `${_ctx.state.currentPattern}:${track.id}:${targetStep}`;
    const nowMs = performance.now();
    const existing = _ctx.getCurrentPattern().tracks[track.id][targetStep];
    const shouldMerge = existing?.active && recKey === recState.key && (nowMs - recState.time) <= 240;
    _ctx.pushUndo();
    let mergedNotes = [clamped];
    if (shouldMerge) {
      const prevNotes = getStepNotes(existing, clamped);
      mergedNotes = [...new Set([...prevNotes, clamped])].sort((a, b) => a - b);
    }
    const stepObj = createStep(true, mergedNotes[0], vel, 100);
    if (mergedNotes.length > 1) stepObj.notes = mergedNotes;
    _ctx.getCurrentPattern().tracks[track.id][targetStep] = stepObj;
    _ctx.setLiveRecState(recKey, nowMs, targetStep);
    _ctx.scheduleSave();
    _ctx.renderSeqView();
    _ctx.renderPatternBar();
  }
}

function getScaleInfo() {
  const { root = 0, type = 'minor' } = _ctx?.state?.scale || {};
  const intervals = SCALES[type]?.intervals || SCALES.minor.intervals;
  return { root: ((root % 12) + 12) % 12, intervals };
}

function bindMultiPadPointer(containerEl, selector, tag) {
  const activeByPtr = new Map();
  containerEl.onpointerdown = (e) => {
    e.preventDefault();
    containerEl.setPointerCapture?.(e.pointerId);
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest(selector);
    if (hit && containerEl.contains(hit)) {
      activeByPtr.set(e.pointerId, hit);
      triggerAltPadNote(Number(hit.dataset.note), 0.86, hit, tag);
    }
  };
  containerEl.onpointermove = (e) => {
    if (!activeByPtr.has(e.pointerId)) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest(selector);
    if (hit && containerEl.contains(hit) && hit !== activeByPtr.get(e.pointerId)) {
      activeByPtr.set(e.pointerId, hit);
      triggerAltPadNote(Number(hit.dataset.note), 0.78, hit, tag);
    }
  };
  const endPtr = (e) => {
    activeByPtr.delete(e.pointerId);
    if (containerEl.hasPointerCapture?.(e.pointerId)) containerEl.releasePointerCapture(e.pointerId);
  };
  containerEl.onpointerup = endPtr;
  containerEl.onpointercancel = endPtr;
}

export function renderMelodicPads() {
  if (!_ctx) return;
  const ctrlBar = $('mpads-ctrl-bar');
  const gridEl = $('mpads-grid');
  if (!ctrlBar || !gridEl) return;

  const { root, intervals } = getScaleInfo();

  ctrlBar.innerHTML = '';
  const octDn = document.createElement('button');
  octDn.type = 'button';
  octDn.className = 'btn-chip';
  octDn.textContent = 'OCT −';
  octDn.addEventListener('click', () => {
    melodicPadOct = Math.max(1, melodicPadOct - 1);
    haptic(5);
    renderMelodicPads();
  });
  const octLbl = document.createElement('span');
  octLbl.className = 'alt-pad-oct-lbl';
  octLbl.textContent = `O${melodicPadOct}`;
  const octUp = document.createElement('button');
  octUp.type = 'button';
  octUp.className = 'btn-chip';
  octUp.textContent = 'OCT +';
  octUp.addEventListener('click', () => {
    melodicPadOct = Math.min(6, melodicPadOct + 1);
    haptic(5);
    renderMelodicPads();
  });
  const modeBtn = document.createElement('button');
  modeBtn.type = 'button';
  modeBtn.className = `btn-chip ${melodicPadScaleLock ? 'active' : ''}`;
  modeBtn.textContent = melodicPadScaleLock ? 'SCALE LOCK' : 'CHROM';
  modeBtn.addEventListener('click', () => {
    melodicPadScaleLock = !melodicPadScaleLock;
    haptic(6);
    renderMelodicPads();
  });
  ctrlBar.append(octDn, octLbl, octUp, modeBtn);

  gridEl.innerHTML = '';
  const baseMidi = (melodicPadOct + 1) * 12 + root;

  // Render rows top (row 3) to bottom (row 0) so pitch ascends left-to-right, bottom-to-top
  for (let row = 3; row >= 0; row--) {
    for (let col = 0; col < 4; col++) {
      const idx = row * 4 + col;
      let note = baseMidi + idx;
      let degLabel = '';
      let isRoot = false;
      let inScale = true;

      if (melodicPadScaleLock) {
        const octOff = Math.floor(idx / intervals.length);
        const degIdx = idx % intervals.length;
        note = baseMidi + octOff * 12 + intervals[degIdx];
        isRoot = degIdx === 0;
        degLabel = ROMAN_DEG[degIdx] || `${degIdx + 1}`;
      } else {
        const relPc = ((note - root) % 12 + 12) % 12;
        const scalePos = intervals.indexOf(relPc);
        isRoot = relPc === 0;
        inScale = scalePos >= 0;
        degLabel = scalePos >= 0 ? (ROMAN_DEG[scalePos] || `${scalePos + 1}`) : '·';
      }

      note = Math.max(24, Math.min(96, note));
      const pad = document.createElement('button');
      pad.type = 'button';
      pad.className = `mpad-btn ${isRoot ? 'is-root' : ''} ${inScale ? 'in-scale' : 'out-scale'}`;
      pad.dataset.note = String(note);
      pad.innerHTML = `<span class="mpad-note">${midiToName(note, _ctx.state.scale)}</span><span class="mpad-deg">${degLabel}</span>`;
      gridEl.appendChild(pad);
    }
  }

  bindMultiPadPointer(gridEl, '.mpad-btn', 'PAD');
}

export function renderHexPad() {
  if (!_ctx) return;
  const ctrlBar = $('hex-ctrl-bar');
  const gridEl = $('hex-grid');
  if (!ctrlBar || !gridEl) return;

  const { root, intervals } = getScaleInfo();

  ctrlBar.innerHTML = '';
  const octDn = document.createElement('button');
  octDn.type = 'button';
  octDn.className = 'btn-chip';
  octDn.textContent = 'OCT −';
  octDn.addEventListener('click', () => {
    hexPadOct = Math.max(1, hexPadOct - 1);
    haptic(5);
    renderHexPad();
  });
  const octLbl = document.createElement('span');
  octLbl.className = 'alt-pad-oct-lbl';
  octLbl.textContent = `O${hexPadOct}`;
  const octUp = document.createElement('button');
  octUp.type = 'button';
  octUp.className = 'btn-chip';
  octUp.textContent = 'OCT +';
  octUp.addEventListener('click', () => {
    hexPadOct = Math.min(6, hexPadOct + 1);
    haptic(5);
    renderHexPad();
  });
  const layoutBtn = document.createElement('button');
  layoutBtn.type = 'button';
  layoutBtn.className = 'btn-chip active';
  layoutBtn.textContent = hexLayoutMode === 'harmonic' ? 'HARMONIC' : 'WICKI-H';
  layoutBtn.title = 'Switch between Harmonic Table (triad clusters) and Wicki-Hayden (scale-friendly)';
  layoutBtn.addEventListener('click', () => {
    hexLayoutMode = hexLayoutMode === 'harmonic' ? 'wicki' : 'harmonic';
    haptic(6);
    renderHexPad();
  });
  const dimBtn = document.createElement('button');
  dimBtn.type = 'button';
  dimBtn.className = `btn-chip ${hexDimOutScale ? 'active' : ''}`;
  dimBtn.textContent = 'GLOW';
  dimBtn.title = 'Dim out-of-scale notes';
  dimBtn.addEventListener('click', () => {
    hexDimOutScale = !hexDimOutScale;
    haptic(5);
    renderHexPad();
  });
  ctrlBar.append(octDn, octLbl, octUp, layoutBtn, dimBtn);

  gridEl.innerHTML = '';
  const rows = 5;
  const cols = 5;
  const baseMidi = (hexPadOct + 1) * 12 + root - 3;

  // Render from top row (rows - 1) down to bottom row (0)
  for (let r = rows - 1; r >= 0; r--) {
    const rowEl = document.createElement('div');
    const isOffset = r % 2 === 1;
    rowEl.className = `hex-row ${isOffset ? 'is-offset' : ''}`;
    for (let c = 0; c < cols; c++) {
      const semiOff = hexLayoutMode === 'harmonic'
        ? (r * 7 + c * 3 - Math.floor(r / 2) * 3)
        : (r * 7 + c * 2 - Math.floor(r / 2) * 2);
      const note = Math.max(24, Math.min(96, baseMidi + semiOff));
      const relPc = ((note - root) % 12 + 12) % 12;
      const scalePos = intervals.indexOf(relPc);
      const isRoot = relPc === 0;
      const inScale = scalePos >= 0;

      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `hex-cell ${isRoot ? 'is-root' : ''} ${inScale ? 'in-scale' : (hexDimOutScale ? 'out-scale' : '')}`;
      cell.dataset.note = String(note);
      const sub = isRoot ? 'ROOT' : (scalePos >= 0 ? (ROMAN_DEG[scalePos] || '') : '');
      cell.innerHTML = `<span class="hex-note">${midiToName(note, _ctx.state.scale)}</span><span class="hex-sub">${sub}</span>`;
      rowEl.appendChild(cell);
    }
    gridEl.appendChild(rowEl);
  }

  bindMultiPadPointer(gridEl, '.hex-cell', 'HEX');
}
