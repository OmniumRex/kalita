/* Калита (Kalita) service worker: makes the app work offline.
   Strategy: serve from cache instantly, refresh the cache in the background
   (so a new version appears on the next launch). */
const CACHE = 'kalita-shell-v34'; // bump when the data shape changes: the whole app is then replaced at once, never half old
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/theme.js',
  'js/logic.js',
  'js/i18n.js',
  'js/store.js',
  'js/photos.js',
  'js/ui/core.js',
  'js/ui/sheets.js',
  'js/ui/journal.js',
  'js/ui/calc.js',
  'js/ui/photos.js',
  'js/ui/rates.js',
  'js/ui/templates.js',
  'js/ui/form.js',
  'js/ui/limit.js',
  'js/ui/charts.js',
  'js/ui/category.js',
  'js/ui/stats.js',
  'js/ui/wallet.js', 'js/ui/wages.js',
  'js/ui/accounts.js',
  'js/ui/goals.js',
  'js/ui/payments.js',
  'js/ui/debts.js',
  'js/ui/meters.js',
  'js/ui/gifts.js',
  'js/ui/plans.js',
  'js/ui/settings.js',
  'js/ui/main.js',
  'js/devtools.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) {
        e.waitUntil(network);
        return cached;
      }
      const res = await network;
      return res || (req.mode === 'navigate' ? cache.match('index.html') : Response.error());
    })
  );
});
