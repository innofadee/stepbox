// Off-main-thread ring-buffer Performance FX processor (Tape Stop, Beat Repeat, Reverse, Bitcrush)
class StepboxFxProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ringSize = 131072; // ~2.7s @ 48kHz
    this.ringL = new Float32Array(this.ringSize);
    this.ringR = new Float32Array(this.ringSize);
    this.writePos = 0;
    this.readPos = 0;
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

    this.port.onmessage = (e) => {
      const msg = e.data || {};
      if (msg.type === 'set') {
        const { key, active, bpm } = msg;
        if (key === 'tapestop') {
          if (active && !this.tapeActive) this.readPos = this.writePos;
          this.tapeActive = Boolean(active);
          if (!active) this.tapeRate = 1.0;
        } else if (key === 'stutter') {
          if (active && !this.repeatActive) {
            const sixteenthSec = (60 / Math.max(40, bpm || 118)) / 4;
            this.repeatLen = Math.max(2048, Math.min(this.ringSize / 2, Math.floor(sampleRate * sixteenthSec)));
            this.repeatStart = (this.writePos - this.repeatLen + this.ringSize) % this.ringSize;
            this.readPos = 0;
          }
          this.repeatActive = Boolean(active);
        } else if (key === 'reverse') {
          if (active && !this.reverseActive) this.reversePos = this.writePos;
          this.reverseActive = Boolean(active);
        } else if (key === 'crush') {
          this.crushActive = Boolean(active);
        }
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length || !output || !output.length) return true;

    const inL = input[0];
    const inR = input.length > 1 ? input[1] : inL;
    const outL = output[0];
    const outR = output.length > 1 ? output[1] : outL;
    const len = inL.length;
    const size = this.ringSize;
    const ringL = this.ringL;
    const ringR = this.ringR;
    const anyFx = this.tapeActive || this.repeatActive || this.reverseActive || this.crushActive;

    for (let i = 0; i < len; i++) {
      const w = this.writePos;
      if (!this.repeatActive) {
        ringL[w] = inL[i];
        ringR[w] = inR[i];
        this.writePos = (w + 1) % size;
      }

      if (!anyFx) {
        outL[i] = inL[i];
        outR[i] = inR[i];
        continue;
      }

      let sL = inL[i];
      let sR = inR[i];

      if (this.tapeActive) {
        const idx = ((Math.floor(this.readPos) % size) + size) % size;
        sL = ringL[idx];
        sR = ringR[idx];
        this.readPos = (this.readPos + this.tapeRate) % size;
        this.tapeRate = Math.max(0.0, this.tapeRate - 0.000048);
        if (this.tapeRate < 0.02) {
          sL *= this.tapeRate * 50;
          sR *= this.tapeRate * 50;
        }
      } else if (this.repeatActive) {
        const idx = (this.repeatStart + Math.floor(this.readPos)) % size;
        sL = ringL[idx];
        sR = ringR[idx];
        this.readPos = (this.readPos + 1) % this.repeatLen;
      } else if (this.reverseActive) {
        const idx = ((this.reversePos % size) + size) % size;
        sL = ringL[idx];
        sR = ringR[idx];
        this.reversePos = (this.reversePos - 1 + size) % size;
      }

      if (this.crushActive) {
        this.crushCounter = (this.crushCounter + 1) % 7;
        if (this.crushCounter === 0) {
          const levels = 12;
          this.crushHoldL = Math.round(sL * levels) / levels;
          this.crushHoldR = Math.round(sR * levels) / levels;
        }
        sL = this.crushHoldL;
        sR = this.crushHoldR;
      }

      outL[i] = sL;
      outR[i] = sR;
    }
    return true;
  }
}

registerProcessor('stepbox-fx-processor', StepboxFxProcessor);
