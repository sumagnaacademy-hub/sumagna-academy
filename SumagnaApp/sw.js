// Keeps the app's files on the device so it opens with no internet.
// Online, it always fetches the newest files first (so edits and config changes show straight away);
// offline, or on a very slow connection, it uses the saved copy.
const CACHE = 'sumagna-app-v23';
const ASSETS = ['./', './index.html', './styles.css', './config.js', './vendor/supabase.js', './vendor/jspdf.umd.min.js', './club.js', './core.js', './finance.js', './people.js', './reports.js', './memories.js', './notify.js', './app.js', './fonts/inter.woff2',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // database traffic goes straight to the network
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = () => cache.match(e.request, { ignoreSearch: true }).then((hit) => hit || (e.request.mode === 'navigate' ? cache.match('./index.html') : undefined));
    try {
      const res = await Promise.race([fetch(e.request, { cache: 'no-cache' }), new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 4000))]);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cached()) || Response.error();
    }
  })());
});

// A push message from the notify function: show it, even when the app is closed.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Sumagna Academy', {
    body: d.body || '', tag: d.tag || undefined, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: d.url || './' },
  }));
});

// Tapping a notification opens the app on the right screen (or focuses it if it is already open).
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.registration.scope));
    if (open) { open.postMessage({ type: 'open', url }); return open.focus(); }
    return self.clients.openWindow(url);
  }));
});
