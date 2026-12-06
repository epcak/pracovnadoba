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
    setSettings: function (patch) { var o = loadNotif(); for (var k in patch) o[k] = patch[k]; saveNotif(o); scheduleReminders(); },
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
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      return navigator.serviceWorker.ready.then(function (reg) { return reg.showNotification(title, opts); })
        .catch(function () { return basicNotification(title, opts); });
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

  var reminderTimer = null;
  function isMuted(now) { return loadNotif().mutedUntil && loadNotif().mutedUntil > now; }
  function isoDay(d) { var x = d.getDay(); return x === 0 ? 7 : x; }
  function nextReminderMs(times, days, now) {
    for (var off = 0; off < 8; off++) {
      var day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + off);
      if (days.indexOf(isoDay(day)) < 0) continue;
      var sorted = times.slice().sort(function (a, b) { return a - b; });
      for (var i = 0; i < sorted.length; i++) {
        var cand = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(sorted[i] / 60), sorted[i] % 60, 0, 0);
        if (cand.getTime() > now.getTime()) return cand.getTime();
      }
    }
    return null;
  }
  function fireReminder() {
    if (isMuted(Date.now())) return;
    var o = loadNotif();
    if (!o.enabled) return;
    showNotification(T("reminder_notification_title", "Pripomenutie zmeny"), {
      body: T("reminder_notification_text", "Nezabudnite si zapísať začiatok a koniec zmeny."),
      tag: "pd-reminder", url: "./#prehlad",
      actions: [{ action: "add", title: T("web_add_shift", "Pridať zmenu") }, { action: "dismiss", title: T("cancel", "Zavrieť") }]
    });
  }
  function scheduleReminders() {
    if (reminderTimer) { clearTimeout(reminderTimer); reminderTimer = null; }
    var o = loadNotif();
    if (!o.enabled || !("Notification" in window) || Notification.permission !== "granted") return;
    if (isMuted(Date.now())) return;
    var next = nextReminderMs(o.times, o.days, new Date());
    if (next == null) return;
    var delay = Math.max(1000, next - Date.now());
    reminderTimer = setTimeout(function () { fireReminder(); scheduleReminders(); }, Math.min(delay, 6 * 60 * 60 * 1000));
  }
  window.pdScheduleReminders = scheduleReminders;
  window.pdCheckReminders = scheduleReminders;
  window.pdScheduleShiftEnd = function (endMs) {
    var o = loadNotif();
    if (!o.enabled || !o.endEnabled) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    var delay = endMs - Date.now();
    if (delay <= 0) return;
    setTimeout(function () {
      if (isMuted(Date.now())) return;
      showNotification(T("shift_end_notification_title", "Koniec zmeny"), {
        body: T("shift_end_notification_text", "Zmena sa skončila."),
        tag: "pd-shift-end", url: "./#prehlad"
      });
    }, Math.min(delay, 2147000000));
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
  if (document.readyState !== "loading") scheduleReminders();
  else document.addEventListener("DOMContentLoaded", scheduleReminders);
  window.addEventListener("focus", scheduleReminders);
})();
