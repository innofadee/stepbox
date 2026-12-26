import { SCALES, getStepNotes } from './data.js';

export function buildArpNotes(baseNotes, arp, scale) {
  const notesArr = Array.isArray(baseNotes) && baseNotes.length > 0 ? baseNotes : [60];
  const octaves = arp?.octaves === 2 ? 2 : 1;
  let pool = [];
  if (notesArr.length > 1) {
    for (let oct = 0; oct < octaves; oct++) {
      notesArr.forEach((n) => pool.push(n + oct * 12));
    }
  } else {
    const baseNote = notesArr[0];
    const intervals = SCALES[scale?.type]?.intervals || SCALES.minor.intervals;
    const chordDegrees = [0, 2, 4]; // triad in current scale
    for (let oct = 0; oct < octaves; oct++) {
      chordDegrees.forEach((deg) => {
        const iv = intervals[deg % intervals.length] + Math.floor(deg / intervals.length) * 12;
        pool.push(baseNote + oct * 12 + iv);
      });
    }
  }
  const mode = arp?.mode || 'up';
  if (mode === 'down') return [...pool].reverse();
  if (mode === 'updown' && pool.length > 2) return [...pool, ...pool.slice(1, -1).reverse()];
  if (mode === 'random') return [...pool].sort(() => Math.random() - 0.5);
  return pool;
}

export class Sequencer {
  constructor(audio, midi, getState, onStepUI, onBoundary = null, onStepAudio = null) {
    this.audio = audio;
    this.midi = midi;
    this.getState = getState;
    this.onStepUI = onStepUI;
    this.onBoundary = onBoundary;
    this.onStepAudio = onStepAudio;

    this.isPlaying = false;
    this.currentStep = 0;
    this.displayStep = -1;
    this.lastStepTime = 0;
    this.lastStepDur = 0.125;
    this.chainPos = 0;
    this.nextNoteTime = 0;
    this.timerId = null;
    this.lookaheadMs = 25;
    this.scheduleAheadSec = 0.1;
    this.uiQueue = [];
    this.rafId = null;
    this.clockTimerId = null;
  }

  start() {
    if (this.isPlaying) return;
    this.audio.unlock();
    this.isPlaying = true;
    this.currentStep = 0;
    const state = this.getState();
    if (state.chainEnabled && Array.isArray(state.chain) && state.chain.length > 0) {
      this.chainPos = 0;
      const firstPtn = state.chain[0];
      if (typeof firstPtn === 'number' && state.patterns[firstPtn]) {
        state.currentPattern = firstPtn;
      }
    }
    this.nextNoteTime = this.audio.currentTime + 0.04;
    this.uiQueue = [];
    this.midi.sendStart();

    this.timerId = window.setInterval(() => this._scheduler(), this.lookaheadMs);
    this._startClockLoop();
    this._startRafLoop();
  }

  stop() {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.clockTimerId !== null) {
      window.clearInterval(this.clockTimerId);
      this.clockTimerId = null;
    }
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.uiQueue = [];
    this.displayStep = -1;
    this.midi.sendStop();
    if (typeof this.onStepUI === 'function') this.onStepUI(-1);
  }

  toggle() {
    if (this.isPlaying) this.stop();
    else this.start();
    return this.isPlaying;
  }

  _startClockLoop() {
    if (this.clockTimerId !== null) window.clearInterval(this.clockTimerId);
    let lastClock = performance.now();
    this.clockTimerId = window.setInterval(() => {
      if (!this.isPlaying || !this.midi.enabled || !this.midi.sendClock) return;
      const state = this.getState();
      const msPerClock = (60000 / Math.max(40, state.bpm)) / 24;
      const now = performance.now();
      while (now - lastClock >= msPerClock) {
        this.midi.sendClockPulse();
        lastClock += msPerClock;
      }
    }, 5);
  }

  _scheduler() {
    const state = this.getState();
    const pattern = state.patterns[state.currentPattern];
    if (!pattern) return;

    while (this.nextNoteTime < this.audio.currentTime + this.scheduleAheadSec) {
      this._scheduleStep(this.currentStep, this.nextNoteTime, state, pattern);
      this._advanceStep(state, pattern);
    }
  }

  _scheduleStep(stepIdx, time, state, pattern) {
    if (typeof this.onStepAudio === 'function') {
      this.onStepAudio(stepIdx, time, state, pattern);
    }
    if (state.metronome && stepIdx % 4 === 0 && typeof this.audio.playClick === 'function') {
      this.audio.playClick(stepIdx % 16 === 0, time);
    }
    const hasSolo = state.tracks.some((t) => t.solo);
    const delayMs = Math.max(0, (time - this.audio.currentTime) * 1000);
    const stepDur = (60.0 / Math.max(40, state.bpm)) * 0.25;
    const hum = Math.max(0, Math.min(100, state.humanize || 0)) / 100;
    const jitter = () => (hum > 0 ? (Math.random() * 2 - 1) * hum * 0.018 : 0); // up to ±18ms
    const velJitter = (v) => (hum > 0 ? Math.max(0.2, Math.min(1.0, v * (1 + (Math.random() * 2 - 1) * hum * 0.22))) : v);

    state.tracks.forEach((track, tIdx) => {
      const audible = hasSolo ? track.solo : !track.mute;
      if (!audible) return;

      if (track.isDrum) {
        const lanesSteps = pattern.tracks[tIdx];
        if (!Array.isArray(lanesSteps)) return;
        track.lanes.forEach((lane, lIdx) => {
          if (lane.mute) return;
          const step = lanesSteps[lIdx]?.[stepIdx];
          if (!step || !step.active) return;
          if (step.prob < 100 && Math.random() * 100 > step.prob) return;
          const baseVel = typeof step.velocity === 'number' ? step.velocity : 0.85;
          const ratch = Math.max(1, Math.min(4, step.ratchet || 1));
          const subDur = stepDur / ratch;
          const hasLocks = step.locks && typeof step.locks === 'object';
          const lockedTrack = hasLocks
            ? {
                ...track,
                lanes: track.lanes.map((ln, idx) => (idx === lIdx ? { ...ln, ...step.locks } : ln))
              }
            : track;
          const laneTune = hasLocks && typeof step.locks.tune === 'number' ? step.locks.tune : (lane.tune || 0);
          for (let r = 0; r < ratch; r++) {
            const subVel = velJitter(r === 0 ? baseVel : baseVel * Math.max(0.45, 0.88 - r * 0.12));
            const subTime = Math.max(this.audio.currentTime, time + r * subDur + jitter());
            this.audio.triggerDrum(lockedTrack, lIdx, subVel, subTime);
            if (this.midi.enabled && track.midiEnabled) {
              window.setTimeout(() => {
                this.midi.sendNote(track.midiChannel, lane.note + laneTune, subVel, 80);
              }, Math.max(0, delayMs + r * subDur * 1000));
            }
          }
        });
        return;
      }

      const step = pattern.tracks[tIdx]?.[stepIdx];
      if (!step || !step.active) return;
      if (step.prob < 100 && Math.random() * 100 > step.prob) return;

      const stepNotes = getStepNotes(step, track.defaultNote);
      const baseVel = typeof step.velocity === 'number' ? step.velocity : 0.85;
      const stepLen = Math.max(0.5, Math.min(8, Number(step.len) || 1));
      const gateSec = stepDur * stepLen;
      const polyScale = stepNotes.length > 1 ? 1 / Math.sqrt(stepNotes.length) : 1;
      const lockedTrack = (step.locks && typeof step.locks === 'object')
        ? { ...track, ...step.locks }
        : track;

      if (track.arp && track.arp.enabled) {
        const seqNotes = buildArpNotes(stepNotes, track.arp, state.scale);
        const count = Math.max(2, Math.min(4, track.arp.rate || 3));
        const subDur = stepDur / count;
        for (let r = 0; r < count; r++) {
          const arpNote = seqNotes[r % seqNotes.length];
          const subVel = velJitter(r === 0 ? baseVel : baseVel * 0.78);
          const subTime = Math.max(this.audio.currentTime, time + r * subDur + jitter());
          this.audio.trigger(lockedTrack, arpNote, subVel, subTime, subDur * 0.95);
          if (this.midi.enabled && track.midiEnabled) {
            window.setTimeout(() => {
              this.midi.sendNote(track.midiChannel, arpNote + (lockedTrack.tune || 0), subVel, Math.round(subDur * 950));
            }, Math.max(0, delayMs + r * subDur * 1000));
          }
        }
        return;
      }

      const ratch = Math.max(1, Math.min(4, step.ratchet || 1));
      const subDur = stepDur / ratch;
      const subGateSec = ratch > 1 ? subDur * 0.92 : gateSec;
      const strumMs = (stepNotes.length > 1 && Number(step.strumMs) > 0)
        ? Math.max(8, Math.min(50, Number(step.strumMs)))
        : 0;
      const strumSec = strumMs / 1000;
      const playOrder = (strumMs > 0 && step.strumDir === -1) ? [...stepNotes].reverse() : stepNotes;
      for (let r = 0; r < ratch; r++) {
        const subVel = velJitter(r === 0 ? baseVel : baseVel * Math.max(0.5, 0.88 - r * 0.12));
        const subTime = Math.max(this.audio.currentTime, time + r * subDur + jitter());
        const midiFireDelay = Math.max(0, delayMs + r * subDur * 1000);
        playOrder.forEach((n, nIdx) => {
          this.audio.trigger(lockedTrack, n, subVel * polyScale, subTime + nIdx * strumSec, subGateSec);
        });
        if (this.midi.enabled && track.midiEnabled) {
          const gateMs = Math.round(subGateSec * 950);
          window.setTimeout(() => {
            const sharedTs = performance.now();
            playOrder.forEach((n, nIdx) => {
              this.midi.sendNote(track.midiChannel, n + (lockedTrack.tune || 0), subVel, gateMs, sharedTs + nIdx * strumMs);
            });
          }, midiFireDelay);
        }
      }
    });

    this.uiQueue.push({ step: stepIdx, time, chainPos: this.chainPos });
  }

  _advanceStep(state, pattern) {
    const secPerBeat = 60.0 / Math.max(40, state.bpm);
    const sixteenth = secPerBeat * 0.25;
    const swingAmt = (state.swing || 0) / 100;
    const isEven = this.currentStep % 2 === 0;
    const dur = isEven ? sixteenth * (1 + swingAmt * 0.5) : sixteenth * (1 - swingAmt * 0.5);
    this.nextNoteTime += dur;
    const len = pattern.length || 16;
    const nextStep = (this.currentStep + 1) % len;
    this.currentStep = nextStep;
    if (nextStep === 0 && typeof this.onBoundary === 'function') {
      this.onBoundary(this.nextNoteTime);
    }
  }

  getNearestStep(patternLength = 16) {
    if (!this.isPlaying || this.displayStep < 0) return -1;
    const elapsed = this.audio.currentTime - this.lastStepTime;
    const progress = elapsed / Math.max(0.04, this.lastStepDur);
    if (progress > 0.5) {
      return (this.displayStep + 1) % Math.max(1, patternLength);
    }
    return this.displayStep;
  }

  _startRafLoop() {
    const tick = () => {
      if (!this.isPlaying) return;
      const now = this.audio.currentTime;
      let latest = this.displayStep;
      let latestTime = this.lastStepTime;
      let latestChainPos = this.chainPos;
      while (this.uiQueue.length && this.uiQueue[0].time <= now + 0.01) {
        const ev = this.uiQueue.shift();
        latest = ev.step;
        latestTime = ev.time;
        if (typeof ev.chainPos === 'number') latestChainPos = ev.chainPos;
      }
      if (latest !== this.displayStep) {
        this.displayStep = latest;
        this.lastStepTime = latestTime;
        const state = this.getState();
        this.lastStepDur = (60.0 / Math.max(40, state.bpm)) * 0.25;
        if (typeof this.onStepUI === 'function') this.onStepUI(latest, latestChainPos);
      }
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }
}
