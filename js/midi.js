export class MidiEngine {
  constructor() {
    this.access = null;
    this.outputs = [];
    this.outputId = '';
    this.enabled = false;
    this.sendClock = false;
    this.supported = typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
    this.onChange = null;
    this.lastError = '';
  }

  async connect() {
    if (!this.supported) {
      this.lastError = 'Web MIDI is not supported in this browser (on iPhone/iPad, use a Web MIDI browser app or desktop Chrome/Edge).';
      this._emit();
      return false;
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: true });
      this.lastError = '';
      this.access.onstatechange = () => this._refreshOutputs();
      this._refreshOutputs();
      return true;
    } catch (_) {
      try {
        this.access = await navigator.requestMIDIAccess({ sysex: false });
        this.lastError = '';
        this.access.onstatechange = () => this._refreshOutputs();
        this._refreshOutputs();
        return true;
      } catch (err) {
        this.lastError = err && err.message ? err.message : 'MIDI permission denied.';
        this._emit();
        return false;
      }
    }
  }

  _refreshOutputs() {
    if (!this.access) {
      this.outputs = [];
      this._emit();
      return;
    }
    this.outputs = Array.from(this.access.outputs.values()).map((o) => ({
      id: o.id,
      name: o.name || 'MIDI Output'
    }));
    if (this.outputs.length && !this.outputs.some((o) => o.id === this.outputId)) {
      this.outputId = this.outputs[0].id;
    }
    this._emit();
  }

  getActiveOutput() {
    if (!this.enabled || !this.access || !this.outputId) return null;
    return this.access.outputs.get(this.outputId) || null;
  }

  sendNoteOn(channel, note, velocity = 0.85, timestamp = undefined) {
    const out = this.getActiveOutput();
    if (!out) return;
    const ch = Math.max(0, Math.min(15, (channel || 1) - 1));
    const n = Math.max(0, Math.min(127, Math.round(note)));
    const v = Math.max(1, Math.min(127, Math.round(velocity * 127)));
    try {
      if (typeof timestamp === 'number') out.send([0x90 | ch, n, v], timestamp);
      else out.send([0x90 | ch, n, v]);
    } catch (_) {
      // ignore disconnected
    }
  }

  sendNoteOff(channel, note, timestamp = undefined) {
    const out = this.getActiveOutput();
    if (!out) return;
    const ch = Math.max(0, Math.min(15, (channel || 1) - 1));
    const n = Math.max(0, Math.min(127, Math.round(note)));
    try {
      if (typeof timestamp === 'number') out.send([0x80 | ch, n, 0], timestamp);
      else out.send([0x80 | ch, n, 0]);
    } catch (_) {
      // ignore disconnected
    }
  }

  sendNote(channel, note, velocity = 0.85, durationMs = 120, timestamp = undefined) {
    const out = this.getActiveOutput();
    if (!out) return;
    const ch = Math.max(0, Math.min(15, (channel || 1) - 1));
    const n = Math.max(0, Math.min(127, Math.round(note)));
    const v = Math.max(1, Math.min(127, Math.round(velocity * 127)));
    try {
      if (typeof timestamp === 'number') {
        out.send([0x90 | ch, n, v], timestamp);
        out.send([0x80 | ch, n, 0], timestamp + Math.max(1, durationMs));
      } else {
        out.send([0x90 | ch, n, v]);
        window.setTimeout(() => {
          try {
            out.send([0x80 | ch, n, 0]);
          } catch (_) {
            // ignore disconnected
          }
        }, durationMs);
      }
    } catch (_) {
      // ignore disconnected
    }
  }

  sendCC(channel, cc, value) {
    const out = this.getActiveOutput();
    if (!out) return;
    const ch = Math.max(0, Math.min(15, (channel || 1) - 1));
    const c = Math.max(0, Math.min(127, Math.round(cc)));
    const v = Math.max(0, Math.min(127, Math.round(value)));
    try { out.send([0xb0 | ch, c, v]); } catch (_) {}
  }

  sendProgramChange(channel, program) {
    const out = this.getActiveOutput();
    if (!out) return;
    const ch = Math.max(0, Math.min(15, (channel || 1) - 1));
    const p = Math.max(0, Math.min(127, Math.round(program)));
    try { out.send([0xc0 | ch, p]); } catch (_) {}
  }

  sendSysEx(bytes) {
    const out = this.getActiveOutput();
    if (!out || !this.access?.sysexEnabled) return false;
    if (!bytes || !bytes.length) return false;
    try {
      out.send(bytes);
      return true;
    } catch (_) {
      return false;
    }
  }

  sendStart() {
    const out = this.getActiveOutput();
    if (!out || !this.sendClock) return;
    try { out.send([0xfa]); } catch (_) {}
  }

  sendStop() {
    const out = this.getActiveOutput();
    if (!out || !this.sendClock) return;
    try { out.send([0xfc]); } catch (_) {}
  }

  sendClockPulse() {
    const out = this.getActiveOutput();
    if (!out || !this.sendClock) return;
    try { out.send([0xf8]); } catch (_) {}
  }

  _emit() {
    if (typeof this.onChange === 'function') {
      this.onChange({
        supported: this.supported,
        connected: Boolean(this.access),
        outputs: this.outputs,
        outputId: this.outputId,
        enabled: this.enabled,
        sendClock: this.sendClock,
        error: this.lastError
      });
    }
  }
}
