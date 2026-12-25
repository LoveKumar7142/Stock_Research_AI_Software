const cacheName = "delta-shell-v2";
const pages = new Set(["/", "/watchlist", "/orders", "/portfolio", "/more", "/chain"]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      const shell = await fetch("/", { cache: "reload" });
      if (!shell.ok) throw new Error("Shell unavailable");
      const html = await shell.clone().text();
      const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
      await cache.addAll([
        ...new Set([
          ...assets,
          "/mark.svg",
          "/manifest.webmanifest",
          "/delta-192.png",
          "/delta-512.png",
        ]),
      ]);
      await cache.put("/", shell);
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("delta-shell-") && key !== cacheName) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const navigate = request.mode === "navigate" && pages.has(url.pathname);
  if (!navigate && !url.pathname.startsWith("/assets/")) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const key = navigate ? "/" : request;
      try {
        const response = await fetch(request);
        if (response.ok && (!navigate || response.headers.get("Content-Type")?.includes("text/html")))
          await cache.put(key, response.clone());
        return response;
      } catch {
        return (await cache.match(key)) || Response.error();
      }
    })(),
  );
});
