/*
 * Service worker de SYLAS :
 * - affiche les notifications push et ouvre la bonne page au toucher (ADR 0011) ;
 * - hors ligne (lot 19, ADR 0049) : garde en cache la page /hors-ligne et les
 *   fichiers de code et de style dont elle a besoin, et y ramène toute
 *   navigation quand le réseau manque.
 * Il ne met AUCUNE donnée personnelle en cache : jamais une route /api, jamais
 * une autre page. La copie des tâches, de l'agenda et des notes vit chiffrée
 * dans IndexedDB, gérée par la page elle-même.
 * Servi avec Cache-Control: no-cache (next.config.ts) pour que chaque mise à jour soit prise.
 */
const CACHE = "sylas-hors-ligne";
const OFFLINE_PAGE = "/hors-ligne";
const ICONS = ["/icon.svg", "/icon-192.png"];
/** Les fichiers de Next nommés dans le HTML (balises et données du routeur, avec ou sans « /_next/ »). */
const ASSET = /(?:\/_next\/)?static\/(?:chunks|css|media)\/[A-Za-z0-9._~\-/%]+/g;
const CSS_URL = /url\(\s*["']?([^"')]+)["']?\s*\)/g;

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
      // « Répondre » ouvre l'éditeur de la conversation : rien ne s'envoie depuis la notification.
      actions: data.reply ? [{ action: "repondre", title: "Répondre" }] : [],
      renotify: Boolean(data.tag),
      data: { href: typeof data.href === "string" ? data.href : "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.href) || "/", self.location.origin);
  // Une notification n'ouvre jamais un autre site.
  if (target.origin !== self.location.origin) return;
  if (event.action === "repondre") target.searchParams.set("repondre", "1");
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

/*
 * Préparer le hors-ligne : la page (avec la session d'Alex, qui seule l'ouvre)
 * et ses fichiers. Une page refusée ou redirigée (session expirée) n'est pas
 * gardée. Les fichiers d'une version précédente de SYLAS sont retirés.
 */
async function prepareOffline() {
  const page = await fetch(OFFLINE_PAGE, { credentials: "same-origin", cache: "no-store" });
  if (!page.ok || page.redirected || page.type !== "basic") return;
  const html = await page.clone().text();
  const wanted = new Set(ICONS);
  for (const match of html.matchAll(ASSET)) wanted.add(match[0].startsWith("/_next/") ? match[0] : `/_next/${match[0]}`);
  const fetched = new Map();
  for (const url of [...wanted]) {
    const response = await fetch(url, { credentials: "same-origin" }).catch(() => null);
    if (!response || !response.ok) continue;
    fetched.set(url, response);
    // Les polices sont nommées par la feuille de style, pas par la page.
    if (url.endsWith(".css")) {
      const css = await response.clone().text();
      for (const match of css.matchAll(CSS_URL)) {
        const target = new URL(match[1], new URL(url, self.location.origin));
        if (target.origin !== self.location.origin || !target.pathname.startsWith("/_next/static/") || fetched.has(target.pathname)) continue;
        const font = await fetch(target.pathname).catch(() => null);
        if (font && font.ok) fetched.set(target.pathname, font);
      }
    }
  }
  const cache = await caches.open(CACHE);
  for (const [url, response] of fetched) await cache.put(url, response);
  await cache.put(OFFLINE_PAGE, page);
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (path !== OFFLINE_PAGE && !fetched.has(path)) await cache.delete(request);
  }
}

self.addEventListener("message", (event) => {
  if (event.origin !== self.location.origin) return;
  if (event.data && event.data.type === "prepare-offline") event.waitUntil(prepareOffline().catch(() => undefined));
});

/** Une navigation : le réseau d'abord ; sans lui, la page hors ligne. */
async function navigate(request, url) {
  try {
    const response = await fetch(request);
    // 502 à 504 : le relais répond mais SYLAS est injoignable.
    if (response.status < 502 || response.status > 504) return response;
    throw new Error("serveur injoignable");
  } catch (error) {
    const page = await caches.match(OFFLINE_PAGE, { cacheName: CACHE });
    if (!page) throw error;
    if (url.pathname === OFFLINE_PAGE) return page;
    const target = new URL(OFFLINE_PAGE, self.location.origin);
    target.searchParams.set("depuis", url.pathname);
    return Response.redirect(target.href, 302);
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(navigate(request, url));
    return;
  }
  // Les fichiers de Next ne changent jamais sous un même nom : le cache d'abord, s'il les a.
  if (url.pathname.startsWith("/_next/static/") || ICONS.includes(url.pathname)) {
    event.respondWith(
      caches.match(url.pathname, { cacheName: CACHE }).then((hit) => hit || fetch(request)),
    );
  }
});
