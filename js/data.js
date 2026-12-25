import { DRUM_KITS, DRUM_LANE_DEFS, SYNTH_ENGINES, SYNTH_PRESETS } from './presets.js';

export { DRUM_LANE_DEFS, SYNTH_ENGINES };

export const MAX_STEPS = 64;
export const NUM_TRACKS = 4;
export const MAX_TRACKS = 8;
export const NUM_PATTERNS = 8;
export const PATTERN_NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export const SKIFF_THEMES = {
  eva01: {
    id: 'eva01', label: 'EVA-01', accent: '#7cff5b', screenBg: '#090611', screenFg: '#f3f0fa', screenDim: '#a395c2',
    trackColors: ['#7cff5b', '#ff7a18', '#b77aff', '#38e8c6', '#ffd166', '#ff4f9a']
  },
  eva02: {
    id: 'eva02', label: 'EVA-02', accent: '#ff4b3a', screenBg: '#100708', screenFg: '#fff3f0', screenDim: '#c99696',
    trackColors: ['#ff4b3a', '#ffae34', '#ff7a6b', '#ffd166', '#f472b6', '#fb923c']
  },
  eva00: {
    id: 'eva00', label: 'EVA-00', accent: '#38bdf8', screenBg: '#070b12', screenFg: '#eef5ff', screenDim: '#8ea6c9',
    trackColors: ['#38bdf8', '#facc15', '#7dd3fc', '#60a5fa', '#2dd4bf', '#a5b4fc']
  },
  eva08: {
    id: 'eva08', label: 'EVA-08', accent: '#ff6fb5', screenBg: '#120813', screenFg: '#fff0f7', screenDim: '#c793b0',
    trackColors: ['#ff6fb5', '#ffd166', '#f472b6', '#e879f9', '#fb7185', '#fde047']
  },
  eva13: {
    id: 'eva13', label: 'EVA-13', accent: '#c084fc', screenBg: '#090812', screenFg: '#f5f0ff', screenDim: '#9d93c4',
    trackColors: ['#c084fc', '#ef4444', '#818cf8', '#a855f7', '#f43f5e', '#38bdf8']
  },
  nerv: {
    id: 'nerv', label: 'NERV', accent: '#ff9900', screenBg: '#0b0703', screenFg: '#fff3db', screenDim: '#b89460',
    trackColors: ['#ff9900', '#ff3b30', '#fbbf24', '#f97316', '#facc15', '#ef4444']
  }
};

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const SCALES = {
  minor: { label: 'Minor', intervals: [0, 2, 3, 5, 7, 8, 10] },
  major: { label: 'Major', intervals: [0, 2, 4, 5, 7, 9, 11] },
  pentatonic: { label: 'Min Pent', intervals: [0, 3, 5, 7, 10] },
  dorian: { label: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
  chromatic: { label: 'Chromatic', intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }
};

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToName(midi) {
  const n = NOTE_NAMES[((midi % 12) + 12) % 12];
  const o = Math.floor(midi / 12) - 1;
  return `${n}${o}`;
}

export function createStep(active = false, note = 60, velocity = 0.85, prob = 100, ratchet = 1, locks = null, notes = null, len = 1) {
  const step = { active, note, velocity, prob, ratchet, len };
  if (Array.isArray(notes) && notes.length > 0) {
    step.notes = [...new Set(notes.map((n) => Math.max(0, Math.min(127, Math.round(n)))))].sort((a, b) => a - b);
    step.note = step.notes[0];
  }
  if (locks && typeof locks === 'object' && Object.keys(locks).length > 0) {
    step.locks = { ...locks };
  }
  return step;
}

export function getStepNotes(step, fallbackNote = 60) {
  if (!step) return [fallbackNote];
  if (Array.isArray(step.notes) && step.notes.length > 0) return step.notes;
  const n = typeof step.note === 'number' ? step.note : fallbackNote;
  return [n];
}

export const CHORD_VOICINGS = [
  { id: 'single', label: '1 NOTE', intervals: [0] },
  { id: '5th', label: '5th', intervals: [0, 7] },
  { id: 'min', label: 'm', intervals: [0, 3, 7] },
  { id: 'maj', label: 'M', intervals: [0, 4, 7] },
  { id: 'sus2', label: 'sus2', intervals: [0, 2, 7] },
  { id: 'sus4', label: 'sus4', intervals: [0, 5, 7] },
  { id: 'min7', label: 'm7', intervals: [0, 3, 7, 10] },
  { id: 'maj7', label: 'M7', intervals: [0, 4, 7, 11] },
  { id: 'dom7', label: '7', intervals: [0, 4, 7, 10] },
  { id: 'add9', label: 'add9', intervals: [0, 4, 7, 14] }
];

export function formatStepNotes(step, fallbackNote = 60) {
  const notes = getStepNotes(step, fallbackNote);
  if (notes.length <= 1) return midiToName(notes[0]);
  return `${midiToName(notes[0])}+${notes.length - 1}`;
}

export function hasStepLocks(step) {
  return Boolean(step && step.locks && typeof step.locks === 'object' && Object.keys(step.locks).length > 0);
}

export function createEmptySteps(defaultNote = 60) {
  return Array.from({ length: MAX_STEPS }, () => createStep(false, defaultNote, 0.85, 100));
}

export function createEmptyDrumLanes() {
  return DRUM_LANE_DEFS.map((lane) => createEmptySteps(lane.note));
}

function makeSynthTrack(id, name, short, color, presetId, midiChannel) {
  const p = SYNTH_PRESETS.find((x) => x.id === presetId) || SYNTH_PRESETS[0];
  return {
    id,
    name,
    short,
    isDrum: false,
    engine: p.engine,
    presetId: p.id,
    presetName: p.name,
    color,
    mute: false,
    solo: false,
    level: p.level,
    pan: id === 2 ? -0.14 : id === 4 ? 0.14 : 0,
    tune: p.tune,
    decay: p.decay,
    filter: p.filter,
    drive: p.drive,
    reverb: p.reverb,
    delay: p.delay,
    defaultNote: p.note,
    arp: { enabled: false, mode: 'up', octaves: 1, rate: 2 },
    midiChannel,
    midiEnabled: true
  };
}

export function createDrumTrack(id = 0, name = 'DRUMS', color = '#7cff5b') {
  const kit = DRUM_KITS[1];
  return {
    id,
    name,
    short: name.slice(0, 3).toUpperCase(),
    isDrum: true,
    isVocal: false,
    engine: 'drum',
    presetId: kit.id,
    presetName: kit.name,
    color,
    mute: false,
    solo: false,
    level: 0.92,
    pan: 0,
    tune: 0,
    decay: 0.5,
    filter: 0.78,
    drive: 0.35,
    reverb: 0.14,
    delay: 0.08,
    defaultNote: 36,
    selectedLane: 0,
    midiChannel: 10,
    midiEnabled: true,
    lanes: DRUM_LANE_DEFS.map((def, i) => ({
      id: def.id,
      key: def.key,
      label: def.label,
      short: def.short,
      note: def.note,
      color: def.color,
      mute: false,
      ...kit.lanes[i]
    }))
  };
}

export function createVocalTrack(id = 6, name = 'VOCAL', color = '#ff4f9a') {
  return {
    id,
    name,
    short: name.slice(0, 3).toUpperCase(),
    isDrum: false,
    isVocal: true,
    engine: 'sampler',
    presetId: 'vocal-sampler',
    presetName: 'Vocal Sampler',
    color,
    mute: false,
    solo: false,
    level: 0.88,
    pan: 0,
    tune: 0,
    decay: 0.72,
    filter: 0.86,
    drive: 0.1,
    reverb: 0.36,
    delay: 0.22,
    sampleRoot: 60,
    sampleMode: 'gate',
    sampleStart: 0,
    sampleEnd: 1,
    sampleGain: 1.25,
    sampleFadeIn: 0.02,
    sampleFadeOut: 0.04,
    defaultNote: 60,
    arp: { enabled: false, mode: 'up', octaves: 1, rate: 2 },
    midiChannel: Math.min(16, id + 1),
    midiEnabled: false
  };
}

export function createInstrumentTrack(id, name = 'INST', color = '#38bdf8', presetId = 'fm-grand-ep') {
  return makeSynthTrack(id, name, name.slice(0, 3).toUpperCase(), color, presetId, Math.min(16, id + 1));
}

export function createDefaultTracks() {
  return [
    createDrumTrack(0, 'DRUMS', '#7cff5b'),
    makeSynthTrack(1, 'BASS', 'BAS', '#ff7a18', 'bass-analog', 2),
    makeSynthTrack(2, 'KEYS', 'KEY', '#b77aff', 'fm-grand-ep', 3),
    makeSynthTrack(3, 'PAD', 'PAD', '#38e8c6', 'pad-juno', 4)
  ];
}

export function createEmptyPattern(name = 'A', length = 16, tracks = createDefaultTracks()) {
  return {
    name,
    length,
    tracks: tracks.map((t) => (t.isDrum ? createEmptyDrumLanes() : createEmptySteps(t.defaultNote)))
  };
}

function setSteps(arr, indices, notes, vel = 0.85, prob = 100) {
  indices.forEach((idx, i) => {
    if (idx < 0 || idx >= MAX_STEPS) return;
    const note = Array.isArray(notes) ? notes[i % notes.length] : notes;
    arr[idx] = createStep(true, note, Array.isArray(vel) ? vel[i % vel.length] : vel, prob);
  });
}

export function createDemoProject() {
  const tracks = createDefaultTracks();
  const patterns = PATTERN_NAMES.map((name) => createEmptyPattern(name, 16, tracks));

  // Pattern A — Skiff-inspired 1-track drum kit + 5 synth layers (A minor)
  const pA = patterns[0];
  pA.length = 16;
  const dA = pA.tracks[0];
  setSteps(dA[0], [0, 4, 8, 12, 14], 36, [0.95, 0.9, 0.95, 0.9, 0.65]); // Kick
  setSteps(dA[1], [4, 12], 38, [0.85, 0.9]); // Snare
  setSteps(dA[2], [4, 12], 39, [0.62, 0.68]); // Clap layer
  setSteps(dA[3], [0, 2, 4, 6, 8, 10, 11, 12, 14, 15], 42, [0.7, 0.42, 0.72, 0.45, 0.7, 0.45, 0.55, 0.72, 0.5, 0.62], 95); // CH
  setSteps(dA[4], [6, 14], 46, [0.58, 0.64], 88); // OH
  setSteps(dA[5], [3, 9, 15], 48, [0.62, 0.58, 0.68], 85); // Perc

  setSteps(pA.tracks[1], [0, 3, 6, 8, 10, 14], [45, 45, 48, 43, 45, 50], [0.92, 0.72, 0.82, 0.85, 0.76, 0.84]); // Bass
  setSteps(pA.tracks[2], [2, 7, 10, 13], [69, 72, 67, 64], [0.72, 0.66, 0.78, 0.68], 85); // Keys
  // Pad chords (Am7 -> Gmaj)
  pA.tracks[3][0] = createStep(true, 57, 0.62, 100, 1, null, [57, 60, 64, 67]);
  pA.tracks[3][8] = createStep(true, 55, 0.58, 100, 1, null, [55, 59, 62, 67]);

  // Pattern B — variation
  const pB = patterns[1];
  pB.length = 16;
  const dB = pB.tracks[0];
  setSteps(dB[0], [0, 3, 6, 8, 12, 15], 36, [0.95, 0.75, 0.82, 0.92, 0.9, 0.72]);
  setSteps(dB[1], [4, 12, 15], 38, [0.88, 0.92, 0.52], 90);
  setSteps(dB[2], [4, 11, 12], 39, [0.7, 0.5, 0.72]);
  setSteps(dB[3], [0, 2, 4, 6, 7, 8, 10, 12, 14], 42, [0.75, 0.45, 0.72, 0.48, 0.62, 0.72, 0.45, 0.75, 0.55]);
  setSteps(dB[4], [2, 10], 46, [0.6, 0.62]);
  setSteps(dB[5], [5, 7, 13], 48, [0.66, 0.52, 0.7]);

  setSteps(pB.tracks[1], [0, 2, 6, 8, 11, 14], [45, 48, 50, 43, 48, 45], 0.84);
  setSteps(pB.tracks[2], [0, 5, 9, 12, 14], [64, 67, 72, 69, 67], 0.72, 88);
  setSteps(pB.tracks[3], [0, 6, 12], [57, 60, 55], 0.64);

  return {
    version: 2,
    theme: 'eva01',
    bpm: 118,
    bpmLock: false,
    swing: 12,
    humanize: 18,
    currentPattern: 0,
    selectedTrack: 0,
    chainEnabled: false,
    chain: [0, 0, 1, 0],
    stagedMutesMode: false,
    scale: { root: 9, type: 'minor', octave: 3 },
    fx: {
      master: 0.84,
      reverbMode: 'hall', // 'room' | 'spring' | 'hall'
      reverbMix: 0.28,
      reverbDecay: 2.3,
      delayMix: 0.24,
      delayTime: 0.375,
      delayFeedback: 0.44,
      delayFilter: 2400,
      modMode: 'off', // 'off' | 'flanger' | 'phaser'
      modMix: 0.38,
      modRate: 0.45,
      vinylAmount: 0.0
    },
    midi: {
      enabled: false,
      sendClock: false,
      outputId: ''
    },
    tracks,
    patterns
  };
}
