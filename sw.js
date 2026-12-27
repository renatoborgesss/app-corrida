// Troque a versão aqui e na tela Ajustes do index.html sempre que publicar arquivos novos.
const CACHE = 'ritmo-v16';
const FILES = [
  './', 'index.html', 'app.css', 'app.js', 'core.js', 'gps.js', 'tracks.js', 'map.js', 'programs.js', 'plans.js', 'cloud.js', 'firebase.js', 'manifest.webmanifest',
  'fonts/archivo-latin.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  ...['correr', 'caminhar', 'tiro', 'aquecer', 'desaquecer', 'fim', 'contagem', 'metade', 'falta500', 'distancia', 'semgps', ...Array.from({ length: 42 }, (_, i) => `km${i + 1}`)].map((n) => `audio/${n}.mp3`),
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
