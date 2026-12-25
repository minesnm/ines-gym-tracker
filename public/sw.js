// Offline support.
//
// The app always opens instantly from the copy saved on the phone, so it
// works with no signal. In the background it checks for a newer version;
// when there is one, it saves the new page AND every file that page needs
// before switching over, so the next open never ends up half-updated.

const CACHE = "gym-tracker-v2";
const SHELL = ["/", "/manifest.json", "/icon.png", "/icon-192.png", "/icon-512.png"];

// Pull the app's script/style/font files out of the page so they can be
// saved together with it.
const assetsIn = (html) =>
  Array.from(new Set(html.match(/\/_next\/static\/[^"'\s)\\]+/g) || []));

async function refreshShell() {
  const res = await fetch("/", { cache: "no-store" });
  if (!res.ok) return;
  const html = await res.clone().text();
  const cache = await caches.open(CACHE);
  await cache.addAll(assetsIn(html)); // all or nothing
  await cache.put("/", res);
  // Drop files from older versions so the cache doesn't grow forever.
  const keep = new Set(assetsIn(html));
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith("/_next/static/") && !keep.has(path) && !path.startsWith("/_next/static/media/")) {
      await cache.delete(req);
    }
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => refreshShell())
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Opening the app: saved copy first, update quietly in the background.
  if (req.mode === "navigate") {
    event.respondWith(
      caches.match("/").then((cached) => {
        const update = refreshShell().catch(() => {});
        if (cached) {
          event.waitUntil(update);
          return cached;
        }
        return fetch(req).catch(() => caches.match("/"));
      })
    );
    return;
  }

  // App files have the version in their name, so a saved copy is always right.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(req).then((cached) =>
        cached ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
      )
    );
    return;
  }

  // Everything else (icons, manifest): network first, saved copy if offline.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
