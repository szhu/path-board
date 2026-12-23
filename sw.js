const releasedAt = 1798033567836;
const appAssets = ["assets/index-CctRVfw-.css","assets/index-CwyK__7_.js","icon-180.png","icon-192.png","icon-512.png","icon-maskable-512.png","./","manifest.webmanifest"];
// The build supplies the release timestamp and exact list of app assets.
const scope = self.registration.scope;
const prefix = "path-board:app:" + scope + ":";
const cacheName = prefix + releasedAt;
const urls = new Set(appAssets.map((path) => new URL(path, scope).href));

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) =>
        cache.addAll(
          [...urls].map((url) => new Request(url, { cache: "reload" })),
        ),
      ),
  );
});

self.addEventListener("message", (event) => {
  const cutoff = event.data?.activateIfReleasedBy;
  if (
    event.data === "activate" ||
    (typeof cutoff === "number" && releasedAt <= cutoff)
  )
    event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith(prefix) && name !== cacheName)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const navigation =
    request.mode === "navigate" &&
    (url.origin + url.pathname === scope ||
      url.origin + url.pathname === new URL("index.html", scope).href);
  const key = navigation ? scope : request.url;
  if (!urls.has(key)) return;
  event.respondWith(
    caches
      .match(key, { cacheName })
      .catch(() => undefined)
      .then((cached) => cached ?? fetch(request)),
  );
});
