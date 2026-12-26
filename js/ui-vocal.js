import {
  deleteSampleRecord,
  denoiseAudioBuffer,
  drawWaveformPreview,
  encodeAudioBufferToWav,
  normalizeAudioBuffer,
  saveSampleRecord
} from './samples.js';
import { $, showAppDialog, showToast } from './ui-core.js';

let _ctx = null;
export function initVocalUI(ctx) {
  _ctx = ctx;
}

export function renderVocalRecorder() {
  const listEl = $('vocal-takes-list');
  const statusEl = $('vocal-rec-status');
  const recBtn = $('btn-vocal-rec');
  if (!listEl) return;
  const isRec = Boolean(_ctx.getVocalRecorder() && _ctx.getVocalRecorder().state === 'recording');
  const isCounting = _ctx.getVocalCountInBeat() > 0;
  const isArmed = _ctx.getVocalArmPending() || isCounting;
  if (recBtn) {
    recBtn.classList.toggle('recording', isRec || isArmed);
    recBtn.textContent = isRec ? '■ STOP' : (isArmed ? '■ CANCEL' : '● REC TAKE');
  }
  if (statusEl) {
    const count = Array.isArray(_ctx.state.vocalTakes) ? _ctx.state.vocalTakes.length : 0;
    if (isCounting) {
      statusEl.textContent = `Count-in ${_ctx.getVocalCountInBeat()}/4 — get ready…`;
    } else if (_ctx.getVocalArmPending()) {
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
  const takes = Array.isArray(_ctx.state.vocalTakes) ? _ctx.state.vocalTakes : [];
  if (!takes.length) {
    listEl.innerHTML = '<p class="hint-text">Tap <strong>● REC TAKE</strong> to record vocals synced to Bar 1. You can layer takes, nudge timing offset, or send any take <strong>→ SMPL</strong> to chop on the step grid.</p>';
    return;
  }
  const vt = _ctx.getVocalTrack();
  const ptnCount = Math.max(1, Array.isArray(_ctx.state.patterns) ? _ctx.state.patterns.length : 8);
  takes.forEach((tk) => {
    const card = document.createElement('div');
    card.className = `vocal-take-card ${tk.mute ? 'muted' : ''}`;
    const buf = _ctx.audio.getSampleBuffer(tk.id);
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
      _ctx.audio.unlock();
      if (!buf) { showToast('Take not decoded yet'); return; }
      _ctx.audio.playVocalTake(tk.id, buf, tk.volume ?? 1, vt, { offsetSec: offsetMs / 1000 });
    });
    card.querySelector('[data-vact="to-sampler"]').addEventListener('click', () => {
      if (!vt || !buf) { showToast('Take not decoded yet'); return; }
      vt.sampleId = tk.id;
      vt.sampleName = tk.name;
      vt.sampleStart = 0;
      vt.sampleEnd = 1;
      vt.sampleMode = 'gate';
      _ctx.setVocalViewMode('seq');
      _ctx.scheduleSave();
      _ctx.renderSeqView();
      _ctx.renderTrackList();
      showToast(`Loaded "${tk.name}" into T7 Sampler — ready for Step Seq & Chop`);
    });
    const runTakeDsp = async (fn, label) => {
      _ctx.audio.unlock();
      const curBuf = _ctx.audio.getSampleBuffer(tk.id);
      if (!curBuf) { showToast('Take not decoded yet'); return; }
      const nextBuf = fn(_ctx.audio.ctx, curBuf);
      const wavAb = encodeAudioBufferToWav(nextBuf);
      _ctx.audio.setSampleBuffer(tk.id, nextBuf, { name: tk.name, duration: nextBuf.duration });
      await saveSampleRecord(tk.id, tk.name, wavAb, 'audio/wav');
      tk.duration = nextBuf.duration;
      _ctx.scheduleSave();
      renderVocalRecorder();
      _ctx.audio.playVocalTake(tk.id, nextBuf, tk.volume ?? 1, vt, { offsetSec: (tk.offsetMs ?? 40) / 1000 });
      showToast(`${label}: ${tk.name}`);
    };
    card.querySelector('[data-vact="denoise"]').addEventListener('click', () => runTakeDsp(denoiseAudioBuffer, 'De-noised'));
    card.querySelector('[data-vact="norm"]').addEventListener('click', () => runTakeDsp(normalizeAudioBuffer, 'Normalized'));
    card.querySelector('[data-vact="mute"]').addEventListener('click', () => {
      tk.mute = !tk.mute;
      if (tk.mute) _ctx.audio.stopVocalTake(tk.id);
      _ctx.scheduleSave();
      renderVocalRecorder();
    });
    card.querySelector('[data-vact="vol"]').addEventListener('input', (e) => {
      tk.volume = Number(e.target.value) / 100;
      card.querySelector('[data-vact="vol-lbl"]').textContent = `${Math.round(tk.volume * 100)}%`;
      _ctx.audio.setVocalTakeVolume(tk.id, tk.volume, vt);
      drawWaveformPreview(wave, buf, 0, 1, vt?.color || '#ff4f9a', tk.volume);
      _ctx.scheduleSave();
    });
    card.querySelector('[data-vact="scope"]').addEventListener('change', (e) => {
      const val = e.target.value;
      tk.patternIdx = val === 'all' ? 'all' : Number(val);
      _ctx.scheduleSave();
    });
    card.querySelector('[data-vact="sync"]').addEventListener('click', () => {
      tk.syncMode = (tk.syncMode || 'cross') === 'cross' ? 'loop' : 'cross';
      _ctx.scheduleSave();
      renderVocalRecorder();
    });
    card.querySelector('[data-vact="offset"]').addEventListener('input', (e) => {
      tk.offsetMs = Number(e.target.value);
      card.querySelector('[data-vact="offset-lbl"]').textContent = `${tk.offsetMs}ms`;
      _ctx.scheduleSave();
    });
    card.querySelector('[data-vact="del"]').addEventListener('click', async () => {
      const ok = await showAppDialog({
        title: 'DELETE VOCAL TAKE',
        message: `Delete "${tk.name}"?`,
        confirmText: 'DELETE',
        danger: true
      });
      if (!ok) return;
      _ctx.audio.stopVocalTake(tk.id);
      _ctx.audio.setSampleBuffer(tk.id, null);
      try { await deleteSampleRecord(tk.id); } catch (_) {}
      _ctx.state.vocalTakes = _ctx.state.vocalTakes.filter((x) => x.id !== tk.id);
      _ctx.scheduleSave();
      renderVocalRecorder();
      showToast(`Deleted "${tk.name}"`);
    });

    listEl.appendChild(card);
  });
}
