/* Caches basemap files so return visits paint from disk. Only the tile host is touched. */
const CACHE = "basemap-v2";
const HOST = "tiles.openfreemap.org";
const MAX_ENTRIES = 800;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) await cache.delete(key);
}

// Tiles, fonts and sprites have versioned URLs, so a cached copy never goes stale.
// The response goes back at once; saving the copy happens in the background so a large tile
// is never held up waiting for the cache write.
async function cacheFirst(event) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (response.ok) {
    const copy = response.clone();
    event.waitUntil(cache.put(event.request, copy).then(() => trim(cache)));
  }
  return response;
}

// The style document keeps one URL, so show the cached copy and refresh it in the background.
async function staleWhileRevalidate(event) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(event.request);
  const refresh = fetch(event.request)
    .then((response) => {
      if (response.ok) event.waitUntil(cache.put(event.request, response.clone()));
      return response;
    })
    .catch(() => hit);
  if (hit) event.waitUntil(refresh);
  return hit ?? refresh;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.hostname !== HOST) return;
  const unversioned = url.pathname.startsWith("/styles/") || url.pathname === "/planet";
  event.respondWith(unversioned ? staleWhileRevalidate(event) : cacheFirst(event));
});
