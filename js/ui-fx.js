import { $ } from './ui-core.js';

let _ctx = null;
export function initFxUI(ctx) {
  _ctx = ctx;
}

export const PERF_FX_DEFS = [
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

export function openFxXyModal(def, startCentered = false) {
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
        if (_ctx.audio.perfLpf && _ctx.audio.ctx) {
          _ctx.audio.perfLpf.frequency.setTargetAtTime(f, _ctx.audio.ctx.currentTime, 0.02);
          _ctx.audio.perfLpf.Q.setTargetAtTime(q, _ctx.audio.ctx.currentTime, 0.02);
        }
        return `${f}Hz · Q ${q}`;
      },
      reset: () => {
        if (_ctx.audio.perfLpf && _ctx.audio.ctx) {
          _ctx.audio.perfLpf.frequency.setTargetAtTime(480, _ctx.audio.ctx.currentTime, 0.02);
          _ctx.audio.perfLpf.Q.setTargetAtTime(4.5, _ctx.audio.ctx.currentTime, 0.02);
        }
      }
    },
    hpf: {
      lx: 'FREQ →', ly: '↑ RESO (Q)',
      get: () => [0.25, 0.3],
      set: (x, y) => {
        const f = Math.round(180 + x * 8800);
        const q = Number((0.7 + y * 11).toFixed(1));
        if (_ctx.audio.perfHpf && _ctx.audio.ctx) {
          _ctx.audio.perfHpf.frequency.setTargetAtTime(f, _ctx.audio.ctx.currentTime, 0.02);
          _ctx.audio.perfHpf.Q.setTargetAtTime(q, _ctx.audio.ctx.currentTime, 0.02);
        }
        return `${f}Hz · Q ${q}`;
      },
      reset: () => {
        if (_ctx.audio.perfHpf && _ctx.audio.ctx) {
          _ctx.audio.perfHpf.frequency.setTargetAtTime(1600, _ctx.audio.ctx.currentTime, 0.02);
          _ctx.audio.perfHpf.Q.setTargetAtTime(3.8, _ctx.audio.ctx.currentTime, 0.02);
        }
      }
    },
    revThrow: {
      lx: 'REV MIX →', ly: '↑ DECAY',
      get: () => [_ctx.state.fx.reverbMix ?? 0.28, ((_ctx.state.fx.reverbDecay ?? 2.3) - 0.4) / 4.1],
      set: (x, y) => {
        const mix = Number(clamp(x, 0, 1).toFixed(2));
        if (_ctx.audio.reverbGain && _ctx.audio.ctx) {
          _ctx.audio.reverbGain.gain.setTargetAtTime(mix, _ctx.audio.ctx.currentTime, 0.02);
        }
        return `REV ${Math.round(mix * 100)}%`;
      },
      reset: () => {
        _ctx.state.fx.reverbMix = 0.28;
        _ctx.state.fx.reverbDecay = 2.3;
        _ctx.audio.updateFx(_ctx.state.fx, _ctx.state.bpm);
        _ctx.scheduleSave();
      }
    },
    dlyThrow: {
      lx: 'DLY MIX →', ly: '↑ FDBK',
      get: () => [_ctx.state.fx.delayMix ?? 0.24, (_ctx.state.fx.delayFeedback ?? 0.44) / 0.72],
      set: (x, y) => {
        const mix = Number(clamp(x, 0, 0.9).toFixed(2));
        const fb = Number(clamp(y * 0.72, 0, 0.72).toFixed(2));
        if (_ctx.audio.delayGain && _ctx.audio.delayFeedback && _ctx.audio.ctx) {
          _ctx.audio.delayGain.gain.setTargetAtTime(mix, _ctx.audio.ctx.currentTime, 0.02);
          _ctx.audio.delayFeedback.gain.setTargetAtTime(fb, _ctx.audio.ctx.currentTime, 0.02);
        }
        return `DLY ${Math.round(mix * 100)}% · FB ${Math.round(fb * 100)}%`;
      },
      reset: () => {
        _ctx.state.fx.delayMix = 0.24;
        _ctx.state.fx.delayFeedback = 0.44;
        _ctx.audio.updateFx(_ctx.state.fx, _ctx.state.bpm);
        _ctx.scheduleSave();
      }
    },
    vinyl: {
      lx: 'TONE CUT →', ly: '↑ CRACKLE',
      get: () => [0.5, _ctx.state.fx.vinylAmount ?? 0],
      set: (x, y) => {
        const amt = Number(clamp(y, 0, 1).toFixed(2));
        const cutoff = Math.max(1800, 20000 - (1 - x) * 16500);
        if (_ctx.audio.vinylGain && _ctx.audio.vinylFilter && _ctx.audio.ctx) {
          _ctx.audio.vinylGain.gain.setTargetAtTime(amt < 0.01 ? 0 : amt * 0.18, _ctx.audio.ctx.currentTime, 0.02);
          _ctx.audio.vinylFilter.frequency.setTargetAtTime(cutoff, _ctx.audio.ctx.currentTime, 0.03);
        }
        return `VNYL ${Math.round(amt * 100)}% · ${Math.round(cutoff)}Hz`;
      },
      reset: () => {
        _ctx.state.fx.vinylAmount = 0;
        _ctx.audio.updateFx(_ctx.state.fx, _ctx.state.bpm);
        _ctx.scheduleSave();
      }
    }
  };
  const spec = specs[def.key] || {
    lx: 'MOD MIX →', ly: '↑ DELAY',
    get: () => [_ctx.state.fx.modMix ?? 0.38, _ctx.state.fx.delayMix ?? 0.24],
    set: (x, y) => {
      _ctx.state.fx.modMix = Number(x.toFixed(2));
      _ctx.state.fx.delayMix = Number(y.toFixed(2));
      _ctx.audio.updateFx(_ctx.state.fx, _ctx.state.bpm);
      _ctx.scheduleSave();
      return `MOD ${Math.round(x * 100)}% · DLY ${Math.round(y * 100)}%`;
    },
    reset: () => {
      _ctx.state.fx.modMix = 0.38;
      _ctx.state.fx.delayMix = 0.24;
      _ctx.audio.updateFx(_ctx.state.fx, _ctx.state.bpm);
      _ctx.scheduleSave();
    }
  };

  _ctx.audio.unlock();
  _ctx.audio.setPerfFx(def.key, true);
  if (title) title.textContent = `${def.name} XY`;
  if (desc) desc.textContent = def.desc;
  if (lx) lx.textContent = spec.lx;
  if (ly) ly.textContent = spec.ly;
  pad.style.setProperty('--accent', def.color);

  const [initX, initY] = startCentered
    ? [0.5, 0.5]
    : spec.get().map((v) => clamp(v, 0, 1));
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
    _ctx.haptic(8);
    pad.setPointerCapture?.(e.pointerId);
    moveAt(e);
  };
  pad.onpointermove = (e) => { if (active) moveAt(e); };
  const closeModal = () => {
    if (!_ctx.getFxLatch()) _ctx.audio.setPerfFx(def.key, false);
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

export function renderFxView() {
  const padGrid = $('perf-fx-grid');
  padGrid.innerHTML = '';
  PERF_FX_DEFS.forEach((def) => {
    const pad = document.createElement('button');
    pad.type = 'button';
    pad.className = `perf-fx-pad ${def.xy ? 'has-xy' : 'is-trigger'} ${_ctx.audio.perfFx[def.key] ? 'active' : ''}`;
    pad.style.setProperty('--fc', def.color);
    pad.innerHTML = `<div class="perf-fx-head"><span class="perf-fx-name">${def.name}</span><span class="perf-fx-tag">${def.xy ? 'XY' : 'TRIG'}</span></div><span class="perf-fx-desc">${def.desc}</span>`;

    if (_ctx.getFxLatch()) {
      pad.addEventListener('click', () => {
        _ctx.audio.unlock();
        _ctx.haptic(8);
        const next = !_ctx.audio.perfFx[def.key];
        _ctx.audio.setPerfFx(def.key, next);
        pad.classList.toggle('active', next);
      });
    } else {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let baseRev = _ctx.state.fx.reverbMix ?? 0.28;
      let baseDly = _ctx.state.fx.delayMix ?? 0.24;
      let baseFb = _ctx.state.fx.delayFeedback ?? 0.44;
      let baseDcy = _ctx.state.fx.reverbDecay ?? 2.3;
      let baseMod = _ctx.state.fx.modMix ?? 0.38;
      let baseVnyl = _ctx.state.fx.vinylAmount ?? 0;

      let holdTimer = null;
      let openedModal = false;
      const on = (e) => {
        if (e.pointerType === 'mouse') e.preventDefault();
        _ctx.audio.unlock();
        _ctx.haptic(10);
        dragging = true;
        openedModal = false;
        startX = e.clientX;
        startY = e.clientY;
        baseRev = _ctx.state.fx.reverbMix ?? 0.28;
        baseDly = _ctx.state.fx.delayMix ?? 0.24;
        baseFb = _ctx.state.fx.delayFeedback ?? 0.44;
        baseDcy = _ctx.state.fx.reverbDecay ?? 2.3;
        baseMod = _ctx.state.fx.modMix ?? 0.38;
        baseVnyl = _ctx.state.fx.vinylAmount ?? 0;
        pad.setPointerCapture?.(e.pointerId);
        _ctx.audio.setPerfFx(def.key, true);
        pad.classList.add('active');
        if (def.xy) {
          holdTimer = window.setTimeout(() => {
            holdTimer = null;
            if (!_ctx.getFxXyPopEnabled()) return;
            openedModal = true;
            dragging = false;
            _ctx.haptic(18);
            openFxXyModal(def, true);
          }, 380);
        }
      };
      const move = (e) => {
        if (!def.xy) return;
        if (openedModal) {
          // Track the SAME finger seamlessly from pad CENTER with edge-adaptive amplification
          const padEl = $('fx-xy-modal-pad');
          const dotEl = $('fx-xy-modal-dot');
          const readoutEl = $('fx-xy-modal-readout');
          const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
          const dxPx = e.clientX - startX;
          const dyPx = startY - e.clientY;
          const spanLeft = Math.max(24, Math.min(95, startX - 6));
          const spanRight = Math.max(24, Math.min(95, window.innerWidth - startX - 6));
          const spanUp = Math.max(24, Math.min(95, startY - 6));
          const spanDown = Math.max(24, Math.min(95, window.innerHeight - startY - 6));
          const vx = clamp(0.5 + (dxPx < 0 ? dxPx / spanLeft : dxPx / spanRight) * 0.5, 0, 1);
          const vy = clamp(0.5 + (dyPx < 0 ? dyPx / spanDown : dyPx / spanUp) * 0.5, 0, 1);
          if (dotEl) {
            dotEl.style.left = `${Math.round(vx * 100)}%`;
            dotEl.style.top = `${Math.round((1 - vy) * 100)}%`;
          }
          if (padEl) {
            padEl.style.setProperty('--accent', def.color);
          }
          if (def.key === 'lpf' && _ctx.audio.perfLpf && _ctx.audio.ctx) {
            const f = Math.round(120 + vx * 5800);
            const q = Number((0.7 + vy * 13).toFixed(1));
            _ctx.audio.perfLpf.frequency.setTargetAtTime(f, _ctx.audio.ctx.currentTime, 0.02);
            _ctx.audio.perfLpf.Q.setTargetAtTime(q, _ctx.audio.ctx.currentTime, 0.02);
            if (readoutEl) readoutEl.textContent = `${f}Hz · Q ${q}`;
          } else if (def.key === 'hpf' && _ctx.audio.perfHpf && _ctx.audio.ctx) {
            const f = Math.round(180 + vx * 8800);
            const q = Number((0.7 + vy * 11).toFixed(1));
            _ctx.audio.perfHpf.frequency.setTargetAtTime(f, _ctx.audio.ctx.currentTime, 0.02);
            _ctx.audio.perfHpf.Q.setTargetAtTime(q, _ctx.audio.ctx.currentTime, 0.02);
            if (readoutEl) readoutEl.textContent = `${f}Hz · Q ${q}`;
          } else if (def.key === 'revThrow') {
            const mix = Number(clamp(vx, 0, 1).toFixed(2));
            if (_ctx.audio.reverbGain && _ctx.audio.ctx) {
              _ctx.audio.reverbGain.gain.setTargetAtTime(mix, _ctx.audio.ctx.currentTime, 0.02);
            }
            if (readoutEl) readoutEl.textContent = `REV ${Math.round(mix * 100)}%`;
          } else if (def.key === 'dlyThrow') {
            const mix = Number(clamp(vx, 0, 0.9).toFixed(2));
            const fb = Number(clamp(vy * 0.72, 0, 0.72).toFixed(2));
            if (_ctx.audio.delayGain && _ctx.audio.delayFeedback && _ctx.audio.ctx) {
              _ctx.audio.delayGain.gain.setTargetAtTime(mix, _ctx.audio.ctx.currentTime, 0.02);
              _ctx.audio.delayFeedback.gain.setTargetAtTime(fb, _ctx.audio.ctx.currentTime, 0.02);
            }
            if (readoutEl) readoutEl.textContent = `DLY ${Math.round(mix * 100)}% · FB ${Math.round(fb * 100)}%`;
          } else if (def.key === 'vinyl') {
            const amt = Number(clamp(vy, 0, 1).toFixed(2));
            const cutoff = Math.max(1800, 20000 - (1 - vx) * 16500);
            if (_ctx.audio.vinylGain && _ctx.audio.vinylFilter && _ctx.audio.ctx) {
              _ctx.audio.vinylGain.gain.setTargetAtTime(amt < 0.01 ? 0 : amt * 0.18, _ctx.audio.ctx.currentTime, 0.02);
              _ctx.audio.vinylFilter.frequency.setTargetAtTime(cutoff, _ctx.audio.ctx.currentTime, 0.03);
            }
            if (readoutEl) readoutEl.textContent = `VNYL ${Math.round(amt * 100)}% · ${Math.round(cutoff)}Hz`;
          } else {
            _ctx.state.fx.modMix = Number(vx.toFixed(2));
            _ctx.state.fx.delayMix = Number(vy.toFixed(2));
            _ctx.audio.updateFx(_ctx.state.fx, _ctx.state.bpm);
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
        if (def.key === 'lpf' && _ctx.audio.perfLpf && _ctx.audio.ctx) {
          const f = Math.round(clamp(480 + dy * 1200 + dx * 800, 120, 6000));
          const q = Number(clamp(4.5 + dx * 6, 0.7, 14).toFixed(1));
          _ctx.audio.perfLpf.frequency.setTargetAtTime(f, _ctx.audio.ctx.currentTime, 0.02);
          _ctx.audio.perfLpf.Q.setTargetAtTime(q, _ctx.audio.ctx.currentTime, 0.02);
          _ctx.showToast(`LPF ${f}Hz · Q ${q}`);
        } else if (def.key === 'hpf' && _ctx.audio.perfHpf && _ctx.audio.ctx) {
          const f = Math.round(clamp(1600 + dy * 2400 + dx * 1200, 180, 9000));
          const q = Number(clamp(3.8 + dx * 5, 0.7, 12).toFixed(1));
          _ctx.audio.perfHpf.frequency.setTargetAtTime(f, _ctx.audio.ctx.currentTime, 0.02);
          _ctx.audio.perfHpf.Q.setTargetAtTime(q, _ctx.audio.ctx.currentTime, 0.02);
          _ctx.showToast(`HPF ${f}Hz · Q ${q}`);
        } else if (def.key === 'revThrow') {
          const mix = Number(clamp(baseRev + dx * 0.75, 0, 1).toFixed(2));
          if (_ctx.audio.reverbGain && _ctx.audio.ctx) {
            _ctx.audio.reverbGain.gain.setTargetAtTime(mix, _ctx.audio.ctx.currentTime, 0.02);
          }
          _ctx.showToast(`REV ${Math.round(mix * 100)}%`);
        } else if (def.key === 'dlyThrow') {
          const mix = Number(clamp(baseDly + dx * 0.7, 0, 0.9).toFixed(2));
          const fb = Number(clamp(baseFb + dy * 0.5, 0, 0.72).toFixed(2));
          if (_ctx.audio.delayGain && _ctx.audio.delayFeedback && _ctx.audio.ctx) {
            _ctx.audio.delayGain.gain.setTargetAtTime(mix, _ctx.audio.ctx.currentTime, 0.02);
            _ctx.audio.delayFeedback.gain.setTargetAtTime(fb, _ctx.audio.ctx.currentTime, 0.02);
          }
          _ctx.showToast(`DLY ${Math.round(mix * 100)}% · FB ${Math.round(fb * 100)}%`);
        } else if (def.key === 'vinyl') {
          const amt = Number(clamp(baseVnyl + dy * 0.85, 0, 1).toFixed(2));
          const cutoff = Math.max(1800, 20000 - clamp(0.5 - dx * 0.5, 0, 1) * 16500);
          if (_ctx.audio.vinylGain && _ctx.audio.vinylFilter && _ctx.audio.ctx) {
            _ctx.audio.vinylGain.gain.setTargetAtTime(amt < 0.01 ? 0 : amt * 0.18, _ctx.audio.ctx.currentTime, 0.02);
            _ctx.audio.vinylFilter.frequency.setTargetAtTime(cutoff, _ctx.audio.ctx.currentTime, 0.03);
          }
          _ctx.showToast(`VINYL ${Math.round(amt * 100)}%`);
        } else {
          _ctx.state.fx.modMix = Number(clamp(baseMod + dx * 0.8, 0, 1).toFixed(2));
          _ctx.state.fx.delayMix = Number(clamp(baseDly + dy * 0.6, 0, 1).toFixed(2));
          _ctx.audio.updateFx(_ctx.state.fx, _ctx.state.bpm);
          _ctx.showToast(`${def.name} · DLY ${Math.round(_ctx.state.fx.delayMix * 100)}%`);
        }
      };
      const off = (e) => {
        if (holdTimer) { window.clearTimeout(holdTimer); holdTimer = null; }
        if (openedModal) {
          openedModal = false;
          if (e && pad.hasPointerCapture?.(e.pointerId)) pad.releasePointerCapture(e.pointerId);
          $('fx-xy-modal')?.classList.add('hidden');
          if (!_ctx.getFxLatch() && _ctx.audio.perfFx[def.key]) {
            _ctx.audio.setPerfFx(def.key, false);
            pad.classList.remove('active');
          }
          _ctx.scheduleSave();
          return;
        }
        if (!dragging) return;
        dragging = false;
        pad.classList.remove('xy-dragging');
        if (e && pad.hasPointerCapture?.(e.pointerId)) pad.releasePointerCapture(e.pointerId);
        if (_ctx.audio.perfFx[def.key]) {
          _ctx.audio.setPerfFx(def.key, false);
          pad.classList.remove('active');
        }
        _ctx.scheduleSave();
      };
      pad.addEventListener('pointerdown', on);
      pad.addEventListener('pointermove', move);
      pad.addEventListener('pointerup', off);
      pad.addEventListener('pointercancel', off);
      pad.addEventListener('lostpointercapture', off);
    }
    padGrid.appendChild(pad);
  });

  // Global safety net so momentarily held FX never jam/hang on interrupted touch or tab switch
  if (!window.__stepboxFxSafetyBound) {
    window.__stepboxFxSafetyBound = true;
    const panicNonLatch = () => {
      if (_ctx.getFxLatch()) return;
      let changed = false;
      Object.keys(_ctx.audio.perfFx).forEach((k) => {
        if (_ctx.audio.perfFx[k]) {
          _ctx.audio.setPerfFx(k, false);
          changed = true;
        }
      });
      if (changed) {
        $('fx-xy-modal')?.classList.add('hidden');
        document.querySelectorAll('.perf-fx-pad.active').forEach((el) => el.classList.remove('active', 'xy-dragging'));
      }
    };
    window.addEventListener('blur', panicNonLatch);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') panicNonLatch();
    });
    window.__stepboxPanicNonLatchFx = panicNonLatch;
  }
  const revModes = $('reverb-mode-btns');
  revModes.innerHTML = '';
  ['room', 'spring', 'hall'].forEach((m) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn-chip ${_ctx.state.fx.reverbMode === m ? 'active' : ''}`;
    b.textContent = m.toUpperCase();
    b.addEventListener('click', () => {
      _ctx.state.fx.reverbMode = m;
      _ctx.audio.updateFx(_ctx.state.fx, _ctx.state.bpm);
      _ctx.scheduleSave();
      renderFxView();
    });
    revModes.appendChild(b);
  });

  renderKnobGroup($('reverb-controls'), _ctx.state.fx, [
    { key: 'reverbMix', label: 'MIX', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'reverbDecay', label: 'DECAY', min: 0.4, max: 4.5, step: 0.1, fmt: (v) => `${v.toFixed(1)}s` }
  ]);

  renderKnobGroup($('delay-controls'), _ctx.state.fx, [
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
    b.className = `btn-chip ${_ctx.state.fx.modMode === m ? 'active' : ''}`;
    b.textContent = m.toUpperCase();
    b.addEventListener('click', () => {
      _ctx.state.fx.modMode = m;
      _ctx.audio.updateFx(_ctx.state.fx, _ctx.state.bpm);
      _ctx.scheduleSave();
      renderFxView();
    });
    modModes.appendChild(b);
  });

  renderKnobGroup($('mod-controls'), _ctx.state.fx, [
    { key: 'modMix', label: 'MOD MIX', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'modRate', label: 'MOD RATE', min: 0.1, max: 3.0, step: 0.05, fmt: (v) => `${v.toFixed(2)} Hz` },
    { key: 'vinylAmount', label: 'VINYL SIM', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` }
  ]);
}

export function renderKnobGroup(container, targetObj, defs) {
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
      _ctx.audio.updateFx(_ctx.state.fx, _ctx.state.bpm);
      _ctx.scheduleSave();
    });
    container.appendChild(row);
  });
}
