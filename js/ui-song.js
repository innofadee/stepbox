import { PATTERN_NAMES } from './data.js';
import { drawWaveformPreview } from './samples.js';
import { $, showToast } from './ui-core.js';

let _ctx = null;
let selectedTakeId = null;
let lastBarPx = 82;
let lastTotalBars = 4;
let playheadChainPos = 0;
let lastPlayheadStep = -1;

export function initSongUI(ctx) {
  _ctx = ctx;
}

export function resetSongPlayhead(pos = 0) {
  playheadChainPos = pos;
  lastPlayheadStep = -1;
}

export function updateSongPlayhead(stepIdx, scheduledChainPos = null) {
  if (!_ctx) return;
  const head = $('song-playhead');
  const root = $('song-timeline');
  if (!head || !root) return;
  const { state, sequencer } = _ctx;
  if (stepIdx < 0) {
    head.style.display = 'none';
    lastPlayheadStep = -1;
    return;
  }
  const step = Math.max(0, Number(stepIdx) || 0);
  const ptnLen = Math.max(1, state.patterns?.[state.currentPattern]?.length || 16);
  const frac = Math.max(0, Math.min(1, step / ptnLen));

  // Use the exact chainPos carried by the audio-scheduled step event (zero lookahead desync!)
  const activePos = typeof scheduledChainPos === 'number' ? scheduledChainPos : sequencer.chainPos;
  const isWrap = lastPlayheadStep >= 0 && (step < lastPlayheadStep || activePos !== playheadChainPos);
  playheadChainPos = activePos;
  lastPlayheadStep = step;

  let targetBlk = null;
  if (state.chainEnabled) {
    targetBlk = root.querySelector(`.song-tl-block[data-pos="${playheadChainPos}"]`);
  } else {
    targetBlk = root.querySelector(`.song-tl-block[data-ptn="${state.currentPattern}"]`)
      || root.querySelector('.song-tl-block[data-pos="0"]');
  }

  head.style.transition = isWrap ? 'none' : 'left 0.06s linear';
  if (targetBlk && targetBlk.offsetWidth > 0) {
    const blkRect = targetBlk.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    const x = (blkRect.left - rootRect.left) + root.scrollLeft + frac * blkRect.width;
    head.style.left = `${Math.round(x)}px`;
  } else {
    const startBar = state.chainEnabled ? getCurrentChainStartBar(state, playheadChainPos) : 0;
    const barPos = startBar + frac * (ptnLen / 16);
    head.style.left = `${Math.round(112 + barPos * lastBarPx)}px`;
  }
  head.style.display = 'block';
  if (isWrap) {
    void head.offsetWidth;
    head.style.transition = 'left 0.06s linear';
  }
}

export function getChainBarOffsets(state) {
  const chain = Array.isArray(state?.chain) ? state.chain : [];
  const slots = [];
  let cursorBar = 0;
  chain.forEach((ptnIdx, pos) => {
    const ptn = state.patterns?.[ptnIdx];
    const bars = Math.max(0.5, (ptn?.length || 16) / 16);
    slots.push({ pos, ptnIdx, startBar: cursorBar, bars });
    cursorBar += bars;
  });
  return { slots, totalBars: Math.max(1, cursorBar) };
}

export function getCurrentChainStartBar(state, chainPos) {
  const { slots } = getChainBarOffsets(state);
  const hit = slots.find((s) => s.pos === chainPos);
  return hit ? hit.startBar : 0;
}

function getTrackStepPattern(pattern, track) {
  if (!pattern || !pattern.tracks) return { activeCount: 0, total: 16, bins: [] };
  const data = pattern.tracks[track.id];
  const len = Math.max(16, pattern.length || 16);
  const bins = Array.from({ length: 16 }, () => false);
  let activeCount = 0;
  if (!data) return { activeCount, total: len, bins };
  if (track.isDrum && Array.isArray(data)) {
    data.forEach((lane) => {
      if (!Array.isArray(lane)) return;
      lane.forEach((st, i) => {
        if (st && st.active) {
          activeCount++;
          const b = Math.min(15, Math.floor((i / len) * 16));
          bins[b] = true;
        }
      });
    });
  } else if (Array.isArray(data)) {
    data.forEach((st, i) => {
      if (st && st.active) {
        activeCount++;
        const b = Math.min(15, Math.floor((i / len) * 16));
        bins[b] = true;
      }
    });
  }
  return { activeCount, total: len, bins };
}

export function renderSongTimeline() {
  if (!_ctx) return;
  const root = $('song-timeline');
  const inspector = $('song-tl-inspector');
  const chainBtn = $('btn-song-view-chain');
  const barsBadge = $('song-bars-badge');
  const { state, audio, sequencer, scheduleSave } = _ctx;

  if (chainBtn) chainBtn.classList.toggle('active', Boolean(state.chainEnabled));
  const { slots, totalBars } = getChainBarOffsets(state);
  if (barsBadge) {
    barsBadge.textContent = `${totalBars % 1 === 0 ? totalBars : totalBars.toFixed(1)} BAR${totalBars === 1 ? '' : 'S'}`;
  }
  if (!root) return;

  const availW = Math.max(240, (root.clientWidth || 360) - 114);
  const minBarPx = 82;
  const barPx = Math.max(minBarPx, Math.floor(availW / Math.max(1, totalBars)));
  const totalWidth = Math.max(totalBars * barPx, availW);
  lastBarPx = barPx;
  lastTotalBars = totalBars;
  root.innerHTML = '';

  const playhead = document.createElement('div');
  playhead.id = 'song-playhead';
  playhead.className = 'song-playhead';
  root.appendChild(playhead);
  if (sequencer.isPlaying && lastPlayheadStep >= 0) {
    window.requestAnimationFrame(() => updateSongPlayhead(lastPlayheadStep, playheadChainPos));
  }

  // 1. Pattern Ruler Row (PTN / Bars) with pointer drag-and-drop reorder
  const ptnRow = document.createElement('div');
  ptnRow.className = 'song-tl-row';
  ptnRow.innerHTML = '<div class="song-tl-label song-tl-label-head">BAR</div>';
  const ptnTrack = document.createElement('div');
  ptnTrack.className = 'song-tl-track';
  ptnTrack.style.width = `${totalWidth}px`;

  const moveChainSlot = (fromPos, toPos) => {
    if (fromPos === toPos || fromPos < 0 || toPos < 0) return;
    if (fromPos >= state.chain.length || toPos >= state.chain.length) return;
    const [item] = state.chain.splice(fromPos, 1);
    state.chain.splice(toPos, 0, item);
    if (sequencer.chainPos === fromPos) {
      sequencer.chainPos = toPos;
    } else if (fromPos < sequencer.chainPos && toPos >= sequencer.chainPos) {
      sequencer.chainPos -= 1;
    } else if (fromPos > sequencer.chainPos && toPos <= sequencer.chainPos) {
      sequencer.chainPos += 1;
    }
    scheduleSave();
    _ctx.onChainChange?.();
    renderSongTimeline();
  };

  let dragFromPos = null;
  let dragOverPos = null;

  slots.forEach((slot) => {
    const blk = document.createElement('div');
    const isCurrent = state.chainEnabled && slot.pos === sequencer.chainPos;
    blk.className = `song-tl-block ${isCurrent ? 'current' : ''}`;
    blk.dataset.pos = String(slot.pos);
    blk.dataset.ptn = String(slot.ptnIdx);
    blk.style.width = `${Math.max(46, Math.round(slot.bars * barPx) - 2)}px`;
    const pName = PATTERN_NAMES[slot.ptnIdx] || `P${slot.ptnIdx + 1}`;
    const barNum = Math.floor(slot.startBar) + 1;
    blk.innerHTML = `<span>⋮⋮ ${pName} <span class="song-tl-block-bar">B${barNum}</span></span>`;
    blk.title = `Drag to reorder · Tap to jump to ${pName} (Bar ${barNum})`;

    let startX = 0;
    let moved = false;
    const clearDragClasses = () => {
      ptnTrack.querySelectorAll('.song-tl-block').forEach((el) => {
        el.classList.remove('dragging', 'drag-over');
      });
    };

    blk.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.song-tl-block-rm') || e.target.closest('.song-tl-block-dup')) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      dragFromPos = slot.pos;
      dragOverPos = slot.pos;
      startX = e.clientX;
      moved = false;
      try { blk.setPointerCapture(e.pointerId); } catch (_) {}
    });

    blk.addEventListener('pointermove', (e) => {
      if (dragFromPos !== slot.pos) return;
      if (Math.abs(e.clientX - startX) > 10) {
        moved = true;
        blk.classList.add('dragging');
      }
      if (!moved) return;
      const blocks = Array.from(ptnTrack.querySelectorAll('.song-tl-block'));
      let targetPos = dragFromPos;
      for (const other of blocks) {
        const rect = other.getBoundingClientRect();
        if (e.clientX >= rect.left && e.clientX <= rect.right) {
          targetPos = Number(other.dataset.pos);
          break;
        }
      }
      dragOverPos = targetPos;
      blocks.forEach((other) => {
        other.classList.toggle('drag-over', Number(other.dataset.pos) === targetPos && targetPos !== dragFromPos);
      });
    });

    const endDrag = (e) => {
      if (dragFromPos !== slot.pos) return;
      try { blk.releasePointerCapture(e.pointerId); } catch (_) {}
      const from = dragFromPos;
      const to = dragOverPos;
      const wasMoved = moved;
      dragFromPos = null;
      dragOverPos = null;
      clearDragClasses();
      if (wasMoved && to !== null && to !== from) {
        moveChainSlot(from, to);
        showToast(`Moved block to slot ${to + 1}`);
      } else if (!wasMoved) {
        sequencer.chainPos = slot.pos;
        state.currentPattern = slot.ptnIdx;
        _ctx.onJumpPattern?.();
      }
    };

    blk.addEventListener('pointerup', endDrag);
    blk.addEventListener('pointercancel', () => {
      dragFromPos = null;
      dragOverPos = null;
      clearDragClasses();
    });

    const dup = document.createElement('button');
    dup.type = 'button';
    dup.className = 'song-tl-block-dup';
    dup.textContent = '+';
    dup.title = 'Duplicate block right after';
    dup.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.chain.length >= 16) {
        showToast('Song chain limit reached (16)');
        return;
      }
      state.chain.splice(slot.pos + 1, 0, slot.ptnIdx);
      scheduleSave();
      _ctx.onChainChange?.();
    });
    blk.appendChild(dup);

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'song-tl-block-rm';
    rm.textContent = '×';
    rm.title = 'Remove slot from song';
    rm.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.chain.length <= 1) {
        showToast('Song needs at least 1 pattern');
        return;
      }
      state.chain.splice(slot.pos, 1);
      if (sequencer.chainPos >= state.chain.length) sequencer.chainPos = 0;
      scheduleSave();
      _ctx.onChainChange?.();
    });
    blk.appendChild(rm);
    ptnTrack.appendChild(blk);
  });
  ptnRow.appendChild(ptnTrack);
  root.appendChild(ptnRow);

  // 2. Simple lane for EVERY track in state.tracks
  const takes = Array.isArray(state.vocalTakes) ? state.vocalTakes : [];
  const hasVocalTrack = state.tracks.some((t) => t.isVocal);
  const bpm = Math.max(40, state.bpm || 120);
  const secPerBar = (60 / bpm) * 4;
  const hasSolo = state.tracks.some((t) => t.solo);

  state.tracks.forEach((track) => {
    const isDimmed = hasSolo ? !track.solo : Boolean(track.mute);
    const row = document.createElement('div');
    row.className = `song-tl-row ${isDimmed ? 'is-muted' : ''} ${track.solo ? 'is-soloed' : ''}`;

    const head = document.createElement('div');
    head.className = 'song-tl-head';

    const label = document.createElement('button');
    label.type = 'button';
    label.className = `song-tl-label song-tl-track-label ${state.selectedTrack === track.id ? 'selected' : ''}`;
    label.style.setProperty('--tc', track.color || '#38bdf8');
    label.innerHTML = `<span class="song-tl-dot"></span><span class="song-tl-track-name">${track.short || `T${track.id + 1}`}</span>`;
    label.title = `Select ${track.name || track.short}`;
    label.addEventListener('click', () => {
      state.selectedTrack = track.id;
      _ctx.onSelectTrack?.();
    });
    head.appendChild(label);

    const msGroup = document.createElement('div');
    msGroup.className = 'song-tl-ms';
    const tName = track.name || track.short || `T${track.id + 1}`;

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = `song-tl-ms-btn ${track.mute ? 'muted' : ''}`;
    muteBtn.textContent = 'M';
    muteBtn.title = `Mute ${tName}`;
    muteBtn.setAttribute('aria-label', `Mute ${tName}`);
    muteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      track.mute = !track.mute;
      scheduleSave();
      _ctx.onToggleTrackMix?.();
      renderSongTimeline();
    });

    const soloBtn = document.createElement('button');
    soloBtn.type = 'button';
    soloBtn.className = `song-tl-ms-btn ${track.solo ? 'soloed' : ''}`;
    soloBtn.textContent = 'S';
    soloBtn.title = `Solo ${tName}`;
    soloBtn.setAttribute('aria-label', `Solo ${tName}`);
    soloBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      track.solo = !track.solo;
      scheduleSave();
      _ctx.onToggleTrackMix?.();
      renderSongTimeline();
    });

    msGroup.appendChild(muteBtn);
    msGroup.appendChild(soloBtn);
    head.appendChild(msGroup);
    row.appendChild(head);

    if (track.isVocal) {
      const vocLane = document.createElement('div');
      vocLane.className = 'song-tl-track vocal';
      vocLane.style.width = `${totalWidth}px`;
      vocLane.style.setProperty('--bar-px', `${barPx}px`);
      vocLane.style.setProperty('--vc', track.color || '#38bdf8');

      if (!takes.length) {
        const emptyBtn = document.createElement('button');
        emptyBtn.type = 'button';
        emptyBtn.className = 'song-tl-empty song-tl-empty-btn';
        emptyBtn.textContent = 'No vocal takes yet — tap to record in SEQ';
        emptyBtn.addEventListener('click', () => {
          state.selectedTrack = track.id;
          _ctx.onOpenVocalRec?.();
        });
        vocLane.appendChild(emptyBtn);
      } else {
        takes.forEach((tk) => {
          const buf = audio.getSampleBuffer(tk.id);
          const durSec = buf ? buf.duration : Math.max(1, tk.duration || 2);
          const clipBars = Math.max(0.25, durSec / secPerBar);
          let startBar = 0;
          if (typeof tk.startBar === 'number' && Number.isFinite(tk.startBar)) {
            startBar = Math.max(0, tk.startBar);
          } else if (tk.patternIdx !== 'all' && tk.patternIdx !== undefined) {
            const hit = slots.find((s) => s.ptnIdx === Number(tk.patternIdx));
            startBar = hit ? hit.startBar : 0;
          }

          const clip = document.createElement('div');
          clip.className = `song-tl-clip ${tk.mute ? 'muted' : ''} ${selectedTakeId === tk.id ? 'selected' : ''}`;
          clip.style.left = `${Math.round(startBar * barPx)}px`;
          clip.style.width = `${Math.max(36, Math.round(clipBars * barPx))}px`;
          clip.title = `${tk.name || 'Take'} · Bar ${startBar + 1} (${clipBars.toFixed(1)} bars)`;

          const cv = document.createElement('canvas');
          cv.width = Math.max(48, Math.round(clipBars * barPx));
          cv.height = 38;
          if (buf) drawWaveformPreview(cv, buf, track.color || '#38bdf8');
          clip.appendChild(cv);

          const lbl = document.createElement('span');
          lbl.className = 'song-tl-clip-name';
          lbl.textContent = `${tk.name || 'Take'} · B${startBar + 1}`;
          clip.appendChild(lbl);

          // Drag waveform clip horizontally to align (snaps to 0.5-bar)
          let cStartX = 0;
          let cOriginBar = startBar;
          let cMoved = false;
          let cDragging = false;
          clip.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
            cDragging = true;
            cMoved = false;
            cStartX = e.clientX;
            cOriginBar = typeof tk.startBar === 'number' ? tk.startBar : startBar;
            try { clip.setPointerCapture(e.pointerId); } catch (_) {}
          });
          clip.addEventListener('pointermove', (e) => {
            if (!cDragging) return;
            const dx = e.clientX - cStartX;
            if (Math.abs(dx) > 8) {
              cMoved = true;
              clip.classList.add('dragging');
            }
            if (!cMoved) return;
            const snapped = Math.max(0, Math.round((cOriginBar + dx / barPx) * 2) / 2);
            tk.startBar = snapped;
            clip.style.left = `${Math.round(snapped * barPx)}px`;
            lbl.textContent = `${tk.name || 'Take'} · B${snapped + 1}`;
          });
          const endClipDrag = (e) => {
            if (!cDragging) return;
            cDragging = false;
            clip.classList.remove('dragging');
            try { clip.releasePointerCapture(e.pointerId); } catch (_) {}
            if (cMoved) {
              selectedTakeId = tk.id;
              scheduleSave();
              renderSongTimeline();
              showToast(`Aligned "${tk.name || 'Take'}" to Bar ${tk.startBar + 1}`);
            } else {
              selectedTakeId = selectedTakeId === tk.id ? null : tk.id;
              renderSongTimeline();
            }
          };
          clip.addEventListener('pointerup', endClipDrag);
          clip.addEventListener('pointercancel', () => {
            cDragging = false;
            clip.classList.remove('dragging');
          });
          vocLane.appendChild(clip);
        });
      }
      row.appendChild(vocLane);
    } else {
      const lane = document.createElement('div');
      lane.className = 'song-tl-track song-tl-inst-lane';
      lane.style.width = `${totalWidth}px`;
      lane.style.setProperty('--tc', track.color || '#38bdf8');

      slots.forEach((slot) => {
        const ptn = state.patterns?.[slot.ptnIdx];
        const info = getTrackStepPattern(ptn, track);
        const cell = document.createElement('button');
        cell.type = 'button';
        const isCurrent = state.chainEnabled && slot.pos === sequencer.chainPos;
        cell.className = `song-tl-inst-clip ${info.activeCount > 0 ? 'has-notes' : 'empty'} ${isCurrent ? 'current' : ''}`;
        cell.style.width = `${Math.max(46, Math.round(slot.bars * barPx) - 2)}px`;
        const pName = PATTERN_NAMES[slot.ptnIdx] || `P${slot.ptnIdx + 1}`;
        cell.title = `${track.short} · ${pName} (${info.activeCount} steps)`;

        if (info.activeCount > 0) {
          const barsHtml = info.bins
            .map((on) => `<span class="song-mini-step ${on ? 'on' : ''}"></span>`)
            .join('');
          cell.innerHTML = `<div class="song-mini-steps">${barsHtml}</div>`;
        } else {
          cell.innerHTML = '<span class="song-tl-empty-dash">—</span>';
        }

        cell.addEventListener('click', () => {
          sequencer.chainPos = slot.pos;
          state.currentPattern = slot.ptnIdx;
          state.selectedTrack = track.id;
          _ctx.onJumpPattern?.();
        });
        lane.appendChild(cell);
      });
      row.appendChild(lane);
    }

    root.appendChild(row);
  });

  // 3. Quick "+ VOCAL" row if no Vocal track exists yet
  if (!hasVocalTrack) {
    const addRow = document.createElement('div');
    addRow.className = 'song-tl-row';
    const addLbl = document.createElement('button');
    addLbl.type = 'button';
    addLbl.className = 'song-tl-label song-tl-add-voc-btn';
    addLbl.textContent = '+ VOC';
    addLbl.title = 'Add a Vocal track to align vocal clips with all tracks';
    addLbl.addEventListener('click', () => _ctx.onAddVocalTrack?.());
    addRow.appendChild(addLbl);

    const addLane = document.createElement('div');
    addLane.className = 'song-tl-track vocal';
    addLane.style.width = `${totalWidth}px`;
    addLane.style.setProperty('--bar-px', `${barPx}px`);
    addLane.innerHTML = '<div class="song-tl-empty">Tap <strong>+ VOC</strong> to add a Vocal track and align recordings here</div>';
    addRow.appendChild(addLane);
    root.appendChild(addRow);
  }

  // 4. Selected vocal clip inspector (fine alignment, volume, sync mode & open Sample Lab)
  if (!inspector) return;
  const activeTake = takes.find((t) => t.id === selectedTakeId);
  if (!activeTake) {
    inspector.classList.add('hidden');
    inspector.innerHTML = '';
    return;
  }
  const curBar = typeof activeTake.startBar === 'number' ? activeTake.startBar : 0;
  const curOffsetMs = typeof activeTake.offsetMs === 'number' ? activeTake.offsetMs : 40;
  const curVol = Math.round((activeTake.volume ?? 1) * 100);
  const syncMode = activeTake.syncMode || 'cross';

  inspector.classList.remove('hidden');
  inspector.innerHTML = `
    <div class="song-tl-insp-row">
      <span class="song-tl-inspector-name">${activeTake.name || 'Take'}</span>
      <span class="strip-label">START B${curBar + 1}</span>
      <button type="button" class="btn-chip" data-tl-act="bar-dec">◀ BAR</button>
      <button type="button" class="btn-chip" data-tl-act="bar-inc">BAR ▶</button>
      <button type="button" class="btn-chip ${activeTake.mute ? '' : 'active'}" data-tl-act="mute">${activeTake.mute ? 'MUTED' : 'ON'}</button>
      <button type="button" class="btn-chip" data-tl-act="sync" title="Toggle cross-bar vs per-pattern playback">${syncMode === 'cross' ? 'CROSS' : 'LOOP'}</button>
      <button type="button" class="btn-chip" data-tl-act="clear-bar" title="Auto-align by pattern scope">AUTO</button>
      <button type="button" class="btn-chip btn-accent" data-tl-act="edit-sample" title="Open this vocal take in Sample Lab to trim, de-noise, or normalize">EDIT SMPL</button>
    </div>
    <div class="song-tl-insp-row song-tl-insp-fine">
      <label class="song-tl-fine-ctrl">
        <span>OFFSET <strong data-tl-val="offset">${curOffsetMs}ms</strong></span>
        <input type="range" min="0" max="500" step="5" value="${curOffsetMs}" data-tl-range="offset" />
      </label>
      <button type="button" class="btn-chip" data-tl-act="off-dec">−20</button>
      <button type="button" class="btn-chip" data-tl-act="off-inc">+20</button>
      <label class="song-tl-fine-ctrl">
        <span>VOL <strong data-tl-val="vol">${curVol}%</strong></span>
        <input type="range" min="0" max="150" step="1" value="${curVol}" data-tl-range="vol" />
      </label>
    </div>
  `;
  inspector.querySelectorAll('[data-tl-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.tlAct;
      if (act === 'bar-dec') {
        activeTake.startBar = Math.max(0, (typeof activeTake.startBar === 'number' ? activeTake.startBar : 0) - 1);
      } else if (act === 'bar-inc') {
        activeTake.startBar = (typeof activeTake.startBar === 'number' ? activeTake.startBar : 0) + 1;
      } else if (act === 'off-dec') {
        activeTake.offsetMs = Math.max(0, (typeof activeTake.offsetMs === 'number' ? activeTake.offsetMs : 40) - 20);
      } else if (act === 'off-inc') {
        activeTake.offsetMs = Math.min(500, (typeof activeTake.offsetMs === 'number' ? activeTake.offsetMs : 40) + 20);
      } else if (act === 'mute') {
        activeTake.mute = !activeTake.mute;
        if (activeTake.mute) audio.stopVocalTake(activeTake.id);
      } else if (act === 'sync') {
        activeTake.syncMode = (activeTake.syncMode || 'cross') === 'cross' ? 'loop' : 'cross';
      } else if (act === 'clear-bar') {
        delete activeTake.startBar;
      } else if (act === 'edit-sample') {
        _ctx.onEditVocalSample?.(activeTake);
        return;
      }
      scheduleSave();
      renderSongTimeline();
    });
  });
  const offRange = inspector.querySelector('[data-tl-range="offset"]');
  const offVal = inspector.querySelector('[data-tl-val="offset"]');
  if (offRange) {
    offRange.addEventListener('input', () => {
      const v = Number(offRange.value);
      activeTake.offsetMs = v;
      if (offVal) offVal.textContent = `${v}ms`;
      scheduleSave();
    });
  }
  const volRange = inspector.querySelector('[data-tl-range="vol"]');
  const volVal = inspector.querySelector('[data-tl-val="vol"]');
  if (volRange) {
    volRange.addEventListener('input', () => {
      const v = Number(volRange.value);
      activeTake.volume = v / 100;
      if (volVal) volVal.textContent = `${v}%`;
      scheduleSave();
    });
  }
}
