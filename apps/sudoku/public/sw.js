/* Ultimate Sudoku — service worker.
 *
 * Copied verbatim into `dist/` by `expo export` (everything in `public/` is),
 * so it is served from the site root and its scope is the whole app.
 *
 * Strategies
 *  - /_expo/static/* and /assets/*  cache-first. Content-hashed by the bundler,
 *                                   so a given URL never changes contents.
 *  - worker and Free Play indexes   network-first, pre-cached for offline play.
 *  - other /puzzles/*               stale-while-revalidate. Behaves cache-first
 *                                   (instant + offline) but self-heals when a
 *                                   deploy adds new daily payloads.
 *  - navigations                    network-first, falling back to the cached
 *                                   document and then to the cached app shell,
 *                                   so a reload with no connection still boots.
 *  - everything else (same-origin)  network-first with cache fallback.
 *
 * Cross-origin requests (Supabase, the configured daily base URL) are not
 * intercepted at all — they must keep their own failure behaviour.
 *
 * Bump CACHE_VERSION whenever the strategies below change; `activate` deletes
 * every cache that does not belong to the current version.
 */

const CACHE_VERSION = 'v2';
const SHELL_CACHE = `us3-shell-${CACHE_VERSION}`;
const ASSET_CACHE = `us3-assets-${CACHE_VERSION}`;
const CURRENT_CACHES = [SHELL_CACHE, ASSET_CACHE];

// Pages redirects /index.html to /. A cached response that followed that
// redirect cannot satisfy an offline navigation on a first visit.
const APP_SHELL_URL = '/';
const REFILL_FILES = new Map([
  ['/puzzle-worker.js', 'javascript'],
  ['/puzzles/classic-signatures.json', 'application/json'],
  ['/puzzles/freeplay/manifest.json', 'application/json'],
]);

/** Content-hashed output: safe to serve from cache forever. */
function isImmutableAsset(pathname) {
  return pathname.startsWith('/_expo/static/') || pathname.startsWith('/assets/');
}

/** Bundled puzzle data: rarely changes, but must not be pinned forever. */
function isPuzzleData(pathname) {
  return pathname.startsWith('/puzzles/');
}

function isCacheableResponse(res) {
  if (!res || !res.ok) return false;
  // Opaque responses carry no usable status; partial (206, e.g. audio range
  // requests) responses cannot be stored by the Cache API at all.
  if (res.type === 'opaque' || res.type === 'opaqueredirect') return false;
  return res.status !== 206;
}

// ---------------------------------------------------------------------------
// Install: pre-cache the app shell and the bundle it references.
// ---------------------------------------------------------------------------

/**
 * The bundle filenames are content-hashed at export time, so they cannot be
 * hard-coded here. Instead we read them out of the exported HTML.
 */
function extractLocalAssetUrls(html) {
  const urls = new Set();
  const attrPattern = /(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  let match = attrPattern.exec(html);
  while (match !== null) {
    const href = match[1];
    if (href.startsWith('/_expo/static/') || href.startsWith('/assets/')) urls.add(href);
    match = attrPattern.exec(html);
  }
  return Array.from(urls);
}

async function precacheAppShell() {
  const shell = await caches.open(SHELL_CACHE);
  const res = await fetch(APP_SHELL_URL, { cache: 'reload', redirect: 'error' });
  if (!isCacheableResponse(res)) return;

  const html = await res.clone().text();
  await shell.put(APP_SHELL_URL, res);

  const assets = await caches.open(ASSET_CACHE);
  await Promise.allSettled([
    ...extractLocalAssetUrls(html).map((url) => assets.add(url)),
    ...Array.from(REFILL_FILES, ([url, type]) => networkFirst(url, ASSET_CACHE, type)),
  ]);
}

self.addEventListener('install', (event) => {
  // Best-effort: a failed pre-cache must not block installation.
  event.waitUntil(precacheAppShell().catch(() => undefined));
  self.skipWaiting();
});

// ---------------------------------------------------------------------------
// Activate: drop caches from previous versions, then take over open pages.
// ---------------------------------------------------------------------------

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.allSettled(
        names.filter((name) => name.startsWith('us3-') && !CURRENT_CACHES.includes(name)).map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })().catch(() => undefined),
  );
});

// ---------------------------------------------------------------------------
// Fetch strategies
// ---------------------------------------------------------------------------

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (isCacheableResponse(res)) await cache.put(request, res.clone()).catch(() => undefined);
    return res;
  } catch {
    // Offline and never cached: fail as a plain response rather than a rejected
    // fetch, so the page sees one broken subresource instead of a worker error.
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const network = fetch(request)
    .then(async (res) => {
      if (isCacheableResponse(res)) await cache.put(request, res.clone()).catch(() => undefined);
      return res;
    })
    .catch(() => undefined);
  if (hit) return hit;
  const res = await network;
  if (res) return res;
  return new Response('', { status: 504, statusText: 'Offline' });
}

async function networkFirst(request, cacheName, expectedType) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    // A missing asset can return the SPA shell with status 200. Never let it
    // replace a good worker or signature file while a deploy propagates.
    if (expectedType && (!isCacheableResponse(res) || !res.headers.get('content-type')?.includes(expectedType))) {
      return (await cache.match(request)) ?? res;
    }
    if (isCacheableResponse(res)) await cache.put(request, res.clone()).catch(() => undefined);
    return res;
  } catch (err) {
    const hit = await cache.match(request);
    if (hit) return hit;
    throw err;
  }
}

async function handleNavigation(request) {
  const shell = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(request);
    if (isCacheableResponse(res)) await shell.put(request, res.clone()).catch(() => undefined);
    return res;
  } catch {
    const exact = await shell.match(request);
    if (exact) return exact;
    // Any route falls back to the single-page shell (mirrors public/_redirects).
    const fallback = await shell.match(APP_SHELL_URL);
    if (fallback) return fallback;
    return new Response('<!doctype html><title>Offline</title><p>Ultimate Sudoku is offline.</p>', {
      status: 503,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  // Leave the service worker script itself to the browser's own update check.
  if (url.pathname === '/sw.js') return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }
  if (isImmutableAsset(url.pathname)) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }
  if (REFILL_FILES.has(url.pathname)) {
    event.respondWith(networkFirst(request, ASSET_CACHE, REFILL_FILES.get(url.pathname)));
    return;
  }
  if (isPuzzleData(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
    return;
  }
  event.respondWith(networkFirst(request, ASSET_CACHE));
});

// ---------------------------------------------------------------------------
// Push groundwork.
//
// Nothing in the app subscribes to push today (that needs VAPID keys and a
// server-side subscription store, neither of which exists). These handlers are
// here so a future rollout only has to add the subscribe call — they are
// deliberately no-ops unless a real payload arrives, so no notification can
// ever be shown for an empty or malformed push.
// ---------------------------------------------------------------------------

function readPushPayload(event) {
  if (!event.data) return null;
  let raw;
  try {
    raw = event.data.json();
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title) return null;
  return {
    title,
    body: typeof raw.body === 'string' ? raw.body : '',
    url: typeof raw.url === 'string' && raw.url.startsWith('/') ? raw.url : '/',
  };
}

self.addEventListener('push', (event) => {
  const payload = readPushPayload(event);
  if (!payload) return;
  event.waitUntil(
    self.registration
      .showNotification(payload.title, {
        body: payload.body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        data: { url: payload.url },
      })
      .catch(() => undefined),
  );
});

self.addEventListener('notificationclick', (event) => {
  const target = event.notification?.data?.url ?? '/';
  event.notification?.close();
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of all) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
      return undefined;
    })().catch(() => undefined),
  );
});
