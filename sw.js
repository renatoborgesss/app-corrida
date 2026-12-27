// Troque a versão aqui e no rodapé do index.html sempre que publicar arquivos novos.
const CACHE = 'ritmo-v7';
const FILES = [
  './', 'index.html', 'app.css', 'app.js', 'core.js', 'gps.js', 'tracks.js', 'cloud.js', 'firebase.js', 'manifest.webmanifest',
  'fonts/barlow-condensed-latin-500-normal.woff2',
  'fonts/barlow-condensed-latin-700-normal.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  ...['correr', 'caminhar', 'tiro', 'aquecer', 'desaquecer', 'fim', 'contagem'].map((n) => `audio/${n}.mp3`),
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ritmo-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
