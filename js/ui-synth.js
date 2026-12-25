import { SYNTH_ENGINES } from './data.js';
import { $ } from './ui-core.js';

let _ctx = null;
export function initSynthUI(ctx) {
  _ctx = ctx;
}

export function renderSynthView() {
  const track = _ctx.getSelectedTrack();
  _ctx.syncTrackAccent();
  if (track.isDrum) {
    $('drum-synth-header').classList.remove('hidden');
    $('melodic-synth-header').classList.add('hidden');
    renderDrumKitBrowser(track);
    renderParamSliders(_ctx.getSelectedDrumLane(track), () => renderDrumKitBrowser(track));
  } else {
    $('drum-synth-header').classList.add('hidden');
    $('melodic-synth-header').classList.remove('hidden');
    renderSynthPresetBrowser(track);
    renderEnginePicker(track);
    renderParamSliders(track);
  }
  _ctx.syncSamplerPanel();
}

export function renderDrumKitBrowser(track) {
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
      _ctx.playDrumLane(track, lIdx, 0.9, false);
      renderDrumKitBrowser(track);
      renderParamSliders(lane);
      _ctx.syncSamplerPanel();
    });
    lanePicker.appendChild(btn);
  });
}

export function renderSynthPresetBrowser() {
  // Presets are browsed via the unified 2-tap preview modal (follows track engine)
}

export function renderEnginePicker(track) {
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

export function renderParamSliders(targetObj) {
  const isMelodic = !_ctx.getSelectedTrack().isDrum;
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
        _ctx.scheduleSave();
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
      _ctx.scheduleSave();
    });
    wrap.appendChild(card);
  });
}
