import { EQ_BANDS, getStepNotes } from './data.js';
import { buildArpNotes } from './sequencer.js';
import { encodeAudioBufferToWav } from './samples.js';

function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

function createNoise(ctx, dur = 1.0) {
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function routeOffline(ctx, dest, node, gainVal, panVal) {
  const g = ctx.createGain();
  g.gain.value = Math.max(0, Math.min(1.5, gainVal));
  if (typeof ctx.createStereoPanner === 'function') {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, panVal || 0));
    node.connect(g);
    g.connect(p);
    p.connect(dest);
  } else {
    node.connect(g);
    g.connect(dest);
  }
}

function connectEqChainOffline(ctx, inputNode, params, time) {
  if (!params || !ctx) return inputNode;
  const active = EQ_BANDS.some((band) => Math.abs(Number(params[band.key]) || 0) >= 0.05);
  if (!active) return inputNode;
  let tail = inputNode;
  EQ_BANDS.forEach((band) => {
    const db = Math.max(-12, Math.min(12, Number(params[band.key]) || 0));
    if (Math.abs(db) < 0.05) return;
    const f = ctx.createBiquadFilter();
    f.type = band.type;
    f.frequency.setValueAtTime(band.freq, time);
    f.Q.setValueAtTime(band.q, time);
    f.gain.setValueAtTime(db, time);
    tail.connect(f);
    tail = f;
  });
  return tail;
}

function renderOfflineSample(ctx, dest, buf, p, rootNote, note, vel, t, gateSec, parentGain) {
  const dur = buf.duration || 0.1;
  const sNorm = Math.max(0, Math.min(0.95, typeof p.sampleStart === 'number' ? p.sampleStart : 0));
  const eNorm = Math.max(sNorm + 0.05, Math.min(1, typeof p.sampleEnd === 'number' ? p.sampleEnd : 1));
  const offset = sNorm * dur;
  const playLen = Math.max(0.03, (eNorm - sNorm) * dur);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const semis = (note + (p.tune || 0) + ((p.sampleFine || 0) / 100)) - rootNote;
  src.playbackRate.setValueAtTime(Math.max(0.03125, Math.min(32, Math.pow(2, semis / 12))), t);

  const mode = p.sampleMode || (p.sampleLoop ? 'loop' : 'oneshot');
  if (mode === 'loop') {
    src.loop = true;
    src.loopStart = offset;
    src.loopEnd = Math.min(dur, offset + playLen);
  }
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(320 + (p.filter ?? 0.85) * 14000, t);
  const gainBoost = Math.max(0, Math.min(3, typeof p.sampleGain === 'number' ? p.sampleGain : 1));
  const natural = playLen / src.playbackRate.value;
  const playDur = gateSec ? Math.min(natural, Math.max(0.04, gateSec)) : natural;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(0.9 * gainBoost, t + 0.004);
  env.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.04, playDur));
  src.connect(filter);
  const eqTail = connectEqChainOffline(ctx, filter, p, t);
  eqTail.connect(env);
  routeOffline(ctx, dest, env, vel * (p.level ?? 0.8) * parentGain, p.pan || 0);
  if (mode === 'loop') {
    src.start(t, offset);
    src.stop(t + Math.max(0.06, playDur + 0.05));
  } else {
    src.start(t, offset, playLen);
    src.stop(t + Math.max(0.06, playDur + 0.05));
  }
}

function renderOfflineDrum(ctx, dest, noiseBuf, sampleBuffers, track, laneIdx, vel, t) {
  const lane = track.lanes[laneIdx];
  if (!lane) return;
  const sampleKey = lane.sampleId || `drum-${track.id}-${laneIdx}`;
  const sBuf = sampleBuffers?.get(sampleKey);
  if (sBuf) {
    renderOfflineSample(ctx, dest, sBuf, lane, lane.note, lane.note, vel, t, null, track.level ?? 0.9);
    return;
  }
  const freq = midiToFreq(lane.note + (lane.tune || 0));
  const gainLevel = vel * (lane.level ?? 0.8) * (track.level ?? 0.9);
  if (lane.key === 'kick') {
    const o = ctx.createOscillator();
    const e = ctx.createGain();
    const d = 0.14 + (lane.decay || 0.4) * 0.55;
    o.type = 'sine';
    o.frequency.setValueAtTime(Math.max(40, freq * 2.5), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(34, freq * 0.82), t + 0.05);
    e.gain.setValueAtTime(0.001, t);
    e.gain.linearRampToValueAtTime(0.95, t + 0.004);
    e.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(e);
    routeOffline(ctx, dest, e, gainLevel, lane.pan || 0);
    o.start(t); o.stop(t + d + 0.04);
  } else if (lane.key === 'snare' || lane.key === 'clap') {
    const n = ctx.createBufferSource();
    n.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900 + (lane.filter || 0.6) * 2800, t);
    const e = ctx.createGain();
    const d = 0.08 + (lane.decay || 0.25) * 0.28;
    e.gain.setValueAtTime(0.8, t);
    e.gain.exponentialRampToValueAtTime(0.0001, t + d);
    n.connect(bp); bp.connect(e);
    routeOffline(ctx, dest, e, gainLevel, lane.pan || 0);
    n.start(t); n.stop(t + d + 0.03);
  } else if (lane.key === 'ch' || lane.key === 'oh') {
    const n = ctx.createBufferSource();
    n.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6200, t);
    const e = ctx.createGain();
    const d = lane.key === 'oh' ? 0.14 + (lane.decay || 0.4) * 0.35 : 0.035 + (lane.decay || 0.08) * 0.08;
    e.gain.setValueAtTime(0.55, t);
    e.gain.exponentialRampToValueAtTime(0.0001, t + d);
    n.connect(hp); hp.connect(e);
    routeOffline(ctx, dest, e, gainLevel, lane.pan || 0);
    n.start(t); n.stop(t + d + 0.03);
  } else {
    const o = ctx.createOscillator();
    const e = ctx.createGain();
    const d = 0.08 + (lane.decay || 0.2) * 0.25;
    o.type = 'triangle';
    o.frequency.setValueAtTime(freq * 1.4, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.04);
    e.gain.setValueAtTime(0.65, t);
    e.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(e);
    routeOffline(ctx, dest, e, gainLevel, lane.pan || 0);
    o.start(t); o.stop(t + d + 0.03);
  }
}

function renderOfflineSynth(ctx, dest, sampleBuffers, track, note, vel, t, gateSec) {
  if (track.engine === 'sampler') {
    const sBuf = sampleBuffers?.get(track.sampleId || `track-${track.id}`);
    if (sBuf) renderOfflineSample(ctx, dest, sBuf, track, track.sampleRoot ?? 60, note, vel, t, gateSec, 1);
    return;
  }
  const freq = midiToFreq(note + (track.tune || 0));
  if (track.engine === 'guitar') {
    const sr = ctx.sampleRate || 44100;
    const baseDecay = Math.max(0.35 + (track.decay ?? 0.55) * 1.35, gateSec ? gateSec * 1.25 : 0);
    const len = Math.max(256, Math.floor(sr * Math.min(2.2, baseDecay + 0.2)));
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const safeFreq = Math.max(55, Math.min(1800, freq));
    const periodF = Math.max(4, sr / safeFreq);
    const periodInt = Math.ceil(periodF) + 2;
    const dBuf = new Float32Array(periodInt);
    const exLen = Math.max(4, Math.floor(periodF));
    const bright = Math.max(0.1, Math.min(1, track.filter ?? 0.72));
    let lpS = 0;
    for (let i = 0; i < exLen; i++) {
      lpS += (0.25 + bright * 0.5) * ((Math.random() * 2 - 1) - lpS);
      dBuf[i] = lpS * 0.85 + Math.sin((2 * Math.PI * i) / periodF) * 0.2;
    }
    const damp = Math.min(0.998, Math.max(0.96, 0.985 + (track.decay ?? 0.55) * 0.012));
    let wi = exLen % periodInt;
    let peak = 0.001;
    for (let i = 0; i < len; i++) {
      let rp = wi - periodF;
      while (rp < 0) rp += periodInt;
      const r0 = Math.floor(rp) % periodInt;
      const r1 = (r0 + 1) % periodInt;
      const frac = rp - Math.floor(rp);
      const y = damp * (0.5 * (dBuf[r0] + frac * (dBuf[r1] - dBuf[r0])) + 0.5 * dBuf[r1]);
      dBuf[wi] = y;
      wi = (wi + 1) % periodInt;
      out[i] = y;
      const ay = Math.abs(y);
      if (ay > peak) peak = ay;
    }
    const norm = peak > 0.001 ? Math.min(1.5, 0.85 / peak) : 1;
    for (let i = 0; i < len; i++) out[i] *= norm;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.setValueAtTime(130, t);
    body.gain.value = 4.2;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.7, t + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, t + baseDecay);
    src.connect(body);
    body.connect(env);
    routeOffline(ctx, dest, env, vel * (track.level ?? 0.78), track.pan || 0);
    src.start(t);
    src.stop(t + baseDecay + 0.05);
    return;
  }
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(280 + (track.filter ?? 0.65) * 5200, t);
  filter.Q.value = 1.2 + (track.drive || 0) * 4;
  const env = ctx.createGain();
  const baseDecay = Math.max(0.14 + (track.decay ?? 0.45) * 0.85, gateSec ? gateSec * 1.1 : 0);
  const atk = Math.max(0.003, typeof track.attack === 'number' ? 0.003 + track.attack * 0.8 : 0.008);
  const rel = Math.max(0.03, typeof track.release === 'number' ? 0.03 + track.release * 0.9 : baseDecay * 0.35);
  const total = Math.max(atk + rel + 0.04, baseDecay);
  const peak = track.engine === 'pad' ? 0.3 : 0.52;
  const sus = typeof track.sustain === 'number' ? Math.max(0.05, track.sustain) : 0.65;

  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(peak, t + atk);
  env.gain.linearRampToValueAtTime(Math.max(0.001, peak * sus), t + atk + (total - atk) * 0.45);
  env.gain.exponentialRampToValueAtTime(0.0001, t + total);

  const o = ctx.createOscillator();
  o.type = track.engine === 'bass' ? 'sawtooth' : track.engine === 'lead' ? 'sawtooth' : track.engine === 'pad' ? 'triangle' : 'sine';
  o.frequency.setValueAtTime(freq, t);
  o.connect(filter);
  filter.connect(env);
  routeOffline(ctx, dest, env, vel * (track.level ?? 0.78), track.pan || 0);
  o.start(t);
  o.stop(t + total + 0.04);
}

export async function renderProjectToWavBlob(state, sampleBuffers) {
  const sampleRate = 44100;
  const bpm = Math.max(40, state.bpm || 118);
  const sixteenth = (60 / bpm) * 0.25;
  const swingAmt = (state.swing || 0) / 100;
  const ptnIndices = (state.chainEnabled && Array.isArray(state.chain) && state.chain.length > 0)
    ? state.chain
    : [state.currentPattern || 0];

  // Calculate total render duration
  let totalSteps = 0;
  ptnIndices.forEach((idx) => {
    totalSteps += (state.patterns[idx]?.length || 16);
  });
  const totalSec = Math.max(1, totalSteps * sixteenth + 1.2);
  const ctx = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate);
  const master = ctx.createGain();
  master.gain.value = state.fx?.master ?? 0.84;
  master.connect(ctx.destination);
  const busDest = master;
  const noiseBuf = createNoise(ctx, 1.0);
  const hasSolo = state.tracks.some((t) => t.solo);

  const vt = state.tracks.find((t) => t.isVocal);
  const vocalAudible = vt && (hasSolo ? vt.solo : !vt.mute);
  const activeVocalEnds = new Map();

  let cursorTime = 0.04;
  let cursorBar = 0;
  ptnIndices.forEach((ptnIdx) => {
    const pattern = state.patterns[ptnIdx];
    if (!pattern) return;
    const len = pattern.length || 16;
    for (let sIdx = 0; sIdx < len; sIdx++) {
      if (sIdx === 0 && vocalAudible && Array.isArray(state.vocalTakes) && state.vocalTakes.length > 0) {
        state.vocalTakes.forEach((tk) => {
          if (tk.mute) return;
          if (state.chainEnabled && typeof tk.startBar === 'number' && Number.isFinite(tk.startBar)) {
            if (Math.abs(cursorBar - tk.startBar) > 0.05) return;
          } else {
            const scope = tk.patternIdx ?? 'all';
            if (scope !== 'all' && Number(scope) !== ptnIdx) return;
          }
          const syncMode = tk.syncMode || 'cross';
          const prevEnd = activeVocalEnds.get(tk.id) || 0;
          if (syncMode === 'cross' && cursorTime < prevEnd - 0.02) return;
          const b = sampleBuffers?.get(tk.id);
          if (!b) return;
          const offsetSec = Math.max(0, Math.min(Math.max(0, b.duration - 0.02), (typeof tk.offsetMs === 'number' ? tk.offsetMs : 40) / 1000));
          const s = ctx.createBufferSource();
          s.buffer = b;
          const hpf = ctx.createBiquadFilter();
          hpf.type = 'highpass';
          hpf.frequency.setValueAtTime(85, cursorTime);
          const lpf = ctx.createBiquadFilter();
          lpf.type = 'lowpass';
          lpf.frequency.setValueAtTime(420 + (vt.filter ?? 0.92) * 16500, cursorTime);
          const g = ctx.createGain();
          g.gain.setValueAtTime(Math.max(0, Math.min(2, (tk.volume ?? 1) * (vt.level ?? 0.9))), cursorTime);
          s.connect(hpf);
          hpf.connect(lpf);
          const eqTail = connectEqChainOffline(ctx, lpf, vt, cursorTime);
          eqTail.connect(g);
          if (typeof ctx.createStereoPanner === 'function') {
            const pan = ctx.createStereoPanner();
            pan.pan.setValueAtTime(vt.pan || 0, cursorTime);
            g.connect(pan);
            pan.connect(busDest);
          } else {
            g.connect(busDest);
          }
          s.start(cursorTime, offsetSec);
          activeVocalEnds.set(tk.id, cursorTime + Math.max(0, b.duration - offsetSec));
        });
      }
      state.tracks.forEach((track, tIdx) => {
        const audible = hasSolo ? track.solo : !track.mute;
        if (!audible) return;
        if (track.isDrum) {
          const lanesSteps = pattern.tracks[tIdx];
          if (!Array.isArray(lanesSteps)) return;
          track.lanes.forEach((lane, lIdx) => {
            if (lane.mute) return;
            const st = lanesSteps[lIdx]?.[sIdx];
            if (!st || !st.active) return;
            const ratch = Math.max(1, Math.min(4, st.ratchet || 1));
            const subDur = sixteenth / ratch;
            for (let r = 0; r < ratch; r++) {
              renderOfflineDrum(ctx, busDest, noiseBuf, sampleBuffers, track, lIdx, st.velocity ?? 0.85, cursorTime + r * subDur);
            }
          });
          return;
        }
        const st = pattern.tracks[tIdx]?.[sIdx];
        if (!st || !st.active) return;
        const stepNotes = getStepNotes(st, track.defaultNote);
        const stepLen = Math.max(0.5, Math.min(8, Number(st.len) || 1));
        const gateSec = sixteenth * stepLen;
        const polyScale = stepNotes.length > 1 ? 1 / Math.sqrt(stepNotes.length) : 1;
        const lockedTrack = (st.locks && typeof st.locks === 'object') ? { ...track, ...st.locks } : track;
        if (track.arp && track.arp.enabled) {
          const seqNotes = buildArpNotes(stepNotes, track.arp, state.scale);
          const count = Math.max(2, Math.min(4, track.arp.rate || 3));
          const subDur = sixteenth / count;
          for (let r = 0; r < count; r++) {
            renderOfflineSynth(ctx, busDest, sampleBuffers, lockedTrack, seqNotes[r % seqNotes.length], st.velocity ?? 0.85, cursorTime + r * subDur, subDur * 0.95);
          }
          return;
        }
        const strumSec = (stepNotes.length > 1 && Number(st.strumMs) > 0)
          ? Math.max(8, Math.min(50, Number(st.strumMs))) / 1000
          : 0;
        const playOrder = (strumSec > 0 && st.strumDir === -1) ? [...stepNotes].reverse() : stepNotes;
        playOrder.forEach((n, nIdx) => {
          renderOfflineSynth(ctx, busDest, sampleBuffers, lockedTrack, n, (st.velocity ?? 0.85) * polyScale, cursorTime + nIdx * strumSec, gateSec);
        });
      });
      const isEven = sIdx % 2 === 0;
      cursorTime += isEven ? sixteenth * (1 + swingAmt * 0.5) : sixteenth * (1 - swingAmt * 0.5);
    }
    cursorBar += len / 16;
  });

  const rendered = await ctx.startRendering();
  const wavAb = encodeAudioBufferToWav(rendered);
  return new Blob([wavAb], { type: 'audio/wav' });
}
