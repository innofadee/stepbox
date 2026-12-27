import { createStep } from './data.js';

export const DRUM_BEATS = {
  house:  { 0: [0, 4, 8, 12], 1: [4, 12], 2: [4, 12], 3: [2, 6, 10, 14], 4: [2, 10], 5: [7, 15] },
  hiphop: { 0: [0, 7, 10], 1: [4, 12], 2: [12], 3: [0, 2, 4, 6, 8, 10, 12, 14], 4: [14], 5: [3, 11] },
  trap:   { 0: [0, 6, 10, 13], 1: [8], 2: [8, 15], 3: [0, 1, 2, 4, 5, 6, 8, 9, 10, 11, 12, 14], 4: [14], 5: [3, 7] },
  rock:   { 0: [0, 6, 8, 10], 1: [4, 12], 2: [], 3: [0, 2, 4, 6, 8, 10, 12, 14], 4: [14], 5: [15] },
  bossa:  { 0: [0, 3, 4, 7, 8, 11, 12, 15], 1: [], 2: [0, 3, 6, 10, 12], 3: [0, 2, 4, 6, 8, 10, 12, 14], 4: [], 5: [2, 6, 10, 14] },
  reggae: { 0: [4, 12], 1: [4, 12], 2: [4], 3: [0, 2, 4, 6, 8, 10, 12, 14], 4: [2, 6, 10, 14], 5: [7, 15] },
  dnb:    { 0: [0, 10], 1: [4, 12, 15], 2: [4, 12], 3: [0, 2, 4, 6, 8, 10, 12, 14], 4: [6, 14], 5: [9, 13] },
  funk:   { 0: [0, 3, 6, 10], 1: [4, 7, 9, 12, 15], 2: [12], 3: [0, 2, 4, 6, 8, 10, 12, 14], 4: [14], 5: [5, 11] }
};

export function applyDrumBeatTemplate(track, ptn, beatId, startPage = 0, fillAllPages = false) {
  if (!track?.isDrum || !ptn) return 0;
  const tpl = DRUM_BEATS[beatId] || DRUM_BEATS.house;
  const totalLen = Math.max(16, ptn.length || 16);
  const pages = Math.max(1, Math.ceil(totalLen / 16));
  const targetPages = fillAllPages ? Array.from({ length: pages }, (_, i) => i) : [startPage];

  targetPages.forEach((pIdx) => {
    const start = pIdx * 16;
    track.lanes.forEach((lane, lIdx) => {
      const laneArr = ptn.tracks[track.id]?.[lIdx];
      if (!Array.isArray(laneArr)) return;
      for (let i = 0; i < 16 && start + i < laneArr.length; i++) {
        laneArr[start + i] = createStep(false, lane.note, 0.85, 100);
      }
      (tpl[lIdx] || []).forEach((stepOff) => {
        if (start + stepOff >= laneArr.length) return;
        const vel = lIdx === 0 ? 0.92 : lIdx === 1 ? 0.88 : 0.72;
        laneArr[start + stepOff] = createStep(true, lane.note, vel, 100);
      });
    });
  });

  return targetPages.length;
}
