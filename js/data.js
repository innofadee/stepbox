import { DRUM_KITS, DRUM_LANE_DEFS, SYNTH_ENGINES, SYNTH_PRESETS } from './presets.js';

export { DRUM_LANE_DEFS, SYNTH_ENGINES };

export const MAX_STEPS = 128;
export const NUM_TRACKS = 4;
export const MAX_TRACKS = 8;
export const NUM_PATTERNS = 8;
export const PATTERN_NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export const EQ_BANDS = [
  { key: 'eq60', label: '60', freq: 60, type: 'lowshelf', q: 0.7 },
  { key: 'eq250', label: '250', freq: 250, type: 'peaking', q: 1.0 },
  { key: 'eq1k', label: '1k', freq: 1000, type: 'peaking', q: 1.0 },
  { key: 'eq4k', label: '4k', freq: 4000, type: 'peaking', q: 1.0 },
  { key: 'eq12k', label: '12k', freq: 12000, type: 'highshelf', q: 0.7 }
];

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
  eva13: {
    id: 'eva13', label: 'EVA-13', accent: '#c084fc', screenBg: '#090812', screenFg: '#f5f0ff', screenDim: '#9d93c4',
    trackColors: ['#c084fc', '#ef4444', '#818cf8', '#a855f7', '#f43f5e', '#38bdf8']
  }
};

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const FLAT_MAJOR_PCS = new Set([5, 10, 3, 8, 1, 6]); // F, Bb, Eb, Ab, Db, Gb

export const SCALES = {
  minor: { label: 'Minor', intervals: [0, 2, 3, 5, 7, 8, 10] },
  major: { label: 'Major', intervals: [0, 2, 4, 5, 7, 9, 11] },
  pentatonic: { label: 'Min Pent', intervals: [0, 3, 5, 7, 10] },
  dorian: { label: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
  chromatic: { label: 'Chromatic', intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }
};

export function useFlatsForScale(scale) {
  if (!scale || typeof scale !== 'object') return false;
  const root = ((Number(scale.root) || 0) % 12 + 12) % 12;
  const type = scale.type || 'minor';
  let relMajor = root;
  if (type === 'minor' || type === 'pentatonic') relMajor = (root + 3) % 12;
  else if (type === 'dorian') relMajor = (root + 10) % 12;
  else if (type === 'chromatic') return [5, 10, 3, 8, 1].includes(root);
  return FLAT_MAJOR_PCS.has(relMajor);
}

export function getNoteNamesForScale(scale) {
  return useFlatsForScale(scale) ? NOTE_NAMES_FLAT : NOTE_NAMES;
}

export function pcToName(pc, scale = null) {
  const names = scale ? getNoteNamesForScale(scale) : NOTE_NAMES;
  return names[((pc % 12) + 12) % 12];
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToName(midi, scale = null) {
  const n = pcToName(midi, scale);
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

export function formatStepNotes(step, fallbackNote = 60, scale = null) {
  const notes = getStepNotes(step, fallbackNote);
  if (notes.length <= 1) return midiToName(notes[0], scale);
  return `${midiToName(notes[0], scale)}+${notes.length - 1}`;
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

export function createBlankProject() {
  const tracks = createDefaultTracks();
  const patterns = PATTERN_NAMES.map((name) => createEmptyPattern(name, 16, tracks));
  return {
    version: 2,
    theme: 'eva01',
    bpm: 118,
    bpmLock: false,
    swing: 0,
    humanize: 0,
    currentPattern: 0,
    selectedTrack: 0,
    chainEnabled: false,
    chain: [0],
    stagedMutesMode: false,
    vocalTakes: [],
    scale: { root: 0, type: 'minor', octave: 3 },
    fx: {
      master: 0.86,
      reverbMode: 'hall',
      reverbMix: 0.2,
      reverbDecay: 2.2,
      delayMix: 0.14,
      delayTime: 0.25,
      delayFeedback: 0.3,
      delayFilter: 3200,
      modMode: 'off',
      modMix: 0.3,
      modRate: 0.42,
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

export function createDemoProject() {
  const tracks = createDefaultTracks();
  const patterns = PATTERN_NAMES.map((name) => createEmptyPattern(name, 16, tracks));

  // Helper for lush sustained chord steps (len in 16th steps)
  const setChord = (arr, stepIdx, notes, vel = 0.62, len = 8) => {
    if (stepIdx < 0 || stepIdx >= MAX_STEPS) return;
    arr[stepIdx] = createStep(true, notes[0], vel, 100, 1, null, notes);
    arr[stepIdx].len = len;
  };

  // EVA / NERV-inspired 4-pattern suite in E minor (134 BPM, tight cinematic drive)
  // Pattern A — NERV Alert (tense ostinato, distant pulse)
  const pA = patterns[0];
  pA.length = 16;
  const dA = pA.tracks[0];
  setSteps(dA[0], [0, 6, 12], 36, [0.92, 0.72, 0.85]); // Heavy pulse kick
  setSteps(dA[3], [0, 2, 4, 6, 8, 10, 12, 14], 42, [0.5, 0.34, 0.48, 0.34, 0.5, 0.34, 0.52, 0.38]); // Ticking clock hats
  setSteps(dA[5], [3, 7, 11, 15], 48, [0.52, 0.48, 0.56, 0.62]); // Metallic radar perc
  setSteps(pA.tracks[1], [0, 2, 4, 6, 8, 10, 12, 14], [40, 40, 40, 40, 40, 40, 41, 40], [0.84, 0.62, 0.78, 0.62, 0.86, 0.62, 0.88, 0.72]); // Urgent E2-F2 tension pedal
  setSteps(pA.tracks[2], [0, 6, 12], [64, 65, 64], [0.68, 0.62, 0.72]); // Alarm stabs (E4-F4)
  setChord(pA.tracks[3], 0, [52, 55, 59, 64], 0.62, 16); // Dark sustained Em

  // Pattern B — Decisive Battle (driving timpani-like snare/kick cadence)
  const pB = patterns[1];
  pB.length = 16;
  const dB = pB.tracks[0];
  setSteps(dB[0], [0, 3, 6, 8, 10, 12], 36, [0.98, 0.78, 0.88, 0.94, 0.76, 0.92]); // Militaristic kick
  setSteps(dB[1], [4, 7, 12, 14, 15], 38, [0.9, 0.62, 0.94, 0.7, 0.82]); // March snare cadence
  setSteps(dB[2], [4, 12], 39, [0.64, 0.7]); // Tight snap layer
  setSteps(dB[3], [0, 2, 4, 6, 8, 10, 12, 14], 42, [0.74, 0.44, 0.72, 0.46, 0.74, 0.44, 0.76, 0.52]);
  setSteps(dB[4], [6, 14], 46, [0.58, 0.66]);
  setSteps(dB[5], [2, 5, 9, 13], 48, [0.66, 0.58, 0.7, 0.64]); // Tom accents
  setSteps(pB.tracks[1], [0, 2, 3, 6, 8, 10, 12, 14, 15], [40, 52, 40, 43, 40, 48, 47, 45, 47], [0.95, 0.7, 0.82, 0.86, 0.94, 0.84, 0.9, 0.82, 0.9]); // Driving octave bass
  setSteps(pB.tracks[2], [0, 3, 6, 8, 11, 14], [76, 79, 76, 71, 72, 71], [0.8, 0.72, 0.82, 0.76, 0.84, 0.78]); // Sharp brassy motif
  setChord(pB.tracks[3], 0, [52, 55, 59, 64], 0.66, 8);  // Em
  setChord(pB.tracks[3], 8, [48, 52, 55, 59], 0.64, 8);  // Cmaj7

  // Pattern C — EVA Launch (heroic half-time climb C -> D -> Em)
  const pC = patterns[2];
  pC.length = 16;
  const dC = pC.tracks[0];
  setSteps(dC[0], [0, 8, 14], 36, [0.96, 0.94, 0.76]);
  setSteps(dC[1], [4, 12], 38, [0.84, 0.9]);
  setSteps(dC[3], [0, 4, 8, 12, 14, 15], 42, [0.6, 0.52, 0.64, 0.56, 0.66, 0.72]);
  setSteps(dC[4], [4, 12], 46, [0.58, 0.62]);
  setSteps(dC[5], [6, 10, 14, 15], 48, [0.6, 0.66, 0.72, 0.78]);
  setSteps(pC.tracks[1], [0, 4, 8, 12, 14], [48, 48, 50, 52, 50], [0.9, 0.8, 0.92, 0.94, 0.84]);
  pC.tracks[1][0].len = 3;
  pC.tracks[1][8].len = 3;
  setSteps(pC.tracks[2], [0, 4, 8, 10, 12, 14], [72, 74, 76, 79, 83, 79], [0.76, 0.72, 0.82, 0.78, 0.86, 0.76]);
  setChord(pC.tracks[3], 0, [48, 52, 55, 60], 0.66, 8);  // C
  setChord(pC.tracks[3], 8, [50, 54, 57, 62], 0.68, 8);  // D

  // Pattern D — Synchronization Climax (urgent snare roll + B7 turnaround)
  const pD = patterns[3];
  pD.length = 16;
  const dD = pD.tracks[0];
  setSteps(dD[0], [0, 2, 4, 6, 8, 10, 12, 14], 36, [0.98, 0.78, 0.92, 0.78, 0.98, 0.8, 0.96, 0.88]);
  setSteps(dD[1], [4, 8, 12, 13, 14, 15], 38, [0.9, 0.72, 0.88, 0.74, 0.86, 0.98]); // Snare build roll
  setSteps(dD[2], [4, 12, 15], 39, [0.72, 0.78, 0.84]);
  setSteps(dD[3], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], 42, [0.72, 0.4, 0.6, 0.42, 0.74, 0.42, 0.62, 0.44, 0.76, 0.44, 0.64, 0.46, 0.8, 0.56, 0.72, 0.84]);
  setSteps(dD[5], [3, 7, 11, 15], 48, [0.72, 0.76, 0.8, 0.88]);
  setSteps(pD.tracks[1], [0, 2, 4, 6, 8, 10, 12, 14, 15], [40, 52, 43, 55, 47, 47, 47, 48, 47], [0.96, 0.78, 0.92, 0.78, 0.96, 0.84, 0.98, 0.9, 0.94]);
  setSteps(pD.tracks[2], [0, 4, 8, 11, 12, 14], [76, 79, 83, 81, 78, 75], [0.84, 0.8, 0.88, 0.82, 0.86, 0.9]); // Dramatic B7 tension descent
  setChord(pD.tracks[3], 0, [52, 55, 59, 64], 0.66, 6);  // Em
  setChord(pD.tracks[3], 6, [48, 52, 55, 59], 0.66, 4);  // Cmaj7
  setChord(pD.tracks[3], 10, [47, 51, 54, 57], 0.7, 6);  // B7 dramatic resolve

  return {
    version: 2,
    theme: 'eva01',
    bpm: 134,
    bpmLock: false,
    swing: 6,
    humanize: 10,
    currentPattern: 0,
    selectedTrack: 0,
    chainEnabled: false,
    chain: [0, 1, 2, 3],
    stagedMutesMode: false,
    scale: { root: 4, type: 'minor', octave: 3 },
    fx: {
      master: 0.86,
      reverbMode: 'hall', // 'room' | 'spring' | 'hall'
      reverbMix: 0.32,
      reverbDecay: 2.9,
      delayMix: 0.2,
      delayTime: 0.25,
      delayFeedback: 0.36,
      delayFilter: 3200,
      modMode: 'off', // 'off' | 'flanger' | 'phaser'
      modMix: 0.36,
      modRate: 0.42,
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
