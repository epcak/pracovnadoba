"use strict";
/* Service worker statickej PWA pre GitHub Pages (bez servera).
 * Scope je adresár appky (./), takže funguje aj v podceste
 * https://<user>.github.io/<repo>/ aj na vlastnej doméne.
 * Verzia cache = APP_VERSION nižšie; bump pri vydaní.
 */
var APP_VERSION = "1.6.1";
var CACHE = "pd-pwa-pages-" + APP_VERSION;

var PRECACHE = [
  "./",
  "index.html",
  "health",
  "styles.css",
  "calc.js",
  "store.js",
  "i18n.js",
  "theme.js",
  "app.js",
  "qrcode.js",
  "pwa.js",
  "manifest.webmanifest",
  "offline.html",
  "icons/logo-32.png",
  "icons/logo-180.png",
  "icons/logo-192.png",
  "icons/logo-512.png",
  "icons/logo-maskable-192.png",
  "icons/logo-maskable-512.png",
  "i18n/sk.json",
  "i18n/en.json",
  "i18n/cs.json",
  "i18n/de.json",
  "i18n/es.json",
  "i18n/fr.json",
  "i18n/hr.json",
  "i18n/hu.json",
  "i18n/it.json",
  "i18n/nl.json",
  "i18n/pl.json",
  "i18n/pt.json",
  "i18n/ro.json",
  "i18n/sl.json",
  "i18n/uk.json"
];

// Bez skipWaiting(): nová verzia čaká, kým používateľ v banneri klikne
// Obnoviť (správa SKIP_WAITING nižšie). Inak by bežiaca stránka načítavala
// nové assety z novej cache uprostred písania.
self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.all(PRECACHE.map(function (url) {
        return cache.add(url).catch(function () { /* chýbajúci asset nepreruší install */ });
      }));
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        // Len vlastné cache (prefix pd-pwa-pages-): na github.io je origin
        // zdieľaný s ďalšími stránkami — ich cache nesmieme mazať.
        if (k !== CACHE && k.indexOf("pd-pwa-pages-") === 0) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  var data = event.data || {};
  if (data.type === "SKIP_WAITING") self.skipWaiting();
  if (data.type === "GET_VERSION" && event.source) {
    event.source.postMessage({ type: "VERSION", version: APP_VERSION });
  }
});

function isStatic(path) {
  return /\.(png|jpg|jpeg|webp|svg|ico|css|js|webmanifest|json|woff2?|ttf|html)$/.test(path);
}

// Všetky vetvy sú network-first → cache len ako fallback. Cache NIKDY nesmie
// byť cache-first: nemáme content hash-ované assety, takže cache-first by
// po vydaní novej verzie natrvalo servíroval starý kód.
function cachePut(req, res) {
  if (!res || !res.ok) return Promise.resolve();
  var copy = res.clone();
  return caches.open(CACHE).then(function (c) { return c.put(req, copy); });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.method !== "GET") return;
  // Navigácia: network-first → cache → offline.html (podcesta!).
  var accept = req.headers.get("accept") || "";
  if (req.mode === "navigate" || accept.indexOf("text/html") >= 0) {
    event.respondWith(
      fetch(req).then(function (res) {
        event.waitUntil(cachePut(req, res));
        return res;
      }).catch(function () {
        return caches.match(req).then(function (cached) {
          return cached || caches.match("offline.html") || caches.match("./");
        });
      })
    );
    return;
  }
  if (isStatic(url.pathname)) {
    event.respondWith(
      fetch(req).then(function (res) {
        event.waitUntil(cachePut(req, res));
        return res;
      }).catch(function () {
        return caches.match(req).then(function (cached) { return cached || Response.error(); });
      })
    );
    return;
  }
  event.respondWith(
    fetch(req).then(function (res) {
      event.waitUntil(cachePut(req, res));
      return res;
    }).catch(function () {
      return caches.match(req).then(function (c) { return c || Response.error(); });
    })
  );
});

// ---- Upozornenia (Web Push hook + akcie ongoing/pripomienky) ----
function notifyClients(msg) {
  self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) list[i].postMessage(msg);
  });
}
self.addEventListener("push", function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data && event.data.text ? event.data.text() : "" }; }
  var title = data.title || "Pracovná doba";
  var options = {
    body: data.body || data.text || "",
    icon: data.icon || "icons/logo-192.png",
    badge: data.badge || "icons/logo-192.png",
    tag: data.tag || "pd-push",
    data: { url: data.url || data.data && data.data.url || "./" },
    actions: data.actions || []
  };
  event.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var action = event.action || "";
  var data = event.notification.data || {};
  var url = data.url || "./";
  // Akcia (add/stop/…) rozhodne stránka cez správu — NENaviguj: navigate()
  // by prepísalo hash, ktorý stránka práve nastavila (napr. #nova po „Pridať
  // zmenu“), a discardnulo by rozpísaný formulár. Bežné kliknutie (bez akcie)
  // naviguje len keď klient nie je na rovnakej stránke (bez hashu).
  var isAction = !!action && action !== "dismiss";
  var target = new URL(url, self.location.href);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) list[i].postMessage({ type: "pd-notification-action", action: action, url: url, data: data });
      for (var j = 0; j < list.length; j++) {
        var client = list[j];
        if ("focus" in client) {
          return client.focus().then(function (c) {
            if (isAction || !c || !("navigate" in c) || !url) return;
            var cur = new URL(c.url);
            if (cur.pathname === target.pathname && cur.search === target.search) return; // len hash sa líši → nič nerobiť
            return c.navigate(url);
          });
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});
self.addEventListener("periodicsync", function (event) {
  if (event.tag === "pd-reminders") event.waitUntil(notifyClients({ type: "pd-check-reminders" }));
});
self.addEventListener("sync", function (event) {
  if (event.tag === "pd-offline-sync") event.waitUntil(notifyClients({ type: "pd-offline-sync" }));
});
