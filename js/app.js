import {
  CHORD_VOICINGS,
  MAX_TRACKS,
  NOTE_NAMES,
  PATTERN_NAMES,
  SCALES,
  SKIFF_THEMES,
  SYNTH_ENGINES,
  createDemoProject,
  createDrumTrack,
  createEmptyDrumLanes,
  createEmptySteps,
  createInstrumentTrack,
  createStep,
  createVocalTrack,
  formatStepNotes,
  getStepNotes,
  hasStepLocks,
  midiToName
} from './data.js';
import {
  DRUM_KITS,
  SYNTH_PRESETS,
  applyDrumKit,
  applySynthPreset
} from './presets.js';
import { AudioEngine } from './audio.js';
import { MiniDisplay } from './display.js';
import { MidiEngine } from './midi.js';
import { Sequencer, buildArpNotes } from './sequencer.js';
import {
  clearProjectStorage,
  exportProjectJson,
  loadProject,
  parseProjectJson,
  saveProject
} from './storage.js';
import {
  createSampleId,
  deleteSampleRecord,
  denoiseAudioBuffer,
  detectRootMidi,
  drawWaveformPreview,
  encodeAudioBufferToWav,
  getSampleKeyForTrack,
  loadAllSampleRecords,
  normalizeAudioBuffer,
  renameSampleRecord,
  reverseAudioBuffer,
  saveSampleRecord,
  trimAudioBuffer
} from './samples.js';
import { renderProjectToWavBlob } from './export.js';

const state = loadProject();
const audio = new AudioEngine();
const midi = new MidiEngine();

midi.enabled = Boolean(state.midi?.enabled);
midi.sendClock = Boolean(state.midi?.sendClock);
midi.outputId = state.midi?.outputId || '';

let currentView = 'seq';
let currentPage = 0;
let selectedStepIdx = 0;
let selectedPresetCat = 'all';
let isRecording = false;
let pianoGlissEnabled = false;
let chordAddMode = false;
let touchMono = false;
let touchVelEnabled = true;
let scaleGlowEnabled = true;
let pianoHold = false;
let liveArpEnabled = false;
let keysChordId = 'single';
let seqChordMode = 'single';
let keysSplitChord = false;
let drumViewMode = window.innerWidth < 720 ? 'pads' : 'matrix';
let vocalViewMode = 'rec'; // 'rec' (timeline recorder) | 'seq' (sampler step sequencer)
const liveArpHeld = new Set();
let liveArpTimer = null;
let liveArpStep = 0;
let copiedPattern = null;
const undoStack = [];
const redoStack = [];
let activeRibbonTab = 'note';
let ribbonCollapsed = false;
let lowerOctave = Math.max(1, Math.min(4, (state.scale?.octave || 3) - 1));
let upperOctave = Math.max(2, Math.min(5, lowerOctave + 1));
const lastStepByTrack = new Map();
const activePointers = new Map();
let fxLatch = false;
let fxXyPopEnabled = true;
let shiftActive = false;
const stagedMutes = new Map();
let saveTimer = null;
let toastTimer = null;
let deferredInstallPrompt = null;
let tapTimes = [];
let micRecorder = null;
let micStream = null;
let micChunks = [];
let micRecTarget = null;
let samplesHydrated = false;
let sampleLibRecords = [];
let keysOctLock = true;
let vocalRecorder = null;
let vocalStream = null;
let vocalChunks = [];
let vocalArmPending = false;
let vocalCountInTimer = null;
let vocalCountInBeat = 0;
const sampleUndoMap = new Map();

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 2100);
}

function showAppDialog({ title = 'CONFIRM', message = '', inputValue = null, confirmText = 'OK', danger = false } = {}) {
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

function haptic(ms = 10) {
  try { navigator.vibrate?.(ms); } catch (_) {}
}

let wakeLockSentinel = null;
async function syncWakeLock(active) {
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

function scheduleSave() {
  const status = $('save-status');
  if (status) status.textContent = 'EDITING';
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const ok = saveProject(state);
    if (status) status.textContent = ok ? 'SAVED' : 'NO SAVE';
  }, 260);
}

function getCurrentPattern() {
  return state.patterns[state.currentPattern];
}

function pushUndo() {
  const ptn = getCurrentPattern();
  if (!ptn) return;
  undoStack.push({ idx: state.currentPattern, json: JSON.stringify(ptn) });
  if (undoStack.length > 30) undoStack.shift();
  redoStack.length = 0;
}

function applyUndo() {
  const entry = undoStack.pop();
  if (!entry) {
    showToast('Nothing to undo');
    return;
  }
  const cur = state.patterns[entry.idx];
  if (cur) redoStack.push({ idx: entry.idx, json: JSON.stringify(cur) });
  state.patterns[entry.idx] = JSON.parse(entry.json);
  state.currentPattern = entry.idx;
  scheduleSave();
  renderPatternBar();
  renderPageButtons();
  renderSeqView();
  showToast('Undid pattern edit');
}

function applyRedo() {
  const entry = redoStack.pop();
  if (!entry) {
    showToast('Nothing to redo');
    return;
  }
  const cur = state.patterns[entry.idx];
  if (cur) undoStack.push({ idx: entry.idx, json: JSON.stringify(cur) });
  state.patterns[entry.idx] = JSON.parse(entry.json);
  state.currentPattern = entry.idx;
  scheduleSave();
  renderPatternBar();
  renderPageButtons();
  renderSeqView();
  showToast('Redid pattern edit');
}

function stopLiveArp() {
  if (liveArpTimer !== null) {
    window.clearInterval(liveArpTimer);
    liveArpTimer = null;
  }
  liveArpStep = 0;
}

function startLiveArp() {
  if (liveArpTimer !== null || liveArpHeld.size === 0) return;
  const runTick = () => {
    if (!liveArpEnabled || liveArpHeld.size === 0) {
      stopLiveArp();
      return;
    }
    const track = getSelectedTrack();
    if (track.isDrum) return;
    const base = [...liveArpHeld].sort((a, b) => a - b);
    const arp = track.arp || { mode: 'up', octaves: 1, rate: 2 };
    const pool = buildArpNotes(base, arp, state.scale);
    const note = arp.mode === 'random'
      ? pool[Math.floor(Math.random() * pool.length)]
      : pool[liveArpStep % pool.length];
    liveArpStep++;
    playLiveNote(track, note, 0.82, isRecording);
  };
  runTick();
  const track = getSelectedTrack();
  const rate = Math.max(2, Math.min(4, track.arp?.rate || 2));
  const ms = Math.max(75, (60000 / Math.max(40, state.bpm)) / rate);
  liveArpTimer = window.setInterval(runTick, ms);
}

function getSelectedTrack() {
  return state.tracks[state.selectedTrack] || state.tracks[0];
}

function getSelectedDrumLane(track = getSelectedTrack()) {
  if (!track.isDrum) return null;
  const idx = Math.max(0, Math.min(track.lanes.length - 1, track.selectedLane || 0));
  return track.lanes[idx];
}

function syncTrackAccent() {
  const track = getSelectedTrack();
  document.documentElement.style.setProperty('--track-color', track.color);
  const badgeText = track.isDrum
    ? `T1 ${track.presetName || 'DRUMS'}`
    : `T${track.id + 1} ${track.presetName || track.name}`;
  if ($('seq-track-badge')) $('seq-track-badge').textContent = `${badgeText} ▾`;
  if ($('synth-track-badge')) $('synth-track-badge').textContent = `${badgeText} ▾`;
  if ($('keys-track-badge')) $('keys-track-badge').textContent = `${badgeText} ▾`;
  if ($('sample-track-badge')) {
    const laneTxt = track.isDrum ? ` · ${track.lanes[track.selectedLane || 0]?.short || 'KCK'}` : '';
    $('sample-track-badge').textContent = `${badgeText}${laneTxt}`;
  }
  if ($('seq-mode-title')) $('seq-mode-title').textContent = track.isDrum ? 'DRUM MATRIX' : 'SEQUENCER';
  if ($('synth-mode-title')) $('synth-mode-title').textContent = track.isDrum ? 'KIT & LANES' : 'PRESETS & SYNTH';
}

function getLastStepKey(track) {
  return track.isDrum ? `${track.id}:${track.selectedLane || 0}` : `${track.id}`;
}

function rememberStepInput(track, step) {
  if (!track || !step) return;
  const key = getLastStepKey(track);
  lastStepByTrack.set(key, {
    note: step.note,
    notes: Array.isArray(step.notes) && step.notes.length > 1 ? [...step.notes] : null,
    velocity: step.velocity ?? 0.85,
    prob: step.prob ?? 100,
    ratchet: step.ratchet || 1,
    len: step.len || 1
  });
}

function applyLastStepInput(track, step) {
  const prev = lastStepByTrack.get(getLastStepKey(track));
  if (!prev) return;
  if (!track.isDrum) {
    step.note = prev.note ?? track.defaultNote;
    if (Array.isArray(prev.notes) && prev.notes.length > 1) step.notes = [...prev.notes];
    else delete step.notes;
    step.len = prev.len || 1;
  }
  step.velocity = prev.velocity ?? 0.85;
  step.prob = prev.prob ?? 100;
  step.ratchet = prev.ratchet || 1;
}

function syncRibbonUI() {
  const track = getSelectedTrack();
  const isDrum = Boolean(track.isDrum);
  if ($('btn-track-oct-down')) $('btn-track-oct-down').classList.toggle('hidden', isDrum);
  if ($('btn-track-oct-up')) $('btn-track-oct-up').classList.toggle('hidden', isDrum);
  document.querySelectorAll('.ribbon-tab').forEach((btn) => {
    const id = btn.dataset.ribbon;
    if (isDrum && (id === 'note' || id === 'arp')) {
      btn.classList.add('hidden');
    } else {
      btn.classList.remove('hidden');
    }
  });
  if (isDrum && (activeRibbonTab === 'note' || activeRibbonTab === 'arp')) {
    activeRibbonTab = 'vel';
  }
  document.querySelectorAll('.ribbon-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.ribbon === activeRibbonTab);
  });
  document.querySelectorAll('.ribbon-pane').forEach((pane) => {
    pane.classList.toggle('active', pane.id === `ribbon-pane-${activeRibbonTab}`);
  });
  const ribbon = $('seq-ribbon');
  if (ribbon) ribbon.classList.toggle('collapsed', ribbonCollapsed);
  const colBtn = $('btn-ribbon-collapse');
  if (colBtn) colBtn.textContent = ribbonCollapsed ? '▸' : '▾';
}

function playDrumLane(track, laneIdx, velocity = 0.88, recordToStep = false) {
  audio.unlock();
  const lane = track.lanes[laneIdx];
  if (!lane) return;
  audio.triggerDrum(track, laneIdx, velocity);
  if (midi.enabled && track.midiEnabled) {
    midi.sendNote(track.midiChannel, lane.note + (lane.tune || 0), velocity, 100);
  }
  if (isRecording && recordToStep) {
    const ptnLen = getCurrentPattern().length || 16;
    const snapped = sequencer.isPlaying ? sequencer.getNearestStep(ptnLen) : -1;
    const targetStep = snapped >= 0 ? snapped : selectedStepIdx;
    pushUndo();
    getCurrentPattern().tracks[track.id][laneIdx][targetStep] = createStep(true, lane.note, velocity, 100);
    selectedStepIdx = targetStep;
    track.selectedLane = laneIdx;
    scheduleSave();
    renderSeqView();
    renderPatternBar();
  }
}

function playLiveNote(track, note, velocity = 0.85, recordToStep = true) {
  if (track.isDrum) {
    playDrumLane(track, track.selectedLane || 0, velocity, recordToStep);
    return;
  }
  audio.unlock();
  audio.trigger(track, note, velocity);
  if (midi.enabled && track.midiEnabled) {
    midi.sendNote(track.midiChannel, note + (track.tune || 0), velocity, 140);
  }
  if (isRecording && recordToStep) {
    const ptnLen = getCurrentPattern().length || 16;
    const snapped = sequencer.isPlaying ? sequencer.getNearestStep(ptnLen) : -1;
    const targetStep = snapped >= 0 ? snapped : selectedStepIdx;
    pushUndo();
    getCurrentPattern().tracks[track.id][targetStep] = createStep(true, note, velocity, 100);
    selectedStepIdx = targetStep;
    scheduleSave();
    renderSeqView();
    renderPatternBar();
  }
}

function applyTheme() {
  const keys = Object.keys(SKIFF_THEMES);
  const themeId = keys.includes(state.theme) ? state.theme : 'eva01';
  state.theme = themeId;
  const theme = SKIFF_THEMES[themeId];
  document.documentElement.dataset.theme = themeId;
  if (Array.isArray(theme.trackColors)) {
    state.tracks.forEach((tr, idx) => {
      const c = theme.trackColors[idx % theme.trackColors.length];
      tr.color = c;
      if (tr.isDrum && Array.isArray(tr.lanes)) {
        tr.lanes.forEach((ln, lIdx) => {
          ln.color = theme.trackColors[lIdx % theme.trackColors.length];
        });
      }
    });
  }
  const btn = $('btn-theme');
  if (btn) btn.textContent = theme.label;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', theme.screenBg);
}

function getTargetSoundParams(track = getSelectedTrack()) {
  if (track.isDrum) return getSelectedDrumLane(track) || track;
  return track;
}

function getKnobDefs() {
  const track = getSelectedTrack();
  const p = getTargetSoundParams(track);
  const pct = (v) => `${Math.round((v ?? 0) * 100)}%`;
  const onSoundChange = () => {
    scheduleSave();
    if (currentView === 'synth') renderSynthView();
    if (currentView === 'mix') renderMixer();
  };
  const onFxChange = () => {
    audio.updateFx(state.fx, state.bpm);
    scheduleSave();
    if (currentView === 'fx') renderFxView();
  };

  if (currentView === 'fx') {
    if (shiftActive) {
      return [
        { label: 'R.DCY', min: 0.4, max: 4.5, step: 0.05, def: 2.3, get: () => state.fx.reverbDecay, set: (v) => { state.fx.reverbDecay = v; onFxChange(); }, fmt: (v) => `${v.toFixed(1)}s` },
        { label: 'M.MIX', min: 0, max: 1, step: 0.01, def: 0.38, get: () => state.fx.modMix, set: (v) => { state.fx.modMix = v; onFxChange(); }, fmt: pct },
        { label: 'M.RT', min: 0.08, max: 3.5, step: 0.02, def: 0.45, get: () => state.fx.modRate, set: (v) => { state.fx.modRate = v; onFxChange(); }, fmt: (v) => `${v.toFixed(2)}Hz` },
        { label: 'VNYL', min: 0, max: 1, step: 0.01, def: 0, get: () => state.fx.vinylAmount || 0, set: (v) => { state.fx.vinylAmount = v; onFxChange(); }, fmt: pct }
      ];
    }
    return [
      { label: 'REV', min: 0, max: 1, step: 0.01, def: 0.28, get: () => state.fx.reverbMix, set: (v) => { state.fx.reverbMix = v; onFxChange(); }, fmt: pct },
      { label: 'DLY', min: 0, max: 1, step: 0.01, def: 0.24, get: () => state.fx.delayMix, set: (v) => { state.fx.delayMix = v; onFxChange(); }, fmt: pct },
      { label: 'D.FB', min: 0, max: 0.9, step: 0.01, def: 0.44, get: () => state.fx.delayFeedback, set: (v) => { state.fx.delayFeedback = v; onFxChange(); }, fmt: pct },
      { label: 'MSTR', min: 0, max: 1, step: 0.01, def: 0.84, get: () => state.fx.master, set: (v) => { state.fx.master = v; onFxChange(); }, fmt: pct }
    ];
  }

  if (currentView === 'mix') {
    if (shiftActive) {
      return [
        { label: 'MSTR', min: 0, max: 1, step: 0.01, def: 0.84, get: () => state.fx.master, set: (v) => { state.fx.master = v; onFxChange(); }, fmt: pct },
        { label: 'SWG', min: 0, max: 50, step: 1, def: 12, get: () => state.swing, set: (v) => { state.swing = Math.round(v); $('swing-slider').value = String(state.swing); $('swing-val').textContent = `${state.swing}%`; scheduleSave(); }, fmt: (v) => `${Math.round(v)}%` },
        { label: 'HUM', min: 0, max: 100, step: 1, def: 18, get: () => state.humanize, set: (v) => { state.humanize = Math.round(v); $('hum-slider').value = String(state.humanize); $('hum-val').textContent = `${state.humanize}%`; scheduleSave(); }, fmt: (v) => `${Math.round(v)}%` },
        { label: 'FLT', min: 0, max: 1, step: 0.01, def: 0.65, get: () => p.filter ?? 0.65, set: (v) => { p.filter = v; onSoundChange(); }, fmt: pct }
      ];
    }
    return [
      { label: 'LVL', min: 0, max: 1, step: 0.01, def: 0.8, get: () => track.level ?? 0.8, set: (v) => { track.level = v; onSoundChange(); }, fmt: pct },
      { label: 'PAN', min: -1, max: 1, step: 0.02, def: 0, get: () => track.pan ?? 0, set: (v) => { track.pan = v; onSoundChange(); }, fmt: (v) => (Math.abs(v) < 0.04 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`) },
      { label: 'REV', min: 0, max: 1, step: 0.01, def: 0.2, get: () => p.reverb ?? 0.2, set: (v) => { p.reverb = v; onSoundChange(); }, fmt: pct },
      { label: 'DLY', min: 0, max: 1, step: 0.01, def: 0.15, get: () => p.delay ?? 0.15, set: (v) => { p.delay = v; onSoundChange(); }, fmt: pct }
    ];
  }

  if (shiftActive) {
    return [
      { label: 'REV', min: 0, max: 1, step: 0.01, def: 0.2, get: () => p.reverb ?? 0.2, set: (v) => { p.reverb = v; onSoundChange(); }, fmt: pct },
      { label: 'DLY', min: 0, max: 1, step: 0.01, def: 0.15, get: () => p.delay ?? 0.15, set: (v) => { p.delay = v; onSoundChange(); }, fmt: pct },
      { label: 'HUM', min: 0, max: 100, step: 1, def: 18, get: () => state.humanize, set: (v) => { state.humanize = Math.round(v); $('hum-slider').value = String(state.humanize); $('hum-val').textContent = `${state.humanize}%`; scheduleSave(); }, fmt: (v) => `${Math.round(v)}%` },
      { label: 'LVL', min: 0, max: 1, step: 0.01, def: 0.85, get: () => track.level ?? 0.85, set: (v) => { track.level = v; onSoundChange(); }, fmt: pct }
    ];
  }

  return [
    { label: 'FLT', min: 0, max: 1, step: 0.01, def: 0.65, get: () => p.filter ?? 0.65, set: (v) => { p.filter = v; onSoundChange(); }, fmt: pct },
    { label: 'DCY', min: 0.05, max: 1, step: 0.01, def: 0.45, get: () => p.decay ?? 0.45, set: (v) => { p.decay = v; onSoundChange(); }, fmt: pct },
    { label: 'DRV', min: 0, max: 1, step: 0.01, def: 0.25, get: () => p.drive ?? 0.25, set: (v) => { p.drive = v; onSoundChange(); }, fmt: pct },
    {
      label: currentView === 'synth' ? 'TUNE' : 'SWG',
      min: currentView === 'synth' ? -12 : 0,
      max: currentView === 'synth' ? 12 : 50,
      step: 1,
      def: currentView === 'synth' ? 0 : 12,
      get: () => (currentView === 'synth' ? (p.tune ?? 0) : state.swing),
      set: (v) => {
        if (currentView === 'synth') {
          p.tune = Math.round(v);
          onSoundChange();
        } else {
          state.swing = Math.round(v);
          $('swing-slider').value = String(state.swing);
          $('swing-val').textContent = `${state.swing}%`;
          scheduleSave();
        }
      },
      fmt: (v) => (currentView === 'synth' ? `${Math.round(v) >= 0 ? '+' : ''}${Math.round(v)}` : `${Math.round(v)}%`)
    }
  ];
}

function renderSkiffKnobs() {
  const wrap = $('skiff-knobs');
  if (!wrap) return;
  const defs = getKnobDefs();
  const track = getSelectedTrack();
  const knobColor = shiftActive ? '#fbbf24' : (track.color || 'var(--accent)');
  wrap.innerHTML = '';

  defs.forEach((def, idx) => {
    const val = def.get();
    const norm = Math.max(0, Math.min(1, (val - def.min) / (def.max - def.min)));
    const el = document.createElement('div');
    el.className = `skiff-knob ${shiftActive ? 'shift-mode' : ''}`;
    el.style.setProperty('--knob-color', knobColor);
    el.style.setProperty('--knob-deg', `${Math.round(norm * 270)}deg`);
    el.style.setProperty('--needle-deg', `${Math.round(norm * 270 - 135)}deg`);
    el.title = `Drag vertically to adjust ${def.label} · Double-tap to reset`;
    el.innerHTML = `
      <div class="knob-dial"><span class="knob-needle"></span></div>
      <div class="knob-meta">
        <span class="knob-id">K${idx + 1} ${def.label}</span>
        <span class="knob-val">${def.fmt(val)}</span>
      </div>
    `;

    let dragging = false;
    let startY = 0;
    let startVal = val;

    const updateVisual = (nextVal) => {
      const n = Math.max(0, Math.min(1, (nextVal - def.min) / (def.max - def.min)));
      el.style.setProperty('--knob-deg', `${Math.round(n * 270)}deg`);
      el.style.setProperty('--needle-deg', `${Math.round(n * 270 - 135)}deg`);
      const vEl = el.querySelector('.knob-val');
      if (vEl) vEl.textContent = def.fmt(nextVal);
    };

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      audio.unlock();
      haptic(6);
      dragging = true;
      startY = e.clientY;
      startVal = def.get();
      el.classList.add('dragging');
      el.setPointerCapture(e.pointerId);
    });

    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dy = startY - e.clientY;
      const range = def.max - def.min;
      const raw = startVal + (dy / 130) * range;
      const stepped = Math.round(raw / def.step) * def.step;
      const clamped = Math.max(def.min, Math.min(def.max, Number(stepped.toFixed(4))));
      def.set(clamped);
      updateVisual(clamped);
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('dragging');
      if (e && el.hasPointerCapture?.(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);

    el.addEventListener('dblclick', () => {
      def.set(def.def);
      updateVisual(def.def);
      showToast(`K${idx + 1} ${def.label} reset`);
    });

    wrap.appendChild(el);
  });
}

function renderChainBar() {
  const bar = $('chain-bar');
  const toggleBtn = $('btn-chain-toggle');
  if (toggleBtn) toggleBtn.classList.toggle('active', Boolean(state.chainEnabled));
  const stageBtn = $('btn-staged-mutes');
  if (stageBtn) stageBtn.classList.toggle('active', Boolean(state.stagedMutesMode));
  if (!bar) return;
  bar.classList.toggle('hidden', !state.chainEnabled);
  const slots = $('chain-slots');
  if (!slots) return;
  slots.innerHTML = '';
  const chain = Array.isArray(state.chain) ? state.chain : [];
  chain.forEach((ptnIdx, pos) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chain-slot ${pos === sequencer.chainPos && state.chainEnabled ? 'current' : ''}`;
    btn.textContent = PATTERN_NAMES[ptnIdx] || String(ptnIdx + 1);
    btn.title = 'Tap to remove from chain';
    btn.addEventListener('click', () => {
      if (state.chain.length <= 1) {
        showToast('Chain needs at least 1 pattern');
        return;
      }
      state.chain.splice(pos, 1);
      if (sequencer.chainPos >= state.chain.length) sequencer.chainPos = 0;
      scheduleSave();
      renderChainBar();
    });
    slots.appendChild(btn);
  });
}

const sequencer = new Sequencer(
  audio,
  midi,
  () => state,
  (stepIdx) => {
    updatePlayingStepHighlight(stepIdx);
  },
  () => {
    let changed = false;
    // Commit staged mutes cleanly on loop boundary
    if (stagedMutes.size > 0) {
      stagedMutes.forEach((nextMute, tIdx) => {
        if (state.tracks[tIdx]) state.tracks[tIdx].mute = nextMute;
      });
      stagedMutes.clear();
      changed = true;
    }
    // Advance Song / Pattern Chain on loop boundary
    if (state.chainEnabled && Array.isArray(state.chain) && state.chain.length > 0) {
      sequencer.chainPos = (sequencer.chainPos + 1) % state.chain.length;
      const nextPtn = state.chain[sequencer.chainPos];
      if (typeof nextPtn === 'number' && state.patterns[nextPtn]) {
        state.currentPattern = nextPtn;
        const maxPage = Math.max(0, Math.ceil((getCurrentPattern().length || 16) / 16) - 1);
        if (currentPage > maxPage) currentPage = 0;
        changed = true;
      }
    }
    if (changed) {
      window.setTimeout(() => {
        scheduleSave();
        renderPatternBar();
        renderChainBar();
        renderTrackList();
        renderPageButtons();
        renderSeqView();
        renderMixer();
      }, 0);
    }
  },
  (stepIdx, time) => {
    if (stepIdx === 0) {
      if (vocalArmPending && vocalRecorder && vocalRecorder.state === 'inactive') {
        vocalArmPending = false;
        const delayMs = Math.max(0, (time - audio.currentTime) * 1000);
        window.setTimeout(() => {
          if (vocalRecorder && vocalRecorder.state === 'inactive' && sequencer.isPlaying) {
            vocalRecorder.start();
            renderVocalRecorder();
            showToast('Recording vocal take (bar-aligned)…');
          }
        }, delayMs);
      }
      triggerVocalTakesIfAudible(time, state.currentPattern);
    }
  }
);

const display = new MiniDisplay(
  $('oled-canvas'),
  audio,
  () => state,
  () => sequencer,
  () => getKnobDefs(),
  () => shiftActive
);

function updatePlayingStepHighlight(stepIdx) {
  document.querySelectorAll('.step-pad, .drum-step-cell, .step-key-btn').forEach((el) => {
    el.classList.toggle('playing', Number(el.dataset.step) === stepIdx);
  });
}

// --- Pattern & Track Rail ---

function renderPatternBar() {
  const wrap = $('pattern-buttons');
  wrap.innerHTML = '';
  state.patterns.forEach((ptn, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ptn-btn';
    if (idx === state.currentPattern) btn.classList.add('active');
    const hasAny = ptn.tracks.some((tr) =>
      Array.isArray(tr[0]) ? tr.some((lane) => lane.some((s) => s.active)) : tr.some((s) => s.active)
    );
    if (hasAny) btn.classList.add('has-data');
    btn.textContent = PATTERN_NAMES[idx] || String(idx + 1);
    btn.addEventListener('click', () => {
      state.currentPattern = idx;
      const maxPage = Math.max(0, Math.ceil((getCurrentPattern().length || 16) / 16) - 1);
      if (currentPage > maxPage) currentPage = 0;
      scheduleSave();
      renderPatternBar();
      renderPageButtons();
      renderSeqView();
    });
    wrap.appendChild(btn);
  });
  $('pattern-length').value = String(getCurrentPattern().length || 16);
}

let managingTrackIdx = -1;

function reindexTracks() {
  state.tracks.forEach((t, i) => { t.id = i; });
  if (state.selectedTrack >= state.tracks.length) {
    state.selectedTrack = Math.max(0, state.tracks.length - 1);
  }
}

function getNextTrackColor() {
  const theme = SKIFF_THEMES[state.theme] || SKIFF_THEMES.eva01;
  const pal = theme.trackColors || ['#7cff5b', '#ff7a18', '#b77aff', '#38e8c6', '#ffd166', '#ff4f9a'];
  return pal[state.tracks.length % pal.length];
}

function openAddTrackModal() {
  if (state.tracks.length >= MAX_TRACKS) {
    showToast(`Maximum ${MAX_TRACKS} tracks`);
    return;
  }
  $('add-track-modal')?.classList.remove('hidden');
}

function addTrackOfType(type) {
  if (state.tracks.length >= MAX_TRACKS) return;
  const idx = state.tracks.length;
  const color = getNextTrackColor();
  let newTrack;
  if (type === 'drum') {
    const num = state.tracks.filter((t) => t.isDrum).length + 1;
    newTrack = createDrumTrack(idx, num > 1 ? `DRM ${num}` : 'DRUMS', color);
  } else if (type === 'vocal') {
    const num = state.tracks.filter((t) => t.isVocal).length + 1;
    newTrack = createVocalTrack(idx, num > 1 ? `VOC ${num}` : 'VOCAL', color);
  } else {
    const num = state.tracks.filter((t) => !t.isDrum && !t.isVocal).length + 1;
    newTrack = createInstrumentTrack(idx, `INST ${num}`, color, 'fm-grand-ep');
  }
  state.tracks.push(newTrack);
  state.patterns.forEach((ptn) => {
    ptn.tracks.push(newTrack.isDrum ? createEmptyDrumLanes() : createEmptySteps(newTrack.defaultNote));
  });
  reindexTracks();
  state.selectedTrack = idx;
  applyTheme();
  scheduleSave();
  renderAll();
  $('add-track-modal')?.classList.add('hidden');
  showToast(`Added ${newTrack.name}`);
}

function openManageTrackModal(idx) {
  const tr = state.tracks[idx];
  if (!tr) return;
  managingTrackIdx = idx;
  const titleEl = $('manage-track-title');
  if (titleEl) titleEl.textContent = `T${idx + 1} ${tr.name}`;
  const delBtn = $('btn-trk-delete');
  if (delBtn) delBtn.disabled = state.tracks.length <= 1;
  const dupBtn = $('btn-trk-dup');
  if (dupBtn) dupBtn.disabled = state.tracks.length >= MAX_TRACKS;
  $('manage-track-modal')?.classList.remove('hidden');
}

function renderTrackList() {
  const list = $('track-list');
  list.innerHTML = '';
  state.tracks.forEach((track, idx) => {
    const el = document.createElement('div');
    el.className = 'track-pill';
    el.style.setProperty('--tc', track.color);
    if (idx === state.selectedTrack) el.classList.add('selected');
    if (track.mute) el.classList.add('muted');
    if (track.solo) el.classList.add('soloed');
    const isStaged = stagedMutes.has(idx);
    if (isStaged) el.classList.add('staged-mute');
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.title = 'Tap to select · Long-press to rename / duplicate / delete';

    el.innerHTML = `
      <div class="track-pill-top">
        <span class="track-num">T${idx + 1}${track.isVocal ? '🎤' : track.isDrum ? '🥁' : ''}</span>
        <div class="track-ms-group">
          <button type="button" class="track-ms-btn ${track.mute ? 'muted' : ''} ${isStaged ? 'staged-mute' : ''}" data-mute="${idx}" aria-label="Mute ${track.name}">${isStaged ? '•' : 'M'}</button>
          <button type="button" class="track-ms-btn ${track.solo ? 'soloed' : ''}" data-solo="${idx}" aria-label="Solo ${track.name}">S</button>
        </div>
      </div>
      <div class="track-name">${track.name}</div>
    `;

    // Long-press track pill to open Manage Track modal (Rename / Duplicate / Delete)
    let lpTimer = null;
    let lpFired = false;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('[data-mute],[data-solo]')) return;
      lpFired = false;
      lpTimer = window.setTimeout(() => {
        lpFired = true;
        haptic(14);
        openManageTrackModal(idx);
      }, 420);
    });
    const cancelLp = () => { if (lpTimer) { window.clearTimeout(lpTimer); lpTimer = null; } };
    el.addEventListener('pointerup', cancelLp);
    el.addEventListener('pointerleave', cancelLp);
    el.addEventListener('pointercancel', cancelLp);

    el.addEventListener('click', (e) => {
      if (lpFired) { lpFired = false; return; }
      const soloBtn = e.target.closest('[data-solo]');
      if (soloBtn) {
        e.stopPropagation();
        track.solo = !track.solo;
        haptic(8);
        scheduleSave();
        renderTrackList();
        renderMixer();
        return;
      }
      const muteBtn = e.target.closest('[data-mute]');
      if (muteBtn) {
        e.stopPropagation();
        if (state.stagedMutesMode && sequencer.isPlaying) {
          const targetMute = stagedMutes.has(idx) ? !stagedMutes.get(idx) : !track.mute;
          if (targetMute === track.mute) stagedMutes.delete(idx);
          else stagedMutes.set(idx, targetMute);
          showToast(stagedMutes.has(idx) ? `Staged ${track.name} ${targetMute ? 'MUTE' : 'ON'}` : `Canceled stage on ${track.name}`);
        } else {
          stagedMutes.delete(idx);
          track.mute = !track.mute;
          scheduleSave();
        }
        renderTrackList();
        renderMixer();
        return;
      }
      state.selectedTrack = idx;
      scheduleSave();
      syncTrackAccent();
      renderTrackList();
      renderSeqView();
      renderSynthView();
      renderSkiffKnobs();
      syncKeysModeForTrack();
      if (currentView === 'sample') syncSamplerPanel();
    });

    list.appendChild(el);
  });

  if (state.tracks.length < MAX_TRACKS) {
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'track-add-btn';
    addBtn.setAttribute('aria-label', 'Add new track');
    addBtn.title = 'Add Drum Kit, Instrument, or Vocal track';
    addBtn.textContent = '+';
    addBtn.addEventListener('click', () => {
      haptic(8);
      openAddTrackModal();
    });
    list.appendChild(addBtn);
  }
  syncTrackAccent();
}

function renderPageButtons() {
  const wrap = $('page-buttons');
  wrap.innerHTML = '';
  const totalSteps = getCurrentPattern().length || 16;
  const pages = Math.max(1, Math.ceil(totalSteps / 16));
  if (currentPage >= pages) currentPage = pages - 1;
  const copyBtn = $('btn-page-copy-next');
  if (copyBtn) {
    copyBtn.classList.toggle('hidden', pages <= 1);
    if (pages > 1) {
      const nextP = (currentPage + 1) % pages;
      copyBtn.textContent = `P${currentPage + 1}→P${nextP + 1}`;
    }
  }
  if (pages === 1) return;

  for (let p = 0; p < pages; p++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn-chip ${p === currentPage ? 'active' : ''}`;
    btn.textContent = `P${p + 1}`;
    btn.addEventListener('click', () => {
      currentPage = p;
      selectedStepIdx = p * 16;
      renderPageButtons();
      renderSeqView();
    });
    wrap.appendChild(btn);
  }
}

// --- SEQ VIEW (Drum Matrix vs Melodic Step Grid) ---

function renderDrumPadGrid(track) {
  const laneBar = $('drum-pad-lanes');
  const grid = $('step-grid');
  if (!laneBar || !grid) return;
  laneBar.innerHTML = '';
  const lIdx = Math.max(0, Math.min(track.lanes.length - 1, track.selectedLane || 0));
  track.lanes.forEach((lane, idx) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `drum-lane-chip ${idx === lIdx ? 'selected' : ''} ${lane.mute ? 'muted' : ''}`;
    chip.style.setProperty('--lc', lane.color);
    chip.textContent = lane.short;
    chip.addEventListener('click', () => {
      track.selectedLane = idx;
      haptic(8);
      playDrumLane(track, idx, 0.9, false);
      renderDrumPadGrid(track);
      renderStepEditor();
    });
    laneBar.appendChild(chip);
  });

  grid.innerHTML = '';
  const lane = track.lanes[lIdx];
  const steps = getCurrentPattern().tracks[track.id][lIdx] || [];
  const start = currentPage * 16;
  grid.style.setProperty('--track-color', lane.color);

  for (let i = 0; i < 16; i++) {
    const idx = start + i;
    const step = steps[idx] || createStep(false, lane.note, 0.85, 100);
    const pad = document.createElement('button');
    pad.type = 'button';
    pad.dataset.step = String(idx);
    pad.className = 'step-pad';
    if (i % 4 === 0) pad.classList.add('beat-start');
    if (step.active) pad.classList.add('active');
    if (idx === selectedStepIdx) pad.classList.add('selected-edit');
    if (hasStepLocks(step)) pad.classList.add('has-lock');
    if (sequencer.displayStep === idx) pad.classList.add('playing');
    const probTag = step.prob < 100 ? `${step.prob}%` : '';
    pad.innerHTML = `
      <div class="step-top">
        <span class="step-num">${String(idx + 1).padStart(2, '0')}</span>
        <span class="step-led"></span>
      </div>
      <div class="step-note">${step.active ? lane.short : '—'} ${probTag}</div>
      <div class="step-vel-bar"><div class="step-vel-fill" style="width:${Math.round((step.velocity || 0.85) * 100)}%"></div></div>
    `;

    let pressTimer = null;
    let longPressed = false;
    let startY = 0;
    let startVel = step.velocity || 0.85;
    pad.addEventListener('pointerdown', (e) => {
      audio.unlock();
      longPressed = false;
      startY = e.clientY;
      startVel = step.velocity || 0.85;
      pressTimer = window.setTimeout(() => {
        longPressed = true;
        haptic(12);
        pad.classList.add('vel-dragging');
        pad.setPointerCapture?.(e.pointerId);
        selectedStepIdx = idx;
        renderStepEditor();
        showToast(`↑/↓ VEL: ${Math.round(startVel * 100)}%`);
      }, 240);
    });
    pad.addEventListener('pointermove', (e) => {
      if (!longPressed) return;
      e.preventDefault();
      const dy = startY - e.clientY;
      step.velocity = Number(Math.max(0.1, Math.min(1.0, startVel + dy / 140)).toFixed(2));
      const fill = pad.querySelector('.step-vel-fill');
      if (fill) fill.style.width = `${Math.round(step.velocity * 100)}%`;
      if ($('step-vel')) $('step-vel').value = String(Math.round(step.velocity * 100));
      if ($('step-vel-val')) $('step-vel-val').textContent = `${Math.round(step.velocity * 100)}%`;
    });
    const cancel = () => { if (pressTimer) { window.clearTimeout(pressTimer); pressTimer = null; } };
    pad.addEventListener('pointerleave', () => { if (!longPressed) cancel(); });
    pad.addEventListener('pointercancel', () => { cancel(); pad.classList.remove('vel-dragging'); });
    pad.addEventListener('pointerup', (e) => {
      cancel();
      if (longPressed) {
        pad.classList.remove('vel-dragging');
        if (pad.hasPointerCapture?.(e.pointerId)) pad.releasePointerCapture(e.pointerId);
        steps[idx] = step;
        rememberStepInput(track, step);
        scheduleSave();
        renderDrumPadGrid(track);
        renderStepEditor();
        return;
      }
      const turningOn = !step.active;
      step.active = turningOn;
      steps[idx] = step;
      selectedStepIdx = idx;
      if (turningOn) {
        applyLastStepInput(track, step);
        if (!sequencer.isPlaying) playDrumLane(track, lIdx, step.velocity || 0.85, false);
      }
      scheduleSave();
      renderDrumPadGrid(track);
      renderStepEditor();
      renderPatternBar();
    });
    grid.appendChild(pad);
  }
}

function getVocalTrack() {
  return state.tracks.find((t) => t.isVocal) || null;
}

function cancelVocalArm() {
  vocalArmPending = false;
  if (vocalCountInTimer !== null) {
    window.clearInterval(vocalCountInTimer);
    vocalCountInTimer = null;
  }
  vocalCountInBeat = 0;
  if (vocalRecorder && vocalRecorder.state === 'inactive' && vocalStream) {
    vocalStream.getTracks().forEach((t) => t.stop());
    vocalStream = null;
    vocalRecorder = null;
  }
}

function triggerVocalTakesIfAudible(whenTime = audio.currentTime, patternIdx = state.currentPattern) {
  const vt = getVocalTrack();
  if (!vt || !Array.isArray(state.vocalTakes) || !state.vocalTakes.length) return;
  const hasSolo = state.tracks.some((t) => t.solo);
  const audible = hasSolo ? vt.solo : !vt.mute;
  if (!audible) {
    audio.stopAllVocalTakes();
    return;
  }
  state.vocalTakes.forEach((tk) => {
    if (tk.mute) return;
    const scope = tk.patternIdx ?? 'all';
    if (scope !== 'all' && Number(scope) !== patternIdx) return;
    const syncMode = tk.syncMode || 'cross';
    if (syncMode === 'cross' && audio.isVocalTakePlaying(tk.id)) return;
    const buf = audio.getSampleBuffer(tk.id);
    if (!buf) return;
    const offsetSec = Math.max(0, (typeof tk.offsetMs === 'number' ? tk.offsetMs : 40) / 1000);
    audio.playVocalTake(tk.id, buf, tk.volume ?? 1, vt, { when: whenTime, offsetSec });
  });
}

function renderVocalRecorder() {
  const listEl = $('vocal-takes-list');
  const statusEl = $('vocal-rec-status');
  const recBtn = $('btn-vocal-rec');
  if (!listEl) return;
  const isRec = Boolean(vocalRecorder && vocalRecorder.state === 'recording');
  const isCounting = vocalCountInBeat > 0;
  const isArmed = vocalArmPending || isCounting;
  if (recBtn) {
    recBtn.classList.toggle('recording', isRec || isArmed);
    recBtn.textContent = isRec ? '■ STOP' : (isArmed ? '■ CANCEL' : '● REC TAKE');
  }
  if (statusEl) {
    const count = Array.isArray(state.vocalTakes) ? state.vocalTakes.length : 0;
    if (isCounting) {
      statusEl.textContent = `Count-in ${vocalCountInBeat}/4 — get ready…`;
    } else if (vocalArmPending) {
      statusEl.textContent = 'Armed — waiting for next Bar 1…';
    } else if (isRec) {
      statusEl.textContent = 'Recording bar-synced take… tap ■ STOP when done';
    } else {
      statusEl.textContent = count
        ? `${count} take${count === 1 ? '' : 's'} synced to Bar 1 (adjust NUDGE or send → SMPL)`
        : 'Ready — 1-bar count-in (stopped) or bar-aligned arm (playing)';
    }
  }

  listEl.innerHTML = '';
  const takes = Array.isArray(state.vocalTakes) ? state.vocalTakes : [];
  if (!takes.length) {
    listEl.innerHTML = '<p class="hint-text">Tap <strong>● REC TAKE</strong> to record vocals synced to Bar 1. You can layer takes, nudge timing offset, or send any take <strong>→ SMPL</strong> to chop on the step grid.</p>';
    return;
  }
  const vt = getVocalTrack();
  const ptnCount = Math.max(1, Array.isArray(state.patterns) ? state.patterns.length : 8);
  takes.forEach((tk) => {
    const card = document.createElement('div');
    card.className = `vocal-take-card ${tk.mute ? 'muted' : ''}`;
    const buf = audio.getSampleBuffer(tk.id);
    const durTxt = tk.duration ? `${tk.duration.toFixed(2)}s` : (buf ? `${buf.duration.toFixed(2)}s` : '—');
    const volPct = Math.round((tk.volume ?? 1) * 100);
    const offsetMs = Math.round(typeof tk.offsetMs === 'number' ? tk.offsetMs : 40);
    const scopeVal = tk.patternIdx ?? 'all';
    const syncMode = tk.syncMode || 'cross';
    let ptnOpts = `<option value="all" ${scopeVal === 'all' ? 'selected' : ''}>ALL PTN</option>`;
    for (let i = 0; i < ptnCount; i++) {
      ptnOpts += `<option value="${i}" ${String(scopeVal) === String(i) ? 'selected' : ''}>P${i + 1}</option>`;
    }
    card.innerHTML = `
      <div class="vocal-take-head">
        <span class="sample-lib-name">${tk.name} <span class="sample-lib-meta">(${durTxt})</span></span>
        <div class="sample-lib-actions">
          <button type="button" class="btn-chip" data-vact="play" aria-label="Preview">▶</button>
          <button type="button" class="btn-chip" data-vact="to-sampler" title="Load take into T7 Sampler for step chopping">→ SMPL</button>
          <button type="button" class="btn-chip" data-vact="denoise" title="Auto de-noise take">DE-N</button>
          <button type="button" class="btn-chip" data-vact="norm" title="Normalize take">NORM</button>
          <button type="button" class="track-ms-btn ${tk.mute ? 'muted' : ''}" data-vact="mute">M</button>
          <button type="button" class="btn-chip btn-danger-soft" data-vact="del">DEL</button>
        </div>
      </div>
      <canvas class="vocal-take-wave"></canvas>
      <div class="vocal-take-controls">
        <span class="strip-label">VOL</span>
        <input type="range" min="0" max="150" value="${volPct}" data-vact="vol" />
        <span class="strip-label" data-vact="vol-lbl">${volPct}%</span>
      </div>
      <div class="vocal-take-controls vocal-take-sync-row">
        <select class="compact-select" data-vact="scope" aria-label="Pattern scope">${ptnOpts}</select>
        <button type="button" class="btn-chip ${syncMode === 'loop' ? 'active' : ''}" data-vact="sync" title="CROSS: play full take without cutting at bar boundary; LOOP: retrigger at every Bar 1">${syncMode === 'loop' ? 'LOOP' : 'CROSS'}</button>
        <span class="strip-label">NUDGE</span>
        <input type="range" min="0" max="250" step="5" value="${offsetMs}" data-vact="offset" />
        <span class="strip-label" data-vact="offset-lbl">${offsetMs}ms</span>
      </div>
    `;
    const wave = card.querySelector('canvas');
    drawWaveformPreview(wave, buf, 0, 1, vt?.color || '#ff4f9a', (tk.volume ?? 1));

    card.querySelector('[data-vact="play"]').addEventListener('click', () => {
      audio.unlock();
      if (!buf) { showToast('Take not decoded yet'); return; }
      audio.playVocalTake(tk.id, buf, tk.volume ?? 1, vt, { offsetSec: offsetMs / 1000 });
    });
    card.querySelector('[data-vact="to-sampler"]').addEventListener('click', () => {
      if (!vt || !buf) { showToast('Take not decoded yet'); return; }
      vt.sampleId = tk.id;
      vt.sampleName = tk.name;
      vt.sampleStart = 0;
      vt.sampleEnd = 1;
      vt.sampleMode = 'gate';
      vocalViewMode = 'seq';
      scheduleSave();
      renderSeqView();
      renderTrackList();
      showToast(`Loaded "${tk.name}" into T7 Sampler — ready for Step Seq & Chop`);
    });
    const runTakeDsp = async (fn, label) => {
      audio.unlock();
      const curBuf = audio.getSampleBuffer(tk.id);
      if (!curBuf) { showToast('Take not decoded yet'); return; }
      const nextBuf = fn(audio.ctx, curBuf);
      const wavAb = encodeAudioBufferToWav(nextBuf);
      audio.setSampleBuffer(tk.id, nextBuf, { name: tk.name, duration: nextBuf.duration });
      await saveSampleRecord(tk.id, tk.name, wavAb, 'audio/wav');
      tk.duration = nextBuf.duration;
      scheduleSave();
      renderVocalRecorder();
      audio.playVocalTake(tk.id, nextBuf, tk.volume ?? 1, vt, { offsetSec: (tk.offsetMs ?? 40) / 1000 });
      showToast(`${label}: ${tk.name}`);
    };
    card.querySelector('[data-vact="denoise"]').addEventListener('click', () => runTakeDsp(denoiseAudioBuffer, 'De-noised'));
    card.querySelector('[data-vact="norm"]').addEventListener('click', () => runTakeDsp(normalizeAudioBuffer, 'Normalized'));
    card.querySelector('[data-vact="mute"]').addEventListener('click', () => {
      tk.mute = !tk.mute;
      if (tk.mute) audio.stopVocalTake(tk.id);
      scheduleSave();
      renderVocalRecorder();
    });
    card.querySelector('[data-vact="vol"]').addEventListener('input', (e) => {
      tk.volume = Number(e.target.value) / 100;
      card.querySelector('[data-vact="vol-lbl"]').textContent = `${Math.round(tk.volume * 100)}%`;
      audio.setVocalTakeVolume(tk.id, tk.volume, vt);
      drawWaveformPreview(wave, buf, 0, 1, vt?.color || '#ff4f9a', tk.volume);
      scheduleSave();
    });
    card.querySelector('[data-vact="scope"]').addEventListener('change', (e) => {
      const val = e.target.value;
      tk.patternIdx = val === 'all' ? 'all' : Number(val);
      scheduleSave();
    });
    card.querySelector('[data-vact="sync"]').addEventListener('click', () => {
      tk.syncMode = (tk.syncMode || 'cross') === 'cross' ? 'loop' : 'cross';
      scheduleSave();
      renderVocalRecorder();
    });
    card.querySelector('[data-vact="offset"]').addEventListener('input', (e) => {
      tk.offsetMs = Number(e.target.value);
      card.querySelector('[data-vact="offset-lbl"]').textContent = `${tk.offsetMs}ms`;
      scheduleSave();
    });
    card.querySelector('[data-vact="del"]').addEventListener('click', async () => {
      const ok = await showAppDialog({
        title: 'DELETE VOCAL TAKE',
        message: `Delete "${tk.name}"?`,
        confirmText: 'DELETE',
        danger: true
      });
      if (!ok) return;
      audio.stopVocalTake(tk.id);
      audio.setSampleBuffer(tk.id, null);
      try { await deleteSampleRecord(tk.id); } catch (_) {}
      state.vocalTakes = state.vocalTakes.filter((x) => x.id !== tk.id);
      scheduleSave();
      renderVocalRecorder();
      showToast(`Deleted "${tk.name}"`);
    });

    listEl.appendChild(card);
  });
}

function renderSeqView() {
  const track = getSelectedTrack();
  syncTrackAccent();
  const isVocal = Boolean(track.isVocal);
  const showVocalRec = isVocal && vocalViewMode === 'rec';
  const vocalPanel = $('vocal-recorder-panel');
  const dockedArea = document.querySelector('#view-seq .seq-docked-area');
  const ribbon = $('seq-ribbon');
  if (vocalPanel) vocalPanel.classList.toggle('hidden', !showVocalRec);
  if (dockedArea) dockedArea.classList.toggle('hidden', showVocalRec);
  if (ribbon) ribbon.classList.toggle('hidden', showVocalRec);

  const vocalModeBtn = $('btn-vocal-view-toggle');
  if (vocalModeBtn) {
    vocalModeBtn.classList.toggle('hidden', !isVocal);
    vocalModeBtn.textContent = vocalViewMode === 'rec' ? 'STEP SEQ' : 'VOCAL REC';
  }

  const modeBtn = $('btn-drum-view-toggle');
  if (modeBtn) {
    modeBtn.classList.toggle('hidden', !track.isDrum);
    modeBtn.textContent = drumViewMode === 'pads' ? 'MATRIX' : 'PADS';
  }
  if (showVocalRec) {
    if ($('seq-mode-title')) $('seq-mode-title').textContent = 'VOCAL REC';
    renderVocalRecorder();
    return;
  }
  if (track.isDrum) {
    const usePads = drumViewMode === 'pads';
    if ($('drum-pad-lanes')) $('drum-pad-lanes').classList.toggle('hidden', !usePads);
    $('drum-matrix-wrap').classList.toggle('hidden', usePads);
    $('step-grid').classList.toggle('hidden', !usePads);
    $('edit-step-hint').textContent = usePads
      ? 'Tap lane chip above · Tap pad to toggle · Long-press ↑/↓ VEL'
      : 'Tap cell to toggle · Long-press ↑/↓ VEL · Tap lane name to audition';
    if (usePads) renderDrumPadGrid(track);
    else renderDrumMatrix(track);
  } else {
    if ($('drum-pad-lanes')) $('drum-pad-lanes').classList.add('hidden');
    $('drum-matrix-wrap').classList.add('hidden');
    $('step-grid').classList.remove('hidden');
    $('step-grid').style.removeProperty('--track-color');
    $('edit-step-hint').textContent = 'Tap pad to toggle · Long-press ↑/↓ VEL · → LEN';
    renderMelodicGrid(track);
    renderArpBar(track);
  }
  syncRibbonUI();
  renderStepEditor();
}

function renderDrumMatrix(track) {
  const matrix = $('drum-matrix');
  matrix.innerHTML = '';
  const ptnDrums = getCurrentPattern().tracks[track.id];
  const start = currentPage * 16;

  // Step number ruler
  const ruler = document.createElement('div');
  ruler.className = 'drum-ruler-row';
  ruler.innerHTML = '<div></div>' + Array.from({ length: 16 }, (_, i) =>
    `<div class="drum-ruler-num ${i % 4 === 0 ? 'beat' : ''}">${start + i + 1}</div>`
  ).join('');
  matrix.appendChild(ruler);

  track.lanes.forEach((lane, lIdx) => {
    const row = document.createElement('div');
    row.className = 'drum-lane-row';
    row.style.setProperty('--lc', lane.color);

    const head = document.createElement('div');
    head.className = `drum-lane-head ${track.selectedLane === lIdx ? 'selected' : ''} ${lane.mute ? 'muted' : ''}`;
    head.innerHTML = `
      <span class="drum-lane-label">${lane.short}</span>
      <button type="button" class="track-mute-btn ${lane.mute ? 'muted' : ''}" data-lmute="${lIdx}">M</button>
    `;
    head.addEventListener('click', (e) => {
      if (e.target.closest('[data-lmute]')) {
        e.stopPropagation();
        lane.mute = !lane.mute;
        scheduleSave();
        renderDrumMatrix(track);
        return;
      }
      track.selectedLane = lIdx;
      playDrumLane(track, lIdx, 0.9, false);
      renderDrumMatrix(track);
      renderStepEditor();
    });
    row.appendChild(head);

    const laneSteps = ptnDrums[lIdx] || [];
    for (let i = 0; i < 16; i++) {
      const idx = start + i;
      const step = laneSteps[idx] || createStep(false, lane.note, 0.85, 100);
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.dataset.step = String(idx);
      cell.className = 'drum-step-cell';
      if (i % 4 === 0) cell.classList.add('beat-start');
      if (step.active) {
        cell.classList.add('active');
        cell.style.opacity = String(0.45 + (step.velocity || 0.85) * 0.55);
      }
      if (track.selectedLane === lIdx && idx === selectedStepIdx) cell.classList.add('selected-edit');
      if (hasStepLocks(step)) cell.classList.add('has-lock');
      if (sequencer.displayStep === idx) cell.classList.add('playing');

      let pressTimer = null;
      let longPressed = false;
      let startY = 0;
      let startVel = step.velocity || 0.85;
      cell.addEventListener('pointerdown', (e) => {
        audio.unlock();
        longPressed = false;
        startY = e.clientY;
        startVel = step.velocity || 0.85;
        pressTimer = window.setTimeout(() => {
          longPressed = true;
          cell.classList.add('vel-dragging');
          cell.setPointerCapture?.(e.pointerId);
          track.selectedLane = lIdx;
          selectedStepIdx = idx;
          renderStepEditor();
          showToast(`Slide ↑/↓ for VEL: ${Math.round(startVel * 100)}%`);
        }, 240);
      });
      cell.addEventListener('pointermove', (e) => {
        if (!longPressed) return;
        e.preventDefault();
        const dy = startY - e.clientY;
        const nextVel = Math.max(0.1, Math.min(1.0, startVel + dy / 140));
        step.velocity = Number(nextVel.toFixed(2));
        cell.style.opacity = String(0.45 + step.velocity * 0.55);
        if ($('step-vel')) $('step-vel').value = String(Math.round(step.velocity * 100));
        if ($('step-vel-val')) $('step-vel-val').textContent = `${Math.round(step.velocity * 100)}%`;
        showToast(`${lane.label} VEL: ${Math.round(step.velocity * 100)}%`);
      });
      const cancel = () => { if (pressTimer) { window.clearTimeout(pressTimer); pressTimer = null; } };
      cell.addEventListener('pointerleave', () => { if (!longPressed) cancel(); });
      cell.addEventListener('pointercancel', () => { cancel(); cell.classList.remove('vel-dragging'); });
      cell.addEventListener('pointerup', (e) => {
        cancel();
        if (longPressed) {
          cell.classList.remove('vel-dragging');
          if (cell.hasPointerCapture?.(e.pointerId)) cell.releasePointerCapture(e.pointerId);
          laneSteps[idx] = step;
          rememberStepInput(track, step);
          scheduleSave();
          renderDrumMatrix(track);
          renderStepEditor();
          return;
        }
        const turningOn = !step.active;
        step.active = turningOn;
        laneSteps[idx] = step;
        track.selectedLane = lIdx;
        selectedStepIdx = idx;
        if (turningOn) {
          applyLastStepInput(track, step);
          if (!sequencer.isPlaying) {
            playDrumLane(track, lIdx, step.velocity || 0.85, false);
          }
        }
        scheduleSave();
        renderDrumMatrix(track);
        renderStepEditor();
        renderPatternBar();
      });

      row.appendChild(cell);
    }

    matrix.appendChild(row);
  });
}

function renderMelodicGrid(track) {
  const grid = $('step-grid');
  grid.innerHTML = '';
  const steps = getCurrentPattern().tracks[track.id];
  const start = currentPage * 16;

  // Compute which steps on this page are visually covered by a held note (len > 1)
  const tiedIndices = new Set();
  const tailIndices = new Set();
  for (let s = 0; s < start + 16; s++) {
    const st = steps[s];
    if (!st || !st.active) continue;
    const len = Math.max(1, Math.round(Number(st.len) || 1));
    if (len > 1) {
      if (s >= start && s < start + 16) tailIndices.add(s);
      for (let k = 1; k < len; k++) {
        const cover = s + k;
        if (cover >= start && cover < start + 16) tiedIndices.add(cover);
      }
    }
  }

  for (let i = 0; i < 16; i++) {
    const idx = start + i;
    const step = steps[idx] || createStep(false, track.defaultNote, 0.85, 100);
    const pad = document.createElement('button');
    pad.type = 'button';
    pad.dataset.step = String(idx);
    pad.className = 'step-pad';
    if (i % 4 === 0) pad.classList.add('beat-start');
    if (step.active) pad.classList.add('active');
    if (step.active && tailIndices.has(idx)) pad.classList.add('has-tail');
    if (!step.active && tiedIndices.has(idx)) pad.classList.add('is-tied');
    if (idx === selectedStepIdx) pad.classList.add('selected-edit');
    if (hasStepLocks(step)) pad.classList.add('has-lock');
    if (sequencer.displayStep === idx) pad.classList.add('playing');

    const probTag = step.prob < 100 ? `${step.prob}%` : '';
    const lenNum = Number(step.len) || 1;
    const lenTag = step.active && lenNum > 1 ? `→${lenNum}` : (step.active && lenNum === 0.5 ? '½' : '');
    const noteLabel = step.active ? `${formatStepNotes(step, track.defaultNote)}${lenTag}` : (tiedIndices.has(idx) ? '━━' : '—');
    pad.innerHTML = `
      <div class="step-top">
        <span class="step-num">${String(idx + 1).padStart(2, '0')}</span>
        <span class="step-led"></span>
      </div>
      <div class="step-note">${noteLabel} ${probTag}</div>
      <div class="step-vel-bar"><div class="step-vel-fill" style="width:${Math.round((step.velocity || 0.85) * 100)}%"></div></div>
    `;

    let pressTimer = null;
    let longPressed = false;
    let dragMode = ''; // '' | 'vel' | 'len'
    let startX = 0;
    let startY = 0;
    let startVel = step.velocity || 0.85;
    let lastLen = lenNum;
    pad.addEventListener('pointerdown', (e) => {
      audio.unlock();
      longPressed = false;
      dragMode = '';
      startX = e.clientX;
      startY = e.clientY;
      startVel = step.velocity || 0.85;
      lastLen = Number(step.len) || 1;
      pressTimer = window.setTimeout(() => {
        longPressed = true;
        pad.classList.add('vel-dragging');
        pad.setPointerCapture?.(e.pointerId);
        selectedStepIdx = idx;
        renderStepEditor();
        showToast('↑/↓ VEL · → LEN (1/16 snap)');
      }, 240);
    });
    pad.addEventListener('pointermove', (e) => {
      if (!longPressed) return;
      e.preventDefault();
      const dx = e.clientX - startX;
      const dy = startY - e.clientY;
      if (!dragMode && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
        dragMode = Math.abs(dx) > Math.abs(dy) ? 'len' : 'vel';
      }
      if (dragMode === 'len') {
        const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.step-pad');
        if (hit && hit.dataset.step !== undefined) {
          const targetIdx = Number(hit.dataset.step);
          const nextLen = Math.max(1, Math.min(8, targetIdx - idx + 1));
          if (nextLen !== lastLen) {
            lastLen = nextLen;
            step.active = true;
            step.len = nextLen;
            steps[idx] = step;
            if ($('step-len-val')) $('step-len-val').textContent = `${nextLen} ST`;
            document.querySelectorAll('.step-pad').forEach((el) => {
              const sIdx = Number(el.dataset.step);
              el.classList.toggle('is-tied', sIdx > idx && sIdx < idx + nextLen && !(steps[sIdx]?.active));
            });
            showToast(`Step ${String(idx + 1).padStart(2, '0')} LEN: ${nextLen}/16`);
          }
        }
        return;
      }
      if (dragMode === 'vel' || !dragMode) {
        const nextVel = Math.max(0.1, Math.min(1.0, startVel + dy / 140));
        step.velocity = Number(nextVel.toFixed(2));
        const fill = pad.querySelector('.step-vel-fill');
        if (fill) fill.style.width = `${Math.round(step.velocity * 100)}%`;
        if ($('step-vel')) $('step-vel').value = String(Math.round(step.velocity * 100));
        if ($('step-vel-val')) $('step-vel-val').textContent = `${Math.round(step.velocity * 100)}%`;
        showToast(`Step ${String(idx + 1).padStart(2, '0')} VEL: ${Math.round(step.velocity * 100)}%`);
      }
    });
    const cancel = () => { if (pressTimer) { window.clearTimeout(pressTimer); pressTimer = null; } };
    pad.addEventListener('pointerleave', () => { if (!longPressed) cancel(); });
    pad.addEventListener('pointercancel', () => { cancel(); pad.classList.remove('vel-dragging'); });
    pad.addEventListener('pointerup', (e) => {
      cancel();
      if (longPressed) {
        pad.classList.remove('vel-dragging');
        if (pad.hasPointerCapture?.(e.pointerId)) pad.releasePointerCapture(e.pointerId);
        steps[idx] = step;
        rememberStepInput(track, step);
        scheduleSave();
        renderMelodicGrid(track);
        renderStepEditor();
        renderPatternBar();
        return;
      }
      const turningOn = !step.active;
      step.active = turningOn;
      if (turningOn) {
        applyLastStepInput(track, step);
        if (!sequencer.isPlaying) {
          auditionStepNotes(track, getStepNotes(step, track.defaultNote), step.velocity);
        }
      } else {
        rememberStepInput(track, step);
      }
      steps[idx] = step;
      selectedStepIdx = idx;
      scheduleSave();
      renderMelodicGrid(track);
      renderStepEditor();
      renderPatternBar();
    });

    grid.appendChild(pad);
  }
}

function getActiveStepRef() {
  const track = getSelectedTrack();
  if (track.isDrum) {
    const lIdx = track.selectedLane || 0;
    const arr = getCurrentPattern().tracks[track.id][lIdx];
    if (!arr[selectedStepIdx]) arr[selectedStepIdx] = createStep(false, track.lanes[lIdx].note, 0.85, 100);
    return { arr, step: arr[selectedStepIdx], label: `${track.lanes[lIdx].label} ST ${String(selectedStepIdx + 1).padStart(2, '0')}` };
  }
  const arr = getCurrentPattern().tracks[track.id];
  if (!arr[selectedStepIdx]) arr[selectedStepIdx] = createStep(false, track.defaultNote, 0.85, 100);
  return { arr, step: arr[selectedStepIdx], label: `STEP ${String(selectedStepIdx + 1).padStart(2, '0')}` };
}

function auditionStepNotes(track, notes, velocity = 0.82) {
  audio.unlock();
  const list = Array.isArray(notes) && notes.length ? notes : [track.defaultNote];
  const polyScale = list.length > 1 ? 1 / Math.sqrt(list.length) : 1;
  list.forEach((n) => audio.trigger(track, n, velocity * polyScale));
}

function createOctaveKeyElements(board, startOct, { tag = 'div', selectedNotes = null, onKeyDown = null } = {}) {
  const whiteSemis = [0, 2, 4, 5, 7, 9, 11, 12];
  const blackDefs = [
    { semi: 1, afterWhite: 0 },
    { semi: 3, afterWhite: 1 },
    { semi: 6, afterWhite: 3 },
    { semi: 8, afterWhite: 4 },
    { semi: 10, afterWhite: 5 }
  ];
  const totalWhites = 8;
  const keyEls = new Map();

  const buildKey = (semi, isBlack, leftPct = null, idx = 0) => {
    const midiNote = (startOct + 1) * 12 + semi;
    const btn = document.createElement(tag);
    if (tag === 'button') btn.type = 'button';
    else btn.setAttribute('role', 'button');
    btn.className = `piano-key ${isBlack ? 'black' : 'white'}`;
    btn.dataset.note = String(midiNote);
    if (isBlack && leftPct !== null) btn.style.left = `${leftPct}%`;
    if (selectedNotes && selectedNotes.includes(midiNote)) btn.classList.add('selected-note');
    if (scaleGlowEnabled) {
      const sc = isNoteInScale(midiNote);
      if (sc.inScale) btn.classList.add('in-scale');
      if (sc.isRoot) btn.classList.add('root-note');
    }
    btn.textContent = isBlack
      ? NOTE_NAMES[semi]
      : (idx === 0 ? `C${startOct}` : idx === 7 ? `C${startOct + 1}` : NOTE_NAMES[semi % 12]);
    if (onKeyDown) {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (isBlack) e.stopPropagation();
        onKeyDown(midiNote);
      });
    }
    keyEls.set(midiNote, btn);
    board.appendChild(btn);
  };

  whiteSemis.forEach((semi, idx) => buildKey(semi, false, null, idx));
  blackDefs.forEach(({ semi, afterWhite }) => {
    buildKey(semi, true, ((afterWhite + 1) / totalWhites) * 100);
  });

  return keyEls;
}

function renderMiniPianoLayer(board, startOct, track, step, stepNotes) {
  if (!board) return;
  board.innerHTML = '';

  const handleKeyTap = (note) => {
    if (chordAddMode) {
      let next = [...stepNotes];
      if (next.includes(note)) {
        if (next.length > 1) next = next.filter((n) => n !== note);
      } else {
        next.push(note);
        next.sort((a, b) => a - b);
      }
      if (next.length === 1) {
        delete step.notes;
        step.note = next[0];
      } else {
        step.notes = next;
        step.note = next[0];
      }
      step.active = true;
      rememberStepInput(track, step);
      auditionStepNotes(track, next, step.velocity || 0.82);
    } else if (seqChordMode !== 'single') {
      const chordNotes = buildChordNotesForMode(note, seqChordMode);
      if (chordNotes.length > 1) step.notes = chordNotes;
      else delete step.notes;
      step.note = chordNotes[0];
      step.active = true;
      rememberStepInput(track, step);
      auditionStepNotes(track, chordNotes, step.velocity || 0.82);
    } else {
      delete step.notes;
      step.note = note;
      step.active = true;
      rememberStepInput(track, step);
      auditionStepNotes(track, [note], step.velocity || 0.85);
    }
    scheduleSave();
    renderSeqView();
    renderPatternBar();
  };

  createOctaveKeyElements(board, startOct, {
    tag: 'button',
    selectedNotes: stepNotes,
    onKeyDown: handleKeyTap
  });
}

let seqKeysTopOct = 3;

function renderMiniSeqPiano(track, step, stepNotes) {
  const scroller = $('seq-keys-scroller');
  const rail = $('seq-keys-rail');
  if (!scroller || !rail) return;

  const rootNote = stepNotes[0] ?? track.defaultNote ?? 48;
  const stepLowerOct = Math.max(0, Math.min(6, Math.floor(rootNote / 12) - 1));
  seqKeysTopOct = Math.max(1, Math.min(7, stepLowerOct + 1));

  scroller.innerHTML = '';
  rail.innerHTML = '';
  const octs = [7, 6, 5, 4, 3, 2, 1, 0];
  const railBtns = new Map();

  const updateRailHighlight = (topOct) => {
    const clampedTop = Math.max(1, Math.min(7, topOct));
    seqKeysTopOct = clampedTop;
    octs.forEach((o) => {
      railBtns.get(o)?.classList.toggle('active', o === clampedTop || o === clampedTop - 1);
    });
  };
  const getStepPx = () => (scroller.clientHeight / 2) + 3;
  const snapToTopOct = (topOct, smooth = true) => {
    const targetTopOct = Math.max(1, Math.min(7, topOct));
    const idx = octs.indexOf(targetTopOct);
    if (idx < 0) return;
    scroller.scrollTo({ top: Math.max(0, idx * getStepPx()), behavior: smooth ? 'smooth' : 'auto' });
    updateRailHighlight(targetTopOct);
  };

  octs.forEach((o) => {
    const wrap = document.createElement('div');
    wrap.className = 'oct-snap-row';
    const board = document.createElement('div');
    board.className = 'piano-board';
    renderMiniPianoLayer(board, o, track, step, stepNotes);
    wrap.appendChild(board);
    scroller.appendChild(wrap);

    const rBtn = document.createElement('button');
    rBtn.type = 'button';
    rBtn.className = 'oct-rail-btn';
    rBtn.textContent = `O${o}`;
    rBtn.addEventListener('click', () => {
      haptic(6);
      snapToTopOct(o === 0 ? 1 : o, true);
    });
    rail.appendChild(rBtn);
    railBtns.set(o, rBtn);
  });

  let railDragging = false;
  const pickRailOct = (clientY) => {
    const rect = rail.getBoundingClientRect();
    if (!rect.height) return;
    const ratio = Math.max(0, Math.min(0.999, (clientY - rect.top) / rect.height));
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    scroller.scrollTop = ratio * maxScroll;
    const idx = Math.round(scroller.scrollTop / Math.max(10, getStepPx()));
    updateRailHighlight(octs[Math.max(0, Math.min(octs.length - 2, idx))]);
  };
  rail.onpointerdown = (e) => {
    e.preventDefault();
    railDragging = true;
    scroller.classList.add('rail-dragging');
    rail.setPointerCapture?.(e.pointerId);
    pickRailOct(e.clientY);
  };
  rail.onpointermove = (e) => { if (railDragging) pickRailOct(e.clientY); };
  const stopRail = (e) => {
    if (!railDragging) return;
    railDragging = false;
    scroller.classList.remove('rail-dragging');
    if (e && rail.hasPointerCapture?.(e.pointerId)) rail.releasePointerCapture(e.pointerId);
    const idx = Math.round(scroller.scrollTop / Math.max(10, getStepPx()));
    snapToTopOct(octs[Math.max(0, Math.min(octs.length - 2, idx))], true);
  };
  rail.onpointerup = stopRail;
  rail.onpointercancel = stopRail;

  scroller.onscroll = () => {
    if (railDragging) return;
    const idx = Math.round(scroller.scrollTop / Math.max(10, getStepPx()));
    updateRailHighlight(octs[Math.max(0, Math.min(octs.length - 2, idx))]);
  };

  window.requestAnimationFrame(() => snapToTopOct(seqKeysTopOct, false));
}

function renderStepEditor() {
  const track = getSelectedTrack();
  const { step } = getActiveStepRef();
  const stepNotes = track.isDrum ? [step.note] : getStepNotes(step, track.defaultNote);
  $('edit-step-label').textContent = track.isDrum
    ? `${track.lanes[track.selectedLane || 0].short} ${String(selectedStepIdx + 1).padStart(2, '0')}`
    : `ST ${String(selectedStepIdx + 1).padStart(2, '0')}`;
  $('step-note-val').textContent = track.isDrum
    ? midiToName(step.note)
    : stepNotes.map((n) => midiToName(n)).join(' ');
  const addBtn = $('btn-chord-add-mode');
  if (addBtn) addBtn.classList.toggle('active', chordAddMode);
  $('step-vel').value = String(Math.round((step.velocity || 0.85) * 100));
  $('step-vel-val').textContent = `${Math.round((step.velocity || 0.85) * 100)}%`;
  $('step-prob').value = String(step.prob ?? 100);
  $('step-prob-val').textContent = `${step.prob ?? 100}%`;

  const ratch = Math.max(1, Math.min(4, step.ratchet || 1));
  $('step-ratchet-val').textContent = `${ratch}x`;
  document.querySelectorAll('#step-ratchet-btns [data-ratchet]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.ratchet) === ratch);
  });

  // Gate length (melodic tracks)
  const lenRow = $('step-len-row');
  if (lenRow) {
    lenRow.classList.toggle('hidden', Boolean(track.isDrum));
    if (!track.isDrum) {
      const curLen = Number(step.len) || 1;
      if ($('step-len-val')) $('step-len-val').textContent = curLen === 0.5 ? '½ ST' : `${curLen} ST`;
      document.querySelectorAll('#step-len-btns [data-len]').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.len) === curLen);
      });
    }
  }

  // Sync Per-Step P-Lock panel
  const baseP = getTargetSoundParams(track);
  const locks = step.locks || {};
  const isLocked = hasStepLocks(step);
  if ($('plock-badge')) $('plock-badge').classList.toggle('hidden', !isLocked);
  const setPLockUI = (id, key, defVal, fmt) => {
    const inp = $(id);
    const lbl = $(`${id}-val`);
    if (!inp || !lbl) return;
    const has = typeof locks[key] === 'number';
    const v = has ? locks[key] : defVal;
    inp.value = key === 'tune' ? String(Math.round(v)) : String(Math.round(v * 100));
    lbl.textContent = has ? fmt(v) : '—';
  };
  setPLockUI('plock-filter', 'filter', baseP.filter ?? 0.65, (v) => `${Math.round(v * 100)}%`);
  setPLockUI('plock-decay', 'decay', baseP.decay ?? 0.45, (v) => `${Math.round(v * 100)}%`);
  setPLockUI('plock-drive', 'drive', baseP.drive ?? 0.25, (v) => `${Math.round(v * 100)}%`);
  setPLockUI('plock-tune', 'tune', baseP.tune ?? 0, (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}`);

  if (!track.isDrum) {
    // One-tap chord voicing strip
    const chordStrip = $('step-chord-strip');
    if (chordStrip) {
      chordStrip.innerHTML = '';
      const root = stepNotes[0] ?? track.defaultNote;
      const curIntervals = stepNotes.map((n) => n - root).join(',');
      CHORD_VOICINGS.forEach((v) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `chord-chip ${curIntervals === v.intervals.join(',') ? 'active' : ''}`;
        btn.textContent = v.label;
        btn.addEventListener('click', () => {
          const nextNotes = v.intervals.map((iv) => Math.max(24, Math.min(96, root + iv)));
          if (nextNotes.length === 1) {
            delete step.notes;
            step.note = nextNotes[0];
          } else {
            step.notes = nextNotes;
            step.note = nextNotes[0];
          }
          step.active = true;
          rememberStepInput(track, step);
          auditionStepNotes(track, nextNotes, step.velocity || 0.82);
          scheduleSave();
          renderSeqView();
          renderPatternBar();
        });
        chordStrip.appendChild(btn);
      });
    }

    renderMiniSeqPiano(track, step, stepNotes);
  }
}

function renderArpBar(track) {
  if (!track.arp) track.arp = { enabled: false, mode: 'up', octaves: 1, rate: 2 };
  const btn = $('btn-arp-toggle');
  btn.textContent = track.arp.enabled ? 'ARP: ON' : 'ARP: OFF';
  btn.classList.toggle('active', Boolean(track.arp.enabled));
  $('arp-mode').value = track.arp.mode || 'up';
  $('arp-oct').value = String(track.arp.octaves || 1);
  $('arp-rate').value = String(track.arp.rate || 2);
}

// --- SYNTH / PRESET BROWSER ---

function getActiveSampleId(track = getSelectedTrack()) {
  const targetObj = getTargetSoundParams(track);
  return targetObj?.sampleId || getSampleKeyForTrack(track);
}

function renderSampleDrumLanes(track) {
  const bar = $('sample-drum-lanes');
  if (!bar) return;
  bar.classList.toggle('hidden', !track.isDrum);
  if (!track.isDrum) return;
  bar.innerHTML = '';
  const lIdx = Math.max(0, Math.min(track.lanes.length - 1, track.selectedLane || 0));
  track.lanes.forEach((lane, idx) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `drum-lane-chip ${idx === lIdx ? 'selected' : ''}`;
    chip.style.setProperty('--lc', lane.color);
    chip.textContent = lane.short;
    chip.addEventListener('click', () => {
      track.selectedLane = idx;
      haptic(8);
      playDrumLane(track, idx, 0.9, false);
      syncTrackAccent();
      syncSamplerPanel();
    });
    bar.appendChild(chip);
  });
}

function renderSampleLibrary() {
  const listEl = $('sample-lib-list');
  const statsEl = $('sample-lib-stats');
  if (!listEl) return;
  const totalBytes = sampleLibRecords.reduce((acc, r) => acc + (r.bytes || 0), 0);
  if (statsEl) {
    statsEl.textContent = `${sampleLibRecords.length} clip${sampleLibRecords.length === 1 ? '' : 's'} · ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  listEl.innerHTML = '';
  if (!sampleLibRecords.length) {
    listEl.innerHTML = '<p class="hint-text">Library is empty. Tap <strong>IMPORT</strong> or <strong>● REC</strong> above to add samples.</p>';
    return;
  }

  const track = getSelectedTrack();
  const activeKey = getActiveSampleId(track);

  sampleLibRecords.forEach((rec) => {
    const row = document.createElement('div');
    row.className = `sample-lib-item ${rec.id === activeKey ? 'mapped' : ''}`;
    const durStr = rec.duration ? `${rec.duration.toFixed(2)}s` : '—';
    const kbStr = rec.bytes ? `${Math.max(1, Math.round(rec.bytes / 1024))} KB` : '';
    row.innerHTML = `
      <div class="sample-lib-info">
        <span class="sample-lib-name">${rec.name}</span>
        <span class="sample-lib-meta">${durStr}${kbStr ? ` · ${kbStr}` : ''}${rec.id === activeKey ? ' · MAPPED' : ''}</span>
      </div>
      <div class="sample-lib-actions">
        <button type="button" class="btn-chip" data-act="play" aria-label="Preview">▶</button>
        <button type="button" class="btn-chip btn-accent" data-act="map">MAP</button>
        <button type="button" class="btn-chip" data-act="ren">REN</button>
        <button type="button" class="btn-chip btn-danger-soft" data-act="del">DEL</button>
      </div>
    `;

    row.querySelector('[data-act="play"]').addEventListener('click', () => {
      audio.unlock();
      const buf = audio.getSampleBuffer(rec.id);
      if (!buf) { showToast('Sample not decoded yet'); return; }
      const src = audio.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(audio.masterGain || audio.ctx.destination);
      src.start();
    });

    row.querySelector('[data-act="map"]').addEventListener('click', () => {
      const tr = getSelectedTrack();
      const targetObj = getTargetSoundParams(tr);
      targetObj.sampleId = rec.id;
      targetObj.sampleName = rec.name;
      if (!tr.isDrum) {
        tr.engine = 'sampler';
        if (typeof tr.sampleRoot !== 'number') tr.sampleRoot = 60;
        if (!tr.sampleMode) tr.sampleMode = 'gate';
      } else if (!targetObj.sampleMode) {
        targetObj.sampleMode = 'oneshot';
      }
      if (typeof targetObj.sampleStart !== 'number') targetObj.sampleStart = 0;
      if (typeof targetObj.sampleEnd !== 'number') targetObj.sampleEnd = 1;
      scheduleSave();
      syncSamplerPanel();
      if (tr.isDrum) playDrumLane(tr, tr.selectedLane || 0, 0.9, false);
      else playLiveNote(tr, tr.sampleRoot ?? 60, 0.9, false);
      showToast(`Mapped "${rec.name}" → ${tr.isDrum ? tr.lanes[tr.selectedLane || 0].short : tr.name}`);
    });

    row.querySelector('[data-act="ren"]').addEventListener('click', async () => {
      const next = await showAppDialog({
        title: 'RENAME SAMPLE',
        message: 'Enter a new name for this sample:',
        inputValue: rec.name,
        confirmText: 'SAVE'
      });
      if (!next || !next.trim()) return;
      const trimmed = next.trim().slice(0, 32);
      rec.name = trimmed;
      try { await renameSampleRecord(rec.id, trimmed); } catch (_) {}
      const meta = audio.getSampleMeta(rec.id);
      if (meta) meta.name = trimmed;
      state.tracks.forEach((tr) => {
        if (tr.sampleId === rec.id) tr.sampleName = trimmed;
        if (tr.isDrum) tr.lanes.forEach((ln) => { if (ln.sampleId === rec.id) ln.sampleName = trimmed; });
      });
      scheduleSave();
      syncSamplerPanel();
      showToast(`Renamed to "${trimmed}"`);
    });

    row.querySelector('[data-act="del"]').addEventListener('click', async () => {
      const ok = await showAppDialog({
        title: 'DELETE SAMPLE',
        message: `Delete "${rec.name}" from the library?`,
        confirmText: 'DELETE',
        danger: true
      });
      if (!ok) return;
      audio.setSampleBuffer(rec.id, null);
      try { await deleteSampleRecord(rec.id); } catch (_) {}
      sampleLibRecords = sampleLibRecords.filter((x) => x.id !== rec.id);
      state.tracks.forEach((tr) => {
        if (tr.sampleId === rec.id) { delete tr.sampleId; delete tr.sampleName; }
        if (tr.isDrum) tr.lanes.forEach((ln) => { if (ln.sampleId === rec.id) { delete ln.sampleId; delete ln.sampleName; } });
      });
      scheduleSave();
      syncSamplerPanel();
      showToast(`Deleted "${rec.name}"`);
    });

    listEl.appendChild(row);
  });
}

function syncSamplerPanel() {
  const track = getSelectedTrack();
  syncTrackAccent();
  renderSampleDrumLanes(track);
  const targetObj = getTargetSoundParams(track);
  const key = getActiveSampleId(track);
  const buf = audio.getSampleBuffer(key);
  const meta = audio.getSampleMeta(key);
  const statusEl = $('sample-status');
  if (statusEl) {
    if (buf) {
      const nm = meta?.name || targetObj.sampleName || 'Loaded';
      statusEl.textContent = `${nm} (${buf.duration.toFixed(2)}s)`;
    } else {
      statusEl.textContent = track.isDrum ? 'Using built-in synth' : 'No sample mapped';
    }
  }

  const modeSel = $('sample-mode');
  if (modeSel) {
    modeSel.value = targetObj.sampleMode || (targetObj.sampleLoop ? 'loop' : (track.isDrum ? 'oneshot' : 'gate'));
  }

  const rootWrap = $('sample-root-wrap');
  if (rootWrap) rootWrap.classList.toggle('hidden', Boolean(track.isDrum));
  const rootSel = $('sample-root');
  if (rootSel && !track.isDrum) {
    if (!rootSel.options.length) {
      for (let m = 36; m <= 84; m++) {
        const opt = document.createElement('option');
        opt.value = String(m);
        opt.textContent = midiToName(m);
        rootSel.appendChild(opt);
      }
    }
    rootSel.value = String(track.sampleRoot ?? 60);
  }

  const sVal = Math.round((typeof targetObj.sampleStart === 'number' ? targetObj.sampleStart : 0) * 100);
  const eVal = Math.round((typeof targetObj.sampleEnd === 'number' ? targetObj.sampleEnd : 1) * 100);
  const gVal = Math.round((typeof targetObj.sampleGain === 'number' ? targetObj.sampleGain : 1) * 100);
  const fineVal = Math.round(targetObj.sampleFine || 0);
  const fiVal = Math.round((targetObj.sampleFadeIn || 0) * 100);
  const foVal = Math.round((targetObj.sampleFadeOut || 0) * 100);
  const atkVal = Math.round((typeof targetObj.attack === 'number' ? targetObj.attack : 0.01) * 100);
  const dcyVal = Math.round((typeof targetObj.decay === 'number' ? targetObj.decay : 0.7) * 100);
  const susVal = Math.round((typeof targetObj.sustain === 'number' ? targetObj.sustain : 1) * 100);
  const relVal = Math.round((typeof targetObj.release === 'number' ? targetObj.release : 0.12) * 100);

  const setInp = (id, v, txt) => {
    if ($(id)) $(id).value = String(v);
    if ($(`${id}-val`)) $(`${id}-val`).textContent = txt;
  };
  setInp('sample-start', sVal, `${sVal}%`);
  setInp('sample-end', eVal, `${eVal}%`);
  setInp('sample-gain', gVal, `${gVal}%`);
  setInp('sample-fine', fineVal, `${fineVal >= 0 ? '+' : ''}${fineVal}c`);
  setInp('sample-fadein', fiVal, `${fiVal}%`);
  setInp('sample-fadeout', foVal, `${foVal}%`);
  setInp('sample-atk', atkVal, `${atkVal}%`);
  setInp('sample-dcy', dcyVal, `${dcyVal}%`);
  setInp('sample-sus', susVal, `${susVal}%`);
  setInp('sample-rel', relVal, `${relVal}%`);

  const recBtn = $('btn-sample-rec');
  const isRecNow = Boolean(micRecorder && micRecorder.state === 'recording');
  if (recBtn) {
    recBtn.classList.toggle('recording', isRecNow);
    recBtn.textContent = isRecNow ? '■ STOP' : '● REC';
  }

  const waveWrap = $('sample-wave-wrap');
  const waveBadge = $('sample-wave-badge');
  if (waveWrap) waveWrap.classList.toggle('recording', isRecNow);
  if (waveBadge) {
    waveBadge.textContent = isRecNow ? '■ TAP TO STOP' : (buf ? '▶ TAP TO PLAY' : '● TAP TO REC');
  }

  drawWaveformPreview(
    $('sample-waveform'),
    buf,
    sVal / 100,
    eVal / 100,
    track.isDrum ? (targetObj.color || track.color) : track.color,
    gVal / 100,
    fiVal / 100,
    foVal / 100
  );
  renderSampleLibrary();
}

async function hydrateSamplesFromDb() {
  if (samplesHydrated) return;
  samplesHydrated = true;
  try {
    const records = await loadAllSampleRecords();
    sampleLibRecords = [];
    for (const rec of records) {
      if (!rec?.id || !rec?.data) continue;
      let dur = 0;
      try {
        const buf = await audio.decodeAudio(rec.data);
        dur = buf.duration;
        audio.setSampleBuffer(rec.id, buf, { name: rec.name || 'Sample', duration: dur });
      } catch (_) {}
      sampleLibRecords.push({
        id: rec.id,
        name: rec.name || 'Sample',
        bytes: rec.data.byteLength || 0,
        duration: dur
      });
    }
    if (currentView === 'sample') syncSamplerPanel();
    if (currentView === 'seq' && getSelectedTrack().isVocal) renderVocalRecorder();
  } catch (_) {}
}

function renderSynthView() {
  const track = getSelectedTrack();
  syncTrackAccent();
  if (track.isDrum) {
    $('drum-synth-header').classList.remove('hidden');
    $('melodic-synth-header').classList.add('hidden');
    renderDrumKitBrowser(track);
    renderParamSliders(getSelectedDrumLane(track), () => renderDrumKitBrowser(track));
  } else {
    $('drum-synth-header').classList.add('hidden');
    $('melodic-synth-header').classList.remove('hidden');
    renderSynthPresetBrowser(track);
    renderEnginePicker(track);
    renderParamSliders(track);
  }
  syncSamplerPanel();
}

function renderDrumKitBrowser(track) {
  const lanePicker = $('drum-lane-picker');
  if (!lanePicker) return;
  lanePicker.innerHTML = '';
  track.lanes.forEach((lane, lIdx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `engine-btn ${track.selectedLane === lIdx ? 'active' : ''}`;
    btn.style.setProperty('--track-color', lane.color);
    btn.textContent = lane.short;
    btn.addEventListener('click', () => {
      track.selectedLane = lIdx;
      playDrumLane(track, lIdx, 0.9, false);
      renderDrumKitBrowser(track);
      renderParamSliders(lane);
      syncSamplerPanel();
    });
    lanePicker.appendChild(btn);
  });
}

function renderSynthPresetBrowser() {
  // Presets are browsed via the unified 2-tap preview modal (follows track engine)
}

function renderEnginePicker(track) {
  const sel = $('engine-select');
  if (!sel) return;
  if (!sel.options.length) {
    SYNTH_ENGINES.forEach((eng) => {
      const opt = document.createElement('option');
      opt.value = eng.id;
      opt.textContent = eng.label;
      sel.appendChild(opt);
    });
  }
  sel.value = track.engine || SYNTH_ENGINES[0].id;
}

function renderParamSliders(targetObj) {
  const isMelodic = !getSelectedTrack().isDrum;
  const adsrBox = $('synth-adsr-box');
  const adsrGrid = $('synth-adsr-grid');
  if (adsrBox) adsrBox.classList.toggle('hidden', !isMelodic);
  if (adsrGrid && isMelodic) {
    adsrGrid.innerHTML = '';
    const adsrDefs = [
      { key: 'attack', label: 'A', min: 0, max: 1, step: 0.01, def: 0.01, fmt: (v) => `${Math.round(3 + v * 1200)}ms` },
      { key: 'decay', label: 'D', min: 0, max: 1, step: 0.01, def: 0.45, fmt: (v) => `${Math.round(v * 100)}%` },
      { key: 'sustain', label: 'S', min: 0.05, max: 1, step: 0.01, def: 0.72, fmt: (v) => `${Math.round(v * 100)}%` },
      { key: 'release', label: 'R', min: 0, max: 1, step: 0.01, def: 0.14, fmt: (v) => `${Math.round(40 + v * 1800)}ms` }
    ];
    adsrDefs.forEach((d) => {
      const val = targetObj[d.key] ?? d.def ?? 0;
      const cell = document.createElement('div');
      cell.className = 'knob-row';
      cell.innerHTML = `
        <label>${d.label} <span>${d.fmt(val)}</span></label>
        <input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${val}" />
      `;
      const input = cell.querySelector('input');
      const span = cell.querySelector('span');
      input.addEventListener('input', () => {
        targetObj[d.key] = Number(input.value);
        span.textContent = d.fmt(targetObj[d.key]);
        scheduleSave();
      });
      adsrGrid.appendChild(cell);
    });
  }

  const defs = [
    { key: 'tune', label: 'TUNE', min: -12, max: 12, step: 1, fmt: (v) => `${v > 0 ? '+' : ''}${v} st` },
    ...(!isMelodic ? [{ key: 'decay', label: 'DECAY', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` }] : []),
    { key: 'filter', label: 'FILTER / TONE', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'drive', label: 'DRIVE / MOD', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'reverb', label: 'REVERB SEND', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'delay', label: 'DELAY SEND', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    ...(!isMelodic ? [
      { key: 'level', label: 'LANE LEVEL', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
      { key: 'pan', label: 'LANE PAN', min: -1, max: 1, step: 0.02, fmt: (v) => v === 0 ? 'C' : (v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`) }
    ] : [])
  ];

  const wrap = $('synth-params');
  wrap.innerHTML = '';
  defs.forEach((d) => {
    const card = document.createElement('div');
    card.className = 'param-card';
    const val = targetObj[d.key] ?? d.def ?? 0;
    card.innerHTML = `
      <div class="knob-row">
        <label>${d.label} <span>${d.fmt(val)}</span></label>
        <input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${val}" />
      </div>
    `;
    const input = card.querySelector('input');
    const span = card.querySelector('span');
    input.addEventListener('input', () => {
      targetObj[d.key] = Number(input.value);
      span.textContent = d.fmt(targetObj[d.key]);
      scheduleSave();
    });
    wrap.appendChild(card);
  });
}

// --- KEYS & DRUM PADS ---

function syncKeysArpBar() {
  const bar = $('keys-arp-bar');
  if (!bar) return;
  const track = getSelectedTrack();
  const show = !track.isDrum && liveArpEnabled;
  bar.classList.toggle('hidden', !show);
  if (!track.isDrum) {
    if (!track.arp) track.arp = { enabled: false, mode: 'up', octaves: 1, rate: 2 };
    if ($('keys-arp-mode')) $('keys-arp-mode').value = track.arp.mode || 'up';
    if ($('keys-arp-oct')) $('keys-arp-oct').value = String(track.arp.octaves || 1);
    if ($('keys-arp-rate')) $('keys-arp-rate').value = String(track.arp.rate || 2);
  }
}

function buildChordNotesForMode(rootNote, modeId) {
  if (modeId === 'scale-triad' || modeId === 'scale-7th') {
    const { root, type } = state.scale;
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

function getKeysChordNotes(rootNote, rowOctave = null) {
  if (keysSplitChord && rowOctave !== null && rowOctave <= lowerOctave) {
    return [rootNote];
  }
  const mode = (keysSplitChord && keysChordId === 'single') ? 'scale-triad' : keysChordId;
  return buildChordNotesForMode(rootNote, mode);
}

function syncKeysModeForTrack() {
  const track = getSelectedTrack();
  const isDrum = Boolean(track.isDrum);
  if ($('keys-title')) $('keys-title').textContent = isDrum ? '6 PADS' : 'DUAL KEYS';
  if ($('dual-keys-wrap')) $('dual-keys-wrap').classList.toggle('hidden', isDrum);
  if ($('piano-toolbar')) $('piano-toolbar').classList.toggle('hidden', isDrum);
  if ($('scale-controls')) $('scale-controls').classList.toggle('hidden', isDrum);
  if ($('live-pads-wrap')) $('live-pads-wrap').classList.toggle('hidden', !isDrum);
  syncKeysArpBar();

  const hint = $('keys-hint');
  if (hint) {
    hint.innerHTML = isDrum
      ? 'Tap the 6 drum pads to perform live · Turn on <strong>REC</strong> to overdub into the current pattern. Desktop: A S D F G H.'
      : 'Use <strong>◀ / ▶</strong> arrows to shift each keyboard row · Use <strong>CHORD</strong> &amp; <strong>ARP</strong> above for instant chords/arpeggios. Desktop: A–K keys.';
  }

  if (isDrum) renderLivePads();
  else renderKeyboard();
}

function openPresetPickerModal() {
  const modal = $('preset-picker-modal');
  const list = $('preset-picker-list');
  const catsBar = $('preset-picker-cats');
  const title = $('preset-picker-title');
  const hint = $('preset-picker-hint');
  if (!modal || !list) return;
  const track = getSelectedTrack();
  if (title) title.textContent = track.isDrum ? 'CHOOSE DRUM KIT' : `CHOOSE ${track.name} SOUND`;
  if (hint) hint.textContent = 'Tap once to preview · Tap again to confirm';
  let previewedId = null;

  const markPreview = (id, label) => {
    previewedId = id;
    list.querySelectorAll('.preset-btn').forEach((b) => {
      b.classList.toggle('previewing', b.dataset.presetId === id);
    });
    if (hint) hint.textContent = `Previewing ${label} — tap again to apply`;
  };

  if (track.isDrum) {
    if (catsBar) catsBar.classList.add('hidden');
    list.innerHTML = '';
    DRUM_KITS.forEach((kit) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.presetId = kit.id;
      btn.className = `preset-btn ${track.presetId === kit.id ? 'active' : ''}`;
      btn.innerHTML = `<span class="preset-name">${kit.name}</span><span class="preset-meta">${kit.desc}</span>`;
      btn.addEventListener('click', () => {
        if (previewedId !== kit.id) {
          const tempTrack = JSON.parse(JSON.stringify(track));
          applyDrumKit(tempTrack, kit.id);
          audio.unlock();
          audio.triggerDrum(tempTrack, 0, 0.9);
          markPreview(kit.id, kit.name);
          return;
        }
        applyDrumKit(track, kit.id);
        scheduleSave();
        syncTrackAccent();
        renderSynthView();
        renderSkiffKnobs();
        playDrumLane(track, 0, 0.9, false);
        modal.classList.add('hidden');
        showToast(`Kit: ${kit.name}`);
      });
      list.appendChild(btn);
    });
  } else {
    // Follow the current instrument's category by default
    const defaultCat = ['bass', 'fm', 'pad', 'lead', 'pluck', 'lofi'].includes(track.engine)
      ? track.engine
      : 'all';
    selectedPresetCat = defaultCat;

    const renderList = () => {
      list.innerHTML = '';
      const filtered = selectedPresetCat === 'all'
        ? SYNTH_PRESETS
        : SYNTH_PRESETS.filter((p) => p.cat === selectedPresetCat);
      filtered.forEach((p) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.presetId = p.id;
        btn.className = `preset-btn ${track.presetId === p.id ? 'active' : ''} ${previewedId === p.id ? 'previewing' : ''}`;
        btn.innerHTML = `<span class="preset-name">${p.name}</span><span class="preset-meta">${p.engine.toUpperCase()} · ${midiToName(p.note)}</span>`;
        btn.addEventListener('click', () => {
          if (previewedId !== p.id) {
            const tempTrack = { ...track };
            applySynthPreset(tempTrack, p.id);
            audio.unlock();
            audio.trigger(tempTrack, p.note, 0.85);
            markPreview(p.id, p.name);
            return;
          }
          applySynthPreset(track, p.id);
          scheduleSave();
          syncTrackAccent();
          renderSynthView();
          renderSkiffKnobs();
          playLiveNote(track, p.note, 0.85, false);
          modal.classList.add('hidden');
          showToast(`Sound: ${p.name}`);
        });
        list.appendChild(btn);
      });
    };

    if (catsBar) {
      catsBar.classList.remove('hidden');
      catsBar.innerHTML = '';
      const cats = [
        { id: 'all', label: 'ALL' },
        ...SYNTH_ENGINES.filter((e) => e.id !== 'sampler')
      ];
      cats.forEach((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn-chip ${selectedPresetCat === c.id ? 'active' : ''}`;
        b.textContent = c.label;
        b.addEventListener('click', () => {
          selectedPresetCat = c.id;
          previewedId = null;
          catsBar.querySelectorAll('.btn-chip').forEach((el, idx) => {
            el.classList.toggle('active', cats[idx].id === selectedPresetCat);
          });
          renderList();
        });
        catsBar.appendChild(b);
      });
    }

    renderList();
  }

  modal.classList.remove('hidden');
}

function populateScaleSelects(rootSel, typeSel) {
  if (rootSel) {
    if (!rootSel.options.length) {
      NOTE_NAMES.forEach((name, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = name;
        rootSel.appendChild(opt);
      });
    }
    rootSel.value = String(state.scale.root);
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
    typeSel.value = state.scale.type;
  }
}

function renderScaleControls() {
  populateScaleSelects($('scale-root'), $('scale-type'));
  populateScaleSelects($('seq-scale-root'), $('seq-scale-type'));
  const chordSel = $('keys-chord-select');
  if (chordSel) {
    if (!chordSel.options.length) {
      const autoOpts = [
        { id: 'single', label: 'CHORD: OFF' },
        { id: 'scale-triad', label: 'AUTO: TRIAD' },
        { id: 'scale-7th', label: 'AUTO: 7TH' }
      ];
      autoOpts.forEach((o) => {
        const opt = document.createElement('option');
        opt.value = o.id;
        opt.textContent = o.label;
        chordSel.appendChild(opt);
      });
      CHORD_VOICINGS.filter((v) => v.id !== 'single').forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = `FIX: ${v.label}`;
        chordSel.appendChild(opt);
      });
    }
    chordSel.value = keysChordId;
  }
  syncKeysArpBar();
  if ($('upper-oct-val')) $('upper-oct-val').textContent = `O${upperOctave}`;
  if ($('lower-oct-val')) $('lower-oct-val').textContent = `O${lowerOctave}`;
}

function isNoteInScale(midi) {
  const { root, type } = state.scale;
  const intervals = SCALES[type]?.intervals || SCALES.minor.intervals;
  const pc = ((midi - root) % 12 + 12) % 12;
  return { inScale: intervals.includes(pc), isRoot: pc === 0 };
}

function calcTouchVelocity(el, clientY) {
  if (!touchVelEnabled) return 0.85;
  const rect = el.getBoundingClientRect();
  if (!rect.height) return 0.85;
  const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
  return Math.max(0.32, Math.min(1.0, 0.34 + ratio * 0.66));
}

function renderPianoRow(board, startOctave) {
  if (!board) return;
  board.innerHTML = '';
  board.classList.toggle('gliss-active', pianoGlissEnabled);

  const keyEls = createOctaveKeyElements(board, startOctave, { tag: 'div' });

  const triggerPianoKey = (el, clientY, pointerId) => {
    const note = Number(el.dataset.note);
    const vel = calcTouchVelocity(el, clientY);
    const track = getSelectedTrack();
    const chordNotes = getKeysChordNotes(note, startOctave);
    if (touchMono) {
      keyEls.forEach((kEl) => kEl.classList.remove('pressed'));
      audio.allNotesOff(0.06);
      if (liveArpEnabled) liveArpHeld.clear();
    }
    el.classList.add('pressed');
    if (pointerId !== undefined) activePointers.set(pointerId, { el, note, notes: chordNotes });

    if (liveArpEnabled && !track.isDrum) {
      chordNotes.forEach((n) => liveArpHeld.add(n));
      startLiveArp();
      return;
    }

    if (track.isDrum) {
      playDrumLane(track, track.selectedLane || 0, vel, true);
      return;
    }

    audio.unlock();
    const polyScale = chordNotes.length > 1 ? 1 / Math.sqrt(chordNotes.length) : 1;
    chordNotes.forEach((n) => {
      audio.noteOn(track, n, vel * polyScale, `key-${n}`);
      if (midi.enabled && track.midiEnabled) {
        midi.sendNote(track.midiChannel, n + (track.tune || 0), vel, 260);
      }
    });
    if (isRecording) {
      const ptnLen = getCurrentPattern().length || 16;
      const snapped = sequencer.isPlaying ? sequencer.getNearestStep(ptnLen) : -1;
      const targetStep = snapped >= 0 ? snapped : selectedStepIdx;
      pushUndo();
      const stepObj = createStep(true, chordNotes[0], vel, 100);
      if (chordNotes.length > 1) stepObj.notes = [...chordNotes];
      getCurrentPattern().tracks[track.id][targetStep] = stepObj;
      selectedStepIdx = targetStep;
      scheduleSave();
      renderSeqView();
      renderPatternBar();
    }
  };

  const releasePianoKey = (pointerId) => {
    const rec = activePointers.get(pointerId);
    if (!rec) return;
    activePointers.delete(pointerId);
    const relNotes = Array.isArray(rec.notes) && rec.notes.length ? rec.notes : [rec.note];
    if (!pianoHold) {
      rec.el.classList.remove('pressed');
      if (liveArpEnabled) {
        relNotes.forEach((n) => liveArpHeld.delete(n));
        if (liveArpHeld.size === 0) stopLiveArp();
      } else {
        relNotes.forEach((n) => audio.noteOff(`key-${n}`));
      }
    }
  };

  board.onpointerdown = (e) => {
    const target = e.target.closest('.piano-key');
    if (!target) return;
    if (pianoGlissEnabled) {
      e.preventDefault();
      board.setPointerCapture?.(e.pointerId);
    }
    triggerPianoKey(target, e.clientY, e.pointerId);
  };

  board.onpointermove = (e) => {
    if (!pianoGlissEnabled || !activePointers.has(e.pointerId)) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.piano-key');
    const prev = activePointers.get(e.pointerId);
    if (hit && hit !== prev?.el && board.contains(hit)) {
      if (!pianoHold && prev) {
        prev.el.classList.remove('pressed');
        if (liveArpEnabled) liveArpHeld.delete(prev.note);
        else audio.noteOff(`key-${prev.note}`, 0.08);
      }
      triggerPianoKey(hit, e.clientY, e.pointerId);
    }
  };

  board.onpointerup = (e) => releasePianoKey(e.pointerId);
  board.onpointercancel = (e) => releasePianoKey(e.pointerId);
}

function renderKeyboard() {
  const scroller = $('keys-oct-scroller');
  const rail = $('keys-oct-rail');
  if (!scroller || !rail) return;

  scroller.classList.toggle('scroll-locked', keysOctLock);
  const lockBtn = $('btn-keys-oct-lock');
  if (lockBtn) {
    lockBtn.classList.toggle('active', keysOctLock);
    lockBtn.textContent = keysOctLock ? 'OCT LOCK' : 'SWIPE ON';
  }
  const splitBtn = $('btn-keys-split-chord');
  if (splitBtn) splitBtn.classList.toggle('active', keysSplitChord);

  // Order O7 (top) down to O0 (bottom) — full 8-octave range (C0–C8) with lower pitch always on bottom
  scroller.innerHTML = '';
  rail.innerHTML = '';
  const octs = [7, 6, 5, 4, 3, 2, 1, 0];
  const railBtns = new Map();

  const updateRailHighlight = (topOct) => {
    const clampedTop = Math.max(1, Math.min(7, topOct));
    upperOctave = clampedTop;
    lowerOctave = clampedTop - 1;
    octs.forEach((o) => {
      railBtns.get(o)?.classList.toggle('active', o === upperOctave || o === lowerOctave);
    });
  };

  const getStepPx = () => (scroller.clientHeight / 2) + 3; // half height + half gap

  const snapToTopOct = (topOct, smooth = true) => {
    const targetTopOct = Math.max(1, Math.min(7, topOct));
    const idx = octs.indexOf(targetTopOct);
    if (idx < 0) return;
    const topPx = Math.max(0, idx * getStepPx());
    scroller.scrollTo({ top: topPx, behavior: smooth ? 'smooth' : 'auto' });
    updateRailHighlight(targetTopOct);
  };

  octs.forEach((o) => {
    const wrap = document.createElement('div');
    wrap.className = 'oct-snap-row';
    wrap.dataset.oct = String(o);
    const board = document.createElement('div');
    board.className = 'piano-board';
    renderPianoRow(board, o);
    wrap.appendChild(board);
    scroller.appendChild(wrap);

    const rBtn = document.createElement('button');
    rBtn.type = 'button';
    rBtn.className = 'oct-rail-btn';
    rBtn.textContent = `O${o}`;
    rBtn.addEventListener('click', () => {
      haptic(6);
      snapToTopOct(o === 0 ? 1 : o, true);
    });
    rail.appendChild(rBtn);
    railBtns.set(o, rBtn);
  });

  // Swipe vertically on the left O7–O0 rail to smoothly scroll the keyboards
  let railDragging = false;
  const pickRailOct = (clientY) => {
    const rect = rail.getBoundingClientRect();
    if (!rect.height) return;
    const ratio = Math.max(0, Math.min(0.999, (clientY - rect.top) / rect.height));
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    scroller.scrollTop = ratio * maxScroll;
    const idx = Math.round(scroller.scrollTop / Math.max(10, getStepPx()));
    updateRailHighlight(octs[Math.max(0, Math.min(octs.length - 2, idx))]);
  };
  rail.onpointerdown = (e) => {
    e.preventDefault();
    railDragging = true;
    scroller.classList.add('rail-dragging');
    rail.setPointerCapture?.(e.pointerId);
    pickRailOct(e.clientY);
  };
  rail.onpointermove = (e) => { if (railDragging) pickRailOct(e.clientY); };
  const stopRail = (e) => {
    if (!railDragging) return;
    railDragging = false;
    scroller.classList.remove('rail-dragging');
    if (e && rail.hasPointerCapture?.(e.pointerId)) rail.releasePointerCapture(e.pointerId);
    const idx = Math.round(scroller.scrollTop / Math.max(10, getStepPx()));
    snapToTopOct(octs[Math.max(0, Math.min(octs.length - 2, idx))], true);
  };
  rail.onpointerup = stopRail;
  rail.onpointercancel = stopRail;

  scroller.onscroll = () => {
    if (railDragging) return;
    const idx = Math.round(scroller.scrollTop / Math.max(10, getStepPx()));
    updateRailHighlight(octs[Math.max(0, Math.min(octs.length - 2, idx))]);
  };

  window.requestAnimationFrame(() => snapToTopOct(upperOctave, false));
}

function renderLivePads() {
  const wrap = $('live-pads-wrap');
  wrap.innerHTML = '';
  const drumTrack = state.tracks[0];
  drumTrack.lanes.forEach((lane, lIdx) => {
    const pad = document.createElement('button');
    pad.type = 'button';
    pad.className = 'live-pad';
    pad.style.setProperty('--tc', lane.color);
    pad.innerHTML = `<span class="strip-label">LANE ${lIdx + 1} · ${midiToName(lane.note)}</span><span>${lane.label}</span>`;
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      haptic(12);
      pad.classList.add('pressed');
      drumTrack.selectedLane = lIdx;
      playDrumLane(drumTrack, lIdx, 0.92, true);
    });
    const rel = () => pad.classList.remove('pressed');
    pad.addEventListener('pointerup', rel);
    pad.addEventListener('pointerleave', rel);
    pad.addEventListener('pointercancel', rel);
    wrap.appendChild(pad);
  });
}

// --- PLAYER / PERFORMANCE FX VIEW ---

const PERF_FX_DEFS = [
  // XY-modulated Performance FX
  { key: 'lpf', name: 'LPF SWEEP', desc: 'Resonant low-pass dive', color: '#f59e0b', xy: true },
  { key: 'hpf', name: 'HPF CUT', desc: 'Resonant high-pass riser', color: '#38bdf8', xy: true },
  { key: 'revThrow', name: 'REV THROW', desc: 'Instant hall wash', color: '#4ade80', xy: true },
  { key: 'dlyThrow', name: 'DLY THROW', desc: 'Dub echo feedback burst', color: '#f472b6', xy: true },
  { key: 'vinyl', name: 'VINYL', desc: 'Crackle & tape warmth', color: '#fbbf24', xy: true },
  // Pure Punch-In / Trigger FX (no XY pad)
  { key: 'gate', name: 'GATE', desc: '16th trance chopper', color: '#2dd4bf', xy: false },
  { key: 'stutter', name: 'BEAT RPT', desc: 'Live 1/16 audio loop freeze', color: '#fb7185', xy: false },
  { key: 'tapestop', name: 'TAPE STOP', desc: 'Real pitch & speed brake', color: '#a78bfa', xy: false },
  { key: 'reverse', name: 'REVERSE', desc: 'Live backward audio grain', color: '#60a5fa', xy: false },
  { key: 'crush', name: 'BITCRUSH', desc: 'Lo-fi sample-rate grit', color: '#f97316', xy: false }
];

function openFxXyModal(def) {
  const modal = $('fx-xy-modal');
  const pad = $('fx-xy-modal-pad');
  const dot = $('fx-xy-modal-dot');
  const title = $('fx-xy-modal-title');
  const desc = $('fx-xy-modal-desc');
  const readout = $('fx-xy-modal-readout');
  const lx = $('fx-xy-modal-lx');
  const ly = $('fx-xy-modal-ly');
  if (!modal || !pad) return;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const specs = {
    lpf: {
      lx: 'FREQ →', ly: '↑ RESO (Q)',
      get: () => [0.3, 0.35],
      set: (x, y) => {
        const f = Math.round(120 + x * 5800);
        const q = Number((0.7 + y * 13).toFixed(1));
        if (audio.perfLpf && audio.ctx) {
          audio.perfLpf.frequency.setTargetAtTime(f, audio.ctx.currentTime, 0.02);
          audio.perfLpf.Q.setTargetAtTime(q, audio.ctx.currentTime, 0.02);
        }
        return `${f}Hz · Q ${q}`;
      },
      reset: () => {
        if (audio.perfLpf && audio.ctx) {
          audio.perfLpf.frequency.setTargetAtTime(480, audio.ctx.currentTime, 0.02);
          audio.perfLpf.Q.setTargetAtTime(4.5, audio.ctx.currentTime, 0.02);
        }
      }
    },
    hpf: {
      lx: 'FREQ →', ly: '↑ RESO (Q)',
      get: () => [0.25, 0.3],
      set: (x, y) => {
        const f = Math.round(180 + x * 8800);
        const q = Number((0.7 + y * 11).toFixed(1));
        if (audio.perfHpf && audio.ctx) {
          audio.perfHpf.frequency.setTargetAtTime(f, audio.ctx.currentTime, 0.02);
          audio.perfHpf.Q.setTargetAtTime(q, audio.ctx.currentTime, 0.02);
        }
        return `${f}Hz · Q ${q}`;
      },
      reset: () => {
        if (audio.perfHpf && audio.ctx) {
          audio.perfHpf.frequency.setTargetAtTime(1600, audio.ctx.currentTime, 0.02);
          audio.perfHpf.Q.setTargetAtTime(3.8, audio.ctx.currentTime, 0.02);
        }
      }
    },
    revThrow: {
      lx: 'REV MIX →', ly: '↑ DECAY',
      get: () => [state.fx.reverbMix ?? 0.28, ((state.fx.reverbDecay ?? 2.3) - 0.4) / 4.1],
      set: (x, y) => {
        state.fx.reverbMix = Number(x.toFixed(2));
        state.fx.reverbDecay = Number((0.4 + y * 4.1).toFixed(2));
        audio.updateFx(state.fx, state.bpm);
        scheduleSave();
        return `REV ${Math.round(state.fx.reverbMix * 100)}% · ${state.fx.reverbDecay.toFixed(1)}s`;
      },
      reset: () => {
        state.fx.reverbMix = 0.28;
        state.fx.reverbDecay = 2.3;
        audio.updateFx(state.fx, state.bpm);
        scheduleSave();
      }
    },
    dlyThrow: {
      lx: 'DLY MIX →', ly: '↑ FDBK',
      get: () => [state.fx.delayMix ?? 0.24, (state.fx.delayFeedback ?? 0.44) / 0.85],
      set: (x, y) => {
        state.fx.delayMix = Number(x.toFixed(2));
        state.fx.delayFeedback = Number((y * 0.85).toFixed(2));
        audio.updateFx(state.fx, state.bpm);
        scheduleSave();
        return `DLY ${Math.round(state.fx.delayMix * 100)}% · FB ${Math.round(state.fx.delayFeedback * 100)}%`;
      },
      reset: () => {
        state.fx.delayMix = 0.24;
        state.fx.delayFeedback = 0.44;
        audio.updateFx(state.fx, state.bpm);
        scheduleSave();
      }
    },
    vinyl: {
      lx: 'MOD MIX →', ly: '↑ VINYL',
      get: () => [state.fx.modMix ?? 0.38, state.fx.vinylAmount ?? 0],
      set: (x, y) => {
        state.fx.modMix = Number(x.toFixed(2));
        state.fx.vinylAmount = Number(y.toFixed(2));
        audio.updateFx(state.fx, state.bpm);
        scheduleSave();
        return `MOD ${Math.round(state.fx.modMix * 100)}% · VNYL ${Math.round(state.fx.vinylAmount * 100)}%`;
      },
      reset: () => {
        state.fx.modMix = 0.38;
        state.fx.vinylAmount = 0;
        audio.updateFx(state.fx, state.bpm);
        scheduleSave();
      }
    }
  };
  const spec = specs[def.key] || {
    lx: 'MOD MIX →', ly: '↑ DELAY',
    get: () => [state.fx.modMix ?? 0.38, state.fx.delayMix ?? 0.24],
    set: (x, y) => {
      state.fx.modMix = Number(x.toFixed(2));
      state.fx.delayMix = Number(y.toFixed(2));
      audio.updateFx(state.fx, state.bpm);
      scheduleSave();
      return `MOD ${Math.round(x * 100)}% · DLY ${Math.round(y * 100)}%`;
    },
    reset: () => {
      state.fx.modMix = 0.38;
      state.fx.delayMix = 0.24;
      audio.updateFx(state.fx, state.bpm);
      scheduleSave();
    }
  };

  audio.unlock();
  audio.setPerfFx(def.key, true);
  if (title) title.textContent = `${def.name} XY`;
  if (desc) desc.textContent = def.desc;
  if (lx) lx.textContent = spec.lx;
  if (ly) ly.textContent = spec.ly;
  pad.style.setProperty('--accent', def.color);

  const [initX, initY] = spec.get().map((v) => clamp(v, 0, 1));
  const placeDot = (x, y) => {
    if (dot) {
      dot.style.left = `${Math.round(x * 100)}%`;
      dot.style.top = `${Math.round((1 - y) * 100)}%`;
    }
  };
  placeDot(initX, initY);
  if (readout) readout.textContent = spec.set(initX, initY);

  let active = false;
  const moveAt = (e) => {
    const r = pad.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = clamp((e.clientX - r.left) / r.width, 0, 1);
    const y = clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
    placeDot(x, y);
    if (readout) readout.textContent = spec.set(x, y);
  };
  pad.onpointerdown = (e) => {
    e.preventDefault();
    active = true;
    haptic(8);
    pad.setPointerCapture?.(e.pointerId);
    moveAt(e);
  };
  pad.onpointermove = (e) => { if (active) moveAt(e); };
  const closeModal = () => {
    if (!fxLatch) audio.setPerfFx(def.key, false);
    modal.classList.add('hidden');
    renderFxView();
  };
  const stopDrag = (e) => {
    if (!active) return;
    active = false;
    if (e && pad.hasPointerCapture?.(e.pointerId)) pad.releasePointerCapture(e.pointerId);
    closeModal();
  };
  pad.onpointerup = stopDrag;
  pad.onpointercancel = stopDrag;
  if ($('btn-fx-xy-close')) $('btn-fx-xy-close').onclick = closeModal;
  if ($('btn-fx-xy-reset')) {
    $('btn-fx-xy-reset').onclick = () => {
      spec.reset();
      const [rx, ry] = spec.get().map((v) => clamp(v, 0, 1));
      placeDot(rx, ry);
      if (readout) readout.textContent = spec.set(rx, ry);
    };
  }
  modal.onclick = (e) => { if (e.target === modal) closeModal(); };
  modal.classList.remove('hidden');
}

function renderFxView() {
  const padGrid = $('perf-fx-grid');
  padGrid.innerHTML = '';
  PERF_FX_DEFS.forEach((def) => {
    const pad = document.createElement('button');
    pad.type = 'button';
    pad.className = `perf-fx-pad ${def.xy ? 'has-xy' : 'is-trigger'} ${audio.perfFx[def.key] ? 'active' : ''}`;
    pad.style.setProperty('--fc', def.color);
    pad.innerHTML = `<div class="perf-fx-head"><span class="perf-fx-name">${def.name}</span><span class="perf-fx-tag">${def.xy ? 'XY' : 'TRIG'}</span></div><span class="perf-fx-desc">${def.desc}</span>`;

    if (fxLatch) {
      pad.addEventListener('click', () => {
        audio.unlock();
        haptic(8);
        const next = !audio.perfFx[def.key];
        audio.setPerfFx(def.key, next);
        pad.classList.toggle('active', next);
      });
    } else {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let baseRev = state.fx.reverbMix ?? 0.28;
      let baseDly = state.fx.delayMix ?? 0.24;
      let baseFb = state.fx.delayFeedback ?? 0.44;
      let baseDcy = state.fx.reverbDecay ?? 2.3;
      let baseMod = state.fx.modMix ?? 0.38;
      let baseVnyl = state.fx.vinylAmount ?? 0;

      let holdTimer = null;
      let openedModal = false;
      const on = (e) => {
        if (e.pointerType === 'mouse') e.preventDefault();
        audio.unlock();
        haptic(10);
        dragging = true;
        openedModal = false;
        startX = e.clientX;
        startY = e.clientY;
        baseRev = state.fx.reverbMix ?? 0.28;
        baseDly = state.fx.delayMix ?? 0.24;
        baseFb = state.fx.delayFeedback ?? 0.44;
        baseDcy = state.fx.reverbDecay ?? 2.3;
        baseMod = state.fx.modMix ?? 0.38;
        baseVnyl = state.fx.vinylAmount ?? 0;
        pad.setPointerCapture?.(e.pointerId);
        audio.setPerfFx(def.key, true);
        pad.classList.add('active');
        if (def.xy) {
          holdTimer = window.setTimeout(() => {
            holdTimer = null;
            if (!fxXyPopEnabled) return;
            openedModal = true;
            dragging = false;
            haptic(18);
            openFxXyModal(def);
          }, 380);
        }
      };
      const move = (e) => {
        if (!def.xy) return;
        if (openedModal) {
          // Track the SAME finger seamlessly on the pop-up XY visual overlay
          const padEl = $('fx-xy-modal-pad');
          const dotEl = $('fx-xy-modal-dot');
          const readoutEl = $('fx-xy-modal-readout');
          const dx = (e.clientX - startX) / 140;
          const dy = (startY - e.clientY) / 140;
          const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
          const vx = clamp(0.5 + dx * 0.5, 0, 1);
          const vy = clamp(0.5 + dy * 0.5, 0, 1);
          if (dotEl) {
            dotEl.style.left = `${Math.round(vx * 100)}%`;
            dotEl.style.top = `${Math.round((1 - vy) * 100)}%`;
          }
          if (padEl) {
            padEl.style.setProperty('--accent', def.color);
          }
          if (def.key === 'lpf' && audio.perfLpf && audio.ctx) {
            const f = Math.round(120 + vx * 5800);
            const q = Number((0.7 + vy * 13).toFixed(1));
            audio.perfLpf.frequency.setTargetAtTime(f, audio.ctx.currentTime, 0.02);
            audio.perfLpf.Q.setTargetAtTime(q, audio.ctx.currentTime, 0.02);
            if (readoutEl) readoutEl.textContent = `${f}Hz · Q ${q}`;
          } else if (def.key === 'hpf' && audio.perfHpf && audio.ctx) {
            const f = Math.round(180 + vx * 8800);
            const q = Number((0.7 + vy * 11).toFixed(1));
            audio.perfHpf.frequency.setTargetAtTime(f, audio.ctx.currentTime, 0.02);
            audio.perfHpf.Q.setTargetAtTime(q, audio.ctx.currentTime, 0.02);
            if (readoutEl) readoutEl.textContent = `${f}Hz · Q ${q}`;
          } else if (def.key === 'revThrow') {
            state.fx.reverbMix = Number(vx.toFixed(2));
            state.fx.reverbDecay = Number((0.4 + vy * 4.1).toFixed(2));
            audio.updateFx(state.fx, state.bpm);
            if (readoutEl) readoutEl.textContent = `REV ${Math.round(vx * 100)}% · ${state.fx.reverbDecay.toFixed(1)}s`;
          } else if (def.key === 'dlyThrow') {
            state.fx.delayMix = Number(vx.toFixed(2));
            state.fx.delayFeedback = Number((vy * 0.85).toFixed(2));
            audio.updateFx(state.fx, state.bpm);
            if (readoutEl) readoutEl.textContent = `DLY ${Math.round(vx * 100)}% · FB ${Math.round(vy * 85)}%`;
          } else if (def.key === 'vinyl') {
            state.fx.vinylAmount = Number(vy.toFixed(2));
            audio.updateFx(state.fx, state.bpm);
            if (readoutEl) readoutEl.textContent = `VNYL ${Math.round(vy * 100)}%`;
          } else {
            state.fx.modMix = Number(vx.toFixed(2));
            state.fx.delayMix = Number(vy.toFixed(2));
            audio.updateFx(state.fx, state.bpm);
            if (readoutEl) readoutEl.textContent = `MOD ${Math.round(vx * 100)}% · DLY ${Math.round(vy * 100)}%`;
          }
          return;
        }
        if (!dragging) return;
        const dx = (e.clientX - startX) / 110;
        const dy = (startY - e.clientY) / 110;
        if (Math.abs(dx) < 0.08 && Math.abs(dy) < 0.08) return;
        if (holdTimer) { window.clearTimeout(holdTimer); holdTimer = null; }
        pad.classList.add('xy-dragging');
        const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
        if (def.key === 'lpf' && audio.perfLpf && audio.ctx) {
          const f = Math.round(clamp(480 + dy * 1200 + dx * 800, 120, 6000));
          const q = Number(clamp(4.5 + dx * 6, 0.7, 14).toFixed(1));
          audio.perfLpf.frequency.setTargetAtTime(f, audio.ctx.currentTime, 0.02);
          audio.perfLpf.Q.setTargetAtTime(q, audio.ctx.currentTime, 0.02);
          showToast(`LPF ${f}Hz · Q ${q}`);
        } else if (def.key === 'hpf' && audio.perfHpf && audio.ctx) {
          const f = Math.round(clamp(1600 + dy * 2400 + dx * 1200, 180, 9000));
          const q = Number(clamp(3.8 + dx * 5, 0.7, 12).toFixed(1));
          audio.perfHpf.frequency.setTargetAtTime(f, audio.ctx.currentTime, 0.02);
          audio.perfHpf.Q.setTargetAtTime(q, audio.ctx.currentTime, 0.02);
          showToast(`HPF ${f}Hz · Q ${q}`);
        } else if (def.key === 'revThrow') {
          state.fx.reverbMix = Number(clamp(baseRev + dx * 0.8, 0, 1).toFixed(2));
          state.fx.reverbDecay = Number(clamp(baseDcy + dy * 3, 0.4, 4.5).toFixed(2));
          audio.updateFx(state.fx, state.bpm);
          showToast(`REV ${Math.round(state.fx.reverbMix * 100)}% · ${state.fx.reverbDecay.toFixed(1)}s`);
        } else if (def.key === 'dlyThrow') {
          state.fx.delayMix = Number(clamp(baseDly + dx * 0.8, 0, 1).toFixed(2));
          state.fx.delayFeedback = Number(clamp(baseFb + dy * 0.7, 0, 0.85).toFixed(2));
          audio.updateFx(state.fx, state.bpm);
          showToast(`DLY ${Math.round(state.fx.delayMix * 100)}% · FB ${Math.round(state.fx.delayFeedback * 100)}%`);
        } else if (def.key === 'vinyl') {
          state.fx.vinylAmount = Number(clamp(baseVnyl + dy * 0.9, 0, 1).toFixed(2));
          audio.updateFx(state.fx, state.bpm);
          showToast(`VINYL ${Math.round(state.fx.vinylAmount * 100)}%`);
        } else {
          state.fx.modMix = Number(clamp(baseMod + dx * 0.8, 0, 1).toFixed(2));
          state.fx.delayMix = Number(clamp(baseDly + dy * 0.6, 0, 1).toFixed(2));
          audio.updateFx(state.fx, state.bpm);
          showToast(`${def.name} · DLY ${Math.round(state.fx.delayMix * 100)}%`);
        }
      };
      const off = (e) => {
        if (holdTimer) { window.clearTimeout(holdTimer); holdTimer = null; }
        if (openedModal) {
          openedModal = false;
          if (e && pad.hasPointerCapture?.(e.pointerId)) pad.releasePointerCapture(e.pointerId);
          $('fx-xy-modal')?.classList.add('hidden');
          if (!fxLatch && audio.perfFx[def.key]) {
            audio.setPerfFx(def.key, false);
            pad.classList.remove('active');
          }
          scheduleSave();
          return;
        }
        if (!dragging) return;
        dragging = false;
        pad.classList.remove('xy-dragging');
        if (e && pad.hasPointerCapture?.(e.pointerId)) pad.releasePointerCapture(e.pointerId);
        if (audio.perfFx[def.key]) {
          audio.setPerfFx(def.key, false);
          pad.classList.remove('active');
        }
        scheduleSave();
      };
      pad.addEventListener('pointerdown', on);
      pad.addEventListener('pointermove', move);
      pad.addEventListener('pointerup', off);
      pad.addEventListener('pointercancel', off);
    }
    padGrid.appendChild(pad);
  });

  // Reverb mode pills
  const revModes = $('reverb-mode-btns');
  revModes.innerHTML = '';
  ['room', 'spring', 'hall'].forEach((m) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn-chip ${state.fx.reverbMode === m ? 'active' : ''}`;
    b.textContent = m.toUpperCase();
    b.addEventListener('click', () => {
      state.fx.reverbMode = m;
      audio.updateFx(state.fx, state.bpm);
      scheduleSave();
      renderFxView();
    });
    revModes.appendChild(b);
  });

  renderKnobGroup($('reverb-controls'), state.fx, [
    { key: 'reverbMix', label: 'MIX', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'reverbDecay', label: 'DECAY', min: 0.4, max: 4.5, step: 0.1, fmt: (v) => `${v.toFixed(1)}s` }
  ]);

  renderKnobGroup($('delay-controls'), state.fx, [
    { key: 'delayMix', label: 'MIX', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'delayTime', label: 'TIME', min: 0.125, max: 1.0, step: 0.125, fmt: (v) => `${v} bt` },
    { key: 'delayFeedback', label: 'FDBK', min: 0, max: 0.85, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'delayFilter', label: 'TONE', min: 500, max: 6000, step: 50, fmt: (v) => `${Math.round(v)} Hz` }
  ]);

  const modModes = $('mod-mode-btns');
  modModes.innerHTML = '';
  ['off', 'flanger', 'phaser'].forEach((m) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn-chip ${state.fx.modMode === m ? 'active' : ''}`;
    b.textContent = m.toUpperCase();
    b.addEventListener('click', () => {
      state.fx.modMode = m;
      audio.updateFx(state.fx, state.bpm);
      scheduleSave();
      renderFxView();
    });
    modModes.appendChild(b);
  });

  renderKnobGroup($('mod-controls'), state.fx, [
    { key: 'modMix', label: 'MOD MIX', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'modRate', label: 'MOD RATE', min: 0.1, max: 3.0, step: 0.05, fmt: (v) => `${v.toFixed(2)} Hz` },
    { key: 'vinylAmount', label: 'VINYL SIM', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` }
  ]);
}

function renderKnobGroup(container, targetObj, defs) {
  container.innerHTML = '';
  defs.forEach((d) => {
    const val = targetObj[d.key] ?? d.min;
    const row = document.createElement('div');
    row.className = 'knob-row';
    row.innerHTML = `
      <label>${d.label} <span>${d.fmt(val)}</span></label>
      <input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${val}" />
    `;
    const input = row.querySelector('input');
    const span = row.querySelector('span');
    input.addEventListener('input', () => {
      targetObj[d.key] = Number(input.value);
      span.textContent = d.fmt(targetObj[d.key]);
      audio.updateFx(state.fx, state.bpm);
      scheduleSave();
    });
    container.appendChild(row);
  });
}

// --- MIXER ---

function renderMixer() {
  const wrap = $('mixer-channels');
  wrap.innerHTML = '';
  state.tracks.forEach((track) => {
    const ch = document.createElement('div');
    ch.className = 'mix-ch';
    ch.style.setProperty('--tc', track.color);
    ch.innerHTML = `
      <div class="mix-ch-head">
        <strong>T${track.id + 1} ${track.name}</strong>
        <span class="strip-label" data-lvl-lbl="${track.id}">${Math.round(track.level * 100)}%</span>
      </div>
      <div class="mix-meter"><div class="mix-meter-fill" id="meter-${track.id}"></div></div>
      <input type="range" min="0" max="1" step="0.01" value="${track.level}" aria-label="${track.name} volume" />
      <div class="mix-btns">
        <button type="button" class="${track.mute ? 'muted' : ''}" data-act="mute">MUTE</button>
        <button type="button" class="${track.solo ? 'soloed' : ''}" data-act="solo">SOLO</button>
      </div>
    `;
    const slider = ch.querySelector('input');
    const lbl = ch.querySelector(`[data-lvl-lbl="${track.id}"]`);
    slider.addEventListener('input', () => {
      track.level = Number(slider.value);
      lbl.textContent = `${Math.round(track.level * 100)}%`;
      scheduleSave();
    });
    ch.querySelector('[data-act="mute"]').addEventListener('click', () => {
      track.mute = !track.mute;
      scheduleSave();
      renderMixer();
      renderTrackList();
    });
    ch.querySelector('[data-act="solo"]').addEventListener('click', () => {
      track.solo = !track.solo;
      scheduleSave();
      renderMixer();
    });
    wrap.appendChild(ch);
  });

  renderKnobGroup($('master-controls'), state.fx, [
    { key: 'master', label: 'MASTER VOL', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'vinylAmount', label: 'VINYL WARMTH', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` }
  ]);

  const drumMixWrap = $('drum-mixer-lanes');
  const drumTrack = state.tracks[0];
  if (drumMixWrap && drumTrack?.isDrum) {
    drumMixWrap.innerHTML = '';
    drumTrack.lanes.forEach((lane, lIdx) => {
      const card = document.createElement('div');
      card.className = `drum-mix-ch ${lane.mute ? 'muted' : ''}`;
      card.style.setProperty('--lc', lane.color);
      const lvlPct = Math.round((lane.level ?? 0.8) * 100);
      const panVal = lane.pan ?? 0;
      const fmtPan = (v) => (Math.abs(v) < 0.04 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`);
      card.innerHTML = `
        <div class="drum-mix-head">
          <span>${lane.short}</span>
          <button type="button" class="track-mute-btn ${lane.mute ? 'muted' : ''}" data-dmute="${lIdx}">M</button>
        </div>
        <div class="knob-row">
          <label>LVL <span data-dlvl="${lIdx}">${lvlPct}%</span></label>
          <input type="range" min="0" max="1" step="0.01" value="${lane.level ?? 0.8}" data-dinput-lvl="${lIdx}" />
        </div>
        <div class="knob-row">
          <label>PAN <span data-dpan="${lIdx}">${fmtPan(panVal)}</span></label>
          <input type="range" min="-1" max="1" step="0.02" value="${panVal}" data-dinput-pan="${lIdx}" />
        </div>
      `;
      card.querySelector('[data-dmute]').addEventListener('click', () => {
        lane.mute = !lane.mute;
        scheduleSave();
        renderMixer();
        if (currentView === 'seq') renderSeqView();
      });
      card.querySelector('[data-dinput-lvl]').addEventListener('input', (e) => {
        lane.level = Number(e.target.value);
        card.querySelector(`[data-dlvl="${lIdx}"]`).textContent = `${Math.round(lane.level * 100)}%`;
        scheduleSave();
      });
      card.querySelector('[data-dinput-pan]').addEventListener('input', (e) => {
        lane.pan = Number(e.target.value);
        card.querySelector(`[data-dpan="${lIdx}"]`).textContent = fmtPan(lane.pan);
        scheduleSave();
      });
      drumMixWrap.appendChild(card);
    });
  }
}

// --- MIDI ---

function renderMidiChannelGrid() {
  const wrap = $('midi-channel-grid');
  wrap.innerHTML = '';
  state.tracks.forEach((track) => {
    const item = document.createElement('div');
    item.className = 'midi-ch-item';
    item.innerHTML = `
      <label class="toggle-label">
        <input type="checkbox" ${track.midiEnabled ? 'checked' : ''} />
        <span>T${track.id + 1} ${track.short}</span>
      </label>
      <select class="compact-select" aria-label="${track.name} MIDI channel">
        ${Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}" ${track.midiChannel === i + 1 ? 'selected' : ''}>CH ${i + 1}</option>`).join('')}
      </select>
    `;
    item.querySelector('input').addEventListener('change', (e) => {
      track.midiEnabled = e.target.checked;
      scheduleSave();
    });
    item.querySelector('select').addEventListener('change', (e) => {
      track.midiChannel = Number(e.target.value);
      scheduleSave();
    });
    wrap.appendChild(item);
  });
}

function syncMidiUI(info) {
  const pill = $('midi-pill');
  const txt = $('midi-status-text');
  const sel = $('midi-output-select');
  $('chk-midi-enable').checked = midi.enabled;
  $('chk-midi-clock').checked = midi.sendClock;

  if (!info.supported) {
    pill.textContent = 'NO MIDI';
    pill.classList.remove('on');
    txt.textContent = info.error || 'Web MIDI is not supported in this browser.';
  } else if (info.error) {
    pill.textContent = 'MIDI ERR';
    pill.classList.remove('on');
    txt.textContent = info.error;
  } else if (info.connected) {
    const count = info.outputs.length;
    txt.textContent = count
      ? `Connected. ${count} output device${count > 1 ? 's' : ''} found.`
      : 'Web MIDI active, no output devices detected yet. Plug in a MIDI device via USB.';
    pill.textContent = midi.enabled && count ? 'MIDI ON' : 'MIDI RDY';
    pill.classList.toggle('on', midi.enabled && count > 0);
  } else {
    pill.textContent = 'MIDI OFF';
    pill.classList.remove('on');
  }

  sel.innerHTML = '';
  if (!info.outputs.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No MIDI output';
    sel.appendChild(opt);
  } else {
    info.outputs.forEach((o) => {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = o.name;
      if (o.id === info.outputId) opt.selected = true;
      sel.appendChild(opt);
    });
  }
}

function switchView(view) {
  currentView = view;
  const viewsEl = document.querySelector('.views');
  if (viewsEl) viewsEl.classList.toggle('seq-docked', view === 'seq');
  document.querySelectorAll('.view').forEach((el) => el.classList.toggle('active', el.id === `view-${view}`));
  document.querySelectorAll('.tab-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === view));
  if (view === 'seq') renderSeqView();
  if (view === 'synth') renderSynthView();
  if (view === 'sample') syncSamplerPanel();
  if (view === 'keys') { renderScaleControls(); syncKeysModeForTrack(); }
  if (view === 'fx') renderFxView();
  if (view === 'mix') renderMixer();
}

function renderAll() {
  const viewsEl = document.querySelector('.views');
  if (viewsEl) viewsEl.classList.toggle('seq-docked', currentView === 'seq');
  $('bpm-val').textContent = String(state.bpm);
  $('swing-slider').value = String(state.swing || 0);
  $('swing-val').textContent = `${state.swing || 0}%`;
  $('hum-slider').value = String(state.humanize ?? 18);
  $('hum-val').textContent = `${state.humanize ?? 18}%`;
  renderPatternBar();
  renderTrackList();
  renderPageButtons();
  renderSeqView();
  renderSynthView();
  renderScaleControls();
  syncKeysModeForTrack();
  renderFxView();
  renderMixer();
  renderMidiChannelGrid();
  applyTheme();
  if ($('btn-bpm-lock')) $('btn-bpm-lock').classList.toggle('active', Boolean(state.bpmLock));
  if ($('btn-metronome')) $('btn-metronome').classList.toggle('active', Boolean(state.metronome));
  if ($('btn-shift')) $('btn-shift').classList.toggle('active', shiftActive);
  renderChainBar();
  renderSkiffKnobs();
  audio.updateFx(state.fx, state.bpm);
}

// --- Event Wiring ---

function bindEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchView(btn.dataset.view);
      renderSkiffKnobs();
    });
  });

  // Splash / Launch screen (auto fade-out after 1s, tap anywhere to skip)
  const splash = $('splash-screen');
  let splashTimer = null;
  const dismissSplash = (fromUser = false) => {
    if (!splash || splash.classList.contains('hidden-fade')) return;
    if (splashTimer) {
      window.clearTimeout(splashTimer);
      splashTimer = null;
    }
    if (fromUser) audio.unlock();
    splash.classList.add('hidden-fade');
    window.setTimeout(() => splash.classList.add('hidden'), 320);
  };
  if (splash) {
    splash.addEventListener('click', () => dismissSplash(true));
    splashTimer = window.setTimeout(() => dismissSplash(false), 1000);
  }

  // Global hold-slide-release select picker with relative XY-style tracking dot
  let activeSelectState = null;
  const moveSelectDot = (clientX, clientY) => {
    const st = activeSelectState;
    if (!st) return;
    const dist = Math.hypot(clientX - st.startX, clientY - st.startY);
    if (dist > 10) st.moved = true;
    if (!st.moved) return;
    const bodyEl = $('app-select-body');
    const dotEl = $('app-select-dot');
    if (!bodyEl || !dotEl) return;
    const rect = bodyEl.getBoundingClientRect();
    // Relative mapping from modal center so selects at top/bottom edge still reach every option!
    const x = Math.max(8, Math.min(rect.width - 8, rect.width * 0.5 + (clientX - st.startX) * 1.45));
    const y = Math.max(8, Math.min(rect.height - 8, rect.height * 0.5 + (clientY - st.startY) * 1.45));
    dotEl.style.left = `${Math.round(x)}px`;
    dotEl.style.top = `${Math.round(y)}px`;
    dotEl.classList.remove('hidden');

    const hit = document.elementFromPoint(rect.left + x, rect.top + y)?.closest('.app-select-opt');
    if (hit && st.listEl.contains(hit) && !hit.disabled) {
      const val = hit.dataset.val;
      if (val !== st.hoveredVal) {
        st.hoveredVal = val;
        haptic(5);
        st.listEl.querySelectorAll('.app-select-opt').forEach((b) => {
          b.classList.toggle('active', b === hit);
        });
      }
    }
  };
  const closeSelectModal = () => {
    const dotEl = $('app-select-dot');
    if (dotEl) dotEl.classList.add('hidden');
    activeSelectState = null;
    $('app-select-modal')?.classList.add('hidden');
  };
  const openSelectModal = (sel, pointerId = null, startX = 0, startY = 0) => {
    const modal = $('app-select-modal');
    const titleEl = $('app-select-title');
    const listEl = $('app-select-list');
    if (!modal || !listEl || !sel || sel.disabled) return;
    const rawLabel = sel.getAttribute('aria-label')
      || sel.closest('label')?.querySelector('.strip-label')?.textContent
      || 'SELECT';
    if (titleEl) titleEl.textContent = rawLabel.trim().toUpperCase();
    listEl.innerHTML = '';

    const applyChoice = (val) => {
      closeSelectModal();
      if (sel.value !== val) {
        sel.value = val;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };

    Array.from(sel.options).forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.val = opt.value;
      btn.className = `app-select-opt ${opt.value === sel.value ? 'active' : ''}`;
      btn.textContent = opt.textContent;
      if (opt.disabled) btn.disabled = true;
      btn.addEventListener('click', () => {
        haptic(6);
        applyChoice(opt.value);
      });
      listEl.appendChild(btn);
    });

    activeSelectState = {
      sel,
      modal,
      listEl,
      pointerId,
      startX,
      startY,
      hoveredVal: sel.value,
      moved: false,
      applyChoice
    };
    modal.classList.remove('hidden');
  };

  document.addEventListener('pointerdown', (e) => {
    const sel = e.target.closest('select');
    if (!sel) return;
    e.preventDefault();
    sel.blur();
    openSelectModal(sel, e.pointerId, e.clientX, e.clientY);
  }, true);
  document.addEventListener('pointermove', (e) => {
    if (!activeSelectState || activeSelectState.pointerId !== e.pointerId) return;
    e.preventDefault();
    moveSelectDot(e.clientX, e.clientY);
  }, { capture: true, passive: false });
  document.addEventListener('touchmove', (e) => {
    if (!activeSelectState || !e.touches?.length) return;
    e.preventDefault();
    moveSelectDot(e.touches[0].clientX, e.touches[0].clientY);
  }, { capture: true, passive: false });
  const finishSelectDrag = (e) => {
    if (!activeSelectState) return;
    if (e.pointerId !== undefined && activeSelectState.pointerId !== e.pointerId) return;
    const st = activeSelectState;
    st.pointerId = null;
    if (st.moved && st.hoveredVal !== null) {
      haptic(8);
      st.applyChoice(st.hoveredVal);
    } else {
      $('app-select-dot')?.classList.add('hidden');
    }
  };
  document.addEventListener('pointerup', finishSelectDrag, true);
  document.addEventListener('pointercancel', finishSelectDrag, true);
  document.addEventListener('touchend', finishSelectDrag, true);
  document.addEventListener('mousedown', (e) => {
    const sel = e.target.closest('select');
    if (!sel) return;
    e.preventDefault();
    sel.blur();
  }, true);
  if ($('btn-app-select-close')) {
    $('btn-app-select-close').addEventListener('click', closeSelectModal);
  }
  if ($('app-select-modal')) {
    $('app-select-modal').addEventListener('click', (e) => {
      if (e.target === $('app-select-modal')) closeSelectModal();
    });
  }

  // Dynamic Add / Manage Track modals (v2.0)
  document.querySelectorAll('[data-add-type]').forEach((btn) => {
    btn.addEventListener('click', () => addTrackOfType(btn.dataset.addType));
  });
  if ($('btn-add-track-close')) {
    $('btn-add-track-close').addEventListener('click', () => $('add-track-modal')?.classList.add('hidden'));
  }
  if ($('add-track-modal')) {
    $('add-track-modal').addEventListener('click', (e) => {
      if (e.target === $('add-track-modal')) $('add-track-modal').classList.add('hidden');
    });
  }
  if ($('btn-manage-track-close')) {
    $('btn-manage-track-close').addEventListener('click', () => $('manage-track-modal')?.classList.add('hidden'));
  }
  if ($('manage-track-modal')) {
    $('manage-track-modal').addEventListener('click', (e) => {
      if (e.target === $('manage-track-modal')) $('manage-track-modal').classList.add('hidden');
    });
  }
  if ($('btn-trk-rename')) {
    $('btn-trk-rename').addEventListener('click', async () => {
      const tr = state.tracks[managingTrackIdx];
      if (!tr) return;
      $('manage-track-modal')?.classList.add('hidden');
      const next = await showAppDialog({
        title: 'RENAME TRACK',
        message: 'Enter a new track name:',
        inputValue: tr.name,
        confirmText: 'SAVE'
      });
      if (!next || !next.trim()) return;
      tr.name = next.trim().slice(0, 12).toUpperCase();
      tr.short = tr.name.slice(0, 3);
      scheduleSave();
      renderAll();
      showToast(`Renamed to ${tr.name}`);
    });
  }
  if ($('btn-trk-dup')) {
    $('btn-trk-dup').addEventListener('click', () => {
      const tr = state.tracks[managingTrackIdx];
      if (!tr || state.tracks.length >= MAX_TRACKS) return;
      const clone = JSON.parse(JSON.stringify(tr));
      clone.name = `${tr.name.slice(0, 8)} 2`;
      clone.short = clone.name.slice(0, 3);
      state.tracks.splice(managingTrackIdx + 1, 0, clone);
      state.patterns.forEach((ptn) => {
        const srcSteps = ptn.tracks[managingTrackIdx];
        ptn.tracks.splice(managingTrackIdx + 1, 0, JSON.parse(JSON.stringify(srcSteps)));
      });
      reindexTracks();
      state.selectedTrack = managingTrackIdx + 1;
      applyTheme();
      scheduleSave();
      renderAll();
      $('manage-track-modal')?.classList.add('hidden');
      showToast(`Duplicated ${clone.name}`);
    });
  }
  if ($('btn-trk-delete')) {
    $('btn-trk-delete').addEventListener('click', async () => {
      const tr = state.tracks[managingTrackIdx];
      if (!tr || state.tracks.length <= 1) return;
      $('manage-track-modal')?.classList.add('hidden');
      const ok = await showAppDialog({
        title: 'DELETE TRACK',
        message: `Remove "${tr.name}" and its steps from all patterns?`,
        confirmText: 'DELETE',
        danger: true
      });
      if (!ok) return;
      state.tracks.splice(managingTrackIdx, 1);
      state.patterns.forEach((ptn) => {
        ptn.tracks.splice(managingTrackIdx, 1);
      });
      reindexTracks();
      applyTheme();
      scheduleSave();
      renderAll();
      showToast(`Deleted ${tr.name}`);
    });
  }

  // Cheat sheet modal
  if ($('btn-cheatsheet')) {
    $('btn-cheatsheet').addEventListener('click', () => $('cheatsheet-modal')?.classList.remove('hidden'));
  }
  if ($('btn-cheatsheet-close')) {
    $('btn-cheatsheet-close').addEventListener('click', () => $('cheatsheet-modal')?.classList.add('hidden'));
  }
  if ($('cheatsheet-modal')) {
    $('cheatsheet-modal').addEventListener('click', (e) => {
      if (e.target === $('cheatsheet-modal')) $('cheatsheet-modal').classList.add('hidden');
    });
  }

  // Skiff Hardware Modifier Buttons (DECK / SHIFT / BPM LOCK / THEME)
  const appShell = document.querySelector('.app-shell');
  const deckBtn = $('btn-deck-toggle');
  let deckOpen = true;
  const syncDeckUI = () => {
    if (appShell) appShell.classList.toggle('deck-collapsed', !deckOpen);
    if (deckBtn) deckBtn.classList.toggle('active', deckOpen);
  };
  syncDeckUI();
  if (deckBtn) {
    deckBtn.addEventListener('click', () => {
      deckOpen = !deckOpen;
      syncDeckUI();
      showToast(deckOpen ? 'OLED & K1–K4 deck shown' : 'Deck hidden — more play space');
    });
  }

  $('btn-shift').addEventListener('click', () => {
    shiftActive = !shiftActive;
    $('btn-shift').classList.toggle('active', shiftActive);
    renderSkiffKnobs();
    showToast(shiftActive ? 'SHIFT ON — K1-K4 secondary layer' : 'SHIFT OFF');
  });

  $('btn-bpm-lock').addEventListener('click', () => {
    state.bpmLock = !state.bpmLock;
    $('btn-bpm-lock').classList.toggle('active', state.bpmLock);
    scheduleSave();
    showToast(state.bpmLock ? 'BPM LOCKED' : 'BPM unlocked');
  });

  $('btn-theme').addEventListener('click', () => {
    const keys = Object.keys(SKIFF_THEMES);
    const nextIdx = (keys.indexOf(state.theme) + 1) % keys.length;
    state.theme = keys[nextIdx];
    applyTheme();
    scheduleSave();
    renderTrackList();
    renderSeqView();
    renderSynthView();
    renderMixer();
    renderSkiffKnobs();
    showToast(`Theme: ${SKIFF_THEMES[state.theme].label}`);
  });

  // Song / Pattern Chain & Staged Mutes
  $('btn-chain-toggle').addEventListener('click', () => {
    state.chainEnabled = !state.chainEnabled;
    if (state.chainEnabled) sequencer.chainPos = 0;
    scheduleSave();
    renderChainBar();
    showToast(state.chainEnabled ? 'SONG CHAIN ON' : 'SONG CHAIN OFF');
  });

  $('btn-chain-add').addEventListener('click', () => {
    if (!Array.isArray(state.chain)) state.chain = [];
    if (state.chain.length >= 16) {
      showToast('Max 16 chain slots');
      return;
    }
    state.chain.push(state.currentPattern);
    scheduleSave();
    renderChainBar();
  });

  $('btn-chain-clr').addEventListener('click', () => {
    state.chain = [state.currentPattern];
    sequencer.chainPos = 0;
    scheduleSave();
    renderChainBar();
    showToast('Chain reset to current pattern');
  });

  $('btn-staged-mutes').addEventListener('click', () => {
    state.stagedMutesMode = !state.stagedMutesMode;
    if (!state.stagedMutesMode) stagedMutes.clear();
    scheduleSave();
    renderChainBar();
    renderTrackList();
    showToast(state.stagedMutesMode ? 'STAGED MUTES ON (applies next bar)' : 'IMMEDIATE MUTES');
  });

  // Per-Step P-Lock controls
  const bindPLockSlider = (id, key, scale = 100) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('input', (e) => {
      const { step } = getActiveStepRef();
      if (!step.locks || typeof step.locks !== 'object') step.locks = {};
      step.locks[key] = scale === 1 ? Number(e.target.value) : Number(e.target.value) / scale;
      scheduleSave();
      renderStepEditor();
      if (getSelectedTrack().isDrum) renderDrumMatrix(getSelectedTrack());
      else renderMelodicGrid(getSelectedTrack());
    });
  };
  bindPLockSlider('plock-filter', 'filter', 100);
  bindPLockSlider('plock-decay', 'decay', 100);
  bindPLockSlider('plock-drive', 'drive', 100);
  bindPLockSlider('plock-tune', 'tune', 1);
  $('btn-plock-clear').addEventListener('click', () => {
    const { step } = getActiveStepRef();
    delete step.locks;
    scheduleSave();
    renderSeqView();
    showToast('Step P-Locks cleared');
  });

  // Cross-bar Vocal Take Recorder (T7 VOCAL inside SEQ)
  if ($('btn-vocal-rec')) {
    $('btn-vocal-rec').addEventListener('click', async () => {
      if (vocalArmPending || vocalCountInBeat > 0) {
        cancelVocalArm();
        renderVocalRecorder();
        showToast('Vocal recording cancelled');
        return;
      }
      if (vocalRecorder && vocalRecorder.state === 'recording') {
        vocalRecorder.stop();
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        showToast('Mic recording not supported in this browser');
        return;
      }
      try {
        await audio.unlock();
        vocalStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
        vocalChunks = [];
        vocalRecorder = new MediaRecorder(vocalStream);
        vocalRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) vocalChunks.push(ev.data);
        };
        vocalRecorder.onstop = async () => {
          const mime = vocalRecorder?.mimeType || 'audio/webm';
          const blob = new Blob(vocalChunks, { type: mime });
          if (vocalStream) {
            vocalStream.getTracks().forEach((t) => t.stop());
            vocalStream = null;
          }
          vocalRecorder = null;
          if (!blob.size) {
            renderVocalRecorder();
            return;
          }
          try {
            const ab = await blob.arrayBuffer();
            const buf = await audio.decodeAudio(ab);
            const id = `vocal-${Date.now().toString(36)}`;
            if (!Array.isArray(state.vocalTakes)) state.vocalTakes = [];
            const name = `Take ${state.vocalTakes.length + 1}`;
            audio.setSampleBuffer(id, buf, { name, duration: buf.duration });
            await saveSampleRecord(id, name, ab, mime);
            state.vocalTakes.push({
              id,
              name,
              duration: buf.duration,
              volume: 1.0,
              mute: false,
              offsetMs: 40,
              patternIdx: 'all',
              syncMode: 'cross'
            });
            scheduleSave();
            showToast(`Saved ${name} (${buf.duration.toFixed(2)}s)`);
          } catch (_) {
            showToast('Could not decode vocal take');
          }
          renderVocalRecorder();
        };

        if (sequencer.isPlaying) {
          vocalArmPending = true;
          renderVocalRecorder();
          showToast('Armed — waiting for next Bar 1…');
          return;
        }

        // 4-beat count-in when sequencer is stopped, then start beat + recorder together
        const beatMs = (60 / Math.max(40, state.bpm)) * 1000;
        vocalCountInBeat = 1;
        audio.playClick(true, audio.currentTime + 0.01);
        renderVocalRecorder();
        vocalCountInTimer = window.setInterval(() => {
          vocalCountInBeat += 1;
          if (vocalCountInBeat <= 4) {
            audio.playClick(false, audio.currentTime + 0.01);
            renderVocalRecorder();
            return;
          }
          window.clearInterval(vocalCountInTimer);
          vocalCountInTimer = null;
          vocalCountInBeat = 0;
          if (!sequencer.isPlaying) {
            sequencer.start();
            syncWakeLock(true);
            $('btn-play').classList.add('playing');
            $('btn-play').querySelector('.icon-play').textContent = '■';
            $('btn-play').querySelector('.label').textContent = 'STOP';
          }
          if (vocalRecorder && vocalRecorder.state === 'inactive') {
            vocalRecorder.start();
          }
          renderVocalRecorder();
          showToast('Recording vocal take (bar-synced)…');
        }, beatMs);
      } catch (_) {
        cancelVocalArm();
        showToast('Microphone permission denied');
      }
    });
  }

  if ($('btn-vocal-clr-all')) {
    $('btn-vocal-clr-all').addEventListener('click', async () => {
      if (!Array.isArray(state.vocalTakes) || !state.vocalTakes.length) return;
      const ok = await showAppDialog({
        title: 'CLEAR VOCAL TAKES',
        message: 'Delete all recorded vocal takes?',
        confirmText: 'CLEAR',
        danger: true
      });
      if (!ok) return;
      audio.stopAllVocalTakes();
      for (const tk of state.vocalTakes) {
        audio.setSampleBuffer(tk.id, null);
        try { await deleteSampleRecord(tk.id); } catch (_) {}
      }
      state.vocalTakes = [];
      scheduleSave();
      renderVocalRecorder();
      showToast('All vocal takes cleared');
    });
  }

  $('btn-play').addEventListener('click', () => {
    haptic(14);
    const playing = sequencer.toggle();
    if (!playing) {
      cancelVocalArm();
      audio.stopAllVocalTakes();
      if (vocalRecorder && vocalRecorder.state === 'recording') vocalRecorder.stop();
      renderVocalRecorder();
    }
    syncWakeLock(playing);
    $('btn-play').classList.toggle('playing', playing);
    $('btn-play').querySelector('.icon-play').textContent = playing ? '■' : '▶';
    $('btn-play').querySelector('.label').textContent = playing ? 'STOP' : 'PLAY';
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && sequencer.isPlaying) {
      syncWakeLock(true);
    }
  });

  $('btn-rec').addEventListener('click', () => {
    isRecording = !isRecording;
    $('btn-rec').classList.toggle('recording', isRecording);
    showToast(isRecording ? 'REC armed — play keys/pads to overdub' : 'REC off');
  });

  const setBpm = (val) => {
    if (state.bpmLock) {
      showToast('BPM is LOCKED');
      return;
    }
    state.bpm = Math.max(40, Math.min(240, Math.round(val)));
    $('bpm-val').textContent = String(state.bpm);
    audio.updateFx(state.fx, state.bpm);
    scheduleSave();
  };
  $('btn-bpm-dec').addEventListener('click', () => setBpm(state.bpm - 1));
  $('btn-bpm-inc').addEventListener('click', () => setBpm(state.bpm + 1));
  $('btn-tap').addEventListener('click', () => {
    const now = performance.now();
    if (tapTimes.length && now - tapTimes[tapTimes.length - 1] > 2000) tapTimes = [];
    tapTimes.push(now);
    if (tapTimes.length > 4) tapTimes.shift();
    if (tapTimes.length >= 2) {
      let sum = 0;
      for (let i = 1; i < tapTimes.length; i++) sum += tapTimes[i] - tapTimes[i - 1];
      setBpm(60000 / (sum / (tapTimes.length - 1)));
    }
  });

  if ($('btn-metronome')) {
    $('btn-metronome').addEventListener('click', () => {
      audio.unlock();
      state.metronome = !state.metronome;
      $('btn-metronome').classList.toggle('active', state.metronome);
      if (state.metronome) audio.playClick(true);
      scheduleSave();
      showToast(state.metronome ? 'METRONOME ON' : 'METRONOME OFF');
    });
  }

  $('swing-slider').addEventListener('input', (e) => {
    state.swing = Number(e.target.value);
    $('swing-val').textContent = `${state.swing}%`;
    scheduleSave();
  });

  $('hum-slider').addEventListener('input', (e) => {
    state.humanize = Number(e.target.value);
    $('hum-val').textContent = `${state.humanize}%`;
    scheduleSave();
  });

  $('pattern-length').addEventListener('change', (e) => {
    getCurrentPattern().length = Number(e.target.value);
    currentPage = 0;
    scheduleSave();
    renderPageButtons();
    renderSeqView();
  });

  // Undo / Redo & Pattern Copy / Paste
  if ($('btn-seq-undo')) $('btn-seq-undo').addEventListener('click', applyUndo);
  if ($('btn-seq-redo')) $('btn-seq-redo').addEventListener('click', applyRedo);
  if ($('btn-ptn-copy')) {
    $('btn-ptn-copy').addEventListener('click', () => {
      copiedPattern = JSON.stringify(getCurrentPattern());
      showToast(`Copied pattern ${PATTERN_NAMES[state.currentPattern] || state.currentPattern + 1}`);
    });
  }
  if ($('btn-ptn-paste')) {
    $('btn-ptn-paste').addEventListener('click', () => {
      if (!copiedPattern) {
        showToast('Copy a pattern first');
        return;
      }
      pushUndo();
      state.patterns[state.currentPattern] = JSON.parse(copiedPattern);
      scheduleSave();
      renderPatternBar();
      renderPageButtons();
      renderSeqView();
      showToast(`Pasted into ${PATTERN_NAMES[state.currentPattern] || state.currentPattern + 1}`);
    });
  }

  // Copy current 16-step page to next page (P1->P2, etc.)
  if ($('btn-page-copy-next')) {
    $('btn-page-copy-next').addEventListener('click', () => {
      const ptn = getCurrentPattern();
      const pages = Math.max(1, Math.ceil((ptn.length || 16) / 16));
      if (pages <= 1) return;
      const track = getSelectedTrack();
      const srcStart = currentPage * 16;
      const dstPage = (currentPage + 1) % pages;
      const dstStart = dstPage * 16;
      pushUndo();
      if (track.isDrum) {
        ptn.tracks[track.id].forEach((laneSteps) => {
          for (let i = 0; i < 16; i++) {
            const s = laneSteps[srcStart + i];
            laneSteps[dstStart + i] = s ? JSON.parse(JSON.stringify(s)) : createStep(false, 36, 0.85, 100);
          }
        });
      } else {
        const steps = ptn.tracks[track.id];
        for (let i = 0; i < 16; i++) {
          const s = steps[srcStart + i];
          steps[dstStart + i] = s ? JSON.parse(JSON.stringify(s)) : createStep(false, track.defaultNote, 0.85, 100);
        }
      }
      const fromP = currentPage + 1;
      currentPage = dstPage;
      selectedStepIdx = dstStart;
      scheduleSave();
      renderPageButtons();
      renderSeqView();
      renderPatternBar();
      showToast(`Copied P${fromP} → P${dstPage + 1}`);
    });
  }

  // Whole-track octave transpose in SEQ -> ACT
  const transposeTrackOct = (deltaSemis) => {
    const track = getSelectedTrack();
    if (track.isDrum) return;
    const steps = getCurrentPattern().tracks[track.id];
    pushUndo();
    steps.forEach((s) => {
      if (!s) return;
      s.note = Math.max(24, Math.min(96, (s.note ?? track.defaultNote) + deltaSemis));
      if (Array.isArray(s.notes) && s.notes.length) {
        s.notes = s.notes.map((n) => Math.max(24, Math.min(96, n + deltaSemis)));
      }
    });
    track.defaultNote = Math.max(24, Math.min(96, (track.defaultNote ?? 48) + deltaSemis));
    scheduleSave();
    renderSeqView();
    showToast(`${track.name} ${deltaSemis > 0 ? '+1' : '-1'} OCT`);
  };
  if ($('btn-track-oct-down')) $('btn-track-oct-down').addEventListener('click', () => transposeTrackOct(-12));
  if ($('btn-track-oct-up')) $('btn-track-oct-up').addEventListener('click', () => transposeTrackOct(12));

  // Sequencer quick actions
  $('btn-seq-clear').addEventListener('click', () => {
    pushUndo();
    const track = getSelectedTrack();
    if (track.isDrum) {
      const lIdx = track.selectedLane || 0;
      getCurrentPattern().tracks[track.id][lIdx].forEach((s) => { s.active = false; });
      showToast(`Cleared ${track.lanes[lIdx].label}`);
    } else {
      getCurrentPattern().tracks[track.id].forEach((s) => { s.active = false; });
      showToast(`Cleared ${track.name}`);
    }
    scheduleSave();
    renderSeqView();
    renderPatternBar();
  });

  if ($('btn-seq-clear-all')) {
    $('btn-seq-clear-all').addEventListener('click', () => {
      pushUndo();
      const track = getSelectedTrack();
      if (track.isDrum) {
        getCurrentPattern().tracks[track.id].forEach((laneSteps) => {
          laneSteps.forEach((s) => { s.active = false; });
        });
        showToast('Cleared ALL 6 drum lanes');
      } else {
        getCurrentPattern().tracks[track.id].forEach((s) => { s.active = false; });
        showToast(`Cleared ALL steps on ${track.name}`);
      }
      scheduleSave();
      renderSeqView();
      renderPatternBar();
    });
  }

  $('btn-seq-fill').addEventListener('click', () => {
    pushUndo();
    const track = getSelectedTrack();
    const start = currentPage * 16;
    if (track.isDrum) {
      const lIdx = track.selectedLane || 0;
      const lane = track.lanes[lIdx];
      const steps = getCurrentPattern().tracks[track.id][lIdx];
      const density = lane.key === 'ch' ? 2 : 4;
      for (let i = 0; i < 16; i++) {
        steps[start + i].active = (i % density === 0);
        steps[start + i].note = lane.note;
        steps[start + i].velocity = i % 4 === 0 ? 0.9 : 0.62;
      }
    } else {
      const steps = getCurrentPattern().tracks[track.id];
      for (let i = 0; i < 16; i++) {
        steps[start + i].active = (i % 4 === 0);
        steps[start + i].note = track.defaultNote;
        steps[start + i].velocity = i === 0 ? 0.9 : 0.72;
      }
    }
    scheduleSave();
    renderSeqView();
    renderPatternBar();
  });

  $('btn-seq-rand').addEventListener('click', () => {
    pushUndo();
    const track = getSelectedTrack();
    const start = currentPage * 16;
    if (track.isDrum) {
      const lIdx = track.selectedLane || 0;
      const lane = track.lanes[lIdx];
      const steps = getCurrentPattern().tracks[track.id][lIdx];
      const chance = lane.key === 'ch' ? 0.58 : lane.key === 'kick' ? 0.3 : 0.25;
      for (let i = 0; i < 16; i++) {
        steps[start + i].active = Math.random() < chance;
        steps[start + i].velocity = 0.52 + Math.random() * 0.44;
        steps[start + i].prob = Math.random() < 0.2 ? 75 : 100;
      }
      showToast(`Randomized ${lane.label}`);
    } else {
      const steps = getCurrentPattern().tracks[track.id];
      const { root, type, octave } = state.scale;
      const intervals = SCALES[type]?.intervals || SCALES.minor.intervals;
      for (let i = 0; i < 16; i++) {
        const s = steps[start + i];
        s.active = Math.random() < 0.34;
        s.velocity = 0.52 + Math.random() * 0.44;
        s.prob = Math.random() < 0.25 ? 75 : 100;
        const iv = intervals[Math.floor(Math.random() * intervals.length)];
        s.note = (octave + 1) * 12 + root + iv;
      }
      showToast(`Randomized ${track.name}`);
    }
    scheduleSave();
    renderSeqView();
    renderPatternBar();
  });

  // Step Editor
  $('btn-step-edit-toggle').addEventListener('click', () => {
    const { step } = getActiveStepRef();
    step.active = !step.active;
    scheduleSave();
    renderSeqView();
    renderPatternBar();
  });

  // OLED display mode switch
  $('oled-bezel').addEventListener('click', () => {
    const m = display.cycleMode();
    showToast(`Display: ${m}`);
  });

  // One-tap Note Octave +/- & Chord Add & Ratchet & Arp controls
  if ($('btn-chord-add-mode')) {
    $('btn-chord-add-mode').addEventListener('click', () => {
      chordAddMode = !chordAddMode;
      $('btn-chord-add-mode').classList.toggle('active', chordAddMode);
      showToast(chordAddMode ? 'CHORD ADD ON — tap notes to stack' : 'Single note replace mode');
    });
  }

  // Ribbon tab bar (MS Word style extensible menu)
  document.querySelectorAll('.ribbon-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.ribbon;
      if (target === activeRibbonTab) {
        ribbonCollapsed = !ribbonCollapsed;
      } else {
        activeRibbonTab = target;
        ribbonCollapsed = false;
      }
      syncRibbonUI();
    });
  });

  if ($('btn-ribbon-collapse')) {
    $('btn-ribbon-collapse').addEventListener('click', () => {
      ribbonCollapsed = !ribbonCollapsed;
      syncRibbonUI();
    });
  }

  if ($('btn-open-sound-modal')) {
    $('btn-open-sound-modal').addEventListener('click', () => openPresetPickerModal());
  }

  if ($('engine-select')) {
    $('engine-select').addEventListener('change', (e) => {
      const track = getSelectedTrack();
      if (track.isDrum) return;
      track.engine = e.target.value;
      if (track.engine === 'sampler' && typeof track.sampleRoot !== 'number') {
        track.sampleRoot = 60;
      }
      scheduleSave();
      syncSamplerPanel();
      if (track.engine !== 'sampler' || audio.getSampleBuffer(getSampleKeyForTrack(track))) {
        playLiveNote(track, track.defaultNote, 0.85, false);
      } else {
        showToast('Import an audio file or tap ● REC');
      }
    });
  }

  // Sampler Lab controls (Shared Library / Import / Mic Rec / DSP / Trim / Mode / Fades / ADSR)
  const storeDecodedSample = async (name, arrayBuffer, mimeType, mapToCurrent = true) => {
    audio.unlock();
    const id = createSampleId();
    const buf = await audio.decodeAudio(arrayBuffer);
    audio.setSampleBuffer(id, buf, { name, duration: buf.duration });
    await saveSampleRecord(id, name, arrayBuffer, mimeType);
    sampleLibRecords.unshift({ id, name, bytes: arrayBuffer.byteLength || 0, duration: buf.duration });
    if (mapToCurrent) {
      const track = getSelectedTrack();
      const targetObj = getTargetSoundParams(track);
      targetObj.sampleId = id;
      targetObj.sampleName = name;
      if (!track.isDrum) {
        track.engine = 'sampler';
        const detected = detectRootMidi(buf);
        if (detected !== null) {
          track.sampleRoot = detected;
        } else if (typeof track.sampleRoot !== 'number') {
          track.sampleRoot = 60;
        }
        if (!targetObj.sampleMode) targetObj.sampleMode = 'gate';
      } else if (!targetObj.sampleMode) {
        targetObj.sampleMode = 'oneshot';
      }
      targetObj.sampleStart = 0;
      targetObj.sampleEnd = 1;
      scheduleSave();
      syncSamplerPanel();
      if (track.isDrum) playDrumLane(track, track.selectedLane || 0, 0.92, false);
      else playLiveNote(track, track.sampleRoot ?? 60, 0.9, false);
    } else {
      syncSamplerPanel();
    }
    showToast(`Saved "${name}" (${buf.duration.toFixed(2)}s)`);
  };

  const applySampleDsp = async (fn, label) => {
    audio.unlock();
    const track = getSelectedTrack();
    const targetObj = getTargetSoundParams(track);
    const id = getActiveSampleId(track);
    const buf = audio.getSampleBuffer(id);
    if (!buf) { showToast('No active sample'); return; }
    // Save snapshot for Undo (up to 10 steps per sample)
    const stack = sampleUndoMap.get(id) || [];
    stack.push({
      buffer: buf,
      start: typeof targetObj.sampleStart === 'number' ? targetObj.sampleStart : 0,
      end: typeof targetObj.sampleEnd === 'number' ? targetObj.sampleEnd : 1
    });
    if (stack.length > 10) stack.shift();
    sampleUndoMap.set(id, stack);

    const nextBuf = fn(audio.ctx, buf);
    const wavAb = encodeAudioBufferToWav(nextBuf);
    const name = audio.getSampleMeta(id)?.name || targetObj.sampleName || 'Sample';
    audio.setSampleBuffer(id, nextBuf, { name, duration: nextBuf.duration });
    await saveSampleRecord(id, name, wavAb, 'audio/wav');
    const rec = sampleLibRecords.find((r) => r.id === id);
    if (rec) { rec.bytes = wavAb.byteLength; rec.duration = nextBuf.duration; }
    if (label === 'Cropped') {
      targetObj.sampleStart = 0;
      targetObj.sampleEnd = 1;
    }
    scheduleSave();
    syncSamplerPanel();
    if (track.isDrum) playDrumLane(track, track.selectedLane || 0, 0.9, false);
    else playLiveNote(track, track.sampleRoot ?? 60, 0.9, false);
    showToast(`${label}: ${name}`);
  };

  if ($('btn-sample-undo')) {
    $('btn-sample-undo').addEventListener('click', async () => {
      audio.unlock();
      const track = getSelectedTrack();
      const targetObj = getTargetSoundParams(track);
      const id = getActiveSampleId(track);
      const stack = sampleUndoMap.get(id);
      if (!stack || !stack.length) {
        showToast('Nothing to undo on this sample');
        return;
      }
      const prev = stack.pop();
      const name = audio.getSampleMeta(id)?.name || targetObj.sampleName || 'Sample';
      const wavAb = encodeAudioBufferToWav(prev.buffer);
      audio.setSampleBuffer(id, prev.buffer, { name, duration: prev.buffer.duration });
      await saveSampleRecord(id, name, wavAb, 'audio/wav');
      const rec = sampleLibRecords.find((r) => r.id === id);
      if (rec) { rec.bytes = wavAb.byteLength; rec.duration = prev.buffer.duration; }
      targetObj.sampleStart = prev.start;
      targetObj.sampleEnd = prev.end;
      scheduleSave();
      syncSamplerPanel();
      if (track.isDrum) playDrumLane(track, track.selectedLane || 0, 0.9, false);
      else playLiveNote(track, track.sampleRoot ?? 60, 0.9, false);
      showToast(`Undid edit: ${name}`);
    });
  }

  if ($('input-import-sample')) {
    $('input-import-sample').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const ab = await file.arrayBuffer();
        await storeDecodedSample(file.name.replace(/\.[^.]+$/, ''), ab, file.type || 'audio/wav', true);
      } catch (err) {
        showToast(err?.message || 'Failed to decode audio file');
      }
      e.target.value = '';
    });
  }

  if ($('btn-sample-rec')) {
    $('btn-sample-rec').addEventListener('click', async () => {
      if (micRecorder && micRecorder.state === 'recording') {
        micRecorder.stop();
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        showToast('Mic recording not supported in this browser');
        return;
      }
      try {
        audio.unlock();
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
        micChunks = [];
        micRecTarget = getActiveSampleId(getSelectedTrack());
        micRecorder = new MediaRecorder(micStream);
        micRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) micChunks.push(ev.data);
        };
        micRecorder.onstop = async () => {
          const mime = micRecorder?.mimeType || 'audio/webm';
          const blob = new Blob(micChunks, { type: mime });
          if (micStream) {
            micStream.getTracks().forEach((t) => t.stop());
            micStream = null;
          }
          micRecorder = null;
          micRecTarget = null;
          syncSamplerPanel();
          try {
            const ab = await blob.arrayBuffer();
            const label = `Mic ${new Date().toTimeString().slice(0, 8)}`;
            await storeDecodedSample(label, ab, mime, true);
          } catch (_) {
            showToast('Could not decode recorded audio');
          }
        };
        micRecorder.start();
        syncSamplerPanel();
        showToast('Recording mic... tap ■ STOP to finish');
      } catch (_) {
        showToast('Microphone permission denied');
      }
    });
  }

  if ($('sample-wave-wrap')) {
    $('sample-wave-wrap').addEventListener('click', () => {
      const track = getSelectedTrack();
      const key = getActiveSampleId(track);
      const buf = audio.getSampleBuffer(key);
      if (micRecorder && micRecorder.state === 'recording') {
        $('btn-sample-rec')?.click();
      } else if (!buf) {
        $('btn-sample-rec')?.click();
      } else {
        if (track.isDrum) playDrumLane(track, track.selectedLane || 0, 0.92, false);
        else playLiveNote(track, track.sampleRoot ?? 60, 0.9, false);
      }
    });
  }
  if ($('btn-sample-detect')) {
    $('btn-sample-detect').addEventListener('click', () => {
      const track = getSelectedTrack();
      if (track.isDrum) return;
      const buf = audio.getSampleBuffer(getActiveSampleId(track));
      if (!buf) { showToast('No active sample'); return; }
      const detected = detectRootMidi(buf);
      if (detected === null) {
        showToast('Could not detect clear pitch');
        return;
      }
      track.sampleRoot = detected;
      scheduleSave();
      syncSamplerPanel();
      showToast(`Detected root: ${midiToName(detected)}`);
    });
  }
  if ($('btn-sample-play')) {
    $('btn-sample-play').addEventListener('click', () => {
      const track = getSelectedTrack();
      if (track.isDrum) playDrumLane(track, track.selectedLane || 0, 0.92, false);
      else playLiveNote(track, track.sampleRoot ?? 60, 0.9, false);
    });
  }
  if ($('btn-sample-norm')) $('btn-sample-norm').addEventListener('click', () => applySampleDsp(normalizeAudioBuffer, 'Normalized'));
  if ($('btn-sample-denoise')) $('btn-sample-denoise').addEventListener('click', () => applySampleDsp(denoiseAudioBuffer, 'De-noised'));
  if ($('btn-sample-rev')) $('btn-sample-rev').addEventListener('click', () => applySampleDsp(reverseAudioBuffer, 'Reversed'));
  if ($('btn-sample-crop')) {
    $('btn-sample-crop').addEventListener('click', () => {
      const t = getTargetSoundParams(getSelectedTrack());
      applySampleDsp((ctx, b) => trimAudioBuffer(ctx, b, t.sampleStart ?? 0, t.sampleEnd ?? 1), 'Cropped');
    });
  }

  if ($('btn-sample-clr')) {
    $('btn-sample-clr').addEventListener('click', () => {
      const track = getSelectedTrack();
      const targetObj = getTargetSoundParams(track);
      delete targetObj.sampleId;
      delete targetObj.sampleName;
      targetObj.sampleStart = 0;
      targetObj.sampleEnd = 1;
      scheduleSave();
      syncSamplerPanel();
      showToast(track.isDrum ? 'Unmapped — reverted to synth drum' : 'Sample unmapped');
    });
  }

  if ($('sample-mode')) {
    $('sample-mode').addEventListener('change', (e) => {
      const targetObj = getTargetSoundParams(getSelectedTrack());
      targetObj.sampleMode = e.target.value;
      targetObj.sampleLoop = e.target.value === 'loop';
      scheduleSave();
      syncSamplerPanel();
    });
  }

  if ($('sample-root')) {
    $('sample-root').addEventListener('change', (e) => {
      const track = getSelectedTrack();
      if (track.isDrum) return;
      track.sampleRoot = Number(e.target.value);
      scheduleSave();
      playLiveNote(track, track.sampleRoot, 0.9, false);
    });
  }

  if ($('sample-start')) {
    $('sample-start').addEventListener('input', (e) => {
      const targetObj = getTargetSoundParams(getSelectedTrack());
      const next = Math.min(Number(e.target.value) / 100, (targetObj.sampleEnd ?? 1) - 0.05);
      targetObj.sampleStart = Math.max(0, Number(next.toFixed(2)));
      scheduleSave();
      syncSamplerPanel();
    });
  }
  if ($('sample-end')) {
    $('sample-end').addEventListener('input', (e) => {
      const targetObj = getTargetSoundParams(getSelectedTrack());
      const next = Math.max(Number(e.target.value) / 100, (targetObj.sampleStart ?? 0) + 0.05);
      targetObj.sampleEnd = Math.min(1, Number(next.toFixed(2)));
      scheduleSave();
      syncSamplerPanel();
    });
  }
  if ($('sample-gain')) {
    $('sample-gain').addEventListener('input', (e) => {
      const targetObj = getTargetSoundParams(getSelectedTrack());
      targetObj.sampleGain = Math.max(0.1, Math.min(3, Number(e.target.value) / 100));
      scheduleSave();
      syncSamplerPanel();
    });
  }
  if ($('sample-fine')) {
    $('sample-fine').addEventListener('input', (e) => {
      const targetObj = getTargetSoundParams(getSelectedTrack());
      targetObj.sampleFine = Number(e.target.value);
      scheduleSave();
      syncSamplerPanel();
    });
  }
  if ($('sample-fadein')) {
    $('sample-fadein').addEventListener('input', (e) => {
      const targetObj = getTargetSoundParams(getSelectedTrack());
      targetObj.sampleFadeIn = Number(e.target.value) / 100;
      scheduleSave();
      syncSamplerPanel();
    });
  }
  if ($('sample-fadeout')) {
    $('sample-fadeout').addEventListener('input', (e) => {
      const targetObj = getTargetSoundParams(getSelectedTrack());
      targetObj.sampleFadeOut = Number(e.target.value) / 100;
      scheduleSave();
      syncSamplerPanel();
    });
  }
  [['sample-atk', 'attack'], ['sample-dcy', 'decay'], ['sample-sus', 'sustain'], ['sample-rel', 'release']].forEach(([id, key]) => {
    if ($(id)) {
      $(id).addEventListener('input', (e) => {
        const targetObj = getTargetSoundParams(getSelectedTrack());
        targetObj[key] = Number(e.target.value) / 100;
        scheduleSave();
        syncSamplerPanel();
      });
    }
  });

  $('btn-step-oct-down').addEventListener('click', () => {
    const track = getSelectedTrack();
    if (track.isDrum) return;
    const { step } = getActiveStepRef();
    const nextNotes = getStepNotes(step, track.defaultNote).map((n) => Math.max(24, n - 12));
    step.note = nextNotes[0];
    if (nextNotes.length > 1) step.notes = nextNotes;
    step.active = true;
    rememberStepInput(track, step);
    auditionStepNotes(track, nextNotes, step.velocity || 0.85);
    scheduleSave();
    renderSeqView();
  });

  $('btn-step-oct-up').addEventListener('click', () => {
    const track = getSelectedTrack();
    if (track.isDrum) return;
    const { step } = getActiveStepRef();
    const nextNotes = getStepNotes(step, track.defaultNote).map((n) => Math.min(96, n + 12));
    step.note = nextNotes[0];
    if (nextNotes.length > 1) step.notes = nextNotes;
    step.active = true;
    rememberStepInput(track, step);
    auditionStepNotes(track, nextNotes, step.velocity || 0.85);
    scheduleSave();
    renderSeqView();
  });

  document.querySelectorAll('#step-ratchet-btns [data-ratchet]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { step } = getActiveStepRef();
      step.ratchet = Number(btn.dataset.ratchet);
      rememberStepInput(getSelectedTrack(), step);
      scheduleSave();
      renderStepEditor();
      showToast(`Ratchet: ${step.ratchet}x`);
    });
  });

  document.querySelectorAll('#step-len-btns [data-len]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { step } = getActiveStepRef();
      step.len = Number(btn.dataset.len);
      rememberStepInput(getSelectedTrack(), step);
      scheduleSave();
      renderStepEditor();
      showToast(`Gate len: ${step.len === 0.5 ? '½' : step.len} step${step.len > 1 ? 's' : ''}`);
    });
  });

  // Drum 16-Pad / 6-Lane Matrix view toggle
  if ($('btn-drum-view-toggle')) {
    $('btn-drum-view-toggle').addEventListener('click', () => {
      drumViewMode = drumViewMode === 'pads' ? 'matrix' : 'pads';
      renderSeqView();
      showToast(drumViewMode === 'pads' ? 'Drum 16-Pad mode (no scroll)' : 'Drum 6-Lane Matrix');
    });
  }

  // Vocal Timeline Recorder / Sampler Step Sequencer view toggle
  if ($('btn-vocal-view-toggle')) {
    $('btn-vocal-view-toggle').addEventListener('click', () => {
      vocalViewMode = vocalViewMode === 'rec' ? 'seq' : 'rec';
      renderSeqView();
      showToast(vocalViewMode === 'rec' ? 'Vocal Timeline Recorder' : 'T7 Vocal Sampler Step Seq');
    });
  }

  // Unified 2-tap Quick Sound Picker Modal from SEQ / SOUND / KEYS badges
  ['seq-track-badge', 'synth-track-badge', 'keys-track-badge'].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener('click', () => openPresetPickerModal());
  });
  if ($('btn-preset-picker-close')) {
    $('btn-preset-picker-close').addEventListener('click', () => $('preset-picker-modal')?.classList.add('hidden'));
  }
  if ($('preset-picker-modal')) {
    $('preset-picker-modal').addEventListener('click', (e) => {
      if (e.target === $('preset-picker-modal')) $('preset-picker-modal').classList.add('hidden');
    });
  }

  // Synth reset to current preset / kit defaults (also clears custom sample & resets trim/gain)
  if ($('btn-synth-reset')) {
    $('btn-synth-reset').addEventListener('click', async () => {
      const track = getSelectedTrack();
      const targetObj = getTargetSoundParams(track);
      const sampleKey = getSampleKeyForTrack(track);
      if (track.isDrum || track.engine === 'sampler') {
        delete targetObj.sampleId;
        delete targetObj.sampleName;
        targetObj.sampleStart = 0;
        targetObj.sampleEnd = 1;
        targetObj.sampleGain = 1;
        targetObj.sampleFine = 0;
        targetObj.sampleFadeIn = 0;
        targetObj.sampleFadeOut = 0;
        targetObj.sampleLoop = false;
        targetObj.sampleMode = track.isDrum ? 'oneshot' : 'gate';
      }
      if (track.isDrum) {
        const kitId = track.presetId || DRUM_KITS[1].id;
        applyDrumKit(track, kitId);
        playDrumLane(track, track.selectedLane || 0, 0.9, false);
        showToast(`Reset kit & cleared sample: ${track.presetName}`);
      } else {
        const pId = track.presetId || SYNTH_PRESETS[0].id;
        applySynthPreset(track, pId);
        playLiveNote(track, track.defaultNote, 0.9, false);
        showToast(`Reset sound: ${track.presetName}`);
      }
      scheduleSave();
      renderSynthView();
      renderSkiffKnobs();
    });
  }

  $('btn-arp-toggle').addEventListener('click', () => {
    const track = getSelectedTrack();
    if (track.isDrum) return;
    if (!track.arp) track.arp = { enabled: false, mode: 'up', octaves: 1, rate: 2 };
    track.arp.enabled = !track.arp.enabled;
    scheduleSave();
    renderArpBar(track);
    showToast(track.arp.enabled ? 'Arpeggiator ON' : 'Arpeggiator OFF');
  });
  $('arp-mode').addEventListener('change', (e) => {
    const track = getSelectedTrack();
    if (!track.arp) return;
    track.arp.mode = e.target.value;
    scheduleSave();
  });
  $('arp-oct').addEventListener('change', (e) => {
    const track = getSelectedTrack();
    if (!track.arp) return;
    track.arp.octaves = Number(e.target.value);
    scheduleSave();
  });
  $('arp-rate').addEventListener('change', (e) => {
    const track = getSelectedTrack();
    if (!track.arp) return;
    track.arp.rate = Number(e.target.value);
    scheduleSave();
  });

  $('btn-gen-arp').addEventListener('click', () => {
    const track = getSelectedTrack();
    if (track.isDrum) return;
    if (!track.arp) track.arp = { enabled: false, mode: 'up', octaves: 1, rate: 2 };
    const { root, type, octave } = state.scale;
    const intervals = SCALES[type]?.intervals || SCALES.minor.intervals;
    const baseOct = track.engine === 'bass' ? Math.max(2, octave - 1) : octave;
    const degs = [0, 2, 4, 6];
    let pool = [];
    for (let o = 0; o < (track.arp.octaves === 2 ? 2 : 1); o++) {
      degs.forEach((d) => {
        const iv = intervals[d % intervals.length] + Math.floor(d / intervals.length) * 12;
        pool.push((baseOct + 1 + o) * 12 + root + iv);
      });
    }
    if (track.arp.mode === 'down') pool = [...pool].reverse();
    else if (track.arp.mode === 'updown' && pool.length > 2) pool = [...pool, ...pool.slice(1, -1).reverse()];
    else if (track.arp.mode === 'random') pool = [...pool].sort(() => Math.random() - 0.5);

    const start = currentPage * 16;
    const steps = getCurrentPattern().tracks[track.id];
    for (let i = 0; i < 16; i++) {
      const note = pool[i % pool.length];
      steps[start + i] = createStep(true, note, i % 4 === 0 ? 0.88 : 0.66, 100, 1);
    }
    scheduleSave();
    renderSeqView();
    renderPatternBar();
    showToast(`Generated ${track.arp.mode.toUpperCase()} arp`);
  });

  $('step-vel').addEventListener('input', (e) => {
    const { step } = getActiveStepRef();
    step.velocity = Number(e.target.value) / 100;
    rememberStepInput(getSelectedTrack(), step);
    $('step-vel-val').textContent = `${Math.round(step.velocity * 100)}%`;
    scheduleSave();
    renderSeqView();
  });

  $('step-prob').addEventListener('input', (e) => {
    const { step } = getActiveStepRef();
    step.prob = Number(e.target.value);
    rememberStepInput(getSelectedTrack(), step);
    $('step-prob-val').textContent = `${step.prob}%`;
    scheduleSave();
    renderSeqView();
  });

  // Synth audition
  $('btn-audition').addEventListener('click', () => {
    const track = getSelectedTrack();
    if (track.isDrum) playDrumLane(track, track.selectedLane || 0, 0.92, false);
    else playLiveNote(track, track.defaultNote, 0.9, false);
  });

  // Dual keyboard toolbar & per-row octave arrows
  if ($('btn-piano-gliss')) {
    $('btn-piano-gliss').addEventListener('click', () => {
      pianoGlissEnabled = !pianoGlissEnabled;
      $('btn-piano-gliss').textContent = pianoGlissEnabled ? 'GLISS' : 'PLAY';
      $('btn-piano-gliss').classList.toggle('active', pianoGlissEnabled);
      renderKeyboard();
      showToast(pianoGlissEnabled ? 'GLISS ON — slide across keys' : 'PLAY mode — tap notes/chords');
    });
  }
  $('btn-touch-mono').addEventListener('click', () => {
    touchMono = !touchMono;
    $('btn-touch-mono').textContent = touchMono ? 'MONO' : 'POLY';
    $('btn-touch-mono').classList.toggle('active', touchMono);
    showToast(touchMono ? 'Mono touch mode' : 'Poly chord mode');
  });
  $('btn-touch-vel').addEventListener('click', () => {
    touchVelEnabled = !touchVelEnabled;
    $('btn-touch-vel').classList.toggle('active', touchVelEnabled);
    showToast(touchVelEnabled ? 'Touch Y velocity ON' : 'Fixed velocity ON');
  });
  $('btn-scale-glow').addEventListener('click', () => {
    scaleGlowEnabled = !scaleGlowEnabled;
    $('btn-scale-glow').classList.toggle('active', scaleGlowEnabled);
    renderKeyboard();
    if (currentView === 'seq') renderStepEditor();
  });
  if ($('btn-piano-arp')) {
    $('btn-piano-arp').addEventListener('click', () => {
      liveArpEnabled = !liveArpEnabled;
      $('btn-piano-arp').classList.toggle('active', liveArpEnabled);
      if (!liveArpEnabled) {
        stopLiveArp();
        liveArpHeld.clear();
      } else {
        audio.allNotesOff(0.06);
      }
      syncKeysArpBar();
      showToast(liveArpEnabled ? 'KEYS ARP ON — hold notes/chord' : 'KEYS ARP OFF');
    });
  }
  if ($('keys-chord-select')) {
    $('keys-chord-select').addEventListener('change', (e) => {
      keysChordId = e.target.value;
      const v = CHORD_VOICINGS.find((c) => c.id === keysChordId);
      showToast(keysChordId === 'single' ? 'Single note mode' : `One-tap chord: ${v?.label || keysChordId}`);
    });
  }
  if ($('keys-arp-mode')) {
    $('keys-arp-mode').addEventListener('change', (e) => {
      const track = getSelectedTrack();
      if (track.isDrum) return;
      if (!track.arp) track.arp = { enabled: false, mode: 'up', octaves: 1, rate: 2 };
      track.arp.mode = e.target.value;
      scheduleSave();
      renderArpBar(track);
    });
  }
  if ($('keys-arp-oct')) {
    $('keys-arp-oct').addEventListener('change', (e) => {
      const track = getSelectedTrack();
      if (track.isDrum) return;
      if (!track.arp) track.arp = { enabled: false, mode: 'up', octaves: 1, rate: 2 };
      track.arp.octaves = Number(e.target.value);
      scheduleSave();
      renderArpBar(track);
    });
  }
  if ($('keys-arp-rate')) {
    $('keys-arp-rate').addEventListener('change', (e) => {
      const track = getSelectedTrack();
      if (track.isDrum) return;
      if (!track.arp) track.arp = { enabled: false, mode: 'up', octaves: 1, rate: 2 };
      track.arp.rate = Number(e.target.value);
      scheduleSave();
      renderArpBar(track);
      if (liveArpEnabled && liveArpHeld.size > 0) {
        stopLiveArp();
        startLiveArp();
      }
    });
  }
  $('btn-piano-hold').addEventListener('click', () => {
    pianoHold = !pianoHold;
    $('btn-piano-hold').classList.toggle('active', pianoHold);
    if (!pianoHold) {
      document.querySelectorAll('.piano-key.pressed').forEach((el) => el.classList.remove('pressed'));
      audio.allNotesOff(0.18);
      liveArpHeld.clear();
      stopLiveArp();
    }
  });

  const syncScale = () => {
    scheduleSave();
    renderScaleControls();
    renderKeyboard();
    if (currentView === 'seq') renderStepEditor();
  };
  $('scale-root').addEventListener('change', (e) => {
    state.scale.root = Number(e.target.value);
    syncScale();
  });
  $('scale-type').addEventListener('change', (e) => {
    state.scale.type = e.target.value;
    syncScale();
  });
  if ($('seq-scale-root')) {
    $('seq-scale-root').addEventListener('change', (e) => {
      state.scale.root = Number(e.target.value);
      syncScale();
    });
  }
  if ($('seq-scale-type')) {
    $('seq-scale-type').addEventListener('change', (e) => {
      state.scale.type = e.target.value;
      syncScale();
    });
  }

  if ($('seq-chord-select')) {
    $('seq-chord-select').value = seqChordMode;
    $('seq-chord-select').addEventListener('change', (e) => {
      seqChordMode = e.target.value;
      showToast(seqChordMode === 'single' ? 'SEQ: single note' : `SEQ locked: ${seqChordMode === 'scale-7th' ? 'AUTO 7TH' : 'AUTO TRIAD'}`);
    });
  }
  if ($('btn-keys-split-chord')) {
    $('btn-keys-split-chord').addEventListener('click', () => {
      keysSplitChord = !keysSplitChord;
      $('btn-keys-split-chord').classList.toggle('active', keysSplitChord);
      showToast(keysSplitChord ? 'Split: LOWER single · UPPER chord' : 'Split chord OFF');
    });
  }
  if ($('btn-keys-oct-lock')) {
    $('btn-keys-oct-lock').addEventListener('click', () => {
      keysOctLock = !keysOctLock;
      const scroller = $('keys-oct-scroller');
      if (scroller) scroller.classList.toggle('scroll-locked', keysOctLock);
      $('btn-keys-oct-lock').classList.toggle('active', keysOctLock);
      $('btn-keys-oct-lock').textContent = keysOctLock ? 'OCT LOCK' : 'SWIPE ON';
      showToast(keysOctLock ? 'Keys scroll locked — use O1–O6 rail' : 'Swipe keyboards vertically to shift octaves');
    });
  }

  // FX XY long-press pop-up toggle (ON = long-press opens centered XY pad; OFF = hold FX only)
  if ($('btn-fx-xy-open')) {
    $('btn-fx-xy-open').addEventListener('click', () => {
      fxXyPopEnabled = !fxXyPopEnabled;
      $('btn-fx-xy-open').textContent = fxXyPopEnabled ? 'XY: ON' : 'XY: OFF';
      $('btn-fx-xy-open').classList.toggle('active', fxXyPopEnabled);
      $('btn-fx-xy-open').classList.toggle('btn-accent', fxXyPopEnabled);
      haptic(8);
      showToast(fxXyPopEnabled ? 'XY pop-up ON (long-press FX pad)' : 'XY pop-up OFF (hold FX cleanly)');
    });
  }

  // FX Latch & Panic
  $('btn-fx-latch').addEventListener('click', () => {
    fxLatch = !fxLatch;
    $('btn-fx-latch').textContent = fxLatch ? 'LATCH: ON' : 'LATCH: OFF';
    $('btn-fx-latch').classList.toggle('active', fxLatch);
    renderFxView();
  });
  $('btn-fx-panic').addEventListener('click', () => {
    PERF_FX_DEFS.forEach((d) => audio.setPerfFx(d.key, false));
    state.fx.vinylAmount = 0;
    audio.allNotesOff(0.06);
    audio.updateFx(state.fx, state.bpm);
    scheduleSave();
    renderFxView();
    showToast('All live FX, vinyl & held notes cleared');
  });

  // Mixer
  if ($('btn-drum-unmute-all')) {
    $('btn-drum-unmute-all').addEventListener('click', () => {
      const drumTrack = state.tracks[0];
      if (drumTrack?.isDrum) drumTrack.lanes.forEach((l) => { l.mute = false; });
      scheduleSave();
      renderMixer();
      if (currentView === 'seq') renderSeqView();
      showToast('All drum lanes unmuted');
    });
  }
  $('btn-unmute-all').addEventListener('click', () => {
    state.tracks.forEach((t) => {
      t.mute = false;
      t.solo = false;
      if (t.isDrum) t.lanes.forEach((l) => { l.mute = false; });
    });
    scheduleSave();
    renderMixer();
    renderTrackList();
  });

  // MIDI
  midi.onChange = syncMidiUI;
  syncMidiUI({
    supported: midi.supported,
    connected: false,
    outputs: [],
    outputId: midi.outputId,
    enabled: midi.enabled,
    sendClock: midi.sendClock,
    error: ''
  });
  $('midi-pill').addEventListener('click', () => switchView('midi'));
  $('btn-midi-connect').addEventListener('click', async () => {
    const ok = await midi.connect();
    showToast(ok ? 'Web MIDI connected' : 'Web MIDI unavailable');
  });
  $('chk-midi-enable').addEventListener('change', (e) => {
    midi.enabled = e.target.checked;
    state.midi.enabled = midi.enabled;
    scheduleSave();
    midi._emit();
  });
  $('chk-midi-clock').addEventListener('change', (e) => {
    midi.sendClock = e.target.checked;
    state.midi.sendClock = midi.sendClock;
    scheduleSave();
    midi._emit();
  });
  $('midi-output-select').addEventListener('change', (e) => {
    midi.outputId = e.target.value;
    state.midi.outputId = midi.outputId;
    scheduleSave();
  });

  // Patch Export / Import & SysEx (.syx) Send
  $('btn-export-patch').addEventListener('click', () => {
    const track = getSelectedTrack();
    const blob = new Blob([JSON.stringify({ type: 'stepbox-patch', version: 2, track }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stepbox-patch-t${track.id + 1}-${(track.presetName || track.name).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${track.name} patch`);
  });

  $('input-import-patch').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const src = data.track || data;
      const track = getSelectedTrack();
      if (src.isDrum && track.isDrum && Array.isArray(src.lanes)) {
        track.lanes = src.lanes;
        track.presetName = src.presetName || 'IMPORT';
      } else if (!src.isDrum && !track.isDrum) {
        ['engine', 'presetName', 'tune', 'decay', 'filter', 'drive', 'reverb', 'delay', 'level', 'pan'].forEach((k) => {
          if (src[k] !== undefined) track[k] = src[k];
        });
      } else {
        throw new Error('Patch type does not match selected track.');
      }
      scheduleSave();
      renderSynthView();
      renderSkiffKnobs();
      showToast(`Imported patch into ${track.name}`);
    } catch (err) {
      showToast(err.message || 'Patch import failed');
    }
    e.target.value = '';
  });

  $('input-import-syx').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const ok = midi.sendSysEx(bytes);
      showToast(ok ? `Sent ${bytes.length}B SysEx to MIDI out` : 'Connect Web MIDI (with SysEx permission) to send .syx');
    } catch (_) {
      showToast('Failed to read .syx file');
    }
    e.target.value = '';
  });

  // Storage (includes IndexedDB sampler audio clips encoded as base64)
  const bufToB64 = (ab) => {
    const bytes = new Uint8Array(ab);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  };
  const b64ToBuf = (b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  };
  const clearTransientRuntime = () => {
    undoStack.length = 0;
    redoStack.length = 0;
    lastStepByTrack.clear();
    liveArpHeld.clear();
    stopLiveArp();
    audio.allNotesOff(0.06);
  };

  if ($('btn-force-update')) {
    $('btn-force-update').addEventListener('click', async () => {
      showToast('Updating StepBox…');
      try {
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
        }
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
      } catch (_) {}
      window.location.reload();
    });
  }

  if ($('btn-export-wav')) {
    $('btn-export-wav').addEventListener('click', async () => {
      const btn = $('btn-export-wav');
      btn.disabled = true;
      btn.textContent = 'RENDERING…';
      try {
        const blob = await renderProjectToWavBlob(state, audio.sampleBuffers);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const label = state.chainEnabled ? 'chain' : `ptn-${PATTERN_NAMES[state.currentPattern] || 'A'}`;
        a.href = url;
        a.download = `stepbox-${label}-${state.bpm}bpm.wav`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('Exported WAV audio');
      } catch (err) {
        showToast(err?.message || 'WAV export failed');
      } finally {
        btn.disabled = false;
        btn.textContent = 'EXPORT WAV';
      }
    });
  }

  $('btn-export-json').addEventListener('click', async () => {
    let payload;
    try {
      const parsed = JSON.parse(exportProjectJson(state));
      try {
        const recs = await loadAllSampleRecords();
        if (recs.length) {
          parsed.samples = recs.map((r) => ({
            id: r.id,
            name: r.name,
            mimeType: r.mimeType || 'audio/wav',
            dataB64: bufToB64(r.data)
          }));
        }
      } catch (_) {}
      payload = JSON.stringify(parsed, null, 2);
    } catch (_) {
      payload = exportProjectJson(state);
    }
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stepbox-project-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Project exported (with samples)');
  });

  $('input-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rawText = await file.text();
      const rawObj = JSON.parse(rawText);
      const next = parseProjectJson(rawText);
      Object.assign(state, next);
      clearTransientRuntime();
      if (Array.isArray(rawObj.samples)) {
        for (const s of rawObj.samples) {
          if (!s?.id || !s?.dataB64) continue;
          try {
            const ab = b64ToBuf(s.dataB64);
            await saveSampleRecord(s.id, s.name || 'Sample', ab, s.mimeType || 'audio/wav');
            const buf = await audio.decodeAudio(ab);
            audio.setSampleBuffer(s.id, buf, { name: s.name || 'Sample', duration: buf.duration });
          } catch (_) {}
        }
      }
      saveProject(state);
      renderAll();
      showToast(Array.isArray(rawObj.samples) && rawObj.samples.length ? 'Project & samples imported' : 'Project imported');
    } catch (err) {
      showToast(err.message || 'Import failed');
    }
    e.target.value = '';
  });

  $('btn-load-demo').addEventListener('click', () => {
    sequencer.stop();
    $('btn-play').classList.remove('playing');
    $('btn-play').querySelector('.icon-play').textContent = '▶';
    $('btn-play').querySelector('.label').textContent = 'PLAY';
    clearTransientRuntime();
    Object.assign(state, createDemoProject());
    currentPage = 0;
    selectedStepIdx = 0;
    saveProject(state);
    renderAll();
    showToast('Demo project loaded');
  });

  $('btn-reset-all').addEventListener('click', async () => {
    const ok = await showAppDialog({
      title: 'RESET PROJECT',
      message: 'Reset all patterns and settings back to the default demo project?',
      confirmText: 'RESET',
      danger: true
    });
    if (!ok) return;
    clearProjectStorage();
    sequencer.stop();
    clearTransientRuntime();
    Object.assign(state, createDemoProject());
    currentPage = 0;
    selectedStepIdx = 0;
    saveProject(state);
    renderAll();
    showToast('Project reset');
  });

  // Desktop piano keyboard shortcuts (real piano mapping)
  const pianoKeyMap = {
    a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11,
    k: 12, o: 13, l: 14, p: 15, ';': 16
  };
  const padKeys = ['a', 's', 'd', 'f', 'g', 'h'];
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      e.preventDefault();
      if (e.shiftKey) applyRedo();
      else applyUndo();
      return;
    }
    if (e.repeat || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') {
      e.preventDefault();
      $('btn-play').click();
      return;
    }
    const k = e.key.toLowerCase();
    const track = getSelectedTrack();
    if (track.isDrum) {
      const idx = padKeys.indexOf(k);
      if (idx !== -1) playDrumLane(state.tracks[0], idx, 0.9, true);
    } else if (Object.prototype.hasOwnProperty.call(pianoKeyMap, k)) {
      const base = (Math.max(1, Math.min(5, lowerOctave)) + 1) * 12;
      playLiveNote(track, base + pianoKeyMap[k], 0.85, true);
    }
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    $('install-hint').classList.remove('hidden');
  });
  $('btn-install-pwa').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $('install-hint').classList.add('hidden');
  });
}

function meterLoop() {
  audio.decayMeters();
  const shell = document.querySelector('.app-shell');
  if (!shell || !shell.classList.contains('deck-collapsed')) {
    display.draw();
  }
  if (currentView === 'mix') {
    for (let i = 0; i < state.tracks.length; i++) {
      const el = $(`meter-${i}`);
      if (el) el.style.width = `${Math.round(audio.trackLevels[i] * 100)}%`;
    }
  }
  window.requestAnimationFrame(meterLoop);
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    let swRefreshed = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (swRefreshed) return;
      swRefreshed = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    }).catch(() => {});
  });
}

renderAll();
bindEvents();
hydrateSamplesFromDb();
meterLoop();
