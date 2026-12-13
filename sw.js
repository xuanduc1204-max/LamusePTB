// Service worker: cho phÃ©p app má»Ÿ Ä‘Æ°á»£c khi máº¥t máº¡ng. Äá»•i VERSION má»—i khi cáº­p nháº­t code.
const VERSION = 'lamuseptb-v2.0.0';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './hq.js', './cloud.js', './firebase-config.js', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // ThÆ° viá»‡n Firebase (cá»‘ Ä‘á»‹nh theo phiÃªn báº£n): láº¥y tá»« bá»™ nhá»› trÆ°á»›c
  if (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
      const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return res;
    })));
    return;
  }
  if (url.origin !== location.origin) return;
  // File cá»§a app: luÃ´n há»i mÃ¡y chá»§ báº£n má»›i nháº¥t (bá» qua bá»™ nhá»› Ä‘á»‡m cá»§a trÃ¬nh duyá»‡t), máº¥t máº¡ng thÃ¬ dÃ¹ng báº£n Ä‘Ã£ lÆ°u
  const req = e.request.mode === 'navigate'
    ? new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })
    : new Request(e.request, { cache: 'no-cache' });
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
