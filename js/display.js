import { PATTERN_NAMES, SKIFF_THEMES } from './data.js';

const MODES = ['SCOPE', 'SPEC', 'ENV', 'STEP'];

export class MiniDisplay {
  constructor(canvas, audio, getState, getSequencer, getKnobDefs = null, isShiftActive = null) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.audio = audio;
    this.getState = getState;
    this.getSequencer = getSequencer;
    this.getKnobDefs = getKnobDefs;
    this.isShiftActive = isShiftActive;
    this.modeIdx = 0;
  }

  get mode() {
    return MODES[this.modeIdx];
  }

  cycleMode() {
    this.modeIdx = (this.modeIdx + 1) % MODES.length;
    return this.mode;
  }

  draw() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(180, Math.round(rect.width || 420));
    const h = Math.max(40, Math.round(rect.height || 72));
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const state = this.getState();
    const seq = this.getSequencer();
    const theme = SKIFF_THEMES[state.theme] || SKIFF_THEMES.eva01;
    const track = state.tracks[state.selectedTrack] || state.tracks[0];
    const accent = track.color || theme.accent;
    const shiftOn = Boolean(this.isShiftActive && this.isShiftActive());

    // Crisp Skiff OLED background + subtle scanline sheen
    ctx.fillStyle = theme.screenBg;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (let y = 0; y < h; y += 3) {
      ctx.fillRect(0, y, w, 1);
    }

    // Header status bar (Skiff telemetry)
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(0, 0, w, 17);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 16, w, 1);

    ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    const ptnLabel = PATTERN_NAMES[state.currentPattern] || 'A';
    ctx.fillStyle = theme.screenFg;
    const ptnTag = state.chainEnabled ? `CH:${ptnLabel}` : `PTN:${ptnLabel}`;
    ctx.fillText(ptnTag, 6, 8.5);

    ctx.fillStyle = accent;
    const trLabel = track.isDrum
      ? `T1:${(track.presetName || 'KIT').slice(0, 7).toUpperCase()}`
      : `T${track.id + 1}:${(track.presetName || track.name).slice(0, 8).toUpperCase()}`;
    ctx.fillText(trLabel, 56, 8.5);

    // Active FX / SHIFT / BPM readout on right
    const activeChips = [];
    if (shiftOn) activeChips.push('SHIFT');
    if (track.arp?.enabled && !track.isDrum) activeChips.push('ARP');
    Object.entries(this.audio.perfFx).forEach(([k, v]) => {
      if (v) activeChips.push(k === 'revThrow' ? 'REV' : k === 'dlyThrow' ? 'DLY' : k === 'tapestop' ? 'BRK' : k.toUpperCase());
    });
    if (state.fx?.modMode && state.fx.modMode !== 'off') activeChips.push(state.fx.modMode.slice(0, 3).toUpperCase());

    const bpmStr = `${state.bpmLock ? '🔒' : ''}${state.bpm}`;
    const chipText = activeChips.length ? `${activeChips.slice(0, 2).join(' ')} · ${bpmStr}` : `${bpmStr} BPM`;
    ctx.fillStyle = shiftOn ? '#fbbf24' : activeChips.length ? '#2dd4bf' : theme.screenDim;
    const tw = ctx.measureText(chipText).width;
    ctx.fillText(chipText, w - tw - 6, 8.5);

    // Main screen body (y: 19 .. h-18) leaving bottom strip for K1-K4 readout
    const bodyTop = 19;
    const knobBarH = 16;
    const bodyH = h - bodyTop - knobBarH - 2;

    if (this.mode === 'SCOPE') {
      this._drawScope(ctx, w, bodyTop, bodyH, accent, state, seq, theme);
    } else if (this.mode === 'SPEC') {
      this._drawSpectrum(ctx, w, bodyTop, bodyH, accent, state, seq, theme);
    } else if (this.mode === 'ENV') {
      this._drawEnv(ctx, w, bodyTop, bodyH, accent, track, theme);
    } else {
      this._drawMiniSteps(ctx, w, bodyTop, bodyH, state, seq);
    }

    // Bottom K1-K4 Skiff live hardware readout bar
    const kBarY = h - knobBarH;
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(0, kBarY, w, knobBarH);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, kBarY, w, 1);

    const knobs = typeof this.getKnobDefs === 'function' ? this.getKnobDefs() : null;
    if (Array.isArray(knobs) && knobs.length === 4) {
      const colW = w / 4;
      ctx.font = 'bold 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      knobs.forEach((k, idx) => {
        const x = idx * colW;
        if (idx > 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          ctx.fillRect(x, kBarY + 2, 1, knobBarH - 4);
        }
        ctx.fillStyle = shiftOn ? '#fbbf24' : accent;
        ctx.fillText(`K${idx + 1} ${k.label}`, x + 5, kBarY + knobBarH / 2);
        const valText = k.fmt(k.get());
        ctx.fillStyle = theme.screenFg;
        const vw = ctx.measureText(valText).width;
        ctx.fillText(valText, x + colW - vw - 5, kBarY + knobBarH / 2);
      });
    } else {
      ctx.font = 'bold 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = theme.screenDim;
      ctx.fillText(`MODE: ${this.mode} · TAP SCREEN`, 6, kBarY + knobBarH / 2);
    }
  }

  _drawScope(ctx, w, top, h, accent, state, seq, theme) {
    // Subtle center grid line
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, top + h * 0.52);
    ctx.lineTo(w - 82, top + h * 0.52);
    ctx.stroke();

    // Live audio waveform
    const wave = this.audio.getWaveformData();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    if (wave && wave.length) {
      const slice = (w - 86) / wave.length;
      for (let i = 0; i < wave.length; i++) {
        const v = (wave[i] - 128) / 128;
        const x = 4 + i * slice;
        const y = top + h * 0.52 + v * (h * 0.44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    } else {
      ctx.moveTo(4, top + h * 0.52);
      ctx.lineTo(w - 86, top + h * 0.52);
    }
    ctx.stroke();

    // 6-track micro level bars on right
    const barAreaX = w - 76;
    const barW = 9;
    for (let i = 0; i < state.tracks.length; i++) {
      const lvl = Math.min(1, this.audio.trackLevels[i] || 0);
      const bx = barAreaX + i * 12;
      const maxBh = h - 4;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(bx, top + 2, barW, maxBh);
      const bh = Math.round(lvl * maxBh);
      ctx.fillStyle = state.tracks[i]?.color || accent;
      ctx.fillRect(bx, top + 2 + (maxBh - bh), barW, bh);
    }

    // Playhead / latest event readout bottom-left
    const recent = performance.now() - this.audio.lastEvent.time < 900;
    const evtText = recent
      ? this.audio.lastEvent.label
      : (seq.isPlaying
        ? `STEP ${String((seq.displayStep >= 0 ? seq.displayStep : 0) + 1).padStart(2, '0')} · ${this.mode}`
        : `${this.mode} · TAP SCREEN`);
    ctx.font = 'bold 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = recent ? theme.screenFg : theme.screenDim;
    ctx.fillText(evtText, 6, top + h - 4);
  }

  _drawSpectrum(ctx, w, top, h, accent, state, seq, theme) {
    const spec = this.audio.getFrequencyData();
    const bars = 28;
    const padX = 6;
    const rightGutter = 82;
    const usableW = Math.max(80, w - padX - rightGutter);
    const barGap = 2;
    const barW = Math.max(2, (usableW - barGap * (bars - 1)) / bars);
    const maxH = Math.max(12, h - 14);
    const baseY = top + h - 11;

    // Subtle baseline
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(padX, baseY, usableW, 1);

    if (spec && spec.length) {
      const bins = spec.length;
      for (let i = 0; i < bars; i++) {
        // Log-ish spacing so lows & mids get clear visual room
        const t0 = Math.pow(i / bars, 1.55);
        const t1 = Math.pow((i + 1) / bars, 1.55);
        const b0 = Math.floor(t0 * (bins - 1));
        const b1 = Math.max(b0 + 1, Math.floor(t1 * bins));
        let sum = 0;
        let cnt = 0;
        for (let b = b0; b < b1 && b < bins; b++) {
          sum += spec[b];
          cnt++;
        }
        const norm = Math.max(0, Math.min(1, (cnt ? sum / cnt : 0) / 255));
        const bh = Math.max(2, Math.round(norm * maxH));
        const x = padX + i * (barW + barGap);
        ctx.fillStyle = norm > 0.72 ? '#fbbf24' : accent;
        ctx.fillRect(x, baseY - bh, barW, bh);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(x, baseY - bh, barW, 1.5);
      }
    } else {
      for (let i = 0; i < bars; i++) {
        const x = padX + i * (barW + barGap);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(x, baseY - 2, barW, 2);
      }
    }

    // 6-track micro level bars on right (matches SCOPE)
    const barAreaX = w - 76;
    const lvlW = 9;
    for (let i = 0; i < state.tracks.length; i++) {
      const lvl = Math.min(1, this.audio.trackLevels[i] || 0);
      const bx = barAreaX + i * 12;
      const maxBh = h - 4;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(bx, top + 2, lvlW, maxBh);
      const bh = Math.round(lvl * maxBh);
      ctx.fillStyle = state.tracks[i]?.color || accent;
      ctx.fillRect(bx, top + 2 + (maxBh - bh), lvlW, bh);
    }

    ctx.font = 'bold 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = theme.screenDim;
    ctx.fillText(`SPEC · ${seq.isPlaying ? 'LIVE' : 'IDLE'}`, padX, top + h - 2);
  }

  _drawEnv(ctx, w, top, h, accent, track, theme) {
    const p = track.isDrum ? (track.lanes[track.selectedLane || 0] || track) : track;
    const decay = Math.max(0.05, p.decay ?? 0.4);
    const filter = p.filter ?? 0.6;
    const drive = p.drive ?? 0.3;

    const gx = 8;
    const gy = top + 3;
    const gw = w - 118;
    const gh = h - 7;

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeRect(gx, gy, gw, gh);

    ctx.beginPath();
    ctx.moveTo(gx, gy + gh);
    ctx.lineTo(gx + 10, gy + 4);
    const endX = gx + 14 + decay * (gw - 20);
    ctx.quadraticCurveTo(gx + 22, gy + gh * (0.42 - filter * 0.2), endX, gy + gh);
    ctx.lineTo(gx + gw, gy + gh);
    ctx.closePath();
    ctx.fillStyle = `${accent}33`;
    ctx.fill();

    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(gx, gy + gh);
    ctx.lineTo(gx + 10, gy + 4);
    ctx.quadraticCurveTo(gx + 22, gy + gh * (0.42 - filter * 0.2), endX, gy + gh);
    ctx.stroke();

    const rx = gx + gw + 10;
    ctx.font = 'bold 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = theme.screenFg;
    ctx.fillText(`ENG ${track.isDrum ? (p.short || 'DRM') : track.engine.toUpperCase()}`, rx, top + 9);
    ctx.fillStyle = theme.screenDim;
    ctx.fillText(`DCY ${Math.round(decay * 100)}%`, rx, top + 21);
    ctx.fillText(`FLT ${Math.round(filter * 100)}%`, rx, top + 32);
    ctx.fillText(`DRV ${Math.round(drive * 100)}%`, rx, top + 43);
  }

  _drawMiniSteps(ctx, w, top, h, state, seq) {
    const ptn = state.patterns[state.currentPattern];
    if (!ptn) return;
    const padX = 8;
    const cellW = (w - padX * 2) / 16;
    const rowH = (h - 4) / 6;
    const playStep = seq.isPlaying && seq.displayStep >= 0 ? seq.displayStep % 16 : -1;

    for (let t = 0; t < 6; t++) {
      const track = state.tracks[t];
      const y = top + 2 + t * rowH;
      for (let s = 0; s < 16; s++) {
        const x = padX + s * cellW;
        let on = false;
        if (track.isDrum) {
          on = (ptn.tracks[t] || []).some((lane) => lane?.[s]?.active);
        } else {
          on = Boolean(ptn.tracks[t]?.[s]?.active);
        }
        ctx.fillStyle = on ? track.color : (s % 4 === 0 ? '#1b2230' : '#111620');
        ctx.fillRect(x + 1, y + 0.5, Math.max(2, cellW - 2.5), Math.max(2, rowH - 1.5));
      }
    }

    if (playStep >= 0) {
      const px = padX + playStep * cellW;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px, top + 1, cellW, h - 3);
    }
  }
}
