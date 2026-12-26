import { NOTE_NAMES, SCALES, createStep, getStepNotes, midiToName } from './data.js';
import { $, haptic } from './ui-core.js';

let _ctx = null;
let strumDegreeIdx = 0;
let strumFlipped = true; // true = high string on top, low bass string on bottom (standard TAB view)
let autoStrumTimer = null;
let autoStrumDir = 1;
let autoStrumOn = false;
const FRET_OFFSETS = [0, 1, 2, 3]; // 4 fret columns: OPEN, +1, +2, +3 semitones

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

// Standard guitar open tuning: E2 A2 D3 G3 B3 E4
const GUITAR_OPEN = [40, 45, 50, 55, 59, 64];

// Build authentic guitar chord voicing (6 strings max, omitted bass strings skipped)
function buildGuitarVoicing(rootPc, qual = '') {
  const pc = ((rootPc % 12) + 12) % 12;
  const openMap = {
    // Major open shapes (frets relative to open tuning, -1 = muted)
    '0:':  [-1, 3, 2, 0, 1, 0], // C
    '2:':  [-1, -1, 0, 2, 3, 2], // D
    '4:':  [0, 2, 2, 1, 0, 0], // E
    '5:':  [1, 3, 3, 2, 1, 1], // F
    '7:':  [3, 2, 0, 0, 0, 3], // G
    '9:':  [-1, 0, 2, 2, 2, 0], // A
    // Minor open shapes
    '2:m': [-1, -1, 0, 2, 3, 1], // Dm
    '4:m': [0, 2, 2, 0, 0, 0], // Em
    '9:m': [-1, 0, 2, 2, 1, 0] // Am
  };

  const exact = openMap[`${pc}:${qual}`];
  if (exact) {
    return exact
      .map((fret, sIdx) => (fret < 0 ? null : GUITAR_OPEN[sIdx] + fret))
      .filter((n) => n !== null);
  }

  // Fallback to nearest classic E-shape or A-shape barre chord (fret 0..7)
  const eOff = ((pc - 4) % 12 + 12) % 12; // root on 6th string (E)
  const aOff = ((pc - 9) % 12 + 12) % 12; // root on 5th string (A)
  if (qual === '°') {
    const base = [45, 51, 56, 59]; // A dim-like compact 4-string voicing
    const off = aOff <= 6 ? aOff : aOff - 12;
    return base.map((n) => Math.max(36, Math.min(84, n + off)));
  }
  const useE = eOff <= aOff && eOff <= 7;
  const off = useE ? eOff : aOff;
  const shape = useE
    ? (qual === 'm' ? [0, 2, 2, 0, 0, 0] : [0, 2, 2, 1, 0, 0])
    : (qual === 'm' ? [-1, 0, 2, 2, 1, 0] : [-1, 0, 2, 2, 2, 0]);
  return shape
    .map((fret, sIdx) => (fret < 0 ? null : GUITAR_OPEN[sIdx] + fret + off))
    .filter((n) => n !== null);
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
    label: `${roman[deg] || deg + 1} ${NOTE_NAMES[notePc]}${qual}`,
    shortLabel: `${NOTE_NAMES[notePc]}${qual}`,
    notes: buildGuitarVoicing(notePc, qual)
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

  const flipBtn = document.createElement('button');
  flipBtn.type = 'button';
  flipBtn.className = 'strum-chord-btn strum-flip-btn';
  flipBtn.textContent = strumFlipped ? '⇅ HI↑' : '⇅ LO↑';
  flipBtn.title = 'Flip string order (High-on-top TAB view vs Low-on-top)';
  flipBtn.addEventListener('click', () => {
    strumFlipped = !strumFlipped;
    haptic(6);
    renderStrumPad();
  });
  chordBar.appendChild(flipBtn);

  const autoBtn = document.createElement('button');
  autoBtn.type = 'button';
  autoBtn.className = `strum-chord-btn strum-auto-btn ${autoStrumOn ? 'active' : ''}`;
  autoBtn.textContent = autoStrumOn ? '■' : '↻';
  autoBtn.title = 'Toggle BPM-synced automatic chord strumming (open fret)';
  autoBtn.addEventListener('click', () => {
    if (autoStrumOn) {
      stopAutoStrum();
    } else {
      autoStrumOn = true;
      autoStrumDir = 1;
      const fireAutoStrum = () => {
        if (!autoStrumOn) return;
        const curCells = Array.from(stringsEl.querySelectorAll('.strum-fret-cell[data-fret="0"]'));
        if (!curCells.length) return;
        // Always strum low->high on downbeat, high->low on return
        const ordered = strumFlipped
          ? (autoStrumDir > 0 ? [...curCells].reverse() : curCells)
          : (autoStrumDir > 0 ? curCells : [...curCells].reverse());
        const sharedMidiTs = performance.now();
        ordered.forEach((cEl, i) => {
          window.setTimeout(() => pluckCell(cEl, 0.72 + (i === 0 ? 0.14 : 0), sharedMidiTs + i * 18), i * 18);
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

  // Fret header row (OPEN, F1, F2, F3)
  const headRow = document.createElement('div');
  headRow.className = 'strum-fret-head';
  FRET_OFFSETS.forEach((off, fi) => {
    const lbl = document.createElement('span');
    lbl.className = 'strum-fret-lbl';
    lbl.textContent = fi === 0 ? 'OPEN' : `F${off}`;
    headRow.appendChild(lbl);
  });
  stringsEl.appendChild(headRow);

  const indices = strumFlipped
    ? curInfo.notes.map((_, i) => i).reverse()
    : curInfo.notes.map((_, i) => i);
  indices.forEach((strIdx) => {
    const baseNote = curInfo.notes[strIdx];
    const row = document.createElement('div');
    row.className = 'strum-string';
    row.dataset.strIdx = String(strIdx);
    row.style.setProperty('--sw', `${weights[strIdx] || 2}px`);

    FRET_OFFSETS.forEach((off, fi) => {
      const n = Math.max(24, Math.min(96, baseNote + off));
      const cell = document.createElement('div');
      cell.className = `strum-fret-cell ${fi === 0 ? 'is-open' : ''}`;
      cell.dataset.note = String(n);
      cell.dataset.strIdx = String(strIdx);
      cell.dataset.fret = String(off);
      cell.innerHTML = `<span class="strum-str-note">${midiToName(n)}</span>`;
      row.appendChild(cell);
    });

    stringsEl.appendChild(row);
  });

  const pluckCell = (cellEl, vel = 0.84, tsOverride = null) => {
    const note = Number(cellEl.dataset.note);
    const fret = Number(cellEl.dataset.fret) || 0;
    const track = _ctx.getSelectedTrack();
    if (!track || track.isDrum) return;
    _ctx.audio.unlock();
    const sharedTs = tsOverride !== null ? tsOverride : performance.now();
    _ctx.audio.trigger(track, note, vel, _ctx.audio.ctx ? _ctx.audio.ctx.currentTime + 0.002 : null, 0.58);
    _ctx.audio.noteEvent(track.id, `${curInfo.shortLabel}${fret ? `+${fret}` : ''} ${midiToName(note)}`);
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
        // Infer swipe direction: if newest note is higher than previous average -> downstrum (+1), else upstrum (-1)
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
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.strum-fret-cell');
    if (hit && stringsEl.contains(hit)) {
      activeCellByPtr.set(e.pointerId, hit);
      pluckCell(hit, 0.86);
    } else {
      activeCellByPtr.set(e.pointerId, null);
    }
  };
  stringsEl.onpointermove = (e) => {
    if (!activeCellByPtr.has(e.pointerId)) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.strum-fret-cell');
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
