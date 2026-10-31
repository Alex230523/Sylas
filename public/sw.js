/*
 * Service worker de SYLAS : affiche les notifications push et ouvre la bonne
 * page au toucher. Il ne met AUCUNE donnée en cache (données personnelles,
 * application joignable seulement par Tailscale).
 * Servi avec Cache-Control: no-cache (next.config.ts) pour que chaque mise à jour soit prise.
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "SYLAS" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "SYLAS", {
      body: data.body || "",
      tag: data.tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { href: typeof data.href === "string" ? data.href : "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.href) || "/", self.location.origin);
  // Une notification n'ouvre jamais un autre site.
  if (target.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ("focus" in client) {
          client.navigate(target.href);
          return client.focus();
        }
      }
      return self.clients.openWindow(target.href);
    }),
  );
});
