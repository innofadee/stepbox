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

export async function loadAllSampleRecords() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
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

export function drawWaveformPreview(canvas, buffer, startNorm = 0, endNorm = 1, accent = '#7cff5b', gainMult = 1) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(180, Math.round(rect.width || 320));
  const h = Math.max(48, Math.round(rect.height || 64));
  const tw = Math.round(w * dpr);
  const th = Math.round(h * dpr);
  if (canvas.width !== tw || canvas.height !== th) {
    canvas.width = tw;
    canvas.height = th;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // Background
  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  ctx.fillRect(0, 0, w, h);

  // Center line
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  if (!buffer) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NO SAMPLE LOADED — IMPORT OR REC MIC', w / 2, h / 2);
    return;
  }

  const s = Math.max(0, Math.min(0.95, startNorm));
  const e = Math.max(s + 0.05, Math.min(1, endNorm));
  const sx = s * w;
  const ex = e * w;

  // Shaded active region
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fillRect(sx, 0, ex - sx, h);

  // Waveform peaks
  const ch = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(ch.length / w));
  const mid = h / 2;
  ctx.beginPath();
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
    const y1 = mid + Math.max(-1, Math.min(1, min * gainMult)) * (mid - 4);
    const y2 = mid + Math.max(-1, Math.min(1, max * gainMult)) * (mid - 4);
    const inRange = x >= sx && x <= ex;
    ctx.strokeStyle = inRange ? accent : 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(x + 0.5, y1);
    ctx.lineTo(x + 0.5, y2);
    ctx.stroke();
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
