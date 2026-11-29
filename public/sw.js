/*
 * Custodian Homes service worker (installed app on phones and tablets only).
 *
 * - Pages and API calls always come from the network, so the app is never
 *   stale and private data is never stored on the device. When offline, a
 *   page load shows /offline.html instead of the browser's error.
 * - Build files under /_next/static/ have unique names per release, so they
 *   are kept once fetched (faster repeat loads) and old releases are dropped.
 * - A new release takes over at once (skipWaiting + clients.claim); the page
 *   reloads itself the next time the user returns to the app (see
 *   PwaRegister), with no prompt.
 */
const VERSION = "v1";
const STATIC_CACHE = `ch-static-${VERSION}`;
const SHELL_CACHE = `ch-shell-${VERSION}`;
const SHELL_FILES = ["/offline.html", "/icons/icon-192.png", "/icons/apple-touch-icon.png"];
const STATIC_LIMIT = 300;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== SHELL_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function trimStatic() {
  const cache = await caches.open(STATIC_CACHE);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - STATIC_LIMIT; i += 1) await cache.delete(keys[i]);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const offline = await caches.match("/offline.html");
        return offline || Response.error();
      }),
    );
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone()).then(trimStatic, () => {});
        }
        return response;
      }),
    );
  }
  // Everything else (API, images, data) goes straight to the network.
});
