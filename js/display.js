import { PATTERN_NAMES } from './data.js';

const MODES = ['SCOPE', 'ENV', 'STEP'];

export class MiniDisplay {
  constructor(canvas, audio, getState, getSequencer) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.audio = audio;
    this.getState = getState;
    this.getSequencer = getSequencer;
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
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const state = this.getState();
    const seq = this.getSequencer();
    const track = state.tracks[state.selectedTrack] || state.tracks[0];
    const accent = track.color || '#f59e0b';

    // Crisp OLED background + subtle scanline sheen
    ctx.fillStyle = '#070a0f';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(255,255,255,0.02)';
    for (let y = 0; y < h; y += 3) {
      ctx.fillRect(0, y, w, 1);
    }

    // Header status bar (Skiff-like tiny telemetry)
    ctx.fillStyle = '#101622';
    ctx.fillRect(0, 0, w, 18);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 17, w, 1);

    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    const ptnLabel = PATTERN_NAMES[state.currentPattern] || 'A';
    ctx.fillStyle = '#eef2f7';
    ctx.fillText(`PTN:${ptnLabel}`, 6, 9);

    ctx.fillStyle = accent;
    const trLabel = track.isDrum ? `T1:${(track.presetName || 'KIT').slice(0, 7).toUpperCase()}` : `T${track.id + 1}:${(track.presetName || track.name).slice(0, 8).toUpperCase()}`;
    ctx.fillText(trLabel, 54, 9);

    // Active FX / ARP chips on right side
    const activeChips = [];
    if (track.arp?.enabled && !track.isDrum) activeChips.push('ARP');
    Object.entries(this.audio.perfFx).forEach(([k, v]) => {
      if (v) activeChips.push(k === 'revThrow' ? 'REV' : k === 'dlyThrow' ? 'DLY' : k === 'tapestop' ? 'BRK' : k.toUpperCase());
    });
    if (state.fx?.modMode && state.fx.modMode !== 'off') activeChips.push(state.fx.modMode.slice(0, 3).toUpperCase());

    const chipText = activeChips.length ? activeChips.slice(0, 2).join(' ') : `${state.bpm} BPM`;
    ctx.fillStyle = activeChips.length ? '#2dd4bf' : '#8b95a7';
    const tw = ctx.measureText(chipText).width;
    ctx.fillText(chipText, w - tw - 6, 9);

    // Main screen body (y: 18..h)
    const bodyTop = 20;
    const bodyH = h - bodyTop - 4;

    if (this.mode === 'SCOPE') {
      this._drawScope(ctx, w, bodyTop, bodyH, accent, state, seq);
    } else if (this.mode === 'ENV') {
      this._drawEnv(ctx, w, bodyTop, bodyH, accent, track);
    } else {
      this._drawMiniSteps(ctx, w, bodyTop, bodyH, state, seq);
    }

    // Tiny mode badge bottom-right
    ctx.font = 'bold 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(139,149,167,0.75)';
    const m = `${this.mode} ▸`;
    ctx.fillText(m, w - ctx.measureText(m).width - 6, h - 8);
  }

  _drawScope(ctx, w, top, h, accent, state, seq) {
    // Subtle center grid line
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, top + h * 0.52);
    ctx.lineTo(w, top + h * 0.52);
    ctx.stroke();

    // Live audio waveform
    const wave = this.audio.getWaveformData();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (wave && wave.length) {
      const slice = (w - 86) / wave.length;
      for (let i = 0; i < wave.length; i++) {
        const v = (wave[i] - 128) / 128;
        const x = 4 + i * slice;
        const y = top + h * 0.52 + v * (h * 0.42);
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
    for (let i = 0; i < 6; i++) {
      const lvl = Math.min(1, this.audio.trackLevels[i] || 0);
      const bx = barAreaX + i * 12;
      const maxBh = h - 14;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(bx, top + 2, barW, maxBh);
      const bh = Math.round(lvl * maxBh);
      ctx.fillStyle = state.tracks[i]?.color || accent;
      ctx.fillRect(bx, top + 2 + (maxBh - bh), barW, bh);
    }

    // Playhead / latest event readout bottom-left
    const recent = performance.now() - this.audio.lastEvent.time < 900;
    const evtText = recent ? this.audio.lastEvent.label : (seq.isPlaying ? `STEP ${String((seq.displayStep >= 0 ? seq.displayStep : 0) + 1).padStart(2, '0')}` : 'STOPPED · TAP SCREEN');
    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = recent ? '#eef2f7' : '#8b95a7';
    ctx.fillText(evtText, 6, top + h - 4);
  }

  _drawEnv(ctx, w, top, h, accent, track) {
    const p = track.isDrum ? (track.lanes[track.selectedLane || 0] || track) : track;
    const decay = Math.max(0.05, p.decay ?? 0.4);
    const filter = p.filter ?? 0.6;
    const drive = p.drive ?? 0.3;

    // Envelope curve area
    const gx = 8;
    const gy = top + 6;
    const gw = w - 118;
    const gh = h - 18;

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeRect(gx, gy, gw, gh);

    // Filled envelope curve
    ctx.beginPath();
    ctx.moveTo(gx, gy + gh);
    ctx.lineTo(gx + 10, gy + 6);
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
    ctx.lineTo(gx + 10, gy + 6);
    ctx.quadraticCurveTo(gx + 22, gy + gh * (0.42 - filter * 0.2), endX, gy + gh);
    ctx.stroke();

    // Right readout column
    const rx = gx + gw + 10;
    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#eef2f7';
    ctx.fillText(`ENG ${track.isDrum ? (p.short || 'DRM') : track.engine.toUpperCase()}`, rx, top + 12);
    ctx.fillStyle = '#8b95a7';
    ctx.fillText(`DCY ${Math.round(decay * 100)}%`, rx, top + 26);
    ctx.fillText(`FLT ${Math.round(filter * 100)}%`, rx, top + 38);
    ctx.fillText(`DRV ${Math.round(drive * 100)}%`, rx, top + 50);
  }

  _drawMiniSteps(ctx, w, top, h, state, seq) {
    const ptn = state.patterns[state.currentPattern];
    if (!ptn) return;
    const padX = 8;
    const cellW = (w - padX * 2) / 16;
    const rowH = (h - 10) / 6;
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
        ctx.fillRect(x + 1, y + 1, Math.max(2, cellW - 2.5), Math.max(2, rowH - 2));
      }
    }

    if (playStep >= 0) {
      const px = padX + playStep * cellW;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px, top + 1, cellW, h - 10);
    }
  }
}
