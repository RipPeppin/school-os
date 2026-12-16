// The app-shell service worker (issue 450): returning visitors boot from the device, and the app
// still opens with the network down. vite.config.ts fills in this build's files, so every deploy
// installs a new worker, which drops the old shell. It caches the static shell only: API, sign-in
// and file responses never pass through it, so no personal data lands in its cache (docs/privacy.md).
const SHELL = /* SHELL */ [];
const CACHE = "shell-/* VERSION */";
// The server's own paths (apps/server/src/main.ts): never answered from the shell.
const SERVER_PATH = /^\/(rpc|api|auth|files|calendar|classroom)\//;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (request.mode === "navigate") {
    if (SERVER_PATH.test(url.pathname)) return;
    // Network first, so a deploy shows on the next load; the cached shell only when that fails.
    event.respondWith(
      fetch(request).catch(() =>
        caches.match("/", { cacheName: CACHE }).then((hit) => hit ?? Response.error()),
      ),
    );
    return;
  }
  if (SHELL.includes(url.pathname))
    event.respondWith(
      caches.match(request, { cacheName: CACHE }).then((hit) => hit ?? fetch(request)),
    );
});
