// Ders Zamanı service worker — çevrimdışı açılış ve sürümlü önbellek.
// Yeni sürüm yayımlarken VERSION'ı artırın (js/app.js içindeki APP_VERSION ile aynı).
// Değişen VERSION yeni bir önbellek adı üretir; etkinleşince eski önbellekler silinir.
const VERSION = '1.5.3';
const CACHE = `ders-zamani-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './js/theme-boot.js',
  './js/app.js',
  './js/model.js',
  './js/time.js',
  './js/merge.js',
  './js/insights.js',
  './js/sync.js',
  './js/celebrate.js',
  './js/sound.js',
  './js/fx.js',
  './js/charts-data.js',
  './js/charts.js',
  './js/scenes.js',
  './js/focus.js',
  './js/ambient.js',
  './js/firebase-config.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './fonts/nunito-latin.woff2',
  './fonts/nunito-latin-ext.woff2',
  './fonts/jakarta-latin.woff2',
  './fonts/jakarta-latin-ext.woff2',
  './fonts/dmmono-400-latin.woff2',
  './fonts/dmmono-400-latin-ext.woff2',
  './fonts/dmmono-500-latin.woff2',
  './fonts/dmmono-500-latin-ext.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // HTTP önbelleğini atla: her sürüm dosyaların taze kopyasını alır
      cache.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k.startsWith('ders-zamani-') && k !== CACHE)
      .map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // Sayfa açılışı: önbellekteki sürüm (çevrimdışı da çalışır)
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match('./index.html')) || fetch(req);
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    return fetch(req);
  })());
});
