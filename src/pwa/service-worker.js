const paths = new Set(assets);
self.addEventListener("message", (event) => {
  if (event.origin !== self.location.origin || event.data !== "ares:activate" || !event.source?.id)
    return;
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (tabs.some((tab) => tab.id !== event.source.id)) {
        event.source.postMessage("ares:other-tabs");
        return;
      }
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      // Even an allowlisted URL may return a private response from a proxy.
      // Reject the install before caching that response; retain the active worker.
      async function precache(path) {
        const request = new Request(path, {
          credentials: "omit",
          cache: "reload",
          redirect: "error",
        });
        const response = await fetch(request);
        if (
          response.status !== 200 ||
          /\b(private|no-store)\b/i.test(response.headers.get("cache-control")) ||
          /\b(cookie|authorization)\b/i.test(response.headers.get("vary"))
        )
          throw Error("Public shell asset unavailable");
        await cache.put(request, response);
      }
      for (let i = 0; i < assets.length; i += 8)
        await Promise.all(assets.slice(i, i + 8).map(precache));
    })(),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("ares-shell-") && k !== version)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    request.headers.has("authorization") ||
    (url.search &&
      !(
        request.mode === "navigate" &&
        ["/editor", "/dashboard"].includes(url.pathname) &&
        url.search === "?safe=1"
      ))
  )
    return;
  const path =
    request.mode === "navigate" && ["/", "/editor", "/dashboard"].includes(url.pathname)
      ? "/index.html"
      : url.pathname;
  if (!paths.has(path)) return;
  event.respondWith(
    caches.open(version).then(async (cache) => (await cache.match(path)) || fetch(request)),
  );
});
