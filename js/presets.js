// Rich preset library for StepBox (inspired by Skiff / FM-1)

export const DRUM_LANE_DEFS = [
  { id: 0, key: 'kick', label: 'KICK', short: 'KCK', note: 36, color: '#f59e0b' },
  { id: 1, key: 'snare', label: 'SNARE', short: 'SNR', note: 38, color: '#fb7185' },
  { id: 2, key: 'clap', label: 'CLAP', short: 'CLP', note: 39, color: '#f472b6' },
  { id: 3, key: 'ch', label: 'CH HAT', short: 'CH', note: 42, color: '#2dd4bf' },
  { id: 4, key: 'oh', label: 'OH HAT', short: 'OH', note: 46, color: '#38bdf8' },
  { id: 5, key: 'perc', label: 'PERC', short: 'PRC', note: 48, color: '#a78bfa' }
];

export const DRUM_KITS = [
  {
    id: '808-classic',
    name: '808 Classic',
    desc: 'Deep sub boom, snappy noise snare, crisp hats',
    lanes: [
      { tune: -2, decay: 0.72, filter: 0.35, drive: 0.25, level: 0.95, pan: 0, reverb: 0.04, delay: 0.0 },
      { tune: 0, decay: 0.28, filter: 0.62, drive: 0.22, level: 0.76, pan: 0, reverb: 0.16, delay: 0.06 },
      { tune: 1, decay: 0.32, filter: 0.72, drive: 0.3, level: 0.68, pan: -0.08, reverb: 0.22, delay: 0.08 },
      { tune: 2, decay: 0.06, filter: 0.88, drive: 0.15, level: 0.56, pan: 0.18, reverb: 0.08, delay: 0.14 },
      { tune: 1, decay: 0.42, filter: 0.82, drive: 0.18, level: 0.52, pan: 0.22, reverb: 0.14, delay: 0.18 },
      { tune: 4, decay: 0.18, filter: 0.66, drive: 0.28, level: 0.62, pan: -0.22, reverb: 0.2, delay: 0.22 }
    ]
  },
  {
    id: '909-club',
    name: '909 Club',
    desc: 'Punchy house/techno thump with bright sizzle',
    lanes: [
      { tune: 1, decay: 0.36, filter: 0.72, drive: 0.52, level: 0.96, pan: 0, reverb: 0.05, delay: 0.0 },
      { tune: 2, decay: 0.24, filter: 0.78, drive: 0.42, level: 0.8, pan: 0, reverb: 0.2, delay: 0.05 },
      { tune: 0, decay: 0.36, filter: 0.82, drive: 0.48, level: 0.74, pan: -0.06, reverb: 0.28, delay: 0.1 },
      { tune: 0, decay: 0.08, filter: 0.92, drive: 0.28, level: 0.58, pan: 0.15, reverb: 0.1, delay: 0.15 },
      { tune: 0, decay: 0.54, filter: 0.9, drive: 0.25, level: 0.54, pan: 0.2, reverb: 0.18, delay: 0.2 },
      { tune: 0, decay: 0.22, filter: 0.7, drive: 0.36, level: 0.65, pan: -0.2, reverb: 0.22, delay: 0.26 }
    ]
  },
  {
    id: 'lofi-tape',
    name: 'Lo-Fi Tape',
    desc: 'Warm dusty boom-bap with soft high end',
    lanes: [
      { tune: -3, decay: 0.42, filter: 0.32, drive: 0.45, level: 0.9, pan: 0, reverb: 0.12, delay: 0.02 },
      { tune: -2, decay: 0.26, filter: 0.4, drive: 0.38, level: 0.72, pan: 0, reverb: 0.28, delay: 0.1 },
      { tune: -1, decay: 0.34, filter: 0.46, drive: 0.34, level: 0.64, pan: -0.1, reverb: 0.32, delay: 0.12 },
      { tune: -3, decay: 0.08, filter: 0.48, drive: 0.22, level: 0.48, pan: 0.14, reverb: 0.16, delay: 0.18 },
      { tune: -2, decay: 0.34, filter: 0.5, drive: 0.2, level: 0.45, pan: 0.2, reverb: 0.24, delay: 0.22 },
      { tune: -4, decay: 0.24, filter: 0.42, drive: 0.32, level: 0.58, pan: -0.18, reverb: 0.28, delay: 0.3 }
    ]
  },
  {
    id: 'electro-fm',
    name: 'Electro FM',
    desc: 'Zappy metallic percussion and tight transients',
    lanes: [
      { tune: 2, decay: 0.28, filter: 0.86, drive: 0.68, level: 0.92, pan: 0, reverb: 0.08, delay: 0.04 },
      { tune: 4, decay: 0.18, filter: 0.88, drive: 0.62, level: 0.76, pan: 0, reverb: 0.22, delay: 0.14 },
      { tune: 3, decay: 0.26, filter: 0.9, drive: 0.56, level: 0.7, pan: -0.12, reverb: 0.24, delay: 0.18 },
      { tune: 5, decay: 0.05, filter: 0.96, drive: 0.44, level: 0.58, pan: 0.22, reverb: 0.12, delay: 0.22 },
      { tune: 4, decay: 0.32, filter: 0.92, drive: 0.4, level: 0.54, pan: 0.26, reverb: 0.2, delay: 0.26 },
      { tune: 7, decay: 0.16, filter: 0.88, drive: 0.72, level: 0.66, pan: -0.25, reverb: 0.24, delay: 0.32 }
    ]
  },
  {
    id: 'tech-crisp',
    name: 'Tech Crisp',
    desc: 'Ultra-tight minimal groove kit for fast BPMs',
    lanes: [
      { tune: 0, decay: 0.22, filter: 0.76, drive: 0.58, level: 0.94, pan: 0, reverb: 0.02, delay: 0.0 },
      { tune: 1, decay: 0.14, filter: 0.82, drive: 0.4, level: 0.7, pan: 0, reverb: 0.1, delay: 0.08 },
      { tune: 2, decay: 0.18, filter: 0.84, drive: 0.42, level: 0.65, pan: -0.08, reverb: 0.16, delay: 0.12 },
      { tune: 2, decay: 0.04, filter: 0.94, drive: 0.2, level: 0.54, pan: 0.12, reverb: 0.06, delay: 0.16 },
      { tune: 1, decay: 0.24, filter: 0.88, drive: 0.2, level: 0.48, pan: 0.18, reverb: 0.12, delay: 0.18 },
      { tune: 3, decay: 0.1, filter: 0.8, drive: 0.48, level: 0.6, pan: -0.18, reverb: 0.18, delay: 0.28 }
    ]
  },
  {
    id: 'industrial',
    name: 'Industrial',
    desc: 'Overdriven warehouse kick & cavernous metal hits',
    lanes: [
      { tune: -4, decay: 0.62, filter: 0.82, drive: 0.92, level: 0.96, pan: 0, reverb: 0.22, delay: 0.08 },
      { tune: -3, decay: 0.38, filter: 0.72, drive: 0.85, level: 0.82, pan: 0, reverb: 0.38, delay: 0.18 },
      { tune: -2, decay: 0.44, filter: 0.76, drive: 0.78, level: 0.76, pan: -0.12, reverb: 0.42, delay: 0.22 },
      { tune: -1, decay: 0.1, filter: 0.8, drive: 0.65, level: 0.6, pan: 0.2, reverb: 0.28, delay: 0.24 },
      { tune: -2, decay: 0.68, filter: 0.76, drive: 0.6, level: 0.56, pan: 0.26, reverb: 0.42, delay: 0.28 },
      { tune: -5, decay: 0.36, filter: 0.68, drive: 0.88, level: 0.72, pan: -0.26, reverb: 0.46, delay: 0.36 }
    ]
  },
  {
    id: 'dnb-break',
    name: 'DnB Break',
    desc: 'Snappy fast snare, crisp rolling hats, tight kick',
    lanes: [
      { tune: 3, decay: 0.24, filter: 0.8, drive: 0.62, level: 0.94, pan: 0, reverb: 0.06, delay: 0.0 },
      { tune: 5, decay: 0.19, filter: 0.86, drive: 0.54, level: 0.84, pan: 0, reverb: 0.22, delay: 0.06 },
      { tune: 4, decay: 0.22, filter: 0.84, drive: 0.48, level: 0.72, pan: -0.08, reverb: 0.24, delay: 0.1 },
      { tune: 3, decay: 0.05, filter: 0.95, drive: 0.3, level: 0.6, pan: 0.18, reverb: 0.1, delay: 0.18 },
      { tune: 2, decay: 0.28, filter: 0.9, drive: 0.24, level: 0.52, pan: 0.22, reverb: 0.16, delay: 0.22 },
      { tune: 6, decay: 0.12, filter: 0.84, drive: 0.58, level: 0.64, pan: -0.22, reverb: 0.18, delay: 0.28 }
    ]
  },
  {
    id: 'dub-deep',
    name: 'Dub Deep',
    desc: 'Spacious sub kick, echoey rim & misty hats',
    lanes: [
      { tune: -5, decay: 0.66, filter: 0.28, drive: 0.32, level: 0.96, pan: 0, reverb: 0.14, delay: 0.12 },
      { tune: -1, decay: 0.32, filter: 0.52, drive: 0.35, level: 0.74, pan: 0, reverb: 0.48, delay: 0.42 },
      { tune: 0, decay: 0.36, filter: 0.58, drive: 0.38, level: 0.68, pan: -0.15, reverb: 0.56, delay: 0.48 },
      { tune: 1, decay: 0.09, filter: 0.62, drive: 0.18, level: 0.5, pan: 0.18, reverb: 0.32, delay: 0.36 },
      { tune: 0, decay: 0.46, filter: 0.64, drive: 0.18, level: 0.48, pan: 0.24, reverb: 0.42, delay: 0.44 },
      { tune: -2, decay: 0.24, filter: 0.5, drive: 0.4, level: 0.64, pan: -0.24, reverb: 0.52, delay: 0.56 }
    ]
  },
  {
    id: '606-minimal',
    name: '606 Minimal',
    desc: 'Crisp analog sizzle hats & tight thin snare',
    lanes: [
      { tune: 0, decay: 0.3, filter: 0.58, drive: 0.38, level: 0.9, pan: 0, reverb: 0.04, delay: 0.0 },
      { tune: 3, decay: 0.16, filter: 0.82, drive: 0.28, level: 0.74, pan: 0, reverb: 0.14, delay: 0.08 },
      { tune: 2, decay: 0.2, filter: 0.78, drive: 0.32, level: 0.66, pan: -0.1, reverb: 0.18, delay: 0.1 },
      { tune: 4, decay: 0.05, filter: 0.96, drive: 0.22, level: 0.54, pan: 0.2, reverb: 0.08, delay: 0.16 },
      { tune: 3, decay: 0.38, filter: 0.92, drive: 0.22, level: 0.5, pan: 0.24, reverb: 0.14, delay: 0.2 },
      { tune: 5, decay: 0.14, filter: 0.76, drive: 0.3, level: 0.58, pan: -0.22, reverb: 0.16, delay: 0.24 }
    ]
  },
  {
    id: '707-pop',
    name: '707 Pop',
    desc: 'Punchy 80s digital-feel drum machine kit',
    lanes: [
      { tune: 1, decay: 0.26, filter: 0.74, drive: 0.44, level: 0.94, pan: 0, reverb: 0.08, delay: 0.0 },
      { tune: 1, decay: 0.22, filter: 0.8, drive: 0.38, level: 0.82, pan: 0, reverb: 0.26, delay: 0.06 },
      { tune: 1, decay: 0.28, filter: 0.84, drive: 0.42, level: 0.76, pan: -0.06, reverb: 0.32, delay: 0.1 },
      { tune: 1, decay: 0.06, filter: 0.9, drive: 0.2, level: 0.56, pan: 0.16, reverb: 0.12, delay: 0.14 },
      { tune: 1, decay: 0.36, filter: 0.88, drive: 0.18, level: 0.52, pan: 0.2, reverb: 0.2, delay: 0.18 },
      { tune: 2, decay: 0.18, filter: 0.78, drive: 0.36, level: 0.64, pan: -0.18, reverb: 0.22, delay: 0.22 }
    ]
  },
  {
    id: 'linn-80s',
    name: 'Linn 80s',
    desc: 'Fat gated snare & big synthwave tom/kick',
    lanes: [
      { tune: -1, decay: 0.44, filter: 0.68, drive: 0.58, level: 0.96, pan: 0, reverb: 0.12, delay: 0.0 },
      { tune: -1, decay: 0.34, filter: 0.74, drive: 0.52, level: 0.86, pan: 0, reverb: 0.44, delay: 0.08 },
      { tune: -1, decay: 0.38, filter: 0.76, drive: 0.5, level: 0.78, pan: -0.08, reverb: 0.46, delay: 0.12 },
      { tune: 0, decay: 0.07, filter: 0.84, drive: 0.24, level: 0.54, pan: 0.18, reverb: 0.16, delay: 0.14 },
      { tune: -1, decay: 0.44, filter: 0.82, drive: 0.22, level: 0.52, pan: 0.22, reverb: 0.26, delay: 0.18 },
      { tune: -3, decay: 0.28, filter: 0.64, drive: 0.46, level: 0.68, pan: -0.2, reverb: 0.34, delay: 0.24 }
    ]
  },
  {
    id: 'cr78-warm',
    name: 'CR-78 Warm',
    desc: 'Vintage analog groovebox with soft woody clicks',
    lanes: [
      { tune: -2, decay: 0.38, filter: 0.38, drive: 0.2, level: 0.9, pan: 0, reverb: 0.1, delay: 0.0 },
      { tune: 0, decay: 0.16, filter: 0.52, drive: 0.18, level: 0.68, pan: 0, reverb: 0.2, delay: 0.08 },
      { tune: 1, decay: 0.2, filter: 0.56, drive: 0.2, level: 0.62, pan: -0.1, reverb: 0.24, delay: 0.1 },
      { tune: 2, decay: 0.05, filter: 0.66, drive: 0.14, level: 0.48, pan: 0.16, reverb: 0.14, delay: 0.16 },
      { tune: 1, decay: 0.28, filter: 0.64, drive: 0.14, level: 0.46, pan: 0.22, reverb: 0.22, delay: 0.2 },
      { tune: 5, decay: 0.14, filter: 0.58, drive: 0.24, level: 0.62, pan: -0.18, reverb: 0.26, delay: 0.28 }
    ]
  }
];

export const SYNTH_ENGINES = [
  { id: 'bass', label: 'BASS' },
  { id: 'fm', label: 'FM' },
  { id: 'pad', label: 'PAD' },
  { id: 'lead', label: 'LEAD' },
  { id: 'pluck', label: 'PLUCK' },
  { id: 'guitar', label: 'GUITAR' },
  { id: 'lofi', label: 'LOFI' },
  { id: 'sampler', label: 'SAMPLER' }
];

export const SYNTH_PRESETS = [
  // BASS (5)
  { id: 'bass-sub808', cat: 'bass', engine: 'bass', name: 'Sub 808', note: 36, tune: 0, decay: 0.68, filter: 0.22, drive: 0.25, reverb: 0.04, delay: 0.02, level: 0.88 },
  { id: 'bass-analog', cat: 'bass', engine: 'bass', name: 'Analog Saw', note: 45, tune: 0, decay: 0.32, filter: 0.48, drive: 0.42, reverb: 0.06, delay: 0.1, level: 0.8 },
  { id: 'bass-acid', cat: 'bass', engine: 'bass', name: 'Acid 303', note: 45, tune: 0, decay: 0.26, filter: 0.68, drive: 0.86, reverb: 0.1, delay: 0.24, level: 0.78 },
  { id: 'bass-donk', cat: 'bass', engine: 'fm', name: 'FM Donk', note: 45, tune: 0, decay: 0.22, filter: 0.64, drive: 0.72, reverb: 0.1, delay: 0.14, level: 0.78 },
  { id: 'bass-rubber', cat: 'bass', engine: 'bass', name: 'Rubber Mono', note: 43, tune: 0, decay: 0.46, filter: 0.34, drive: 0.56, reverb: 0.08, delay: 0.08, level: 0.82 },

  // FM (5)
  { id: 'fm-bell', cat: 'fm', engine: 'fm', name: 'FM Bell', note: 69, tune: 0, decay: 0.62, filter: 0.84, drive: 0.52, reverb: 0.42, delay: 0.36, level: 0.64 },
  { id: 'fm-epiano', cat: 'fm', engine: 'fm', name: 'Glass EP', note: 64, tune: 0, decay: 0.56, filter: 0.6, drive: 0.28, reverb: 0.36, delay: 0.26, level: 0.68 },
  { id: 'fm-stab', cat: 'fm', engine: 'fm', name: 'Metal Stab', note: 60, tune: 0, decay: 0.22, filter: 0.78, drive: 0.84, reverb: 0.28, delay: 0.38, level: 0.66 },
  { id: 'fm-marimba', cat: 'fm', engine: 'fm', name: 'DX Marimba', note: 67, tune: 0, decay: 0.26, filter: 0.54, drive: 0.36, reverb: 0.24, delay: 0.28, level: 0.7 },
  { id: 'fm-cyber', cat: 'fm', engine: 'fm', name: 'Cyber Zap', note: 62, tune: 0, decay: 0.34, filter: 0.9, drive: 0.92, reverb: 0.2, delay: 0.42, level: 0.62 },

  // PAD (5)
  { id: 'pad-juno', cat: 'pad', engine: 'pad', name: 'Warm Juno', note: 57, tune: 0, decay: 0.76, filter: 0.48, drive: 0.22, reverb: 0.54, delay: 0.26, level: 0.54 },
  { id: 'pad-shimmer', cat: 'pad', engine: 'pad', name: 'Shimmer 5th', note: 60, tune: 0, decay: 0.88, filter: 0.76, drive: 0.3, reverb: 0.68, delay: 0.38, level: 0.5 },
  { id: 'pad-drone', cat: 'pad', engine: 'pad', name: 'Dark Drone', note: 48, tune: 0, decay: 0.95, filter: 0.26, drive: 0.46, reverb: 0.62, delay: 0.22, level: 0.56 },
  { id: 'pad-tape', cat: 'pad', engine: 'pad', name: 'Tape Strings', note: 55, tune: 0, decay: 0.82, filter: 0.38, drive: 0.16, reverb: 0.58, delay: 0.32, level: 0.52 },
  { id: 'pad-dream', cat: 'pad', engine: 'pad', name: 'Dream Choir', note: 62, tune: 0, decay: 0.9, filter: 0.62, drive: 0.18, reverb: 0.72, delay: 0.34, level: 0.48 },

  // LEAD (5)
  { id: 'lead-saw', cat: 'lead', engine: 'lead', name: 'Mono Saw', note: 69, tune: 0, decay: 0.36, filter: 0.78, drive: 0.38, reverb: 0.26, delay: 0.34, level: 0.62 },
  { id: 'lead-blade', cat: 'lead', engine: 'lead', name: 'Sync Blade', note: 72, tune: 0, decay: 0.42, filter: 0.9, drive: 0.74, reverb: 0.32, delay: 0.4, level: 0.58 },
  { id: 'lead-square', cat: 'lead', engine: 'lead', name: 'Retro Square', note: 67, tune: 0, decay: 0.28, filter: 0.58, drive: 0.24, reverb: 0.2, delay: 0.28, level: 0.62 },
  { id: 'lead-flute', cat: 'lead', engine: 'lead', name: 'Soft Flute', note: 74, tune: 0, decay: 0.48, filter: 0.36, drive: 0.08, reverb: 0.46, delay: 0.3, level: 0.6 },
  { id: 'lead-chip', cat: 'lead', engine: 'lead', name: 'Chip Lead', note: 76, tune: 0, decay: 0.18, filter: 0.92, drive: 0.52, reverb: 0.14, delay: 0.22, level: 0.58 },

  // PLUCK (4)
  { id: 'pluck-koto', cat: 'pluck', engine: 'pluck', name: 'Koto Pluck', note: 64, tune: 0, decay: 0.32, filter: 0.74, drive: 0.4, reverb: 0.34, delay: 0.42, level: 0.68 },
  { id: 'pluck-house', cat: 'pluck', engine: 'pluck', name: 'House Stab', note: 60, tune: 0, decay: 0.2, filter: 0.66, drive: 0.58, reverb: 0.3, delay: 0.46, level: 0.66 },
  { id: 'pluck-kalimba', cat: 'pluck', engine: 'pluck', name: 'Kalimba', note: 69, tune: 0, decay: 0.38, filter: 0.5, drive: 0.18, reverb: 0.42, delay: 0.36, level: 0.7 },
  { id: 'pluck-spark', cat: 'pluck', engine: 'pluck', name: 'Sparkle Arp', note: 72, tune: 0, decay: 0.24, filter: 0.92, drive: 0.32, reverb: 0.38, delay: 0.5, level: 0.62 },

  // LOFI (4)
  { id: 'lofi-vhs', cat: 'lofi', engine: 'lofi', name: 'VHS Keys', note: 60, tune: 0, decay: 0.52, filter: 0.38, drive: 0.46, reverb: 0.44, delay: 0.28, level: 0.68 },
  { id: 'lofi-organ', cat: 'lofi', engine: 'lofi', name: 'Crackle Org', note: 57, tune: 0, decay: 0.64, filter: 0.46, drive: 0.58, reverb: 0.4, delay: 0.22, level: 0.6 },
  { id: 'lofi-musicbox', cat: 'lofi', engine: 'lofi', name: 'Music Box', note: 76, tune: 0, decay: 0.44, filter: 0.62, drive: 0.26, reverb: 0.58, delay: 0.4, level: 0.62 },
  { id: 'lofi-wobble', cat: 'lofi', engine: 'lofi', name: 'Wobbly Sine', note: 64, tune: 0, decay: 0.58, filter: 0.32, drive: 0.36, reverb: 0.48, delay: 0.32, level: 0.66 },

  // EXTRA DEFAULTS (2 per engine)
  { id: 'bass-reese', cat: 'bass', engine: 'bass', name: 'Dark Reese', note: 38, tune: 0, decay: 0.78, filter: 0.44, drive: 0.76, reverb: 0.14, delay: 0.1, level: 0.8 },
  { id: 'bass-plucksub', cat: 'bass', engine: 'bass', name: 'House Bass', note: 41, tune: 0, decay: 0.24, filter: 0.56, drive: 0.38, reverb: 0.08, delay: 0.14, level: 0.84 },
  { id: 'fm-brass', cat: 'fm', engine: 'fm', name: 'FM Brass', note: 57, tune: 0, decay: 0.48, filter: 0.68, drive: 0.62, reverb: 0.34, delay: 0.24, level: 0.68 },
  { id: 'fm-gong', cat: 'fm', engine: 'fm', name: 'EVA Gong', note: 48, tune: 0, decay: 0.94, filter: 0.76, drive: 0.88, reverb: 0.68, delay: 0.44, level: 0.6 },
  { id: 'pad-nerv', cat: 'pad', engine: 'pad', name: 'NERV Atrium', note: 50, tune: 0, decay: 0.92, filter: 0.42, drive: 0.32, reverb: 0.74, delay: 0.42, level: 0.52 },
  { id: 'pad-aurora', cat: 'pad', engine: 'pad', name: 'Aurora Air', note: 64, tune: 0, decay: 0.86, filter: 0.82, drive: 0.14, reverb: 0.76, delay: 0.38, level: 0.48 },
  { id: 'lead-siren', cat: 'lead', engine: 'lead', name: 'Sync Siren', note: 72, tune: 0, decay: 0.54, filter: 0.88, drive: 0.84, reverb: 0.38, delay: 0.46, level: 0.58 },
  { id: 'lead-warm', cat: 'lead', engine: 'lead', name: 'Warm Solo', note: 67, tune: 0, decay: 0.52, filter: 0.52, drive: 0.2, reverb: 0.36, delay: 0.32, level: 0.62 },
  { id: 'pluck-harp', cat: 'pluck', engine: 'pluck', name: 'Neon Harp', note: 69, tune: 0, decay: 0.44, filter: 0.84, drive: 0.24, reverb: 0.52, delay: 0.48, level: 0.66 },
  { id: 'pluck-wood', cat: 'pluck', engine: 'pluck', name: 'Wood Block', note: 62, tune: 0, decay: 0.16, filter: 0.46, drive: 0.34, reverb: 0.22, delay: 0.28, level: 0.72 },
  { id: 'lofi-cassette', cat: 'lofi', engine: 'lofi', name: 'Cassette Pad', note: 55, tune: 0, decay: 0.84, filter: 0.28, drive: 0.48, reverb: 0.62, delay: 0.36, level: 0.6 },
  { id: 'lofi-rhodes', cat: 'lofi', engine: 'lofi', name: 'Dusty EP', note: 60, tune: 0, decay: 0.6, filter: 0.44, drive: 0.3, reverb: 0.46, delay: 0.3, level: 0.66 },

  // CLASSIC HARDWARE-INSPIRED PACK (+18)
  { id: 'bass-sh101', cat: 'bass', engine: 'bass', name: 'SH-101 Punch', note: 36, tune: 0, decay: 0.22, filter: 0.52, drive: 0.3, reverb: 0.04, delay: 0.08, level: 0.86 },
  { id: 'bass-moog', cat: 'bass', engine: 'bass', name: 'Mini Fat Bass', note: 33, tune: 0, decay: 0.42, filter: 0.38, drive: 0.64, reverb: 0.06, delay: 0.04, level: 0.86 },
  { id: 'bass-juno', cat: 'bass', engine: 'bass', name: 'Juno Oct Bass', note: 40, tune: 0, decay: 0.3, filter: 0.46, drive: 0.28, reverb: 0.1, delay: 0.12, level: 0.82 },
  { id: 'fm-dx7ep', cat: 'fm', engine: 'fm', name: 'DX7 E.Piano', note: 60, tune: 0, decay: 0.66, filter: 0.66, drive: 0.34, reverb: 0.42, delay: 0.28, level: 0.68 },
  { id: 'fm-clav', cat: 'fm', engine: 'fm', name: 'FM Clavinet', note: 55, tune: 0, decay: 0.18, filter: 0.86, drive: 0.68, reverb: 0.16, delay: 0.24, level: 0.7 },
  { id: 'fm-chime', cat: 'fm', engine: 'fm', name: 'Crystal Chime', note: 72, tune: 0, decay: 0.78, filter: 0.92, drive: 0.42, reverb: 0.64, delay: 0.48, level: 0.58 },
  { id: 'pad-jupiter', cat: 'pad', engine: 'pad', name: 'Jupiter Wash', note: 48, tune: 0, decay: 0.96, filter: 0.58, drive: 0.2, reverb: 0.72, delay: 0.34, level: 0.52 },
  { id: 'pad-prophet', cat: 'pad', engine: 'pad', name: 'Prophet Brass', note: 52, tune: 0, decay: 0.74, filter: 0.52, drive: 0.36, reverb: 0.52, delay: 0.26, level: 0.54 },
  { id: 'pad-ambient', cat: 'pad', engine: 'pad', name: 'Sub Ambient', note: 45, tune: 0, decay: 1.0, filter: 0.22, drive: 0.24, reverb: 0.84, delay: 0.48, level: 0.5 },
  { id: 'lead-80s', cat: 'lead', engine: 'lead', name: 'Synthwave Lead', note: 64, tune: 0, decay: 0.46, filter: 0.72, drive: 0.48, reverb: 0.42, delay: 0.44, level: 0.6 },
  { id: 'lead-acid', cat: 'lead', engine: 'lead', name: 'Acid Scream', note: 60, tune: 0, decay: 0.3, filter: 0.92, drive: 0.92, reverb: 0.24, delay: 0.38, level: 0.56 },
  { id: 'lead-bell', cat: 'lead', engine: 'lead', name: 'Bright Poly', note: 69, tune: 0, decay: 0.38, filter: 0.64, drive: 0.26, reverb: 0.3, delay: 0.32, level: 0.6 },
  { id: 'pluck-trance', cat: 'pluck', engine: 'pluck', name: 'Trance Gate', note: 60, tune: 0, decay: 0.22, filter: 0.86, drive: 0.52, reverb: 0.44, delay: 0.52, level: 0.66 },
  { id: 'pluck-guitar', cat: 'guitar', engine: 'guitar', name: 'Muted Guitar', note: 52, tune: 0, decay: 0.28, filter: 0.48, drive: 0.28, reverb: 0.26, delay: 0.3, level: 0.7 },
  { id: 'pluck-bubble', cat: 'pluck', engine: 'pluck', name: 'Reso Bubble', note: 67, tune: 0, decay: 0.18, filter: 0.76, drive: 0.72, reverb: 0.28, delay: 0.42, level: 0.66 },
  { id: 'lofi-mellotron', cat: 'lofi', engine: 'lofi', name: 'Tape Flute', note: 62, tune: 0, decay: 0.76, filter: 0.34, drive: 0.42, reverb: 0.66, delay: 0.38, level: 0.58 },
  { id: 'lofi-dream', cat: 'lofi', engine: 'lofi', name: 'Vapor Keys', note: 57, tune: 0, decay: 0.88, filter: 0.3, drive: 0.54, reverb: 0.74, delay: 0.5, level: 0.56 },
  { id: 'lofi-toy', cat: 'lofi', engine: 'lofi', name: 'Toy Piano', note: 72, tune: 0, decay: 0.32, filter: 0.58, drive: 0.32, reverb: 0.44, delay: 0.28, level: 0.64 },

  // EXTRA PIANO / KEYS (+6)
  { id: 'fm-grand-ep', cat: 'fm', engine: 'fm', name: 'Grand EP', note: 60, tune: 0, decay: 0.78, filter: 0.72, drive: 0.22, reverb: 0.38, delay: 0.2, level: 0.72 },
  { id: 'fm-neosoul', cat: 'fm', engine: 'fm', name: 'Neo-Soul EP', note: 57, tune: 0, decay: 0.7, filter: 0.54, drive: 0.3, reverb: 0.42, delay: 0.26, level: 0.7 },
  { id: 'fm-tack', cat: 'fm', engine: 'fm', name: 'Bright Tack', note: 64, tune: 0, decay: 0.44, filter: 0.88, drive: 0.4, reverb: 0.28, delay: 0.22, level: 0.68 },
  { id: 'lofi-upright', cat: 'lofi', engine: 'lofi', name: 'Warm Upright', note: 55, tune: 0, decay: 0.66, filter: 0.42, drive: 0.22, reverb: 0.48, delay: 0.16, level: 0.7 },
  { id: 'lofi-piano', cat: 'lofi', engine: 'lofi', name: 'Lo-Fi Piano', note: 60, tune: 0, decay: 0.72, filter: 0.36, drive: 0.38, reverb: 0.56, delay: 0.3, level: 0.66 },
  { id: 'fm-celesta', cat: 'fm', engine: 'fm', name: 'Soft Celesta', note: 72, tune: 0, decay: 0.62, filter: 0.78, drive: 0.18, reverb: 0.52, delay: 0.36, level: 0.62 },

  // EXTRA BASS (+6)
  { id: 'bass-subpunch', cat: 'bass', engine: 'bass', name: 'Sub Punch', note: 33, tune: 0, decay: 0.48, filter: 0.24, drive: 0.36, reverb: 0.02, delay: 0.0, level: 0.9 },
  { id: 'bass-slapfm', cat: 'bass', engine: 'fm', name: 'Slap FM Bass', note: 38, tune: 0, decay: 0.28, filter: 0.76, drive: 0.68, reverb: 0.08, delay: 0.12, level: 0.8 },
  { id: 'bass-deephouse', cat: 'bass', engine: 'bass', name: 'Deep House', note: 36, tune: 0, decay: 0.32, filter: 0.34, drive: 0.28, reverb: 0.06, delay: 0.08, level: 0.86 },
  { id: 'bass-funk', cat: 'bass', engine: 'bass', name: 'Synth Funk', note: 40, tune: 0, decay: 0.24, filter: 0.62, drive: 0.5, reverb: 0.06, delay: 0.1, level: 0.82 },
  { id: 'bass-garage', cat: 'bass', engine: 'fm', name: 'Garage Wobble', note: 35, tune: 0, decay: 0.52, filter: 0.44, drive: 0.62, reverb: 0.1, delay: 0.14, level: 0.82 },
  { id: 'bass-fretless', cat: 'bass', engine: 'bass', name: 'Warm Fretless', note: 38, tune: 0, decay: 0.64, filter: 0.3, drive: 0.18, reverb: 0.14, delay: 0.06, level: 0.84 },

  // GUITAR GENRE PACK (14 total incl. Muted Guitar)
  { id: 'gtr-nylon', cat: 'guitar', engine: 'guitar', name: 'Nylon Guitar', note: 52, tune: 0, decay: 0.56, filter: 0.54, drive: 0.14, reverb: 0.34, delay: 0.18, level: 0.74 },
  { id: 'gtr-steel', cat: 'guitar', engine: 'guitar', name: 'Steel Folk', note: 52, tune: 0, decay: 0.62, filter: 0.84, drive: 0.24, reverb: 0.3, delay: 0.22, level: 0.72 },
  { id: 'gtr-strat', cat: 'guitar', engine: 'guitar', name: 'Clean Strat', note: 55, tune: 0, decay: 0.5, filter: 0.78, drive: 0.32, reverb: 0.38, delay: 0.3, level: 0.7 },
  { id: 'gtr-funk', cat: 'guitar', engine: 'guitar', name: 'Funk Mute', note: 55, tune: 0, decay: 0.16, filter: 0.72, drive: 0.42, reverb: 0.2, delay: 0.28, level: 0.74 },
  { id: 'gtr-jazz', cat: 'guitar', engine: 'lofi', name: 'Jazz Hollow', note: 52, tune: 0, decay: 0.64, filter: 0.34, drive: 0.2, reverb: 0.36, delay: 0.18, level: 0.72 },
  { id: 'gtr-crunch', cat: 'guitar', engine: 'lead', name: 'Crunch GTR', note: 52, tune: 0, decay: 0.42, filter: 0.7, drive: 0.82, reverb: 0.24, delay: 0.26, level: 0.62 },
  { id: 'gtr-12str', cat: 'guitar', engine: 'guitar', name: '12-String Air', note: 57, tune: 0, decay: 0.68, filter: 0.92, drive: 0.28, reverb: 0.5, delay: 0.38, level: 0.68 },
  { id: 'gtr-bossa', cat: 'guitar', engine: 'guitar', name: 'Bossa Nylon', note: 52, tune: 0, decay: 0.48, filter: 0.46, drive: 0.1, reverb: 0.42, delay: 0.14, level: 0.74 },
  { id: 'gtr-tele', cat: 'guitar', engine: 'guitar', name: 'Tele Twang', note: 55, tune: 0, decay: 0.44, filter: 0.9, drive: 0.38, reverb: 0.28, delay: 0.24, level: 0.72 },
  { id: 'gtr-chorus', cat: 'guitar', engine: 'guitar', name: 'Chorus Dream', note: 57, tune: 0, decay: 0.72, filter: 0.74, drive: 0.22, reverb: 0.62, delay: 0.44, level: 0.68 },
  { id: 'gtr-surf', cat: 'guitar', engine: 'guitar', name: 'Surf Reverb', note: 52, tune: 0, decay: 0.52, filter: 0.82, drive: 0.46, reverb: 0.78, delay: 0.34, level: 0.68 },
  { id: 'gtr-rock', cat: 'guitar', engine: 'lead', name: 'Overdrive Rock', note: 52, tune: 0, decay: 0.46, filter: 0.64, drive: 0.88, reverb: 0.28, delay: 0.22, level: 0.6 },
  { id: 'gtr-bedroom', cat: 'guitar', engine: 'lofi', name: 'Lo-Fi Bedroom', note: 55, tune: 0, decay: 0.58, filter: 0.4, drive: 0.34, reverb: 0.52, delay: 0.32, level: 0.7 }
];

export function applyDrumKit(track, kitId) {
  const kit = DRUM_KITS.find((k) => k.id === kitId);
  if (!kit || !Array.isArray(track.lanes)) return false;
  track.presetId = kit.id;
  track.presetName = kit.name;
  track.lanes.forEach((lane, i) => {
    const src = kit.lanes[i];
    if (src) Object.assign(lane, src);
  });
  return true;
}

export function applySynthPreset(track, presetId) {
  const p = SYNTH_PRESETS.find((x) => x.id === presetId);
  if (!p) return false;
  track.presetId = p.id;
  track.presetName = p.name;
  track.name = p.name;
  track.short = p.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || track.short;
  track.engine = p.engine;
  track.defaultNote = p.note;
  track.tune = p.tune;
  track.decay = p.decay;
  track.filter = p.filter;
  track.drive = p.drive;
  track.reverb = p.reverb;
  track.delay = p.delay;
  track.level = p.level;
  return true;
}
