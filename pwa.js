"use strict";
/* pwa.js — registrácia SW + inštalácia + online/offline + upozornenia.
 * Relatívne cesty: funguje v podceste GitHub Pages aj na root doméne.
 * Upozornenia sú per-zariadenie (localStorage), ako na Androide.
 */
(function () {
  var deferredPrompt = null;
  var swVersion = ""; // odpovie sw.js na GET_VERSION; ukáže sa v „O aplikácii“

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
        // Spýtaj sa aktívneho workera na verziu (O aplikácii / banner).
        if (navigator.serviceWorker.controller) {
          try { navigator.serviceWorker.controller.postMessage({ type: "GET_VERSION" }); } catch (e) {}
        }
        reg.addEventListener("updatefound", function () {
          var nw = reg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", function () {
            if (nw.state === "installed") evaluateUpdate(reg);
          });
        });
        evaluateUpdate(reg);
        if (reg.periodicSync && reg.periodicSync.register) {
          reg.periodicSync.register("pd-reminders", { minInterval: 12 * 60 * 60 * 1000 }).catch(function () {});
        }
      }).catch(function () {});
    });
    navigator.serviceWorker.addEventListener("message", function (event) {
      var msg = event.data || {};
      if (msg.type === "VERSION" && msg.version) { swVersion = String(msg.version); window.pdVersion = swVersion; }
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
  }

  // ---- Priebeh aktualizácie (automaticky, bez odklikávania) ----
  // Nová verzia sa preberá sama, keď je stránka v bezpečnom stave:
  //   * hneď pri načítaní (nič nie je rozpísané) a
  //   * potom, čo appka hlási pdSafeToReload() == true (najčastejšie po
  //     opustení editora — pdMaybeApplyUpdate volá app.js po každom rendere).
  // V editore/zámku sa len ukáže banner — tam by reload zahodil rozpísané.
  // Skontrolovať novú verziu sa dá aj počas dlhej session: update() pri
  // návrate na kartu (throttle 30 min), inak by stále otvorená karta držala
  // starú verziu, kým ju používateľ sám nereštartuje.
  var lastUpdateCheck = 0;
  var updatePending = false; // čakajúca verzia (appka tým odkláda novinky/zálohu)
  window.pdUpdatePending = function () { return updatePending; };
  function isSafeToReload() {
    try {
      if (typeof window.pdSafeToReload === "function") return window.pdSafeToReload() !== false;
    } catch (e) {}
    return true;
  }
  var applyingUpdate = false;
  function applyWaiting(reg) {
    if (applyingUpdate || !reg || !reg.waiting) return;
    applyingUpdate = true;
    try { sessionStorage.setItem("pd_updated_reload", "1"); } catch (e) {}
    // Reload až keď nový worker naozaj prevezme riadenie; inak by stránka
    // znova načítala starý kód z cache.
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      window.location.reload();
    }, { once: true });
    try { reg.waiting.postMessage({ type: "SKIP_WAITING" }); }
    catch (e) { window.location.reload(); }
  }
  function evaluateUpdate(reg) {
    if (!reg) return;
    var pending = !!(reg.waiting && navigator.serviceWorker.controller);
    updatePending = pending;
    if (pending && isSafeToReload()) { hideUpdateBanner(); applyWaiting(reg); }
    else if (pending) showUpdateBanner();
    else hideUpdateBanner();
  }
  window.pdMaybeApplyUpdate = function () {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.getRegistration().then(evaluateUpdate).catch(function () {});
  };
  function requestUpdateCheck() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.getRegistration().then(function (reg) {
      var now = Date.now();
      if (!reg) return null; // SW ešte nie je registrovaný — throttle nech nenaskočí skoro
      if (now - lastUpdateCheck < 30 * 60000) return null;
      lastUpdateCheck = now;
      return reg.update().then(function () {
        return navigator.serviceWorker.getRegistration();
      });
    }).then(function (reg) { if (reg) evaluateUpdate(reg); }).catch(function () {});
  }
  window.addEventListener("focus", requestUpdateCheck);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") requestUpdateCheck();
  });
  requestUpdateCheck();
  // Skorý prieskum (pred window load): či už teraz čaká nová verzia — appka
  // podľa toho odkladá startupové dialógy (novinky/záloha), aby ich
  // auto-reload nezabil v polovici čítania.
  if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
    navigator.serviceWorker.getRegistration().then(function (reg) {
      if (reg) evaluateUpdate(reg);
    }).catch(function () {});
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
      if (!("serviceWorker" in navigator)) { window.location.reload(); return; }
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (!reg || !reg.waiting) { window.location.reload(); return; }
        applyingUpdate = true; // klik je používateľova voľba — reload tu je želaný
        try { sessionStorage.setItem("pd_updated_reload", "1"); } catch (e) {}
        // Reload až keď nový worker naozaj prevezme riadenie; inak by stránka
        // znova načítala starý kód z cache.
        navigator.serviceWorker.addEventListener("controllerchange", function () {
          window.location.reload();
        }, { once: true });
        reg.waiting.postMessage({ type: "SKIP_WAITING" });
      }).catch(function () { window.location.reload(); });
    });
    b.appendChild(msg); b.appendChild(btn);
    document.body.appendChild(b);
  }
  function hideUpdateBanner() {
    var b = document.getElementById("pd-update-banner");
    if (b) b.hidden = true;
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

  // Odkaz na natívnu Android APK (len keď je detekovaný Android a appka nie
  // je nainštalovaná). Na github.io sa repo odvodí z URL — odkazuje na
  // GitHub Releases toho istého repozitára; na vlastnej doméne sa dá cieľ
  // nastaviť konštantou window.PD_APK_URL (null = skryť karta).
  window.pdApkUrl = function () {
    if (window.PD_APK_URL !== undefined) return window.PD_APK_URL || null;
    if (!/Android/i.test(navigator.userAgent || "")) return null;
    var host = location.hostname || "";
    if (/(^|\.)github\.io$/.test(host)) {
      var seg = (location.pathname || "/").split("/").filter(Boolean);
      if (seg.length) return "https://github.com/" + host.split(".")[0] + "/" + seg[0] + "/releases/latest";
      return null;
    }
    return null;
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
    // Stlmenie (DND): do mutedUntil žiadne pripomienky ani koniec zmeny.
    muted: function () { return isMuted(Date.now()); },
    muteFor: function (minutes) {
      this.setSettings({ mutedUntil: Date.now() + Math.max(1, Number(minutes) || 60) * 60000 });
    },
    unmute: function () { this.setSettings({ mutedUntil: 0 }); },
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
    if (options.silent) opts.silent = true;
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

  function isMuted(now) { var m = loadNotif().mutedUntil; return !!m && m > now; }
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

  // Jedna tick-funkcia: pripomienky aj koniec zmeny. Zápis do localStorage je
  // synchronný pred awaitmi, takže opakované tiky nemôžu dvojfajriť.
  function checkDue() {
    var o = loadNotif();
    if (!o.enabled) return;
    var muted = isMuted(Date.now());
    var now = new Date();
    var dk = dayKey(now);
    var due = now.getHours() * 60 + now.getMinutes();
    if (canNotify()) {
      // Pripomienky: sloty dneška aj včera (23:50 + 60 min grace môže za
      // polnoc). Slot sa označí za zapálený AŽ keď nie je stlmené — inak by
      // stlmenie slot spotrebovalo a pripomienka by sa nedorozumela nikdy.
      var fired = loadFired();
      var dirty = false;
      var y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      var yk = dayKey(y);
      for (var k in fired) {
        if (k.indexOf(dk + ":") !== 0 && k.indexOf(yk + ":") !== 0) { delete fired[k]; dirty = true; }
      }
      var days = o.days.indexOf(isoDay(now)) >= 0;
      var ydays = o.days.indexOf(isoDay(y)) >= 0;
      for (var di = 0; di < 2; di++) {
        var dayDk = di === 0 ? yk : dk, dayOk = di === 0 ? ydays : days;
        var abs = due + (di === 0 ? 1440 : 0); // minúty od polnoci včera
        if (!dayOk) continue;
        for (var i = 0; i < o.times.length; i++) {
          var m = o.times[i];
          var key = dayDk + ":" + m;
          if (abs >= m && abs < m + GRACE_MIN && !fired[key]) {
            if (muted) continue; // stlmené — slot nech žiť, môže vyjsť po skončení stlmenia (v grace)
            fired[key] = 1; dirty = true;
            fireReminder();
          }
        }
      }
      if (dirty) saveFired(fired);
      // Koniec zmeny: v localStorage, zapálime raz, staré záznamy zametať.
      // endEnabled rozhoduje pri vypálení (nie len pri plánovaní), takže
      // zapnutie/vypnutie prepínača pôsobí aj na už naplánované konce.
      if (o.endEnabled) {
        var ends = loadEnds(), edirty = false, nowMs = Date.now();
        for (var eKey in ends) {
          var endMs = Number(ends[eKey]);
          if (!isFinite(endMs) || endMs < nowMs - 2 * 86400000) { delete ends[eKey]; edirty = true; continue; }
          if (endMs <= nowMs && nowMs - endMs < GRACE_MIN * 60000) {
            if (muted) continue; // stlmené — záznam zostáva, doženie sa po stlmení
            delete ends[eKey]; edirty = true;
            fireShiftEnd();
          }
        }
        if (edirty) saveEnds(ends);
      }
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
    if (o.enabled && canNotify() && (o.days.indexOf(isoDay(now)) >= 0 ||
        o.days.indexOf(isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) >= 0)) {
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
    // try/finally: výnimka v checkDue nesmiie zabiť plánovač — ticka ďalej.
    reminderTimer = setTimeout(function () {
      reminderTimer = null;
      try { checkDue(); } catch (e) {}
      schedulePoll();
    }, nextDelayMs());
  }
  // Verejné API — mená zostávajú (app.js aj SW ich volajú).
  function ensurePoll() { try { checkDue(); } catch (e) {} schedulePoll(); }
  window.pdScheduleReminders = ensurePoll;
  window.pdCheckReminders = ensurePoll;
  function keyOf(endMs) { return String(Math.round(Number(endMs))); }
  window.pdScheduleShiftEnd = function (endMs) {
    var o = loadNotif();
    if (!o.enabled || !o.endEnabled) return;
    endMs = Number(endMs);
    if (!isFinite(endMs) || endMs <= Date.now()) return;
    var e = loadEnds();
    e[keyOf(endMs)] = endMs;
    saveEnds(e);
    ensurePoll();
  };
  // Rezolvovanie celého zoznamu koncov (app.js ho volá po každej úprave zmien):
  // zabraňuje duchom — starý koniec upravenej/zmazanej zmeny by inak zostal
  // a vypálil „Zmena sa skončila“ pre zmenu, ktorá už neexistuje.
  window.pdSyncShiftEnds = function (list) {
    var o = loadNotif();
    var map = {};
    if (o.enabled && o.endEnabled) {
      (list || []).forEach(function (ms) {
        ms = Number(ms);
        if (isFinite(ms) && ms > Date.now()) map[keyOf(ms)] = ms;
      });
    }
    saveEnds(map);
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
    // getRegistration(), nie ready — ready by nikdy nevyriešil bez SW a
    // notifikácia by ostala visieť (rovnaký dôvod ako v showNotification).
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg && reg.getNotifications) reg.getNotifications({ tag: "pd-ongoing" }).then(function (ns) { ns.forEach(function (n) { n.close(); }); });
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
