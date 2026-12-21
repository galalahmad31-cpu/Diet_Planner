const CACHE_NAME = "diet-planner-pwa-shell-v4";
const APP_SCOPE = self.registration.scope;
const OFFLINE_URL = new URL("offline.html", APP_SCOPE).href;
const PRECACHE_URLS = [
  "offline.html", "manifest.webmanifest", "icons/icon-192.svg",
  "icons/icon-192.png", "icons/notification-badge.svg", "icons/icon-512.svg", "icons/icon-maskable.svg"
].map(path => new URL(path, APP_SCOPE).href);

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(PRECACHE_URLS)));
  self.skipWaiting();
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith("diet-planner-pwa-") && key !== CACHE_NAME).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  event.waitUntil(self.registration.showNotification(payload.title || "Diet Planner", {
    body: payload.body || "لديك إشعار جديد. افتح التطبيق لمراجعته.",
    icon: new URL("icons/icon-192.png", APP_SCOPE).href,
    badge: new URL("icons/notification-badge.svg", APP_SCOPE).href,
    tag: payload.data?.notification_id
      ? `diet-planner-notification-${payload.data.notification_id}`
      : `diet-planner-notification-${Date.now()}`,
    renotify: false,
    data: {
      url: payload.data?.url || "notifications.html",
      notification_id: payload.data?.notification_id || null
    }
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const requestedTarget = new URL(event.notification.data?.url || "notifications.html", APP_SCOPE);
  const scopeUrl = new URL(APP_SCOPE);
  const target = requestedTarget.origin === scopeUrl.origin &&
    requestedTarget.pathname.startsWith(scopeUrl.pathname)
      ? requestedTarget.href
      : new URL("notifications.html", APP_SCOPE).href;

  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async clients => {
    for (const client of clients) {
      const clientUrl = new URL(client.url);
      if (clientUrl.origin !== scopeUrl.origin || !clientUrl.pathname.startsWith(scopeUrl.pathname)) continue;
      try {
        await client.navigate(target);
        return await client.focus();
      } catch (error) {
        console.error("Unable to navigate the existing app window:", error);
      }
    }
    return self.clients.openWindow(target);
  }));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/") ||
      url.pathname.startsWith("/rest/") || url.pathname.startsWith("/storage/")) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(OFFLINE_URL)) || Response.error();
    }));
    return;
  }
  const isShellAsset = /\.(?:css|js|svg|png|webp|ico|woff2?)$/i.test(url.pathname) ||
    url.pathname.endsWith("/manifest.webmanifest");
  if (!isShellAsset) return;
  event.respondWith(fetch(request).then(async response => {
    if (response && response.ok && response.type === "basic") {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  }).catch(async () => {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(request)) || Response.error();
  }));
});
