const CACHE_NAME = 'stepbox-v111';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './js/presets.js',
  './js/data.js',
  './js/audio.js',
  './js/fx-worklet.js',
  './js/display.js',
  './js/midi.js',
  './js/storage.js',
  './js/sequencer.js',
  './js/samples.js',
  './js/export.js',
  './js/ui-core.js',
  './js/ui-synth.js',
  './js/ui-fx.js',
  './js/ui-mixer.js',
  './js/ui-samples.js',
  './js/ui-vocal.js',
  './js/ui-song.js',
  './js/ui-keys.js',
  './js/ui-seq.js',
  './js/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first so phones always get the latest version when online (offline fallback to cache)
  event.respondWith(
    fetch(event.request).then((response) => {
      if (response && response.status === 200 && response.type === 'basic') {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
      }
      return response;
    }).catch(() =>
      caches.match(event.request).then((cached) => cached || caches.match('./index.html'))
    )
  );
});
