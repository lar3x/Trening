// Service worker: aplikacija dela brez interneta.
// Ob vsaki spremembi kode dvigni CACHE, sicer telefon servira staro različico.
// Vsako novo datoteko dopiši v FILES.
const CACHE = 'trening-v13';
const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/store.js',
  './js/theme.js',
  './js/bands.js',
  './js/icons.js',
  './js/ui.js',
  './js/chart.js',
  './js/settings.js',
  './js/foods.js',
  './js/off.js',
  './js/scanner.js',
  './js/meal-ai.js',
  './js/averages.js',
  './js/drive.js',
  './js/vendor/zxing/share.js',
  './js/vendor/zxing/reader/index.js',
  './js/vendor/zxing/zxing_reader.wasm',
  './js/screens/training.js',
  './js/screens/archive.js',
  './js/screens/cardio.js',
  './js/screens/nutrition.js',
  './js/screens/body.js',
  './js/screens/progress.js',
  './js/screens/exercise-stats.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
  './icons/bands/xthin.png',
  './icons/bands/thin.png',
  './icons/bands/medium.png',
  './icons/bands/thick.png',
];

// cache: 'reload' = mimo predpomnilnika brskalnika (Pages dovoli 10 min), sicer bi se pod novim
// imenom shranile stare datoteke.
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('trening-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Najprej predpomnilnik (hitro in brez povezave), sicer omrežje.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // Tuji strežniki (Open Food Facts, Claude, Gemini) gredo mimo in se nikoli ne shranijo.
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)),
  );
});
