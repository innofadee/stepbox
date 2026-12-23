const DB_NAME = 'stepbox-samples';
const DB_VERSION = 1;
const STORE_NAME = 'samples';

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open sample DB'));
  });
}

export function createSampleId() {
  return `smpl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function saveSampleRecord(id, name, arrayBuffer, mimeType = 'audio/wav') {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({
      id,
      name,
      mimeType,
      data: arrayBuffer,
      updatedAt: Date.now()
    });
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('Failed to save sample'));
  });
}

export async function renameSampleRecord(id, newName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const rec = getReq.result;
      if (!rec) { resolve(false); return; }
      rec.name = newName;
      rec.updatedAt = Date.now();
      store.put(rec);
    };
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('Failed to rename sample'));
  });
}

export async function loadAllSampleRecords() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      const list = Array.isArray(req.result) ? req.result : [];
      list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      resolve(list);
    };
    req.onerror = () => reject(req.error || new Error('Failed to load samples'));
  });
}

export async function deleteSampleRecord(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('Failed to delete sample'));
  });
}

// --- Pure Web Audio DSP helpers (Normalize / Reverse / Crop / WAV encode) ---

export function normalizeAudioBuffer(ctx, src, targetPeak = 0.95) {
  const channels = src.numberOfChannels;
  const len = src.length;
  let peak = 0;
  for (let c = 0; c < channels; c++) {
    const d = src.getChannelData(c);
    for (let i = 0; i < len; i++) {
      const a = Math.abs(d[i]);
      if (a > peak) peak = a;
    }
  }
  const scale = peak > 0.0001 ? targetPeak / peak : 1;
  const out = ctx.createBuffer(channels, len, src.sampleRate);
  for (let c = 0; c < channels; c++) {
    const sd = src.getChannelData(c);
    const dd = out.getChannelData(c);
    for (let i = 0; i < len; i++) {
      dd[i] = Math.max(-1, Math.min(1, sd[i] * scale));
    }
  }
  return out;
}

export function reverseAudioBuffer(ctx, src) {
  const channels = src.numberOfChannels;
  const len = src.length;
  const out = ctx.createBuffer(channels, len, src.sampleRate);
  for (let c = 0; c < channels; c++) {
    const sd = src.getChannelData(c);
    const dd = out.getChannelData(c);
    for (let i = 0; i < len; i++) {
      dd[i] = sd[len - 1 - i];
    }
  }
  return out;
}

export function trimAudioBuffer(ctx, src, startNorm = 0, endNorm = 1) {
  const s = Math.max(0, Math.min(0.95, startNorm));
  const e = Math.max(s + 0.05, Math.min(1, endNorm));
  const startIdx = Math.floor(s * src.length);
  const endIdx = Math.max(startIdx + 1, Math.floor(e * src.length));
  const newLen = endIdx - startIdx;
  const out = ctx.createBuffer(src.numberOfChannels, newLen, src.sampleRate);
  for (let c = 0; c < src.numberOfChannels; c++) {
    out.getChannelData(c).set(src.getChannelData(c).subarray(startIdx, endIdx));
  }
  return out;
}

export function encodeAudioBufferToWav(buffer) {
  const numCh = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);

  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const chans = [];
  for (let c = 0; c < numCh; c++) chans.push(buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numCh; c++) {
      const sample = Math.max(-1, Math.min(1, chans[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return ab;
}

export function drawWaveformPreview(
  canvas,
  buffer,
  startNorm = 0,
  endNorm = 1,
  accent = '#7cff5b',
  gainMult = 1,
  fadeInNorm = 0,
  fadeOutNorm = 0
) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(180, Math.round(rect.width || 320));
  const h = Math.max(54, Math.round(rect.height || 86));
  const tw = Math.round(w * dpr);
  const th = Math.round(h * dpr);
  if (canvas.width !== tw || canvas.height !== th) {
    canvas.width = tw;
    canvas.height = th;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  if (!buffer) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NO SAMPLE — IMPORT, REC MIC, OR MAP FROM LIBRARY', w / 2, h / 2);
    return;
  }

  const s = Math.max(0, Math.min(0.95, startNorm));
  const e = Math.max(s + 0.05, Math.min(1, endNorm));
  const sx = s * w;
  const ex = e * w;
  const spanW = Math.max(1, ex - sx);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fillRect(sx, 0, spanW, h);

  const ch = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(ch.length / w));
  const mid = h / 2;
  for (let x = 0; x < w; x++) {
    let min = 1;
    let max = -1;
    const base = x * step;
    for (let i = 0; i < step; i++) {
      const v = ch[base + i];
      if (v === undefined) break;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const y1 = mid + Math.max(-1, Math.min(1, min * gainMult)) * (mid - 5);
    const y2 = mid + Math.max(-1, Math.min(1, max * gainMult)) * (mid - 5);
    const inRange = x >= sx && x <= ex;
    ctx.strokeStyle = inRange ? accent : 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(x + 0.5, y1);
    ctx.lineTo(x + 0.5, y2);
    ctx.stroke();
  }

  // Fade In / Fade Out envelope overlay
  const fiW = Math.max(0, Math.min(spanW * 0.5, fadeInNorm * spanW));
  const foW = Math.max(0, Math.min(spanW * 0.5, fadeOutNorm * spanW));
  if (fiW > 1 || foW > 1) {
    ctx.strokeStyle = '#ffffffcc';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(sx, h - 2);
    ctx.lineTo(sx + fiW, 3);
    ctx.lineTo(ex - foW, 3);
    ctx.lineTo(ex, h - 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Start / End trim markers
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(sx, 0);
  ctx.lineTo(sx, h);
  ctx.moveTo(ex, 0);
  ctx.lineTo(ex, h);
  ctx.stroke();
}

export function getSampleKeyForTrack(track) {
  if (!track) return '';
  if (track.isDrum) return `drum-${track.id}-${track.selectedLane || 0}`;
  return `track-${track.id}`;
}

/**
 * Estimate fundamental MIDI pitch using normalized autocorrelation.
 * Returns MIDI note (24..96) or null if unpitched / too quiet.
 */
export function detectRootMidi(buffer) {
  if (!buffer) return null;
  const sr = buffer.sampleRate || 44100;
  const raw = buffer.getChannelData(0);
  // Analyze up to 0.35s from the loudest segment
  const winLen = Math.min(raw.length, Math.floor(sr * 0.12));
  if (winLen < 512) return null;

  let bestStart = 0;
  let bestEnergy = 0;
  const scanStep = Math.max(256, Math.floor(winLen / 2));
  const maxScan = Math.min(raw.length - winLen, Math.floor(sr * 1.2));
  for (let s = 0; s <= maxScan; s += scanStep) {
    let e = 0;
    for (let i = 0; i < winLen; i += 4) {
      const v = raw[s + i];
      e += v * v;
    }
    if (e > bestEnergy) {
      bestEnergy = e;
      bestStart = s;
    }
  }
  if (bestEnergy < 0.0005) return null;

  const minFreq = 55;   // A1
  const maxFreq = 1200; // D#6
  const minLag = Math.max(16, Math.floor(sr / maxFreq));
  const maxLag = Math.min(Math.floor(winLen * 0.6), Math.floor(sr / minFreq));

  let bestLag = -1;
  let bestCorr = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    let normA = 0;
    let normB = 0;
    const end = winLen - lag;
    for (let i = 0; i < end; i += 2) {
      const a = raw[bestStart + i];
      const b = raw[bestStart + i + lag];
      sum += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB);
    const corr = denom > 0.00001 ? sum / denom : 0;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || bestCorr < 0.42) return null;
  const freq = sr / bestLag;
  const midi = Math.round(69 + 12 * Math.log2(freq / 440));
  return Math.max(24, Math.min(96, midi));
}
