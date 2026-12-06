"use strict";
/* pwa.js — registrácia SW + inštalácia + online/offline + upozornenia.
 * Relatívne cesty: funguje v podceste GitHub Pages aj na root doméne.
 * Upozornenia sú per-zariadenie (localStorage), ako na Androide.
 */
(function () {
  var deferredPrompt = null;

  function isStandalone() {
    return (window.matchMedia && (window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches)) ||
      window.navigator.standalone === true;
  }
  function isIos() {
    var ua = window.navigator.userAgent || "";
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }
  window.pdIsStandalone = isStandalone;
  window.pdIsIos = isIos;
  window.pdCanInstall = function () { return !!deferredPrompt; };

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").then(function (reg) {
        reg.addEventListener("updatefound", function () {
          var nw = reg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", function () {
            if (nw.state === "installed" && navigator.serviceWorker.controller) showUpdateBanner();
          });
        });
        if (reg.waiting && navigator.serviceWorker.controller) showUpdateBanner();
        if (reg.periodicSync && reg.periodicSync.register) {
          reg.periodicSync.register("pd-reminders", { minInterval: 12 * 60 * 60 * 1000 }).catch(function () {});
        }
      }).catch(function () {});
    });
    navigator.serviceWorker.addEventListener("message", function (event) {
      var msg = event.data || {};
      if (msg.type === "pd-check-reminders" && window.pdCheckReminders) window.pdCheckReminders();
      if (msg.type === "pd-offline-sync" && window.pdOnOfflineSync) window.pdOnOfflineSync();
      if (msg.type === "pd-notification-action") {
        window.dispatchEvent(new CustomEvent("pd-notification-action", { detail: msg }));
        if (window.pdOnNotificationAction) {
          if (msg.action === "start") window.pdOnNotificationAction("start");
          if (msg.action === "stop") window.pdOnNotificationAction("stop");
          if (msg.action === "add") window.pdOnNotificationAction("add");
        }
      }
    });
    // Aktualizácia prebehne až po klepnutí na „Obnoviť" v banneri (nie sama):
    // automatický reload pri controllerchange by zahodil rozpísaný formulár
    // a zobral fokus z poľa práve pri písaní.
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg && reg.waiting) showUpdateBanner();
      }).catch(function () {});
    }
  }

  function showUpdateBanner() {
    var b = document.getElementById("pd-update-banner");
    if (b) { b.hidden = false; return; }
    b = document.createElement("div");
    b.id = "pd-update-banner";
    b.className = "pd-update-banner";
    var msg = document.createElement("span");
    msg.textContent = (window.PDI18n ? PDI18n.tr("web_update_available", "Je dostupná nová verzia.") : "Je dostupná nová verzia.");
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn small";
    btn.textContent = (window.PDI18n ? PDI18n.tr("web_reload", "Obnoviť") : "Obnoviť");
    btn.addEventListener("click", function () {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.getRegistration().then(function (reg) {
          if (reg && reg.waiting) {
            reg.waiting.postMessage({ type: "SKIP_WAITING" });
            // Nový worker preberie riadenie; reload až po ňom, nie hneď —
            // inak by stránka načítala ešte starý kód z cache.
            setTimeout(function () { window.location.reload(); }, 600);
          } else window.location.reload();
        });
      } else window.location.reload();
    });
    b.appendChild(msg); b.appendChild(btn);
    document.body.appendChild(b);
  }
  window.pdShowUpdateBanner = showUpdateBanner;

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredPrompt = e;
    window.dispatchEvent(new CustomEvent("pd-install-available"));
  });
  window.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    window.dispatchEvent(new CustomEvent("pd-installed"));
  });
  window.pdInstall = function () {
    if (!deferredPrompt) return Promise.resolve("unsupported");
    var p = deferredPrompt;
    deferredPrompt = null;
    try {
      p.prompt();
      return p.userChoice.then(function (c) { return (c && c.outcome === "accepted") ? "accepted" : "dismissed"; })
        .catch(function () { return "dismissed"; });
    } catch (e) { return Promise.resolve("unsupported"); }
  };

  function setOnlineClass() { document.documentElement.classList.toggle("pd-offline", !navigator.onLine); }
  window.addEventListener("online", function () { setOnlineClass(); if (window.pdOnOfflineSync) window.pdOnOfflineSync(); });
  window.addEventListener("offline", setOnlineClass);
  if (document.readyState !== "loading") setOnlineClass();
  else document.addEventListener("DOMContentLoaded", setOnlineClass);

  window.pdGeolocate = function (cb, err) {
    if (!navigator.geolocation) { if (err) err("unsupported"); return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      var c = pos.coords || {};
      cb(Number(c.latitude), Number(c.longitude), pos);
    }, function (e) { if (err) err((e && e.code === 1) ? "denied" : (e && e.message) || "failed"); },
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  };

  var NOTIF_KEY = "pd_notifications";
  var DEFAULT_DAYS = [1, 2, 3, 4, 5];
  var DEFAULT_TIMES = [18 * 60];
  function loadNotif() {
    try {
      var raw = localStorage.getItem(NOTIF_KEY);
      var o = raw ? JSON.parse(raw) : {};
      return {
        enabled: !!o.enabled,
        days: (o.days && o.days.length ? o.days : DEFAULT_DAYS).filter(function (d) { return d >= 1 && d <= 7; }),
        times: (o.times && o.times.length ? o.times : DEFAULT_TIMES).filter(function (t) { return t >= 0 && t < 1440; }),
        endEnabled: !!o.endEnabled,
        ongoing: !!o.ongoing,
        mutedUntil: o.mutedUntil || 0
      };
    } catch (e) { return { enabled: false, days: DEFAULT_DAYS, times: DEFAULT_TIMES, endEnabled: false, ongoing: false, mutedUntil: 0 }; }
  }
  function saveNotif(o) { try { localStorage.setItem(NOTIF_KEY, JSON.stringify(o)); } catch (e) {} }
  function T(k, fb) { return (window.PDI18n ? PDI18n.tr(k, fb) : fb); }

  window.pdNotify = {
    supported: function () { return ("Notification" in window); },
    permission: function () { return ("Notification" in window) ? Notification.permission : "denied"; },
    settings: loadNotif,
    setSettings: function (patch) { var o = loadNotif(); for (var k in patch) o[k] = patch[k]; saveNotif(o); ensurePoll(); },
    requestPermission: function () {
      if (!("Notification" in window)) return Promise.resolve("denied");
      try { return Notification.requestPermission(); } catch (e) { return Promise.resolve("denied"); }
    },
    enable: function () {
      var self = this;
      return self.requestPermission().then(function (perm) {
        if (perm !== "granted") { self.setSettings({ enabled: false }); return perm; }
        self.setSettings({ enabled: true });
        return perm;
      });
    },
    disable: function () { this.setSettings({ enabled: false }); },
    test: function () {
      return this.requestPermission().then(function (perm) {
        if (perm !== "granted") return perm;
        return showNotification(T("reminder_notification_title", "Pripomenutie zmeny"), {
          body: T("reminder_notification_text", "Nezabudnite si zapísať začiatok a koniec zmeny."),
          tag: "pd-test", url: "./#prehlad"
        }).then(function () { return perm; });
      });
    }
  };

  function notifUrl(u) { return u || window.PD_NOTIFICATION_URL || "./#prehlad"; }
  function showNotification(title, options) {
    options = options || {};
    var opts = {
      body: options.body || "",
      icon: options.icon || "icons/logo-192.png",
      badge: options.badge || "icons/logo-192.png",
      tag: options.tag || "pd",
      data: { url: notifUrl(options.url) },
      actions: options.actions || []
    };
    if (options.requireInteraction) opts.requireInteraction = true;
    // getRegistration(), nie ready: `ready` NIKDY nevyrieši, keď service
    // worker nie je registrovaný (Firefox s vypnutými SW, privátny režim) —
    // notifikácia by visela navecky namiesto padu na page-context fallback.
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
      return navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg && reg.showNotification) return reg.showNotification(title, opts);
        return basicNotification(title, opts);
      }).catch(function () { return basicNotification(title, opts); });
    }
    return basicNotification(title, opts);
  }
  function basicNotification(title, opts) {
    if (!("Notification" in window) || Notification.permission !== "granted") return Promise.resolve();
    try { new Notification(title, opts); } catch (e) {}
    return Promise.resolve();
  }
  window.pdShowNotification = showNotification;
  window.pdSetBadge = function (n) { try { if (navigator.setAppBadge) navigator.setAppBadge(n); } catch (e) {} };
  window.pdClearBadge = function () { try { if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch (e) {} };

  // ---- Plánovač pripomienok (odolný voči tlmeniu timerov na pozadí) ----
  // Firefox na Androide (a Chrome pri dlhom pozadí) tlmí/mrazí setTimeout:
  // dlhý presný časovač tiká neskoro alebo vôbec. Preto nerobíme jeden
  // „vystrel presne na čas", ale krátky polling s kontrolou času:
  //   1. slot sa označí za zapálený až PRI vypálení (localStorage — prežije
  //      aj reload stránky), takže meškanie nespôsobí duplicitu ani preskočenie;
  //   2. meškanie do GRACE_MIN minút sa doženie (notifícia príde neskôr, nie
  //      nikdy); staršie sloty sa potichu zahodia;
  //   3. koniec zmeny je tiež v localStorage — prežije reload aj preklopenie
  //      do pozadia, čo samostatný setTimeout nezvládol.
  var reminderTimer = null;
  var GRACE_MIN = 60; // neskoro zaplatená pripomienka ≤ 60 min, potom preskočiť
  var FIRED_KEY = "pd_reminder_fired";
  var ENDS_KEY = "pd_shift_ends";

  function isMuted(now) { return loadNotif().mutedUntil && loadNotif().mutedUntil > now; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function isoDay(d) { var x = d.getDay(); return x === 0 ? 7 : x; }
  function dayKey(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function loadFired() {
    try { var o = JSON.parse(localStorage.getItem(FIRED_KEY) || "{}"); return (o && typeof o === "object") ? o : {}; }
    catch (e) { return {}; }
  }
  function saveFired(o) { try { localStorage.setItem(FIRED_KEY, JSON.stringify(o)); } catch (e) {} }
  function loadEnds() {
    try { var o = JSON.parse(localStorage.getItem(ENDS_KEY) || "{}"); return (o && typeof o === "object") ? o : {}; }
    catch (e) { return {}; }
  }
  function saveEnds(o) { try { localStorage.setItem(ENDS_KEY, JSON.stringify(o)); } catch (e) {} }

  function canNotify() {
    return ("Notification" in window) && Notification.permission === "granted";
  }

  function fireReminder() {
    if (isMuted(Date.now())) return;
    showNotification(T("reminder_notification_title", "Pripomenutie zmeny"), {
      body: T("reminder_notification_text", "Nezabudnite si zapísať začiatok a koniec zmeny."),
      tag: "pd-reminder", url: "./#prehlad",
      actions: [{ action: "add", title: T("web_add_shift", "Pridať zmenu") }, { action: "dismiss", title: T("cancel", "Zavrieť") }]
    });
  }
  function fireShiftEnd() {
    if (isMuted(Date.now())) return;
    showNotification(T("shift_end_notification_title", "Koniec zmeny"), {
      body: T("shift_end_notification_text", "Zmena sa skončila."),
      tag: "pd-shift-end", url: "./#prehlad"
    });
  }

  // Jedna tick-funkcia: pripomienky aj koniec zmeny. Vrátila true, keď niečo
  // zapálila — len na logovanie, tikaj ďalej vždy.
  function checkDue() {
    var o = loadNotif();
    if (!o.enabled) return;
    var now = new Date();
    var dk = dayKey(now);
    var due = now.getHours() * 60 + now.getMinutes();
    if (canNotify()) {
      // Pripomienky: slot dnešného dňa, ktorý už nastal, ešte nezapálený
      // a nie je starší ako GRACE_MIN (staršie = appka bola zatvorená dlho).
      if (o.days.indexOf(isoDay(now)) >= 0) {
        var fired = loadFired();
        var dirty = false;
        for (var k in fired) { if (k.indexOf(dk + ":") !== 0) { delete fired[k]; dirty = true; } } // staré dni von
        for (var i = 0; i < o.times.length; i++) {
          var m = o.times[i];
          var key = dk + ":" + m;
          if (due >= m && due < m + GRACE_MIN && !fired[key]) {
            fired[key] = 1; dirty = true;
            fireReminder();
          }
        }
        if (dirty) saveFired(fired);
      }
      // Koniec zmeny: v localStorage, zapálime raz, staré záznamy zametať.
      var ends = loadEnds(), edirty = false, nowMs = Date.now();
      for (var eKey in ends) {
        var endMs = Number(ends[eKey]);
        if (!isFinite(endMs) || endMs < nowMs - 2 * 86400000) { delete ends[eKey]; edirty = true; continue; }
        if (endMs <= nowMs && nowMs - endMs < GRACE_MIN * 60000) {
          delete ends[eKey]; edirty = true;
          fireShiftEnd();
        }
      }
      if (edirty) saveEnds(ends);
    }
  }

  // Kadencia: priblíži sa k slotu presne (do 65 s pred ním tick na čas slotu),
  // inak každú minútu. Pri tlmení na pozadí prehliadač tick predĺži — to je OK,
  // kontrola času slot doženie (do grace) alebo zahodí.
  function nextDelayMs() {
    var o = loadNotif();
    var now = new Date();
    // Blízky koniec zmeny ticka presne (ako slot pripomienky).
    if (o.enabled && canNotify()) {
      var ends = loadEnds(), nowMs = Date.now(), nextEnd = Infinity;
      for (var k in ends) {
        var endMs = Number(ends[k]);
        if (isFinite(endMs) && endMs > nowMs && endMs < nextEnd) nextEnd = endMs;
      }
      if (nextEnd - nowMs <= 65000) return Math.max(500, nextEnd - nowMs + 500);
    }
    if (o.enabled && o.days.indexOf(isoDay(now)) >= 0 && canNotify()) {
      var cur = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
      var sorted = o.times.slice().sort(function (a, b) { return a - b; });
      for (var i = 0; i < sorted.length; i++) {
        if (sorted[i] > cur) {
          var toSlot = (sorted[i] - cur) * 60000;
          if (toSlot <= 65000) return Math.max(500, Math.round(toSlot) + 500);
          break;
        }
      }
    }
    return 60000;
  }
  function schedulePoll() {
    if (reminderTimer) { clearTimeout(reminderTimer); reminderTimer = null; }
    var o = loadNotif();
    if (!o.enabled) return;
    reminderTimer = setTimeout(function () { reminderTimer = null; checkDue(); schedulePoll(); }, nextDelayMs());
  }
  // Verejné API — mená zostávajú (app.js aj SW ich volajú).
  function ensurePoll() { checkDue(); schedulePoll(); }
  window.pdScheduleReminders = ensurePoll;
  window.pdCheckReminders = ensurePoll;
  window.pdScheduleShiftEnd = function (endMs) {
    var o = loadNotif();
    if (!o.enabled || !o.endEnabled) return;
    endMs = Number(endMs);
    if (!isFinite(endMs) || endMs <= Date.now()) return;
    var e = loadEnds();
    e[String(Math.round(endMs))] = endMs;
    saveEnds(e);
    ensurePoll();
  };
  window.pdShowOngoing = function (info) {
    info = info || {};
    return showNotification(info.title || T("ongoing_in_progress", "Zmena práve prebieha"), {
      body: info.body || "", tag: "pd-ongoing", requireInteraction: true, silent: true,
      url: info.url || window.PD_NOTIFICATION_URL || "./#prehlad",
      actions: [{ action: "stop", title: T("ongoing_end", "Ukončiť teraz") }, { action: "add", title: T("web_add_shift", "Pridať zmenu") }]
    });
  };
  window.pdClearOngoing = function () {
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready.then(function (reg) {
        if (reg.getNotifications) reg.getNotifications({ tag: "pd-ongoing" }).then(function (ns) { ns.forEach(function (n) { n.close(); }); });
      }).catch(function () {});
    }
    if (window.pdClearBadge) window.pdClearBadge();
  };
  window.PD_NOTIFICATION_URL = "./#prehlad";
  function pollNow() { if (window.pdScheduleReminders) window.pdScheduleReminders(); }
  if (document.readyState !== "loading") pollNow();
  else document.addEventListener("DOMContentLoaded", pollNow);
  window.addEventListener("focus", pollNow);
  // Návrat na viditeľnú kartu: prehliadač mrazený timer dololuje — slot
  // v grace sa doženie hneď, nie až po ďalšom tiku.
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") pollNow();
  });
})();
