// Keeps the files of the app on the device, so that it opens at once and even without a network.
// Everything live comes from the server and is never kept.
const CACHE = "teevra-1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(["/", "/icon.svg", "/manifest.webmanifest"])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)))).then(() => self.clients.claim()));
});

const keep = async (request, response, type = "") => {
  if (response.ok && response.headers.get("Content-Type")?.includes(type)) (await caches.open(CACHE)).put(request, response.clone());
  return response;
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((response) => keep("/", response), () => caches.match("/")));
  } else if (url.pathname === "/api/city") {
    event.respondWith(fetch(request).then((response) => keep(request, response, "json"), () => caches.match(request)));
  } else if (url.pathname.startsWith("/assets/")) {
    // Their names change with their contents, so an old copy is never wrong.
    event.respondWith(caches.match(request).then((found) => found ?? fetch(request).then((response) => keep(request, response))));
  }
});
