// Only static presentation resources are cached. Never cache API/admin/player data.
const CACHE = 'islamquiz-static-commit-placeholder';
const CORE = [
  './index.html',
  './css/style.css?v=1300',
  './js/app.js',
  './js/api-client.js',
  './js/game.js',
  './js/menu.js',
  './js/game-config.js',
  './js/settings_new.js',
  './js/leaderboard_new.js',
  './js/updates.js',
  './js/accounts.js',
  './js/avatars.js',
  './js/install.js',
  './js/bootstrap.js?v=1300',
  './js/bootstrap.js?v=bootstrap-version-placeholder',
  './assets/images/main-logo.webp',
  './assets/images/icon-192.png',
  './assets/images/icon-512.png'
];
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Images are optional for the offline shell. The deploy pipeline generates
    // PWA icons and optimized logo after checkout, so they can be absent in
    // local/test builds. A missing picture must not prevent the worker installing.
    await Promise.all(CORE.map(async path => {
      try { await cache.add(new Request(path, {cache:'reload'})); }
      catch (error) {
        if (!path.startsWith('./assets/images/')) throw error;
      }
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('islamquiz-static-') && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
function validStatic(path) {
  return path.startsWith('/js/') || path.startsWith('/css/') || path.startsWith('/assets/images/');
}
async function fetchWithTimeout(request, ms) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ms);
  try { return await fetch(request, {signal: controller.signal}); }
  finally { clearTimeout(timeout); }
}
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  // These must always reach PHP in real time; no stale results or leaked answers.
  if (path === '/api.php' || path.startsWith('/admin/') ||
      path.startsWith('/data/') || path.startsWith('/server/')) return;
  const isHome = path === '/' || path === '/index.html';
  // Explicit update requests must never return a stale offline HTML document.
  if (isHome && url.searchParams.has('quiz-update')) {
    event.respondWith(fetchWithTimeout(new Request(request,{cache:'no-store'}),15000));
    return;
  }
  if (!isHome && !validStatic(path)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Immutable release files are safe to read from cache immediately, even
    // when a VPN delays DNS/HTTPS. Their filenames include the build hash.
    if (/^\/(?:js\/(?:game\.bundle|bootstrap)\.[a-f0-9]{12}\.js|css\/style\.[a-f0-9]{12}\.css)$/.test(path)) {
      const existing = await cache.match(request);
      if (existing) return existing;
    }
    if (path.startsWith('/assets/images/')) {
      const cached = await cache.match(request);
      if (cached) {
        event.waitUntil(fetch(request).then(res => {
          if (res.ok && res.type === 'basic') return cache.put(request, res.clone());
        }).catch(() => {}));
        return cached;
      }
    }
    try {
      const response = await fetchWithTimeout(isHome ? new Request(request,{cache:'no-store'}) : request, isHome ? 7000 : 4500);
      if (response.ok && response.type === 'basic') {
        const key = isHome ? new Request('./index.html') : request;
        event.waitUntil(cache.put(key, response.clone()).catch(() => {}));
      }
      return response;
    } catch {
      const cached = isHome ? await cache.match('./index.html') : await cache.match(request);
      return cached || Response.error();
    }
  })());
});
