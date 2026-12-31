import { EQ_BANDS, midiToFreq } from './data.js';

function createSoftClipCurve(amount = 2) {
  const n = 1024;
  const curve = new Float32Array(n);
  const k = Math.max(0.1, amount);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return curve;
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.crackleBuffer = null;
    this.busIn = null;
    this.analyser = null;
    this.waveData = null;
    this.freqData = null;
    this.masterGain = null;
    this.compressor = null;
    this.lastEvent = { note: '', trackId: 0, label: 'READY', time: 0 };
    this.sampleBuffers = new Map();
    this.sampleMeta = new Map();

    // Send FX
    this.reverbNode = null;
    this.reverbGain = null;
    this.delayNode = null;
    this.delayFilter = null;
    this.delayFeedback = null;
    this.delayGain = null;

    // Insert Mod FX (Flanger / Phaser)
    this.modDry = null;
    this.modWet = null;
    this.flangerDelay = null;
    this.flangerFb = null;
    this.flangerLfo = null;
    this.flangerDepth = null;
    this.phaserStages = [];
    this.phaserLfo = null;
    this.phaserDepth = null;
    this.phaserOut = null;
    this.flangerOut = null;

    // Vinyl & Performance FX
    this.vinylFilter = null;
    this.vinylGain = null;
    this.vinylSource = null;
    this.perfLpf = null;
    this.perfHpf = null;
    this.perfGate = null;
    this.perfDry = null;
    this.perfWet = null;
    this.perfProc = null;
    this.gateTimer = null;
    this.stutterTimer = null;

    // Live Ring-Buffer FX state (Tape Stop / Beat Repeat / Reverse / Bitcrush)
    this.fxRingSize = 131072; // ~2.7s @ 48kHz stereo
    this.fxRingL = new Float32Array(this.fxRingSize);
    this.fxRingR = new Float32Array(this.fxRingSize);
    this.fxWritePos = 0;
    this.fxReadPos = 0;
    this.tapeRate = 1.0;
    this.tapeActive = false;
    this.repeatActive = false;
    this.repeatLen = 11025;
    this.repeatStart = 0;
    this.reverseActive = false;
    this.reversePos = 0;
    this.crushActive = false;
    this.crushHoldL = 0;
    this.crushHoldR = 0;
    this.crushCounter = 0;

    this.fxState = {
      master: 0.84,
      reverbMode: 'hall',
      reverbMix: 0.28,
      reverbDecay: 2.3,
      delayMix: 0.24,
      delayTime: 0.375,
      delayFeedback: 0.44,
      delayFilter: 2400,
      modMode: 'off',
      modMix: 0.38,
      modRate: 0.45,
      vinylAmount: 0.0
    };
    this.perfFx = {
      lpf: false,
      hpf: false,
      gate: false,
      tapestop: false,
      stutter: false,
      reverse: false,
      crush: false,
      vinyl: false,
      revThrow: false,
      dlyThrow: false
    };
    this.currentBpm = 118;
    this.trackLevels = new Float32Array(8);
  }

  init() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;

    this.ctx = new AC();
    this.noiseBuffer = this._createNoiseBuffer(1.5);
    this.crackleBuffer = this._createCrackleBuffer(4.0);

    this.busIn = this.ctx.createGain();
    this.busIn.gain.value = 1.0;

    // Send: Reverb
    this.reverbNode = this.ctx.createConvolver();
    this.reverbNode.buffer = this._createReverbImpulse(this.fxState.reverbMode, this.fxState.reverbDecay);
    this.reverbGain = this.ctx.createGain();
    this.reverbGain.gain.value = this.fxState.reverbMix;

    // Send: Dub Delay
    this.delayNode = this.ctx.createDelay(2.0);
    this.delayNode.delayTime.value = this._calcDelaySeconds(this.currentBpm, this.fxState.delayTime);
    this.delayFilter = this.ctx.createBiquadFilter();
    this.delayFilter.type = 'lowpass';
    this.delayFilter.frequency.value = this.fxState.delayFilter;
    this.delayFeedback = this.ctx.createGain();
    this.delayFeedback.gain.value = this.fxState.delayFeedback;
    this.delayGain = this.ctx.createGain();
    this.delayGain.gain.value = this.fxState.delayMix;

    this.delayNode.connect(this.delayFilter);
    this.delayFilter.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);
    this.delayFilter.connect(this.delayGain);

    this.reverbNode.connect(this.reverbGain);
    this.reverbGain.connect(this.busIn);
    this.delayGain.connect(this.busIn);

    // Insert Modulation (Dry + Flanger + Phaser)
    this.modDry = this.ctx.createGain();
    this.modWet = this.ctx.createGain();
    this.modDry.gain.value = 1.0;
    this.modWet.gain.value = 0.0;

    // Flanger
    this.flangerDelay = this.ctx.createDelay(0.05);
    this.flangerDelay.delayTime.value = 0.004;
    this.flangerFb = this.ctx.createGain();
    this.flangerFb.gain.value = 0.58;
    this.flangerLfo = this.ctx.createOscillator();
    this.flangerLfo.type = 'sine';
    this.flangerLfo.frequency.value = this.fxState.modRate;
    this.flangerDepth = this.ctx.createGain();
    this.flangerDepth.gain.value = 0.0028;
    this.flangerLfo.connect(this.flangerDepth);
    this.flangerDepth.connect(this.flangerDelay.delayTime);
    this.flangerLfo.start();
    this.flangerOut = this.ctx.createGain();
    this.flangerOut.gain.value = 0;

    this.busIn.connect(this.flangerDelay);
    this.flangerDelay.connect(this.flangerFb);
    this.flangerFb.connect(this.flangerDelay);
    this.flangerDelay.connect(this.flangerOut);
    this.flangerOut.connect(this.modWet);

    // Phaser (4-stage allpass)
    this.phaserStages = [0, 1, 2, 3].map(() => {
      const f = this.ctx.createBiquadFilter();
      f.type = 'allpass';
      f.frequency.value = 900;
      f.Q.value = 1.6;
      return f;
    });
    for (let i = 0; i < this.phaserStages.length - 1; i++) {
      this.phaserStages[i].connect(this.phaserStages[i + 1]);
    }
    this.phaserLfo = this.ctx.createOscillator();
    this.phaserLfo.type = 'sine';
    this.phaserLfo.frequency.value = this.fxState.modRate;
    this.phaserDepth = this.ctx.createGain();
    this.phaserDepth.gain.value = 650;
    this.phaserLfo.connect(this.phaserDepth);
    this.phaserStages.forEach((st) => this.phaserDepth.connect(st.frequency));
    this.phaserLfo.start();
    this.phaserOut = this.ctx.createGain();
    this.phaserOut.gain.value = 0;

    this.busIn.connect(this.phaserStages[0]);
    this.phaserStages[this.phaserStages.length - 1].connect(this.phaserOut);
    this.phaserOut.connect(this.modWet);

    this.busIn.connect(this.modDry);

    // Post-mod Vinyl & Performance Filter Chain
    this.vinylFilter = this.ctx.createBiquadFilter();
    this.vinylFilter.type = 'lowpass';
    this.vinylFilter.frequency.value = 20000;

    this.perfLpf = this.ctx.createBiquadFilter();
    this.perfLpf.type = 'lowpass';
    this.perfLpf.frequency.value = 20000;
    this.perfLpf.Q.value = 2.4;

    this.perfHpf = this.ctx.createBiquadFilter();
    this.perfHpf.type = 'highpass';
    this.perfHpf.frequency.value = 20;
    this.perfHpf.Q.value = 2.2;

    this.perfGate = this.ctx.createGain();
    this.perfGate.gain.value = 1.0;

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -12;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.14;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.fxState.master;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.7;
    this.waveData = new Uint8Array(this.analyser.frequencyBinCount);
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

    // Vinyl crackle generator loop
    this.vinylGain = this.ctx.createGain();
    this.vinylGain.gain.value = 0;
    this.vinylSource = this.ctx.createBufferSource();
    this.vinylSource.buffer = this.crackleBuffer;
    this.vinylSource.loop = true;
    this.vinylSource.connect(this.vinylGain);
    this.vinylGain.connect(this.compressor);
    this.vinylSource.start();

    this.modDry.connect(this.vinylFilter);
    this.modWet.connect(this.vinylFilter);
    this.vinylFilter.connect(this.perfLpf);
    this.perfLpf.connect(this.perfHpf);
    this.perfHpf.connect(this.perfGate);

    // Bypassable buffer FX path so normal playback has zero ScriptProcessorNode latency
    this.perfDry = this.ctx.createGain();
    this.perfWet = this.ctx.createGain();
    this.perfDry.gain.value = 1.0;
    this.perfWet.gain.value = 0.0;
    this.perfGate.connect(this.perfDry);
    this.perfDry.connect(this.compressor);

    // Real-time buffer FX node: prefer off-main-thread AudioWorklet, fallback to ScriptProcessorNode
    this.perfWorklet = null;
    if (typeof this.ctx.createScriptProcessor === 'function') {
      this.perfProc = this.ctx.createScriptProcessor(2048, 2, 2);
      this.perfProc.onaudioprocess = (ev) => this._processBufferFx(ev);
      this.perfGate.connect(this.perfProc);
      this.perfProc.connect(this.perfWet);
      this.perfWet.connect(this.compressor);
    }
    this._initFxWorklet();

    this.compressor.connect(this.analyser);
    this.analyser.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    this.updateFx(this.fxState, this.currentBpm);
    return this.ctx;
  }

  async unlock() {
    this.init();
    if (!this.ctx) return false;
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch (_) {}
    }
    try {
      const buf = this.ctx.createBuffer(1, 1, 22050);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch (_) {}
    return this.ctx.state === 'running';
  }

  get currentTime() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  updateFx(fx, bpm = this.currentBpm) {
    const prevMode = this.fxState.reverbMode;
    const prevDecay = this.fxState.reverbDecay;
    this.fxState = { ...this.fxState, ...fx };
    this.currentBpm = bpm;
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.fxState.master, now, 0.02);

    const revTarget = this.perfFx.revThrow ? Math.min(1, this.fxState.reverbMix + 0.5) : this.fxState.reverbMix;
    const dlyTarget = this.perfFx.dlyThrow ? Math.min(0.9, this.fxState.delayMix + 0.45) : this.fxState.delayMix;
    const fbTarget = this.perfFx.dlyThrow ? 0.68 : Math.min(0.72, this.fxState.delayFeedback);

    this.reverbGain.gain.setTargetAtTime(revTarget, now, 0.03);
    this.delayGain.gain.setTargetAtTime(dlyTarget, now, 0.03);
    this.delayFeedback.gain.setTargetAtTime(fbTarget, now, 0.03);
    this.delayFilter.frequency.setTargetAtTime(this.fxState.delayFilter || 2400, now, 0.04);
    this.delayNode.delayTime.setTargetAtTime(this._calcDelaySeconds(bpm, this.fxState.delayTime), now, 0.04);

    if (prevMode !== this.fxState.reverbMode || Math.abs(prevDecay - this.fxState.reverbDecay) > 0.08) {
      this.reverbNode.buffer = this._createReverbImpulse(this.fxState.reverbMode, this.fxState.reverbDecay);
    }

    // Modulation insert
    const modMode = this.fxState.modMode || 'off';
    const modMix = modMode === 'off' ? 0 : (this.fxState.modMix ?? 0.35);
    this.modDry.gain.setTargetAtTime(1 - modMix * 0.45, now, 0.02);
    this.modWet.gain.setTargetAtTime(modMix, now, 0.02);
    this.flangerOut.gain.setTargetAtTime(modMode === 'flanger' ? 0.85 : 0, now, 0.02);
    this.phaserOut.gain.setTargetAtTime(modMode === 'phaser' ? 0.9 : 0, now, 0.02);
    this.flangerLfo.frequency.setTargetAtTime(Math.max(0.08, this.fxState.modRate || 0.45), now, 0.04);
    this.phaserLfo.frequency.setTargetAtTime(Math.max(0.08, (this.fxState.modRate || 0.45) * 1.4), now, 0.04);

    // Vinyl Sim (strictly silence crackle when amount is near zero)
    const vinylAmt = this.perfFx.vinyl ? Math.max(0.72, this.fxState.vinylAmount) : (this.fxState.vinylAmount || 0);
    const vinylCutoff = 20000 - vinylAmt * 15500;
    this.vinylFilter.frequency.setTargetAtTime(Math.max(2400, vinylCutoff), now, 0.04);
    this.vinylGain.gain.setTargetAtTime(vinylAmt < 0.01 ? 0 : vinylAmt * 0.18, now, 0.03);
  }

  _connectEqChain(inputNode, params, time) {
    if (!params || !this.ctx) return inputNode;
    const active = EQ_BANDS.some((band) => Math.abs(Number(params[band.key]) || 0) >= 0.05);
    if (!active) return inputNode;
    let tail = inputNode;
    EQ_BANDS.forEach((band) => {
      const db = Math.max(-12, Math.min(12, Number(params[band.key]) || 0));
      if (Math.abs(db) < 0.05) return;
      const f = this.ctx.createBiquadFilter();
      f.type = band.type;
      f.frequency.setValueAtTime(band.freq, time);
      f.Q.setValueAtTime(band.q, time);
      f.gain.setValueAtTime(db, time);
      tail.connect(f);
      tail = f;
    });
    return tail;
  }

  async _initFxWorklet() {
    if (!this.ctx || !this.ctx.audioWorklet || typeof AudioWorkletNode !== 'function') return;
    try {
      await this.ctx.audioWorklet.addModule('./js/fx-worklet.js');
      const node = new AudioWorkletNode(this.ctx, 'stepbox-fx-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2]
      });
      if (this.perfProc) {
        try { this.perfGate.disconnect(this.perfProc); } catch (_) {}
        try { this.perfProc.disconnect(this.perfWet); } catch (_) {}
        this.perfProc.onaudioprocess = null;
        this.perfProc = null;
      }
      this.perfGate.connect(node);
      node.connect(this.perfWet);
      this.perfWet.connect(this.compressor);
      this.perfWorklet = node;
    } catch (_) {
      // Keep ScriptProcessorNode fallback when AudioWorklet cannot load
    }
  }

  _syncPerfProcBypass() {
    if (!this.ctx || !this.perfDry || !this.perfWet) return;
    const active = Boolean(this.tapeActive || this.repeatActive || this.reverseActive || this.crushActive);
    const now = this.ctx.currentTime;
    this.perfDry.gain.setTargetAtTime(active ? 0.0 : 1.0, now, 0.006);
    this.perfWet.gain.setTargetAtTime(active ? 1.0 : 0.0, now, 0.006);
  }

  setPerfFx(key, active) {
    this.init();
    this.perfFx[key] = Boolean(active);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    if (key === 'lpf') {
      this.perfLpf.Q.setTargetAtTime(active ? 5.5 : 1.0, now, 0.03);
      this.perfLpf.frequency.setTargetAtTime(active ? 420 : 20000, now, 0.09);
    } else if (key === 'hpf') {
      this.perfHpf.Q.setTargetAtTime(active ? 4.8 : 1.0, now, 0.03);
      this.perfHpf.frequency.setTargetAtTime(active ? 1450 : 20, now, 0.08);
    } else if (key === 'tapestop') {
      if (active && !this.tapeActive) {
        this.fxReadPos = this.fxWritePos;
      }
      this.tapeActive = active;
      if (!active) {
        this.tapeRate = 1.0;
        if (!this.perfFx.lpf) this.perfLpf.frequency.setTargetAtTime(20000, now, 0.06);
      }
    } else if (key === 'stutter') {
      if (active && !this.repeatActive) {
        const sr = this.ctx.sampleRate || 48000;
        const sixteenthSec = (60 / Math.max(40, this.currentBpm)) / 4;
        this.repeatLen = Math.max(2048, Math.min(this.fxRingSize / 2, Math.floor(sr * sixteenthSec)));
        this.repeatStart = (this.fxWritePos - this.repeatLen + this.fxRingSize) % this.fxRingSize;
        this.fxReadPos = 0;
      }
      this.repeatActive = active;
      this._syncGateTimers();
    } else if (key === 'reverse') {
      if (active && !this.reverseActive) {
        this.reversePos = this.fxWritePos;
      }
      this.reverseActive = active;
    } else if (key === 'crush') {
      this.crushActive = active;
    } else if (key === 'gate') {
      this._syncGateTimers();
    } else if (key === 'vinyl' || key === 'revThrow' || key === 'dlyThrow') {
      this.updateFx(this.fxState, this.currentBpm);
    }
    if (this.perfWorklet && ['tapestop', 'stutter', 'reverse', 'crush'].includes(key)) {
      this.perfWorklet.port.postMessage({ type: 'set', key, active: Boolean(active), bpm: this.currentBpm });
    }
    this._syncPerfProcBypass();
  }

  _processBufferFx(ev) {
    const inL = ev.inputBuffer.getChannelData(0);
    const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
    const outL = ev.outputBuffer.getChannelData(0);
    const outR = ev.outputBuffer.getChannelData(1);
    const size = this.fxRingSize;
    const ringL = this.fxRingL;
    const ringR = this.fxRingR;
    const len = inL.length;

    const anyBufFx = this.tapeActive || this.repeatActive || this.reverseActive || this.crushActive;

    for (let i = 0; i < len; i++) {
      // Continuously capture incoming mix into ring buffer when not frozen in repeat
      const w = this.fxWritePos;
      if (!this.repeatActive) {
        ringL[w] = inL[i];
        ringR[w] = inR[i];
        this.fxWritePos = (w + 1) % size;
      }

      if (!anyBufFx) {
        outL[i] = inL[i];
        outR[i] = inR[i];
        continue;
      }

      let sL = inL[i];
      let sR = inR[i];

      if (this.tapeActive) {
        const idx = ((Math.floor(this.fxReadPos) % size) + size) % size;
        sL = ringL[idx];
        sR = ringR[idx];
        this.fxReadPos = (this.fxReadPos + this.tapeRate) % size;
        this.tapeRate = Math.max(0.0, this.tapeRate - 0.000048);
        if (this.tapeRate < 0.02) {
          sL *= this.tapeRate * 50;
          sR *= this.tapeRate * 50;
        }
      } else if (this.repeatActive) {
        const idx = (this.repeatStart + Math.floor(this.fxReadPos)) % size;
        sL = ringL[idx];
        sR = ringR[idx];
        this.fxReadPos = (this.fxReadPos + 1) % this.repeatLen;
      } else if (this.reverseActive) {
        const idx = ((this.reversePos % size) + size) % size;
        sL = ringL[idx];
        sR = ringR[idx];
        this.reversePos = (this.reversePos - 1 + size) % size;
      }

      if (this.crushActive) {
        this.crushCounter = (this.crushCounter + 1) % 7; // ~7kHz lo-fi crunch
        if (this.crushCounter === 0) {
          const levels = 12; // ~4-5 bit grit
          this.crushHoldL = Math.round(sL * levels) / levels;
          this.crushHoldR = Math.round(sR * levels) / levels;
        }
        sL = this.crushHoldL;
        sR = this.crushHoldR;
      }

      outL[i] = sL;
      outR[i] = sR;
    }
  }

  _syncGateTimers() {
    if (this.gateTimer) {
      window.clearInterval(this.gateTimer);
      this.gateTimer = null;
    }
    if (this.stutterTimer) {
      window.clearInterval(this.stutterTimer);
      this.stutterTimer = null;
    }
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this.perfFx.gate) {
      this.perfGate.gain.setTargetAtTime(1.0, now, 0.015);
      return;
    }

    const ms = Math.max(55, (60000 / this.currentBpm) / 4); // 16th-note trance gate
    let step = 0;
    const pattern = [1, 0, 1, 0, 1, 1, 0, 1];
    this.gateTimer = window.setInterval(() => {
      if (!this.ctx) return;
      const g = pattern[step % pattern.length] ? 1.0 : 0.04;
      step++;
      this.perfGate.gain.setTargetAtTime(g, this.ctx.currentTime, 0.005);
    }, ms);
  }

  _calcDelaySeconds(bpm, beatMult) {
    const secPerBeat = 60 / Math.max(40, bpm);
    return Math.min(1.8, Math.max(0.05, secPerBeat * beatMult));
  }

  _createNoiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  _createCrackleBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      let s = (Math.random() * 2 - 1) * 0.04; // subtle hiss
      const r = Math.random();
      if (r > 0.9992) s += (Math.random() * 2 - 1) * 0.85; // dust pop
      else if (r > 0.997) s += (Math.random() * 2 - 1) * 0.25; // light crackle
      data[i] = s;
    }
    return buf;
  }

  _createReverbImpulse(mode = 'hall', duration = 2.2) {
    const rate = this.ctx.sampleRate;
    const dur = mode === 'room' ? Math.min(1.6, duration * 0.55) : mode === 'spring' ? Math.min(2.6, duration * 0.85) : Math.max(0.6, Math.min(4.8, duration));
    const len = Math.floor(rate * dur);
    const impulse = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const p = i / len;
        let env = Math.pow(1 - p, mode === 'room' ? 3.8 : 2.3);
        let n = Math.random() * 2 - 1;
        if (mode === 'spring') {
          n = n * 0.7 + Math.sin(i * 0.08 + ch) * 0.3;
          env *= 0.8 + 0.2 * Math.sin(i * 0.015);
        }
        data[i] = n * env;
      }
    }
    return impulse;
  }

  _connectOutput(node, trackId, params, vel, time, parentGain = 1.0) {
    const out = this.ctx.createGain();
    const level = Math.max(0.0001, (params.level ?? 0.8) * parentGain * vel);
    out.gain.setValueAtTime(level, time);

    let tail = out;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const pan = this.ctx.createStereoPanner();
      pan.pan.setValueAtTime(params.pan || 0, time);
      out.connect(pan);
      tail = pan;
    }

    node.connect(out);
    tail.connect(this.busIn);

    const revAmt = (params.reverb || 0) + (this.perfFx.revThrow ? 0.5 : 0);
    if (revAmt > 0.005) {
      const revSend = this.ctx.createGain();
      revSend.gain.setValueAtTime(Math.min(1, revAmt), time);
      tail.connect(revSend);
      revSend.connect(this.reverbNode);
    }

    const dlyAmt = (params.delay || 0) + (this.perfFx.dlyThrow ? 0.55 : 0);
    if (dlyAmt > 0.005) {
      const dlySend = this.ctx.createGain();
      dlySend.gain.setValueAtTime(Math.min(1, dlyAmt), time);
      tail.connect(dlySend);
      dlySend.connect(this.delayNode);
    }

    this.trackLevels[trackId] = Math.min(1, Math.max(this.trackLevels[trackId], level));
  }

  decayMeters() {
    for (let i = 0; i < this.trackLevels.length; i++) {
      this.trackLevels[i] *= 0.86;
      if (this.trackLevels[i] < 0.01) this.trackLevels[i] = 0;
    }
  }

  getWaveformData() {
    if (!this.analyser || !this.waveData) return null;
    this.analyser.getByteTimeDomainData(this.waveData);
    return this.waveData;
  }

  getFrequencyData() {
    if (!this.analyser || !this.freqData) return null;
    this.analyser.getByteFrequencyData(this.freqData);
    return this.freqData;
  }

  noteEvent(trackId, label) {
    this.lastEvent = { trackId, label, time: performance.now() };
  }

  playClick(accent = false, time = null) {
    if (!this.ctx) this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const t = time !== null ? time : this.ctx.currentTime + 0.002;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(accent ? 1320 : 880, t);
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(accent ? 0.22 : 0.12, t + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    osc.connect(env);
    env.connect(this.masterGain || this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.05);
  }

  setSampleBuffer(key, audioBuffer, meta = null) {
    if (!key) return;
    if (audioBuffer) {
      this.sampleBuffers.set(key, audioBuffer);
      if (meta) this.sampleMeta.set(key, meta);
    } else {
      this.sampleBuffers.delete(key);
      this.sampleMeta.delete(key);
    }
  }

  getSampleBuffer(key) {
    return this.sampleBuffers.get(key) || null;
  }

  getSampleMeta(key) {
    return this.sampleMeta.get(key) || null;
  }

  async decodeAudio(arrayBuffer) {
    if (!this.ctx) this.init();
    if (!this.ctx) throw new Error('AudioContext unavailable');
    const copy = arrayBuffer.slice(0);
    return await this.ctx.decodeAudioData(copy);
  }

  _playSample(key, tid, p, rootNote, note, vel, t, gateSec = null, parentGain = 1.0) {
    const buf = this.sampleBuffers.get(key);
    if (!buf) return false;
    const dur = buf.duration || 0.1;
    const sNorm = Math.max(0, Math.min(0.95, typeof p.sampleStart === 'number' ? p.sampleStart : 0));
    const eNorm = Math.max(sNorm + 0.05, Math.min(1, typeof p.sampleEnd === 'number' ? p.sampleEnd : 1));
    const offset = sNorm * dur;
    const playLen = Math.max(0.03, (eNorm - sNorm) * dur);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const semis = (note + (p.tune || 0) + ((p.sampleFine || 0) / 100)) - rootNote;
    src.playbackRate.setValueAtTime(Math.max(0.03125, Math.min(32, Math.pow(2, semis / 12))), t);

    const mode = p.sampleMode || (p.sampleLoop ? 'loop' : 'oneshot');
    const loopOn = mode === 'loop';
    if (loopOn) {
      src.loop = true;
      src.loopStart = offset;
      src.loopEnd = Math.min(dur, offset + playLen);
    }

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320 + (p.filter ?? 0.85) * 14000, t);
    filter.Q.value = 0.7 + (p.drive || 0) * 4.5;

    const env = this.ctx.createGain();
    const rate = src.playbackRate.value;
    const naturalSec = playLen / rate;
    const gainBoost = Math.max(0, Math.min(3, typeof p.sampleGain === 'number' ? p.sampleGain : 1));
    const peak = 0.92 * gainBoost;

    let playDur;
    if (mode === 'loop') {
      playDur = gateSec ? Math.max(0.08, gateSec * 0.98) : 0.3 + (p.decay ?? 0.6) * 1.5;
    } else if (gateSec) {
      // Clamp sample length to gateSec during SEQ/ARP so rapid notes stay crisp instead of smearing
      playDur = Math.min(naturalSec, Math.max(0.04, gateSec * (mode === 'gate' ? 0.95 : 1.05)));
    } else {
      playDur = naturalSec;
    }

    const fadeInSec = Math.max(0.002, Math.min(playDur * 0.5, (p.sampleFadeIn || 0) * playDur));
    const fadeOutSec = Math.max(0.006, Math.min(playDur * 0.5, (p.sampleFadeOut || 0) * playDur));
    const atk = Math.max(fadeInSec, typeof p.attack === 'number' ? 0.002 + p.attack * 0.4 : 0.003);
    const rel = Math.max(fadeOutSec, typeof p.release === 'number' ? 0.008 + p.release * 0.4 : 0.02);
    const total = Math.max(0.03, gateSec ? Math.min(playDur + Math.min(rel, 0.08), naturalSec) : Math.max(playDur, 0.04));

    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + Math.min(atk, total * 0.48));
    if (total > atk + rel) {
      const sus = typeof p.sustain === 'number' ? Math.max(0.08, p.sustain) : 1.0;
      env.gain.setValueAtTime(peak, t + Math.min(atk, total * 0.48));
      env.gain.linearRampToValueAtTime(peak * sus, t + Math.max(atk, total - rel));
    }
    env.gain.exponentialRampToValueAtTime(0.0001, t + total);

    src.connect(filter);
    const eqTail = this._connectEqChain(filter, p, t);
    eqTail.connect(env);
    this._connectOutput(env, tid, p, vel, t, parentGain);
    if (loopOn) {
      src.start(t, offset);
      src.stop(t + total + 0.04);
    } else {
      src.start(t, offset, playLen);
      src.stop(t + total + 0.05);
    }
    return true;
  }

  triggerDrum(track, laneIdx, velocity = 0.85, time = null) {
    if (!this.ctx) this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const lane = track.lanes?.[laneIdx];
    if (!lane) return;
    const t = time !== null ? time : this.ctx.currentTime + 0.005;
    const freq = midiToFreq(lane.note + (lane.tune || 0));
    const parentGain = track.level ?? 0.9;
    this.noteEvent(track.id, lane.short);

    const sampleKey = lane.sampleId || `drum-${track.id}-${laneIdx}`;
    if (this.sampleBuffers.has(sampleKey)) {
      this._playSample(sampleKey, track.id, lane, lane.note, lane.note, velocity, t, null, parentGain);
      return;
    }

    switch (lane.key) {
      case 'kick': this._playKick(track.id, lane, freq, velocity, t, parentGain); break;
      case 'snare': this._playSnare(track.id, lane, freq, velocity, t, parentGain); break;
      case 'clap': this._playClap(track.id, lane, velocity, t, parentGain); break;
      case 'ch': this._playHat(track.id, lane, velocity, t, parentGain, false); break;
      case 'oh': this._playHat(track.id, lane, velocity, t, parentGain, true); break;
      case 'perc': this._playPerc(track.id, lane, freq, velocity, t, parentGain); break;
      default: this._playPerc(track.id, lane, freq, velocity, t, parentGain);
    }
  }

  trigger(track, note, velocity = 0.85, time = null, gateSec = null) {
    if (!this.ctx) this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const t = time !== null ? time : this.ctx.currentTime + 0.005;
    const freq = midiToFreq(note + (track.tune || 0));
    const effTrack = gateSec && gateSec > 0
      ? { ...track, decay: Math.max(track.decay || 0.25, Math.min(1.0, (gateSec * 0.95) / 1.15)) }
      : track;
    this.noteEvent(track.id, `${track.short} ${Math.round(freq)}Hz`);

    switch (effTrack.engine) {
      case 'bass': this._playBass(effTrack, freq, velocity, t, gateSec); break;
      case 'fm': this._playFM(effTrack, freq, velocity, t, gateSec); break;
      case 'pad': this._playPad(effTrack, freq, velocity, t, gateSec); break;
      case 'lead': this._playLead(effTrack, freq, velocity, t, gateSec); break;
      case 'pluck': this._playPluck(effTrack, freq, velocity, t, gateSec); break;
      case 'guitar': this._playGuitar(effTrack, freq, velocity, t, gateSec); break;
      case 'lofi': this._playLofi(effTrack, freq, velocity, t, gateSec); break;
      case 'sampler': this._playSample(effTrack.sampleId || `track-${effTrack.id}`, effTrack.id, effTrack, effTrack.sampleRoot ?? 60, note, velocity, t, gateSec, 1.0); break;
      default: this._playFM(effTrack, freq, velocity, t, gateSec);
    }
  }

  noteOn(track, note, velocity = 0.85, voiceId = note, startTime = null) {
    if (!this.ctx) this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (!this.sustainedVoices) this.sustainedVoices = new Map();
    if (this.sustainedVoices.has(voiceId)) this.noteOff(voiceId, 0.04);

    const t = typeof startTime === 'number' ? startTime : this.ctx.currentTime + 0.004;
    const freq = midiToFreq(note + (track.tune || 0));
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const cut = 280 + (track.filter ?? 0.65) * 5800;
    filter.frequency.setValueAtTime(cut, t);
    filter.Q.value = track.engine === 'lead' ? 2 + (track.drive || 0) * 5 : 1.1 + (track.drive || 0) * 2.5;

    const env = this.ctx.createGain();
    const peak = track.engine === 'pad' ? 0.34 : track.engine === 'lead' ? 0.38 : 0.56;
    const atkDef = track.engine === 'pad' ? 0.14 : 0.012;
    const atk = Math.max(0.003, Math.min(1.5, typeof track.attack === 'number' ? 0.003 + track.attack * 1.2 : atkDef));
    const dcy = Math.max(0.04, 0.04 + (track.decay ?? 0.5) * 0.9);
    const susLevel = typeof track.sustain === 'number' ? Math.max(0.05, Math.min(1.0, track.sustain)) : 0.72;
    const sus = peak * susLevel;
    const rel = Math.max(0.04, typeof track.release === 'number' ? 0.04 + track.release * 1.8 : 0.24);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + atk);
    env.gain.setTargetAtTime(sus, t + atk, dcy * 0.35);

    const oscs = [];
    const addOsc = (type, f, det = 0) => {
      const o = this.ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (det) o.detune.setValueAtTime(det, t);
      o.connect(filter);
      o.start(t);
      oscs.push(o);
    };

    if (track.engine === 'sampler') {
      const buf = this.sampleBuffers.get(track.sampleId || `track-${track.id}`);
      if (!buf) return;
      const dur = buf.duration || 0.1;
      const sNorm = Math.max(0, Math.min(0.95, typeof track.sampleStart === 'number' ? track.sampleStart : 0));
      const eNorm = Math.max(sNorm + 0.05, Math.min(1, typeof track.sampleEnd === 'number' ? track.sampleEnd : 1));
      const offset = sNorm * dur;
      const playLen = Math.max(0.03, (eNorm - sNorm) * dur);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const rootNote = track.sampleRoot ?? 60;
      const semis = (note + (track.tune || 0) + ((track.sampleFine || 0) / 100)) - rootNote;
      src.playbackRate.setValueAtTime(Math.max(0.03125, Math.min(32, Math.pow(2, semis / 12))), t);
      const mode = track.sampleMode || (track.sampleLoop ? 'loop' : 'gate');
      if (mode === 'loop') {
        src.loop = true;
        src.loopStart = offset;
        src.loopEnd = Math.min(dur, offset + playLen);
        src.start(t, offset);
      } else {
        src.start(t, offset, playLen);
      }
      filter.frequency.setValueAtTime(320 + (track.filter ?? 0.85) * 14000, t);
      const gainBoost = Math.max(0, Math.min(3, typeof track.sampleGain === 'number' ? track.sampleGain : 1));
      const gainNode = this.ctx.createGain();
      gainNode.gain.setValueAtTime(gainBoost, t);
      src.connect(gainNode);
      gainNode.connect(filter);
      const eqTail = this._connectEqChain(filter, track, t);
      eqTail.connect(env);
      this._connectOutput(env, track.id, track, velocity, t);
      this.noteEvent(track.id, `${track.short} SMPL`);
      this.sustainedVoices.set(voiceId, { oscs: [src], env, trackId: track.id, release: rel });
      return;
    }

    if (track.engine === 'bass') {
      addOsc('sawtooth', freq);
      addOsc('triangle', freq * 0.5);
    } else if (track.engine === 'pad') {
      addOsc('sawtooth', freq, -9);
      addOsc('triangle', freq * 1.5, 0);
      addOsc('sawtooth', freq * 2, 9);
    } else if (track.engine === 'lead') {
      addOsc('sawtooth', freq);
      addOsc('square', freq * (1 + (track.drive || 0) * 0.012));
    } else if (track.engine === 'guitar') {
      const buf = this._getGuitarBuffer(freq, track.filter ?? 0.72, track.decay ?? 0.58, 2.2, track.presetId === 'gtr-nylon' || track.presetId === 'gtr-bossa');
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(filter);
      src.start(t);
      oscs.push(src);
    } else if (track.engine === 'lofi') {
      const o = this.ctx.createOscillator();
      const lfo = this.ctx.createOscillator();
      const lg = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, t);
      lfo.frequency.setValueAtTime(4.8, t);
      lg.gain.setValueAtTime(freq * (0.007 + (track.drive || 0) * 0.018), t);
      lfo.connect(lg); lg.connect(o.frequency);
      o.connect(filter);
      o.start(t); lfo.start(t);
      oscs.push(o, lfo);
    } else {
      // fm / pluck sustain voice
      const c = this.ctx.createOscillator();
      const m = this.ctx.createOscillator();
      const mg = this.ctx.createGain();
      c.type = track.engine === 'pluck' ? 'sawtooth' : 'sine';
      m.type = 'sine';
      c.frequency.setValueAtTime(freq, t);
      m.frequency.setValueAtTime(freq * ((track.drive || 0) > 0.45 ? 2 : 1.5), t);
      mg.gain.setValueAtTime(freq * (0.3 + (track.drive || 0) * 2.2), t);
      mg.gain.setTargetAtTime(freq * 0.18, t, 0.25);
      m.connect(mg); mg.connect(c.frequency);
      c.connect(filter);
      c.start(t); m.start(t);
      oscs.push(c, m);
    }

    filter.connect(env);
    this._connectOutput(env, track.id, track, velocity, t);
    this.noteEvent(track.id, `${track.short} HOLD`);
    this.sustainedVoices.set(voiceId, { oscs, env, trackId: track.id, release: rel });
  }

  noteOff(voiceId, releaseSec = null) {
    if (!this.sustainedVoices || !this.sustainedVoices.has(voiceId)) return;
    const voice = this.sustainedVoices.get(voiceId);
    this.sustainedVoices.delete(voiceId);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const rel = releaseSec !== null ? releaseSec : (voice.release || 0.22);
    try {
      voice.env.gain.cancelScheduledValues(now);
      voice.env.gain.setValueAtTime(Math.max(0.0001, voice.env.gain.value), now);
      voice.env.gain.exponentialRampToValueAtTime(0.0001, now + rel);
      voice.oscs.forEach((o) => {
        try { o.stop(now + rel + 0.04); } catch (_) {}
      });
    } catch (_) {}
  }

  allNotesOff(releaseSec = 0.12) {
    if (!this.sustainedVoices) return;
    [...this.sustainedVoices.keys()].forEach((id) => this.noteOff(id, releaseSec));
  }

  playVocalTake(id, buffer, volume = 1.0, track = null, opts = {}) {
    if (!buffer) return;
    if (!this.ctx) this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (!this.activeVocalSources) this.activeVocalSources = new Map();
    this.stopVocalTake(id);

    const when = typeof opts.when === 'number' ? Math.max(this.ctx.currentTime, opts.when) : this.ctx.currentTime;
    const offsetSec = Math.max(0, Math.min(Math.max(0, buffer.duration - 0.02), opts.offsetSec || 0));

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (opts.loop) {
      src.loop = true;
      src.loopStart = offsetSec;
      src.loopEnd = buffer.duration;
    }

    // Vocal conditioning: 85Hz high-pass + gentle compressor + track low-pass filter
    const hpf = this.ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.setValueAtTime(85, when);
    hpf.Q.setValueAtTime(0.7, when);

    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-18, when);
    comp.knee.setValueAtTime(12, when);
    comp.ratio.setValueAtTime(3.2, when);
    comp.attack.setValueAtTime(0.008, when);
    comp.release.setValueAtTime(0.14, when);

    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    const filterNorm = track && typeof track.filter === 'number' ? track.filter : 0.92;
    lpf.frequency.setValueAtTime(420 + filterNorm * 16500, when);

    const g = this.ctx.createGain();
    const trkLvl = track ? (track.level ?? 0.9) : 1.0;
    const gainVal = Math.max(0, Math.min(2.0, volume * trkLvl));
    g.gain.setValueAtTime(gainVal, when);

    src.connect(hpf);
    hpf.connect(comp);
    comp.connect(lpf);
    const eqTail = this._connectEqChain(lpf, track, when);
    eqTail.connect(g);

    let tail = g;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const pan = this.ctx.createStereoPanner();
      pan.pan.setValueAtTime(track ? (track.pan || 0) : 0, when);
      g.connect(pan);
      tail = pan;
    }

    tail.connect(this.busIn || this.masterGain || this.ctx.destination);

    const revAmt = (track ? (track.reverb || 0) : 0) + (this.perfFx?.revThrow ? 0.5 : 0);
    if (revAmt > 0.005 && this.reverbNode) {
      const rg = this.ctx.createGain();
      rg.gain.setValueAtTime(Math.min(1, revAmt), when);
      tail.connect(rg);
      rg.connect(this.reverbNode);
    }

    const dlyAmt = (track ? (track.delay || 0) : 0) + (this.perfFx?.dlyThrow ? 0.55 : 0);
    if (dlyAmt > 0.005 && this.delayNode) {
      const dg = this.ctx.createGain();
      dg.gain.setValueAtTime(Math.min(1, dlyAmt), when);
      tail.connect(dg);
      dg.connect(this.delayNode);
    }

    const trackId = track ? track.id : 6;
    this.trackLevels[trackId] = Math.min(1, Math.max(this.trackLevels[trackId] || 0, gainVal * 0.85));

    src.onended = () => {
      const entry = this.activeVocalSources?.get(id);
      if (entry && entry.src === src) this.activeVocalSources.delete(id);
    };
    src.start(when, offsetSec);
    this.activeVocalSources.set(id, { src, gainNode: g });
    this.noteEvent(trackId, 'VOC TAKE');
  }

  setVocalTakeVolume(id, volume = 1.0, track = null) {
    const entry = this.activeVocalSources?.get(id);
    if (!entry || !entry.gainNode || !this.ctx) return;
    const trkLvl = track ? (track.level ?? 0.9) : 1.0;
    const gainVal = Math.max(0, Math.min(2.0, volume * trkLvl));
    entry.gainNode.gain.setTargetAtTime(gainVal, this.ctx.currentTime, 0.015);
  }

  isVocalTakePlaying(id) {
    return Boolean(this.activeVocalSources?.has(id));
  }

  stopVocalTake(id) {
    const entry = this.activeVocalSources?.get(id);
    if (!entry) return;
    try { entry.src.stop(); } catch (_) {}
    this.activeVocalSources.delete(id);
  }

  stopAllVocalTakes() {
    if (!this.activeVocalSources) return;
    [...this.activeVocalSources.keys()].forEach((id) => this.stopVocalTake(id));
  }

  // --- Drum Voices ---
  _playKick(tid, p, freq, vel, t, parentGain) {
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    const shaper = this.ctx.createWaveShaper();
    shaper.curve = createSoftClipCurve(1 + (p.drive || 0) * 5);

    const decay = 0.14 + (p.decay || 0.4) * 0.68;
    const baseFreq = Math.max(34, Math.min(86, freq * 0.82));
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq * (2.6 + (p.filter || 0.5) * 2.4), t);
    osc.frequency.exponentialRampToValueAtTime(baseFreq, t + 0.045 + (p.decay || 0.4) * 0.04);

    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(1.0, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.001, t + decay);

    osc.connect(shaper);
    shaper.connect(env);
    this._connectOutput(env, tid, p, vel, t, parentGain);
    osc.start(t);
    osc.stop(t + decay + 0.05);
  }

  _playSnare(tid, p, freq, vel, t, parentGain) {
    const decay = 0.08 + (p.decay || 0.25) * 0.38;
    const mix = this.ctx.createGain();
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900 + (p.filter || 0.6) * 3400, t);
    bp.Q.value = 0.8 + (p.drive || 0) * 2.2;
    const nEnv = this.ctx.createGain();
    nEnv.gain.setValueAtTime(0.85, t);
    nEnv.gain.exponentialRampToValueAtTime(0.001, t + decay);
    noise.connect(bp); bp.connect(nEnv); nEnv.connect(mix);
    noise.start(t); noise.stop(t + decay + 0.03);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const bodyF = Math.max(120, Math.min(340, freq * 2.2));
    osc.frequency.setValueAtTime(bodyF * 1.45, t);
    osc.frequency.exponentialRampToValueAtTime(bodyF, t + 0.045);
    const oEnv = this.ctx.createGain();
    oEnv.gain.setValueAtTime(0.58, t);
    oEnv.gain.exponentialRampToValueAtTime(0.001, t + decay * 0.6);
    osc.connect(oEnv); oEnv.connect(mix);
    osc.start(t); osc.stop(t + decay * 0.65 + 0.03);

    this._connectOutput(mix, tid, p, vel, t, parentGain);
  }

  _playClap(tid, p, vel, t, parentGain) {
    const mix = this.ctx.createGain();
    const decay = 0.1 + (p.decay || 0.3) * 0.35;
    [0, 0.011, 0.024].forEach((offset, idx) => {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1100 + (p.filter || 0.7) * 2200, t + offset);
      bp.Q.value = 1.4 + (p.drive || 0) * 2.5;
      const env = this.ctx.createGain();
      const d = idx === 2 ? decay : 0.04;
      env.gain.setValueAtTime(0.001, t + offset);
      env.gain.linearRampToValueAtTime(idx === 2 ? 0.85 : 0.65, t + offset + 0.003);
      env.gain.exponentialRampToValueAtTime(0.001, t + offset + d);
      noise.connect(bp); bp.connect(env); env.connect(mix);
      noise.start(t + offset); noise.stop(t + offset + d + 0.03);
    });
    this._connectOutput(mix, tid, p, vel, t, parentGain);
  }

  _playHat(tid, p, vel, t, parentGain, isOpen) {
    const decay = isOpen ? 0.18 + (p.decay || 0.4) * 0.55 : 0.025 + (p.decay || 0.08) * 0.16;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(4200 + (p.filter || 0.8) * 4800, t);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(7200 + (p.tune || 0) * 280, t);
    bp.Q.value = 1.1 + (p.drive || 0) * 3.5;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.72, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + decay);
    noise.connect(hp); hp.connect(bp); bp.connect(env);
    this._connectOutput(env, tid, p, vel, t, parentGain);
    noise.start(t); noise.stop(t + decay + 0.03);
  }

  _playPerc(tid, p, freq, vel, t, parentGain) {
    const decay = 0.06 + (p.decay || 0.2) * 0.35;
    const osc = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const env = this.ctx.createGain();
    osc.type = 'triangle';
    mod.type = 'square';
    const base = Math.max(140, freq * 2);
    osc.frequency.setValueAtTime(base * 1.4, t);
    osc.frequency.exponentialRampToValueAtTime(base * 0.9, t + decay * 0.4);
    mod.frequency.setValueAtTime(base * 1.47, t);
    modGain.gain.setValueAtTime(base * (0.2 + (p.drive || 0.3) * 1.6), t);
    modGain.gain.exponentialRampToValueAtTime(1, t + decay * 0.5);
    env.gain.setValueAtTime(0.7, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + decay);
    mod.connect(modGain); modGain.connect(osc.frequency);
    osc.connect(env);
    this._connectOutput(env, tid, p, vel, t, parentGain);
    osc.start(t); mod.start(t);
    osc.stop(t + decay + 0.03); mod.stop(t + decay + 0.03);
  }

  _applyAdsrOneShot(env, track, peak, defaultAtk, decayDur, t) {
    const atk = Math.max(0.003, typeof track.attack === 'number' ? 0.003 + track.attack * 0.85 : defaultAtk);
    const sus = typeof track.sustain === 'number' ? Math.max(0.05, Math.min(1.0, track.sustain)) : 0.65;
    const rel = Math.max(0.03, typeof track.release === 'number' ? 0.03 + track.release * 1.1 : decayDur * 0.45);
    const total = Math.max(atk + rel + 0.04, decayDur + (typeof track.release === 'number' ? track.release * 0.6 : 0));
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + atk);
    env.gain.linearRampToValueAtTime(Math.max(0.001, peak * sus), t + atk + Math.max(0.02, (total - atk) * 0.42));
    env.gain.exponentialRampToValueAtTime(0.0001, t + total);
    return total;
  }

  // --- Melodic Synth Voices ---
  _playBass(track, freq, vel, t, gateSec = null) {
    const baseDecay = Math.max(0.1 + track.decay * 0.78, gateSec ? gateSec * 1.1 : 0);
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq * 0.5, t);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const baseCut = 110 + track.filter * 2400;
    filter.frequency.setValueAtTime(baseCut * 2.6, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(70, baseCut * 0.4), t + baseDecay * 0.78);
    filter.Q.value = 1.6 + track.drive * 10;
    const env = this.ctx.createGain();
    const total = this._applyAdsrOneShot(env, track, 0.76, 0.007, baseDecay, t);
    osc1.connect(filter); osc2.connect(filter); filter.connect(env);
    this._connectOutput(env, track.id, track, vel, t);
    osc1.start(t); osc2.start(t);
    osc1.stop(t + total + 0.05); osc2.stop(t + total + 0.05);
  }

  _playFM(track, freq, vel, t, gateSec = null) {
    const baseDecay = Math.max(0.14 + track.decay * 1.15, gateSec ? gateSec * 1.15 : 0);
    const carrier = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const mod2 = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const mod2Gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    const ratio = track.drive > 0.72 ? 3.5 : track.drive > 0.45 ? 2.0 : track.drive > 0.2 ? 1.5 : 1.0;
    const ratio2 = track.filter > 0.6 ? 5.02 : 4.01;
    carrier.type = 'sine'; mod.type = 'sine'; mod2.type = 'sine';
    carrier.frequency.setValueAtTime(freq, t);
    mod.frequency.setValueAtTime(freq * ratio, t);
    mod2.frequency.setValueAtTime(freq * ratio2, t);
    const modDepth = freq * (0.4 + track.drive * 4.5);
    modGain.gain.setValueAtTime(modDepth, t);
    modGain.gain.exponentialRampToValueAtTime(Math.max(1, modDepth * 0.08), t + baseDecay * 0.72);
    // Transient FM-1 metallic attack operator
    const mod2Depth = freq * (0.15 + track.filter * 1.8) * (0.4 + vel * 0.6);
    mod2Gain.gain.setValueAtTime(mod2Depth, t);
    mod2Gain.gain.exponentialRampToValueAtTime(1, t + Math.min(0.18, baseDecay * 0.28));
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480 + track.filter * 7200, t);
    filter.Q.value = 0.9 + track.drive * 2.4;
    const total = this._applyAdsrOneShot(env, track, 0.62, 0.004, baseDecay, t);
    mod2.connect(mod2Gain); mod2Gain.connect(mod.frequency);
    mod.connect(modGain); modGain.connect(carrier.frequency);
    carrier.connect(filter); filter.connect(env);
    this._connectOutput(env, track.id, track, vel, t);
    carrier.start(t); mod.start(t); mod2.start(t);
    carrier.stop(t + total + 0.06); mod.stop(t + total + 0.06); mod2.stop(t + total + 0.06);
  }

  _playPad(track, freq, vel, t, gateSec = null) {
    const baseDecay = Math.max(0.4 + track.decay * 1.5, gateSec ? gateSec * 1.35 : 0);
    const intervals = [0, 7, 12];
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300 + track.filter * 4200, t);
    filter.Q.value = 1 + track.drive * 3;
    const env = this.ctx.createGain();
    const total = this._applyAdsrOneShot(env, track, 0.24, 0.05 + track.decay * 0.09, baseDecay, t);
    intervals.forEach((semi, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx === 1 ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(freq * Math.pow(2, semi / 12), t);
      osc.detune.setValueAtTime((idx - 1) * 9, t);
      osc.connect(filter);
      osc.start(t); osc.stop(t + total + 0.06);
    });
    filter.connect(env);
    this._connectOutput(env, track.id, track, vel, t);
  }

  _playLead(track, freq, vel, t, gateSec = null) {
    const baseDecay = Math.max(0.14 + track.decay * 0.72, gateSec ? gateSec * 1.15 : 0);
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'square';
    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq * (1 + track.drive * 0.015), t);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(600 + track.filter * 6000, t);
    filter.Q.value = 2 + track.drive * 6;
    const env = this.ctx.createGain();
    const total = this._applyAdsrOneShot(env, track, 0.36, 0.009, baseDecay, t);
    osc1.connect(filter); osc2.connect(filter); filter.connect(env);
    this._connectOutput(env, track.id, track, vel, t);
    osc1.start(t); osc2.start(t);
    osc1.stop(t + total + 0.05); osc2.stop(t + total + 0.05);
  }

  _getGuitarBuffer(freq, brightness = 0.72, decay = 0.58, durationSec = 2.0, isNylon = false) {
    if (!this._guitarBufCache) this._guitarBufCache = new Map();
    const sr = this.ctx.sampleRate || 44100;
    const safeFreq = Math.max(55, Math.min(1800, freq));
    const bBucket = Math.round(brightness * 10);
    const dBucket = Math.round(decay * 10);
    const durBucket = Math.round(durationSec * 2);
    const key = `${Math.round(safeFreq * 4)}:${bBucket}:${dBucket}:${durBucket}:${isNylon ? 1 : 0}`;
    if (this._guitarBufCache.has(key)) return this._guitarBufCache.get(key);

    const len = Math.max(256, Math.floor(sr * durationSec));
    const buf = this.ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);

    // Exact fractional delay length keeps high strings in tune
    const periodF = Math.max(4, sr / safeFreq);
    const periodInt = Math.ceil(periodF) + 2;
    const delayBuf = new Float32Array(periodInt);

    // Excitation: shaped noise burst + slight fundamental warmth + pick-position comb
    const exciteLen = Math.max(4, Math.floor(periodF));
    const pickPos = Math.max(1, Math.floor(periodF * (isNylon ? 0.24 : 0.16)));
    const lpAlpha = isNylon ? (0.16 + brightness * 0.34) : (0.28 + brightness * 0.56);
    let lpState = 0;
    const raw = new Float32Array(exciteLen);
    for (let i = 0; i < exciteLen; i++) {
      const n = Math.random() * 2 - 1;
      lpState = lpState + lpAlpha * (n - lpState);
      const fund = Math.sin((2 * Math.PI * i) / periodF) * (isNylon ? 0.28 : 0.16);
      raw[i] = lpState * 0.88 + fund;
    }
    // Subtract delayed excitation to emulate plucking position harmonics
    for (let i = 0; i < exciteLen; i++) {
      const shifted = i >= pickPos ? raw[i - pickPos] : 0;
      delayBuf[i] = (raw[i] - 0.55 * shifted) * 0.92;
    }

    // Damping tuned so low strings ring longer and high strings decay naturally
    const freqNorm = Math.min(1, Math.max(0, (Math.log2(safeFreq) - 6.3) / 3.5));
    const baseDamp = 0.986 + decay * 0.0125;
    const damp = Math.min(0.9985, Math.max(0.96, baseDamp - freqNorm * 0.008 - (isNylon ? 0.004 : 0)));
    const blend = isNylon ? 0.52 : (0.34 + (1 - brightness) * 0.26);

    let writeIdx = exciteLen % periodInt;
    let peak = 0.001;
    let dcPrevX = 0;
    let dcPrevY = 0;
    for (let i = 0; i < len; i++) {
      // Linear interpolation at fractional delay read index
      let rPos = writeIdx - periodF;
      while (rPos < 0) rPos += periodInt;
      const r0 = Math.floor(rPos) % periodInt;
      const r1 = (r0 + 1) % periodInt;
      const r2 = (r0 + 2) % periodInt;
      const frac = rPos - Math.floor(rPos);
      const s0 = delayBuf[r0] + frac * (delayBuf[r1] - delayBuf[r0]);
      const s1 = delayBuf[r1] + frac * (delayBuf[r2] - delayBuf[r1]);
      const filtered = damp * ((1 - blend) * s0 + blend * s1);
      // Slight DC blocker
      const y = filtered - dcPrevX + 0.995 * dcPrevY;
      dcPrevX = filtered;
      dcPrevY = y;
      delayBuf[writeIdx] = y;
      writeIdx = (writeIdx + 1) % periodInt;
      out[i] = y;
      const ay = Math.abs(y);
      if (ay > peak) peak = ay;
    }

    // Normalize softly so chords and single notes sit evenly
    const norm = peak > 0.001 ? Math.min(1.6, 0.88 / peak) : 1;
    for (let i = 0; i < len; i++) out[i] *= norm;

    if (this._guitarBufCache.size > 96) {
      const firstKey = this._guitarBufCache.keys().next().value;
      this._guitarBufCache.delete(firstKey);
    }
    this._guitarBufCache.set(key, buf);
    return buf;
  }

  _playGuitar(track, freq, vel, t, gateSec = null) {
    const isNylon = track.presetId === 'gtr-nylon' || track.presetId === 'gtr-bossa';
    const isMute = track.presetId === 'gtr-funk' || track.presetId === 'pluck-guitar';
    const baseDecay = isMute
      ? Math.max(0.14, 0.12 + track.decay * 0.45)
      : Math.max(0.38 + track.decay * 1.45, gateSec ? gateSec * 1.35 : 0);
    const brightness = Math.max(0.1, Math.min(1, track.filter ?? 0.72));
    const buf = this._getGuitarBuffer(freq, brightness, track.decay ?? 0.58, Math.min(2.6, baseDecay + 0.25), isNylon);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    // Velocity-sensitive tone filter
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    const cutoff = (isNylon ? 1400 : 2100) + brightness * 5200 + vel * 1800;
    lp.frequency.setValueAtTime(Math.min(12000, cutoff), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(480, cutoff * (isMute ? 0.28 : 0.45)), t + Math.min(0.65, baseDecay * 0.65));

    // Acoustic body resonance (low woody boom + warm midrange)
    const bodyLow = this.ctx.createBiquadFilter();
    bodyLow.type = 'peaking';
    bodyLow.frequency.setValueAtTime(isNylon ? 115 : 132, t);
    bodyLow.Q.value = 1.6;
    bodyLow.gain.value = isMute ? 2.5 : (isNylon ? 5.2 : 4.2);

    const bodyMid = this.ctx.createBiquadFilter();
    bodyMid.type = 'peaking';
    bodyMid.frequency.setValueAtTime(isNylon ? 380 : 450, t);
    bodyMid.Q.value = 1.2;
    bodyMid.gain.value = isNylon ? 2.8 : 2.2;

    const env = this.ctx.createGain();
    const peak = isMute ? 0.62 : 0.72;
    const total = this._applyAdsrOneShot(env, track, peak, 0.002, baseDecay, t);

    src.connect(bodyLow);
    bodyLow.connect(bodyMid);
    bodyMid.connect(lp);
    lp.connect(env);

    // Subtle pick noise transient for tactile pluck realism
    if (this.noiseBuf && !isNylon) {
      const pick = this.ctx.createBufferSource();
      pick.buffer = this.noiseBuf;
      const pickBP = this.ctx.createBiquadFilter();
      pickBP.type = 'bandpass';
      pickBP.frequency.setValueAtTime(2200 + brightness * 2400, t);
      pickBP.Q.value = 1.4;
      const pickEnv = this.ctx.createGain();
      const pGain = Math.min(0.22, 0.06 + vel * 0.12 + (track.drive || 0) * 0.06);
      pickEnv.gain.setValueAtTime(0.0001, t);
      pickEnv.gain.linearRampToValueAtTime(pGain, t + 0.0015);
      pickEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);
      pick.connect(pickBP);
      pickBP.connect(pickEnv);
      pickEnv.connect(env);
      pick.start(t);
      pick.stop(t + 0.02);
    }

    // Subtle 12-string / chorus octave air shimmer
    let extraSrc = null;
    if (track.presetId === 'gtr-12str' || track.presetId === 'gtr-chorus') {
      extraSrc = this.ctx.createBufferSource();
      extraSrc.buffer = buf;
      extraSrc.detune.setValueAtTime(track.presetId === 'gtr-12str' ? 1205 : 9, t);
      const eg = this.ctx.createGain();
      eg.gain.setValueAtTime(track.presetId === 'gtr-12str' ? 0.24 : 0.36, t);
      extraSrc.connect(eg);
      eg.connect(bodyLow);
      extraSrc.start(t);
      extraSrc.stop(t + total + 0.08);
    }

    this._connectOutput(env, track.id, track, vel, t);
    src.start(t);
    src.stop(t + total + 0.08);
  }

  _playPluck(track, freq, vel, t, gateSec = null) {
    const baseDecay = Math.max(0.12 + track.decay * 0.65, gateSec ? gateSec * 1.05 : 0);
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const top = 700 + track.filter * 6500;
    filter.frequency.setValueAtTime(top, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(180, top * 0.16), t + baseDecay * 0.6);
    filter.Q.value = 2.5 + track.drive * 4.5;
    const env = this.ctx.createGain();
    const total = this._applyAdsrOneShot(env, track, 0.55, 0.003, baseDecay, t);
    osc.connect(filter); filter.connect(env);
    this._connectOutput(env, track.id, track, vel, t);
    osc.start(t); osc.stop(t + total + 0.05);
  }

  _playLofi(track, freq, vel, t, gateSec = null) {
    const baseDecay = Math.max(0.2 + track.decay * 1.1, gateSec ? gateSec * 1.2 : 0);
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(4.8, t);
    lfoGain.gain.setValueAtTime(freq * (0.008 + track.drive * 0.02), t); // tape wobble
    lfo.connect(lfoGain); lfoGain.connect(osc.frequency);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420 + track.filter * 2400, t);
    const env = this.ctx.createGain();
    const total = this._applyAdsrOneShot(env, track, 0.56, 0.014, baseDecay, t);
    osc.connect(filter); filter.connect(env);
    this._connectOutput(env, track.id, track, vel, t);
    osc.start(t); lfo.start(t);
    osc.stop(t + total + 0.05); lfo.stop(t + total + 0.05);
  }
}
