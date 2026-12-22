import {
  CHORD_VOICINGS,
  NOTE_NAMES,
  PATTERN_NAMES,
  SCALES,
  SKIFF_THEMES,
  SYNTH_ENGINES,
  createDemoProject,
  createStep,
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
import { Sequencer } from './sequencer.js';
import {
  clearProjectStorage,
  exportProjectJson,
  loadProject,
  parseProjectJson,
  saveProject
} from './storage.js';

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
let keysMode = 'keys';
let pianoGlissEnabled = false;
let chordAddMode = false;
let touchMono = false;
let touchVelEnabled = true;
let scaleGlowEnabled = true;
let pianoHold = false;
const activePointers = new Map();
let fxLatch = false;
let shiftActive = false;
const stagedMutes = new Map();
let saveTimer = null;
let toastTimer = null;
let deferredInstallPrompt = null;
let tapTimes = [];

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 2100);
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
  if ($('synth-track-badge')) $('synth-track-badge').textContent = badgeText;
  if ($('seq-mode-title')) $('seq-mode-title').textContent = track.isDrum ? 'DRUM MATRIX' : 'SEQUENCER';
  if ($('synth-mode-title')) $('synth-mode-title').textContent = track.isDrum ? 'KIT & LANES' : 'PRESETS & SYNTH';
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
    const targetStep = sequencer.isPlaying && sequencer.displayStep >= 0
      ? sequencer.displayStep
      : selectedStepIdx;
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
    const targetStep = sequencer.isPlaying && sequencer.displayStep >= 0
      ? sequencer.displayStep
      : selectedStepIdx;
    getCurrentPattern().tracks[track.id][targetStep] = createStep(true, note, velocity, 100);
    selectedStepIdx = targetStep;
    scheduleSave();
    renderSeqView();
    renderPatternBar();
  }
}

function applyTheme() {
  const keys = Object.keys(SKIFF_THEMES);
  const themeId = keys.includes(state.theme) ? state.theme : 'crypt';
  state.theme = themeId;
  document.documentElement.dataset.theme = themeId;
  const btn = $('btn-theme');
  if (btn) btn.textContent = SKIFF_THEMES[themeId].label;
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
  (stepIdx) => updatePlayingStepHighlight(stepIdx),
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

function renderTrackList() {
  const list = $('track-list');
  list.innerHTML = '';
  state.tracks.forEach((track, idx) => {
    const el = document.createElement('div');
    el.className = 'track-pill';
    el.style.setProperty('--tc', track.color);
    if (idx === state.selectedTrack) el.classList.add('selected');
    if (track.mute) el.classList.add('muted');
    const isStaged = stagedMutes.has(idx);
    if (isStaged) el.classList.add('staged-mute');
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');

    el.innerHTML = `
      <div class="track-pill-top">
        <span class="track-num">T${idx + 1}${track.isDrum ? ' KIT' : ''}</span>
        <button type="button" class="track-mute-btn ${track.mute ? 'muted' : ''} ${isStaged ? 'staged-mute' : ''}" data-mute="${idx}" aria-label="Mute ${track.name}">${isStaged ? '•' : 'M'}</button>
      </div>
      <div class="track-name">${track.name}</div>
    `;

    el.addEventListener('click', (e) => {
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
    });

    list.appendChild(el);
  });
  syncTrackAccent();
}

function renderPageButtons() {
  const wrap = $('page-buttons');
  wrap.innerHTML = '';
  const totalSteps = getCurrentPattern().length || 16;
  const pages = Math.max(1, Math.ceil(totalSteps / 16));
  if (currentPage >= pages) currentPage = pages - 1;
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

function renderSeqView() {
  const track = getSelectedTrack();
  syncTrackAccent();
  if (track.isDrum) {
    $('drum-matrix-wrap').classList.remove('hidden');
    $('step-grid').classList.add('hidden');
    $('step-note-row').classList.add('hidden');
    $('arp-bar').classList.add('hidden');
    $('btn-gen-arp').classList.add('hidden');
    $('edit-step-hint').textContent = 'Tap grid to toggle · Tap lane name to audition · Long-press cell to edit vel/prob/ratchet';
    renderDrumMatrix(track);
  } else {
    $('drum-matrix-wrap').classList.add('hidden');
    $('step-grid').classList.remove('hidden');
    $('step-note-row').classList.remove('hidden');
    $('arp-bar').classList.remove('hidden');
    $('btn-gen-arp').classList.remove('hidden');
    $('edit-step-hint').textContent = 'Tap pad to toggle · Tap a note below to set pitch & audition';
    renderMelodicGrid(track);
    renderArpBar(track);
  }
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
          scheduleSave();
          renderDrumMatrix(track);
          renderStepEditor();
          return;
        }
        step.active = !step.active;
        laneSteps[idx] = step;
        track.selectedLane = lIdx;
        selectedStepIdx = idx;
        if (step.active && !sequencer.isPlaying) {
          playDrumLane(track, lIdx, step.velocity || 0.85, false);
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
        scheduleSave();
        renderMelodicGrid(track);
        renderStepEditor();
        renderPatternBar();
        return;
      }
      step.active = !step.active;
      if (step.active && !sequencer.isPlaying) {
        auditionStepNotes(track, getStepNotes(step, track.defaultNote), step.velocity);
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

function renderStepEditor() {
  const track = getSelectedTrack();
  const { step, label } = getActiveStepRef();
  const stepNotes = track.isDrum ? [step.note] : getStepNotes(step, track.defaultNote);
  $('edit-step-label').textContent = `${label} (${step.active ? 'ON' : 'OFF'})`;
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
          auditionStepNotes(track, nextNotes, step.velocity || 0.82);
          scheduleSave();
          renderSeqView();
          renderPatternBar();
          if (keysMode === 'stepkeys') renderStepKeys();
        });
        chordStrip.appendChild(btn);
      });
    }

    const strip = $('step-note-strip');
    strip.innerHTML = '';
    const notes = getScaleNotes().slice(0, 14);
    notes.forEach(({ note }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `note-chip ${stepNotes.includes(note) ? 'active' : ''}`;
      btn.textContent = midiToName(note);
      btn.addEventListener('click', () => {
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
          auditionStepNotes(track, next, step.velocity || 0.82);
        } else {
          delete step.notes;
          step.note = note;
          step.active = true;
          auditionStepNotes(track, [note], step.velocity || 0.85);
        }
        scheduleSave();
        renderSeqView();
        renderPatternBar();
        if (keysMode === 'stepkeys') renderStepKeys();
      });
      strip.appendChild(btn);
    });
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
}

function renderDrumKitBrowser(track) {
  const kitGrid = $('drum-kit-grid');
  kitGrid.innerHTML = '';
  DRUM_KITS.forEach((kit) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `preset-btn ${track.presetId === kit.id ? 'active' : ''}`;
    btn.innerHTML = `<span class="preset-name">${kit.name}</span><span class="preset-meta">${kit.desc}</span>`;
    btn.addEventListener('click', () => {
      applyDrumKit(track, kit.id);
      scheduleSave();
      syncTrackAccent();
      renderDrumKitBrowser(track);
      renderParamSliders(getSelectedDrumLane(track));
      playDrumLane(track, 0, 0.9, false);
      showToast(`Kit: ${kit.name}`);
    });
    kitGrid.appendChild(btn);
  });

  const lanePicker = $('drum-lane-picker');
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
    });
    lanePicker.appendChild(btn);
  });
}

function renderSynthPresetBrowser(track) {
  const catBar = $('preset-cat-bar');
  catBar.innerHTML = '';
  const cats = [{ id: 'all', label: 'ALL' }, ...SYNTH_ENGINES];
  cats.forEach((c) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn-chip ${selectedPresetCat === c.id ? 'active' : ''}`;
    btn.textContent = c.label;
    btn.addEventListener('click', () => {
      selectedPresetCat = c.id;
      renderSynthPresetBrowser(track);
    });
    catBar.appendChild(btn);
  });

  const grid = $('synth-preset-grid');
  grid.innerHTML = '';
  const list = selectedPresetCat === 'all'
    ? SYNTH_PRESETS
    : SYNTH_PRESETS.filter((p) => p.cat === selectedPresetCat);
  list.forEach((p) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `preset-btn ${track.presetId === p.id ? 'active' : ''}`;
    btn.innerHTML = `<span class="preset-name">${p.name}</span><span class="preset-meta">${p.engine.toUpperCase()} · ${midiToName(p.note)}</span>`;
    btn.addEventListener('click', () => {
      applySynthPreset(track, p.id);
      scheduleSave();
      syncTrackAccent();
      renderSynthPresetBrowser(track);
      renderEnginePicker(track);
      renderParamSliders(track);
      playLiveNote(track, p.note, 0.85, false);
      showToast(`Preset: ${p.name}`);
    });
    grid.appendChild(btn);
  });
}

function renderEnginePicker(track) {
  const picker = $('engine-picker');
  picker.innerHTML = '';
  SYNTH_ENGINES.forEach((eng) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `engine-btn ${track.engine === eng.id ? 'active' : ''}`;
    btn.textContent = eng.label;
    btn.addEventListener('click', () => {
      track.engine = eng.id;
      scheduleSave();
      renderEnginePicker(track);
      playLiveNote(track, track.defaultNote, 0.85, false);
    });
    picker.appendChild(btn);
  });
}

function renderParamSliders(targetObj) {
  const defs = [
    { key: 'tune', label: 'TUNE', min: -12, max: 12, step: 1, fmt: (v) => `${v > 0 ? '+' : ''}${v} st` },
    { key: 'decay', label: 'DECAY', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'filter', label: 'FILTER / TONE', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'drive', label: 'DRIVE / MOD', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'reverb', label: 'REVERB SEND', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'delay', label: 'DELAY SEND', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'level', label: 'LEVEL', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'pan', label: 'PAN', min: -1, max: 1, step: 0.02, fmt: (v) => v === 0 ? 'C' : (v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`) }
  ];

  const wrap = $('synth-params');
  wrap.innerHTML = '';
  defs.forEach((d) => {
    const card = document.createElement('div');
    card.className = 'param-card';
    const val = targetObj[d.key] ?? 0;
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

function syncKeysModeForTrack() {
  const track = getSelectedTrack();
  if (track.isDrum && keysMode === 'keys') {
    keysMode = 'pads';
  }
  $('btn-mode-keys').classList.toggle('active', keysMode === 'keys');
  if ($('btn-mode-stepkeys')) $('btn-mode-stepkeys').classList.toggle('active', keysMode === 'stepkeys');
  $('btn-mode-pads').classList.toggle('active', keysMode === 'pads');
  $('keyboard-wrap').classList.toggle('hidden', keysMode !== 'keys');
  $('piano-toolbar').classList.toggle('hidden', keysMode !== 'keys');
  if ($('step-keys-wrap')) $('step-keys-wrap').classList.toggle('hidden', keysMode !== 'stepkeys');
  if ($('step-keys-note-bar')) $('step-keys-note-bar').classList.toggle('hidden', keysMode !== 'stepkeys' || Boolean(track.isDrum));
  $('live-pads-wrap').classList.toggle('hidden', keysMode !== 'pads');
  $('scale-controls').classList.toggle('hidden', keysMode !== 'keys');

  const hint = $('keys-hint');
  if (hint) {
    if (keysMode === 'stepkeys') {
      hint.innerHTML = 'FM-1 16-Step mode: Tap keys 1–16 to toggle steps · Long-press a key to select it for P-Lock / chord editing · Turn K1–K4 above to tweak sound. Desktop: <strong>1–8</strong> &amp; <strong>Q–I</strong>.';
    } else if (keysMode === 'pads') {
      hint.innerHTML = 'Tap the 6 drum pads to perform live · Turn on <strong>REC</strong> to overdub into the current pattern. Desktop: A S D F G H.';
    } else {
      hint.innerHTML = 'Scroll keys freely (or tap <strong>GLISS</strong> to slide across notes) · Tap lower on a key for higher velocity · Turn on <strong>REC</strong> to overdub. Desktop: A–K keys.';
    }
  }

  if (keysMode === 'pads') renderLivePads();
  else if (keysMode === 'stepkeys') renderStepKeys();
  else renderKeyboard();
}

function renderStepKeys() {
  const wrap = $('step-keys-wrap');
  if (!wrap) return;
  wrap.innerHTML = '';
  const track = getSelectedTrack();
  const ptn = getCurrentPattern();
  const start = currentPage * 16;
  const arr = track.isDrum ? ptn.tracks[track.id][track.selectedLane || 0] : ptn.tracks[track.id];
  const fallbackNote = track.isDrum ? track.lanes[track.selectedLane || 0].note : track.defaultNote;
  const keyLabels = ['1','2','3','4','5','6','7','8','Q','W','E','R','T','Y','U','I'];

  for (let i = 0; i < 16; i++) {
    const idx = start + i;
    const step = arr[idx] || createStep(false, fallbackNote, 0.85, 100);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.step = String(idx);
    btn.className = 'step-key-btn';
    if (i % 4 === 0) btn.classList.add('beat-start');
    if (step.active) btn.classList.add('active');
    if (idx === selectedStepIdx) btn.classList.add('selected-edit');
    if (hasStepLocks(step)) btn.classList.add('has-lock');
    if (sequencer.displayStep === idx) btn.classList.add('playing');

    const noteTxt = track.isDrum
      ? (step.active ? track.lanes[track.selectedLane || 0].short : '·')
      : (step.active ? formatStepNotes(step, track.defaultNote) : '—');
    btn.innerHTML = `
      <div class="step-key-head">
        <span>${String(idx + 1).padStart(2, '0')}</span>
        <span class="step-key-led"></span>
      </div>
      <div class="step-key-note">${noteTxt}</div>
      <div class="step-key-sub">[${keyLabels[i]}]${step.prob < 100 ? ` · ${step.prob}%` : ''}</div>
    `;

    let pressTimer = null;
    let longPressed = false;
    btn.addEventListener('pointerdown', () => {
      audio.unlock();
      longPressed = false;
      pressTimer = window.setTimeout(() => {
        longPressed = true;
        selectedStepIdx = idx;
        renderStepKeys();
        renderStepEditor();
        showToast(`Selected Step ${String(idx + 1).padStart(2, '0')}`);
      }, 320);
    });
    const cancel = () => { if (pressTimer) { window.clearTimeout(pressTimer); pressTimer = null; } };
    btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('pointercancel', cancel);
    btn.addEventListener('pointerup', () => {
      cancel();
      if (longPressed) return;
      step.active = !step.active;
      arr[idx] = step;
      selectedStepIdx = idx;
      if (step.active && !sequencer.isPlaying) {
        if (track.isDrum) playDrumLane(track, track.selectedLane || 0, step.velocity || 0.85, false);
        else auditionStepNotes(track, getStepNotes(step, track.defaultNote), step.velocity || 0.85);
      }
      scheduleSave();
      renderStepKeys();
      renderPatternBar();
    });

    wrap.appendChild(btn);
  }

  renderStepKeysNoteBar();
}

function renderStepKeysNoteBar() {
  const bar = $('step-keys-note-bar');
  if (!bar) return;
  const track = getSelectedTrack();
  bar.classList.toggle('hidden', keysMode !== 'stepkeys' || Boolean(track.isDrum));
  if (track.isDrum || keysMode !== 'stepkeys') return;

  const { step } = getActiveStepRef();
  const stepNotes = getStepNotes(step, track.defaultNote);
  if ($('sk-step-num')) $('sk-step-num').textContent = String(selectedStepIdx + 1).padStart(2, '0');
  if ($('sk-note-val')) $('sk-note-val').textContent = stepNotes.map((n) => midiToName(n)).join(' ');

  const strip = $('sk-note-strip');
  if (!strip) return;
  strip.innerHTML = '';
  getScaleNotes().slice(0, 14).forEach(({ note }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `note-chip ${stepNotes.includes(note) ? 'active' : ''}`;
    btn.textContent = midiToName(note);
    btn.addEventListener('click', () => {
      delete step.notes;
      step.note = note;
      step.active = true;
      auditionStepNotes(track, [note], step.velocity || 0.85);
      scheduleSave();
      renderStepKeys();
      renderPatternBar();
    });
    strip.appendChild(btn);
  });
}

function openPresetPickerModal() {
  const modal = $('preset-picker-modal');
  const list = $('preset-picker-list');
  const title = $('preset-picker-title');
  if (!modal || !list) return;
  const track = getSelectedTrack();
  list.innerHTML = '';
  if (title) title.textContent = track.isDrum ? 'CHOOSE DRUM KIT' : `CHOOSE ${track.name} SOUND`;

  if (track.isDrum) {
    DRUM_KITS.forEach((kit) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preset-btn ${track.presetId === kit.id ? 'active' : ''}`;
      btn.innerHTML = `<span class="preset-name">${kit.name}</span><span class="preset-meta">${kit.desc}</span>`;
      btn.addEventListener('click', () => {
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
    SYNTH_PRESETS.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preset-btn ${track.presetId === p.id ? 'active' : ''}`;
      btn.innerHTML = `<span class="preset-name">${p.name}</span><span class="preset-meta">${p.engine.toUpperCase()} · ${midiToName(p.note)}</span>`;
      btn.addEventListener('click', () => {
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
  }

  modal.classList.remove('hidden');
}

function getScaleNotes() {
  const { root, type, octave } = state.scale;
  const intervals = SCALES[type]?.intervals || SCALES.minor.intervals;
  const base = (octave + 1) * 12 + root;
  const notes = [];
  for (let oct = 0; oct < 2; oct++) {
    intervals.forEach((iv) => {
      const n = base + oct * 12 + iv;
      if (n <= 108) notes.push({ note: n, isRoot: iv === 0 });
    });
  }
  return notes.slice(0, 14);
}

function renderScaleControls() {
  const rootSel = $('scale-root');
  if (!rootSel.options.length) {
    NOTE_NAMES.forEach((name, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = name;
      rootSel.appendChild(opt);
    });
  }
  rootSel.value = String(state.scale.root);

  const typeSel = $('scale-type');
  if (!typeSel.options.length) {
    Object.entries(SCALES).forEach(([id, sc]) => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = sc.label;
      typeSel.appendChild(opt);
    });
  }
  typeSel.value = state.scale.type;
  $('oct-val').textContent = `O${state.scale.octave}`;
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

function renderKeyboard() {
  const wrap = $('keyboard-wrap');
  wrap.innerHTML = '';
  const board = document.createElement('div');
  board.className = `piano-board ${pianoGlissEnabled ? 'gliss-active' : ''}`;

  const startOctave = Math.max(1, Math.min(5, state.scale.octave));
  const whiteSemis = [0, 2, 4, 5, 7, 9, 11];
  const blackDefs = [
    { semi: 1, afterWhite: 0 },
    { semi: 3, afterWhite: 1 },
    { semi: 6, afterWhite: 3 },
    { semi: 8, afterWhite: 4 },
    { semi: 10, afterWhite: 5 }
  ];

  const totalWhites = 14; // 2 full octaves
  const keyEls = new Map();

  const triggerPianoKey = (el, clientY, pointerId) => {
    const note = Number(el.dataset.note);
    const vel = calcTouchVelocity(el, clientY);
    if (touchMono) {
      keyEls.forEach((kEl) => kEl.classList.remove('pressed'));
    }
    el.classList.add('pressed');
    if (pointerId !== undefined) activePointers.set(pointerId, el);
    playLiveNote(getSelectedTrack(), note, vel, true);
  };

  const releasePianoKey = (pointerId) => {
    const el = activePointers.get(pointerId);
    if (!el) return;
    activePointers.delete(pointerId);
    if (!pianoHold) el.classList.remove('pressed');
  };

  // White keys
  for (let oct = 0; oct < 2; oct++) {
    whiteSemis.forEach((semi, idx) => {
      const midiNote = (startOctave + 1 + oct) * 12 + semi;
      const btn = document.createElement('div');
      btn.className = 'piano-key white';
      btn.dataset.note = String(midiNote);
      btn.setAttribute('role', 'button');
      if (scaleGlowEnabled) {
        const sc = isNoteInScale(midiNote);
        if (sc.inScale) btn.classList.add('in-scale');
        if (sc.isRoot) btn.classList.add('root-note');
      }
      btn.textContent = idx === 0 ? `C${startOctave + oct}` : NOTE_NAMES[semi];
      keyEls.set(midiNote, btn);
      board.appendChild(btn);
    });
  }

  // Black keys overlaid at real piano positions
  for (let oct = 0; oct < 2; oct++) {
    blackDefs.forEach(({ semi, afterWhite }) => {
      const midiNote = (startOctave + 1 + oct) * 12 + semi;
      const leftPct = ((oct * 7 + afterWhite + 1) / totalWhites) * 100;
      const btn = document.createElement('div');
      btn.className = 'piano-key black';
      btn.dataset.note = String(midiNote);
      btn.setAttribute('role', 'button');
      btn.style.left = `${leftPct}%`;
      if (scaleGlowEnabled) {
        const sc = isNoteInScale(midiNote);
        if (sc.inScale) btn.classList.add('in-scale');
        if (sc.isRoot) btn.classList.add('root-note');
      }
      btn.textContent = NOTE_NAMES[semi];
      keyEls.set(midiNote, btn);
      board.appendChild(btn);
    });
  }

  // Touch + optional glissando slide handling on the board
  board.addEventListener('pointerdown', (e) => {
    const target = e.target.closest('.piano-key');
    if (!target) return;
    if (pianoGlissEnabled) {
      e.preventDefault();
      board.setPointerCapture?.(e.pointerId);
    }
    triggerPianoKey(target, e.clientY, e.pointerId);
  });

  board.addEventListener('pointermove', (e) => {
    if (!pianoGlissEnabled || !activePointers.has(e.pointerId)) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.piano-key');
    const prev = activePointers.get(e.pointerId);
    if (hit && hit !== prev && board.contains(hit)) {
      if (!pianoHold && prev) prev.classList.remove('pressed');
      triggerPianoKey(hit, e.clientY, e.pointerId);
    }
  });

  const endPtr = (e) => releasePianoKey(e.pointerId);
  board.addEventListener('pointerup', endPtr);
  board.addEventListener('pointercancel', endPtr);

  wrap.appendChild(board);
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
  { key: 'lpf', name: 'LPF SWEEP', desc: 'Resonant low-pass dive', color: '#f59e0b' },
  { key: 'hpf', name: 'HPF CUT', desc: 'Resonant high-pass riser', color: '#38bdf8' },
  { key: 'gate', name: 'GATE', desc: '16th trance chopper', color: '#2dd4bf' },
  { key: 'stutter', name: 'BEAT RPT', desc: 'Live 1/16 audio loop freeze', color: '#fb7185' },
  { key: 'tapestop', name: 'TAPE STOP', desc: 'Real pitch & speed brake', color: '#a78bfa' },
  { key: 'reverse', name: 'REVERSE', desc: 'Live backward audio grain', color: '#60a5fa' },
  { key: 'crush', name: 'BITCRUSH', desc: 'Lo-fi sample-rate grit', color: '#f97316' },
  { key: 'vinyl', name: 'VINYL', desc: 'Crackle & tape warmth', color: '#fbbf24' },
  { key: 'revThrow', name: 'REV THROW', desc: 'Instant hall wash', color: '#4ade80' },
  { key: 'dlyThrow', name: 'DLY THROW', desc: 'Dub echo feedback burst', color: '#f472b6' }
];

function renderFxView() {
  const padGrid = $('perf-fx-grid');
  padGrid.innerHTML = '';
  PERF_FX_DEFS.forEach((def) => {
    const pad = document.createElement('button');
    pad.type = 'button';
    pad.className = `perf-fx-pad ${audio.perfFx[def.key] ? 'active' : ''}`;
    pad.style.setProperty('--fc', def.color);
    pad.innerHTML = `<span class="perf-fx-name">${def.name}</span><span class="perf-fx-desc">${def.desc}</span>`;

    if (fxLatch) {
      pad.addEventListener('click', () => {
        audio.unlock();
        const next = !audio.perfFx[def.key];
        audio.setPerfFx(def.key, next);
        pad.classList.toggle('active', next);
      });
    } else {
      const on = (e) => {
        if (e.pointerType === 'mouse') e.preventDefault();
        audio.unlock();
        audio.setPerfFx(def.key, true);
        pad.classList.add('active');
      };
      const off = () => {
        if (!audio.perfFx[def.key]) return;
        audio.setPerfFx(def.key, false);
        pad.classList.remove('active');
      };
      pad.addEventListener('pointerdown', on);
      pad.addEventListener('pointerup', off);
      pad.addEventListener('pointerleave', off);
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
      : 'Web MIDI active, no output devices detected yet. Plug in FM-1 via USB.';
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
  document.querySelectorAll('.view').forEach((el) => el.classList.toggle('active', el.id === `view-${view}`));
  document.querySelectorAll('.tab-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === view));
  if (view === 'seq') renderSeqView();
  if (view === 'synth') renderSynthView();
  if (view === 'keys') { renderScaleControls(); syncKeysModeForTrack(); }
  if (view === 'fx') renderFxView();
  if (view === 'mix') renderMixer();
}

function renderAll() {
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

  // Skiff Hardware Modifier Buttons (DECK / SHIFT / BPM LOCK / THEME)
  const appShell = document.querySelector('.app-shell');
  const deckBtn = $('btn-deck-toggle');
  const isCompactMobile = () => window.innerWidth < 720 || window.innerHeight < 520;
  let deckOpen = !isCompactMobile();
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

  $('btn-play').addEventListener('click', () => {
    const playing = sequencer.toggle();
    $('btn-play').classList.toggle('playing', playing);
    $('btn-play').querySelector('.icon-play').textContent = playing ? '■' : '▶';
    $('btn-play').querySelector('.label').textContent = playing ? 'STOP' : 'PLAY';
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

  // Sequencer quick actions
  $('btn-seq-clear').addEventListener('click', () => {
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

  $('btn-seq-fill').addEventListener('click', () => {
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

  $('btn-step-oct-down').addEventListener('click', () => {
    const track = getSelectedTrack();
    if (track.isDrum) return;
    const { step } = getActiveStepRef();
    const nextNotes = getStepNotes(step, track.defaultNote).map((n) => Math.max(24, n - 12));
    step.note = nextNotes[0];
    if (nextNotes.length > 1) step.notes = nextNotes;
    step.active = true;
    auditionStepNotes(track, nextNotes, step.velocity || 0.85);
    scheduleSave();
    renderSeqView();
    if (keysMode === 'stepkeys') renderStepKeys();
  });

  $('btn-step-oct-up').addEventListener('click', () => {
    const track = getSelectedTrack();
    if (track.isDrum) return;
    const { step } = getActiveStepRef();
    const nextNotes = getStepNotes(step, track.defaultNote).map((n) => Math.min(96, n + 12));
    step.note = nextNotes[0];
    if (nextNotes.length > 1) step.notes = nextNotes;
    step.active = true;
    auditionStepNotes(track, nextNotes, step.velocity || 0.85);
    scheduleSave();
    renderSeqView();
    if (keysMode === 'stepkeys') renderStepKeys();
  });

  document.querySelectorAll('#step-ratchet-btns [data-ratchet]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { step } = getActiveStepRef();
      step.ratchet = Number(btn.dataset.ratchet);
      scheduleSave();
      renderStepEditor();
      showToast(`Ratchet: ${step.ratchet}x`);
    });
  });

  document.querySelectorAll('#step-len-btns [data-len]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { step } = getActiveStepRef();
      step.len = Number(btn.dataset.len);
      scheduleSave();
      renderStepEditor();
      showToast(`Gate len: ${step.len === 0.5 ? '½' : step.len} step${step.len > 1 ? 's' : ''}`);
    });
  });

  // Quick Sound Picker Modal from SEQ badge
  if ($('seq-track-badge')) {
    $('seq-track-badge').addEventListener('click', () => openPresetPickerModal());
  }
  if ($('btn-preset-picker-close')) {
    $('btn-preset-picker-close').addEventListener('click', () => $('preset-picker-modal')?.classList.add('hidden'));
  }
  if ($('preset-picker-modal')) {
    $('preset-picker-modal').addEventListener('click', (e) => {
      if (e.target === $('preset-picker-modal')) $('preset-picker-modal').classList.add('hidden');
    });
  }

  // 16-Step mode octave buttons
  if ($('btn-sk-oct-down')) {
    $('btn-sk-oct-down').addEventListener('click', () => {
      const track = getSelectedTrack();
      if (track.isDrum) return;
      const { step } = getActiveStepRef();
      const nextNotes = getStepNotes(step, track.defaultNote).map((n) => Math.max(24, n - 12));
      step.note = nextNotes[0];
      if (nextNotes.length > 1) step.notes = nextNotes;
      step.active = true;
      auditionStepNotes(track, nextNotes, step.velocity || 0.85);
      scheduleSave();
      renderStepKeys();
    });
  }
  if ($('btn-sk-oct-up')) {
    $('btn-sk-oct-up').addEventListener('click', () => {
      const track = getSelectedTrack();
      if (track.isDrum) return;
      const { step } = getActiveStepRef();
      const nextNotes = getStepNotes(step, track.defaultNote).map((n) => Math.min(96, n + 12));
      step.note = nextNotes[0];
      if (nextNotes.length > 1) step.notes = nextNotes;
      step.active = true;
      auditionStepNotes(track, nextNotes, step.velocity || 0.85);
      scheduleSave();
      renderStepKeys();
    });
  }

  // Synth reset to current preset / kit defaults
  if ($('btn-synth-reset')) {
    $('btn-synth-reset').addEventListener('click', () => {
      const track = getSelectedTrack();
      if (track.isDrum) {
        const kitId = track.presetId || DRUM_KITS[1].id;
        applyDrumKit(track, kitId);
        playDrumLane(track, track.selectedLane || 0, 0.9, false);
        showToast(`Reset kit: ${track.presetName}`);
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
    $('step-vel-val').textContent = `${Math.round(step.velocity * 100)}%`;
    scheduleSave();
    renderSeqView();
  });

  $('step-prob').addEventListener('input', (e) => {
    const { step } = getActiveStepRef();
    step.prob = Number(e.target.value);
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

  // Keys / 16 Step / Pads switch & touch piano toolbar
  $('btn-mode-keys').addEventListener('click', () => {
    keysMode = 'keys';
    syncKeysModeForTrack();
  });
  if ($('btn-mode-stepkeys')) {
    $('btn-mode-stepkeys').addEventListener('click', () => {
      keysMode = 'stepkeys';
      syncKeysModeForTrack();
    });
  }
  $('btn-mode-pads').addEventListener('click', () => {
    keysMode = 'pads';
    syncKeysModeForTrack();
  });
  if ($('btn-piano-gliss')) {
    $('btn-piano-gliss').addEventListener('click', () => {
      pianoGlissEnabled = !pianoGlissEnabled;
      $('btn-piano-gliss').textContent = pianoGlissEnabled ? 'GLISS' : 'SCROLL';
      $('btn-piano-gliss').classList.toggle('active', pianoGlissEnabled);
      renderKeyboard();
      showToast(pianoGlissEnabled ? 'GLISS ON — slide across keys' : 'SCROLL ON — swipe freely over keys');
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
  });
  $('btn-piano-hold').addEventListener('click', () => {
    pianoHold = !pianoHold;
    $('btn-piano-hold').classList.toggle('active', pianoHold);
    if (!pianoHold) {
      document.querySelectorAll('.piano-key.pressed').forEach((el) => el.classList.remove('pressed'));
    }
  });

  $('scale-root').addEventListener('change', (e) => {
    state.scale.root = Number(e.target.value);
    scheduleSave();
    renderKeyboard();
  });
  $('scale-type').addEventListener('change', (e) => {
    state.scale.type = e.target.value;
    scheduleSave();
    renderKeyboard();
  });
  $('btn-oct-down').addEventListener('click', () => {
    state.scale.octave = Math.max(1, state.scale.octave - 1);
    $('oct-val').textContent = `O${state.scale.octave}`;
    scheduleSave();
    renderKeyboard();
  });
  $('btn-oct-up').addEventListener('click', () => {
    state.scale.octave = Math.min(6, state.scale.octave + 1);
    $('oct-val').textContent = `O${state.scale.octave}`;
    scheduleSave();
    renderKeyboard();
  });

  // FX Latch & Panic
  $('btn-fx-latch').addEventListener('click', () => {
    fxLatch = !fxLatch;
    $('btn-fx-latch').textContent = fxLatch ? 'LATCH: ON' : 'LATCH: OFF';
    $('btn-fx-latch').classList.toggle('active', fxLatch);
    renderFxView();
  });
  $('btn-fx-panic').addEventListener('click', () => {
    PERF_FX_DEFS.forEach((d) => audio.setPerfFx(d.key, false));
    renderFxView();
    showToast('All live FX cleared');
  });

  // Mixer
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

  // Storage
  $('btn-export-json').addEventListener('click', () => {
    const blob = new Blob([exportProjectJson(state)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stepbox-project-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Project exported');
  });

  $('input-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const next = parseProjectJson(await file.text());
      Object.assign(state, next);
      saveProject(state);
      renderAll();
      showToast('Project imported');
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
    Object.assign(state, createDemoProject());
    currentPage = 0;
    selectedStepIdx = 0;
    saveProject(state);
    renderAll();
    showToast('Demo project loaded');
  });

  $('btn-reset-all').addEventListener('click', () => {
    if (!window.confirm('Reset all patterns and settings back to the default demo project?')) return;
    clearProjectStorage();
    sequencer.stop();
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
  const stepKeyMap = ['1','2','3','4','5','6','7','8','q','w','e','r','t','y','u','i'];
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') {
      e.preventDefault();
      $('btn-play').click();
      return;
    }
    const k = e.key.toLowerCase();
    const track = getSelectedTrack();
    if (currentView === 'keys' && keysMode === 'stepkeys') {
      const sOff = stepKeyMap.indexOf(k);
      if (sOff !== -1) {
        const idx = currentPage * 16 + sOff;
        const ptn = getCurrentPattern();
        const arr = track.isDrum ? ptn.tracks[track.id][track.selectedLane || 0] : ptn.tracks[track.id];
        const fallback = track.isDrum ? track.lanes[track.selectedLane || 0].note : track.defaultNote;
        const step = arr[idx] || createStep(false, fallback, 0.85, 100);
        step.active = !step.active;
        arr[idx] = step;
        selectedStepIdx = idx;
        if (step.active && !sequencer.isPlaying) {
          if (track.isDrum) playDrumLane(track, track.selectedLane || 0, step.velocity || 0.85, false);
          else auditionStepNotes(track, getStepNotes(step, track.defaultNote), step.velocity || 0.85);
        }
        scheduleSave();
        renderStepKeys();
        renderPatternBar();
        return;
      }
    }
    if (track.isDrum || keysMode === 'pads') {
      const idx = padKeys.indexOf(k);
      if (idx !== -1) playDrumLane(state.tracks[0], idx, 0.9, true);
    } else if (Object.prototype.hasOwnProperty.call(pianoKeyMap, k)) {
      const base = (Math.max(1, Math.min(5, state.scale.octave)) + 1) * 12;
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
  display.draw();
  if (currentView === 'mix') {
    for (let i = 0; i < 6; i++) {
      const el = $(`meter-${i}`);
      if (el) el.style.width = `${Math.round(audio.trackLevels[i] * 100)}%`;
    }
  }
  window.requestAnimationFrame(meterLoop);
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

renderAll();
bindEvents();
meterLoop();
