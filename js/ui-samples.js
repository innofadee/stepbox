import { EQ_BANDS, midiToName } from './data.js';
import {
  deleteSampleRecord,
  drawWaveformPreview,
  getSampleKeyForTrack,
  loadAllSampleRecords,
  renameSampleRecord
} from './samples.js';
import { $, haptic, showAppDialog, showToast } from './ui-core.js';

let _ctx = null;
export function initSamplesUI(ctx) {
  _ctx = ctx;
}

export function getActiveSampleId(track = _ctx.getSelectedTrack()) {
  const targetObj = _ctx.getTargetSoundParams(track);
  return targetObj?.sampleId || getSampleKeyForTrack(track);
}

export function renderSampleDrumLanes(track) {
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
      _ctx.playDrumLane(track, idx, 0.9, false);
      _ctx.syncTrackAccent();
      syncSamplerPanel();
    });
    bar.appendChild(chip);
  });
}

export function renderSampleLibrary() {
  const listEl = $('sample-lib-list');
  const statsEl = $('sample-lib-stats');
  if (!listEl) return;
  const totalBytes = _ctx.getSampleLibRecords().reduce((acc, r) => acc + (r.bytes || 0), 0);
  if (statsEl) {
    statsEl.textContent = `${_ctx.getSampleLibRecords().length} clip${_ctx.getSampleLibRecords().length === 1 ? '' : 's'} · ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  listEl.innerHTML = '';
  if (!_ctx.getSampleLibRecords().length) {
    listEl.innerHTML = '<p class="hint-text">Library is empty. Tap <strong>IMPORT</strong> or <strong>● REC</strong> above to add samples.</p>';
    return;
  }

  const track = _ctx.getSelectedTrack();
  const activeKey = getActiveSampleId(track);

  _ctx.getSampleLibRecords().forEach((rec) => {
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
      _ctx.audio.unlock();
      const buf = _ctx.audio.getSampleBuffer(rec.id);
      if (!buf) { showToast('Sample not decoded yet'); return; }
      const src = _ctx.audio.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(_ctx.audio.masterGain || _ctx.audio.ctx.destination);
      src.start();
    });

    row.querySelector('[data-act="map"]').addEventListener('click', () => {
      const tr = _ctx.getSelectedTrack();
      const targetObj = _ctx.getTargetSoundParams(tr);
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
      _ctx.scheduleSave();
      syncSamplerPanel();
      if (tr.isDrum) _ctx.playDrumLane(tr, tr.selectedLane || 0, 0.9, false);
      else _ctx.playLiveNote?.(tr, tr.sampleRoot ?? 60, 0.9, false);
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
      const meta = _ctx.audio.getSampleMeta(rec.id);
      if (meta) meta.name = trimmed;
      _ctx.state.tracks.forEach((tr) => {
        if (tr.sampleId === rec.id) tr.sampleName = trimmed;
        if (tr.isDrum) tr.lanes.forEach((ln) => { if (ln.sampleId === rec.id) ln.sampleName = trimmed; });
      });
      _ctx.scheduleSave();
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
      _ctx.audio.setSampleBuffer(rec.id, null);
      try { await deleteSampleRecord(rec.id); } catch (_) {}
      _ctx.setSampleLibRecords(_ctx.getSampleLibRecords().filter((x) => x.id !== rec.id));
      _ctx.state.tracks.forEach((tr) => {
        if (tr.sampleId === rec.id) { delete tr.sampleId; delete tr.sampleName; }
        if (tr.isDrum) tr.lanes.forEach((ln) => { if (ln.sampleId === rec.id) { delete ln.sampleId; delete ln.sampleName; } });
      });
      _ctx.scheduleSave();
      syncSamplerPanel();
      showToast(`Deleted "${rec.name}"`);
    });

    listEl.appendChild(row);
  });
}

export function syncSamplerPanel() {
  const track = _ctx.getSelectedTrack();
  _ctx.syncTrackAccent();
  renderSampleDrumLanes(track);
  const targetObj = _ctx.getTargetSoundParams(track);
  const key = getActiveSampleId(track);
  const buf = _ctx.audio.getSampleBuffer(key);
  const meta = _ctx.audio.getSampleMeta(key);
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
        rootSel.appendChild(opt);
      }
    }
    Array.from(rootSel.options).forEach((opt) => {
      opt.textContent = midiToName(Number(opt.value), _ctx?.state?.scale);
    });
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
  const isRecNow = Boolean(_ctx.getMicRecorder() && _ctx.getMicRecorder().state === 'recording');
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

  // Per-track / per-sample 5-band EQ
  const eqWrap = $('sample-eq');
  if (eqWrap) {
    eqWrap.innerHTML = '';
    const fmtDb = (v) => (Math.abs(v) < 0.05 ? '0dB' : `${v > 0 ? '+' : ''}${Number(v).toFixed(v % 1 === 0 ? 0 : 1)}dB`);
    EQ_BANDS.forEach((band) => {
      const val = Math.max(-12, Math.min(12, Number(targetObj[band.key]) || 0));
      const col = document.createElement('div');
      col.className = 'eq-band';
      col.innerHTML = `
        <span class="eq-val">${fmtDb(val)}</span>
        <div class="eq-slider-wrap">
          <input type="range" min="-12" max="12" step="0.5" value="${val}" aria-label="Sample EQ ${band.label} Hz" />
        </div>
        <span class="eq-lbl">${band.label}</span>
      `;
      const input = col.querySelector('input');
      const vSpan = col.querySelector('.eq-val');
      input.addEventListener('input', () => {
        const next = Number(input.value);
        targetObj[band.key] = next;
        vSpan.textContent = fmtDb(next);
        _ctx.scheduleSave();
      });
      input.addEventListener('dblclick', () => {
        targetObj[band.key] = 0;
        input.value = '0';
        vSpan.textContent = '0dB';
        _ctx.scheduleSave();
      });
      eqWrap.appendChild(col);
    });
  }

  const eqFlatBtn = $('btn-sample-eq-flat');
  if (eqFlatBtn && !eqFlatBtn.dataset.bound) {
    eqFlatBtn.dataset.bound = '1';
    eqFlatBtn.addEventListener('click', () => {
      const curTrack = _ctx.getSelectedTrack();
      const curTarget = _ctx.getTargetSoundParams(curTrack);
      EQ_BANDS.forEach((band) => { curTarget[band.key] = 0; });
      _ctx.scheduleSave();
      syncSamplerPanel();
    });
  }

  renderSampleLibrary();
}
