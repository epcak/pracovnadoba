"use strict";
/* app.js — statická PWA pre GitHub Pages (bez servera, dáta len v zariadení).
 * Parita s Androidom: zmeny + delené úseky + značky + zamestnávatelia + osoby +
 *   poloha + ongoing + pripomienky + PIN + súhrn + tag/employer súhrny +
 *   odhad zárobku + CSV/JSON/tlač/zdieľanie + premazanie starých zmien +
 *   zaokrúhľovanie + obedové pravidlá + monthStart + motív/jazyk.
 * Ukladá do IndexedDB (PDStore), upozornenia do localStorage (pwa.js).
 */
(function () {
  var S = function (k, fb) { return PDI18n.tr(k, fb === undefined ? k : fb); };
  var F = function (k, args, fb) { return PDI18n.fmt(k, args, fb === undefined ? k : fb); };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function uid() {
    return (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : ("id-" + Date.now() + "-" + Math.random().toString(16).slice(2));
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function isoDate(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseIsoDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  function hhmm(ms) { var d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function parseHhMm(s) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(s || "").trim());
    if (!m) return null;
    var h = Number(m[1]), mi = Number(m[2]);
    if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return { h: h, m: mi };
  }
  // Desatinné číslo ako ho píšu Slováci: bodka AJ čiarka ("12,5" → 12.5),
  // medzery ako oddeľovače tisícov sa ignorujú. Pre textové polia s
  // inputmode="decimal" (type="number" by čiarku v niektorých prehliadačoch
  // zahodil už pri zápise a ostala by 0 / fallback).
  function parseDec(v, fb) {
    var s = String(v == null ? "" : v).trim().replace(/\s+/g, "").replace(",", ".");
    var n = parseFloat(s);
    if (!isFinite(n)) return (fb == null ? 0 : fb);
    return n;
  }
  function toast(msg) {
    var el = document.createElement("div");
    el.className = "pd-toast"; el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.classList.add("show"); }, 10);
    setTimeout(function () { el.classList.remove("show"); setTimeout(function () { el.remove(); }, 300); }, 2500);
  }
  var undoTimer = null;
  // Toast s tlačidlom Späť — rýchle akcie (mazanie zmeny, premazanie)
  // nepotrebujú potvrdzovací dialóg vopred, späť ide jedným klikom.
  function undoToast(msg, onUndo) {
    if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
    var old = document.querySelector(".pd-toast.undo");
    if (old) old.remove();
    var el = document.createElement("div");
    el.className = "pd-toast undo";
    var span = document.createElement("span");
    span.textContent = msg;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = S("web_undo", "Späť");
    btn.addEventListener("click", function () {
      clearTimeout(undoTimer);
      el.classList.remove("show");
      setTimeout(function () { el.remove(); }, 300);
      try { onUndo(); } catch (e) {}
    });
    el.appendChild(span); el.appendChild(btn);
    document.body.appendChild(el);
    setTimeout(function () { el.classList.add("show"); }, 10);
    undoTimer = setTimeout(function () { el.classList.remove("show"); setTimeout(function () { el.remove(); }, 300); }, 6000);
  }
  function download(name, content, type) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: type || "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
  }
  // Port Kotlin quoteCsvCell (Csv.kt): vždy v úvodzovkách + stráž proti
  // formula injection — bunka začínajúca (po medzerách/tabulátoroch)
  // =, +, - alebo @ dostane prefix ', inak by sa v Exceli/LibreOffice
  // spustila ako vzorec. Číselné stĺpce (durationCsv) ostávajú bez úvodzoviek.
  function csvCell(v) {
    var s = String(v == null ? "" : v);
    var guarded = /^[ \t]*[=+\-@]/.test(s) ? "'" + s : s;
    return '"' + guarded.replace(/"/g, '""') + '"';
  }

  // ---------------------------------------------------------------- stav ---
  function defaultSettings() {
    return {
      deductLunch: true, lunchAfterHours: 6, lunchWindowStart: 660, lunchWindowEnd: 840,
      roundingMinutes: 0, roundingMode: "nearest", monthStartDay: 1,
      timeFormat: "decimal", csvTimeFormat: "decimal", pdfTimeFormat: "decimal",
      theme: "system", accent: "#1565C0", shiftLengthMinutes: 480,
      multiEmployer: false, employerTerm: "employer",
      showLunchCount: true, showShiftCount: true, includeSegmentDetails: true,
      exportColumnsCsv: ["date", "from", "to", "duration", "break", "segments", "tags", "notes", "employer"],
      exportColumnsPdf: ["date", "from", "to", "duration", "break", "segments", "tags", "notes", "employer"],
      showPositionColumn: false, wallTime: false,
      userName: "", pdfTitle: "", pdfSubtitle: "", pdfFooter: "",
      pdfTemplate: "classic", pdfColor: "#1565C0", pdfSummaryOnly: false,
      earningsEnabled: false, earningsRate: 0, earningsTagRates: true, earningsShiftRates: true,
      earningsTagSummary: false, earningsTagSummaryHome: false,
      earn: { saturdayPct: 0, sundayPct: 0, nightPct: 0, nightFrom: 22, nightTo: 6, surchargeBase: 0,
        allowance: 0, taxMode: "flat", flatRate: 0, brackets: "", health: 0, social: 0, fixed: 0, fixedMode: "deduct",
        selfEmployed: false, selfSocial: 0, selfHealth: 0 },
      locationEnabled: true,
      backupRemindDays: 7, lastBackupNotifyAt: 0, backupSnoozeUntil: 0, backupSinceAt: 0,
      lastExportAt: 0
    };
  }
  function defaultState() {
    return { version: 2, shifts: [], tags: [], employers: [], persons: [],
      ongoing: null, settings: defaultSettings(),
      lock: { enabled: false, hash: null }, lastZone: "", seq: 1, wizardDone: false };
  }
  var state = defaultState();
  var locked = false;
  var route = { name: "prehlad", param: null };
  // Verzia appky (musí sedieť s APP_VERSION v sw.js). Čo je nového sa ukáže
  // raz po aktualizácii (porovnáva sa cez localStorage, pozri showWhatsNew).
  var APP_VERSION = "1.5.2";
  var WHATS_NEW = [
    { version: "1.5.2", keys: ["web_whatsnew_152_link", "web_whatsnew_152_paste"] },
    { version: "1.5.1", keys: ["web_whatsnew_151_apk", "web_whatsnew_151_pdf", "web_whatsnew_151_earnings"] },
    { version: "1.5.0", keys: ["web_whatsnew_150_material", "web_whatsnew_150_person_filter", "web_whatsnew_150_person_summary", "web_whatsnew_150_lunch_manual"] },
    { version: "1.4.1", keys: ["web_whatsnew_141_lock", "web_whatsnew_141_lunch"] },
    { version: "1.4.0", keys: ["web_whatsnew_140_import", "web_whatsnew_140_update"] }
  ];
  var ui = { monthKey: null, sumFrom: "", sumTo: "", empFilter: "", tagFilter: "", empFilterSum: "", tagFilterSum: "",
    personFilter: "", personFilterSum: "",
    showArchivedTags: false, editingTag: null, editingEmployer: null, editingPerson: null,
    editor: null, cleanupDate: "", cleanupPreview: null, listLimit: 30, sumLimit: 30,
    shareImport: null, storage: null };
  // Bezpečnosť auto-reloadu pri aktualizácii: editor a zámok sú jediné miesta,
  // kde reload zahodí rozpísaný obsah. pwa.js si to vyžiada pred prebratím
  // novej verzie service workera.
  window.pdSafeToReload = function () {
    if (locked) return false;
    if (route.name === "nova" || route.name === "upravit") return false;
    return true;
  };

  // Posledný známy dobrý stav (kópia) — pred zápisom novej verzie sa uloží
  // do `backup/v1`, takže rozbitý hlavný zápis sa dá obnoviť bez JSON súboru.
  var lastGoodSnapshot = null;
  var storageBroken = false; // IDB nečitateľné (privátny režim) — neprepisovať zálohu prázdnych stavom
  function snapshotState() {
    try { return JSON.parse(JSON.stringify(state)); } catch (e) { return null; }
  }
  function saveState() {
    mapCache = null;
    // Koncové upozornenia sa resolvujú z aktuálneho zoznamu zmien — úprava,
    // zmazanie aj Späť tak nezanechajú ducha (starý koniec by inak vypálil
    // „Zmena sa skončila“ pre zmenu, ktorá už takto končí inde alebo nejestvuje).
    if (window.pdSyncShiftEnds) {
      var ends = [];
      for (var i = 0; i < state.shifts.length; i++) {
        var em = state.shifts[i].endMs;
        if (isFinite(em) && em > Date.now()) ends.push(em);
      }
      if (ends.length) {
        ends.sort(function (a, b) { return a - b; });
        ends = ends.slice(0, 50);
      }
      window.pdSyncShiftEnds(ends);
    }
    // Dobrý zápis: len keď je stav hlboko validný — poškodený objekt nesmiie
    // prepísať backup/v1, ten je jediná cesta späť. Zápis hlavičky sa robí
    // vždy (aby sa zmeny nezametli), záloha len z overenej kópie.
    var good = lastGoodSnapshot;
    return PDStore.setState(state).then(function () {
      lastGoodSnapshot = snapshotState();
      if (good && validState(good)) return PDStore.setBackup(good).catch(function () {});
    }).catch(function (e) {
      toast(S("web_local_error", "Chyba"));
      if (!storageBroken) setTimeout(function () {
        toast(S("web_storage_unavailable", "Uložisko nie je dostupné — zmeny sa nestratia, ale po zatvorení stránky ich nenájdeš. Skús si stiahnuť JSON zálohu."));
      }, 2600);
    });
  }
  function validShift(o) {
    // lunchMode (manuálna voľba obedu) môže chýbať (staré zápisy = auto) alebo
    // byť celé číslo 0..2 — čokoľvek iné je rozbitý zápis.
    if (!(o && typeof o === "object" && isFinite(o.startMs) && isFinite(o.endMs) &&
      (o.lunchMode == null || (typeof o.lunchMode === "number" && o.lunchMode >= 0 &&
        o.lunchMode <= 2 && o.lunchMode % 1 === 0)))) return false;
    // Tvary, ktoré render/enrich číta cez .map — nečíselný/neaerový tvar
    // (napr. segments:{a:1} z ručne upraveného importu) by inak prešiel
    // validáciou a rozbil prvý render navždy (záloha by sa nespustila).
    if (o.segments != null && !Array.isArray(o.segments)) return false;
    if (o.tagIds != null && !Array.isArray(o.tagIds)) return false;
    if (o.personIds != null && !Array.isArray(o.personIds)) return false;
    if (Array.isArray(o.segments) && o.segments.some(function (sg) {
      return !(sg && typeof sg === "object" && isFinite(sg.startMs) && isFinite(sg.endMs)) ||
        (sg.tagIds != null && !Array.isArray(sg.tagIds));
    })) return false;
    return true;
  }
  function validState(o) {
    if (!o || typeof o !== "object" || !Array.isArray(o.shifts) || !Array.isArray(o.tags) ||
      !Array.isArray(o.employers) || !Array.isArray(o.persons)) return false;
    // Povrchová kontrola nestačí: {shifts:[null]} prejde Array.isArray a rozpadne
    // prvý render — validuj aj prvky, ktoré render číta priamo.
    if (o.shifts.some(function (s) { return !validShift(s); })) return false;
    // name musí byť string — render na ňom volá toLowerCase()/trim.
    if (o.tags.some(function (t) { return !(t && typeof t === "object" && typeof t.name === "string"); })) return false;
    if (o.employers.some(function (e) { return !(e && typeof e === "object" && typeof e.name === "string"); })) return false;
    if (o.persons.some(function (p) { return !(p && typeof p === "object" && typeof p.name === "string"); })) return false;
    return true;
  }
  function applySaved(saved) {
    var d = defaultState();
    state = Object.assign(d, saved);
    mapCache = null;
    state.settings = Object.assign(defaultSettings(), saved.settings || {});
    state.settings.earn = Object.assign(defaultSettings().earn, (saved.settings || {}).earn || {});
    state.lock = Object.assign({ enabled: false, hash: null }, saved.lock || {});
    if (!Array.isArray(state.shifts)) state.shifts = [];
    if (!Array.isArray(state.tags)) state.tags = [];
    if (!Array.isArray(state.employers)) state.employers = [];
    if (!Array.isArray(state.persons)) state.persons = [];
    // lunchMode: normalizuj na 0..2 (neznáma hodnota = auto), aby prepočet
    // nikdy nečítal cudzí typ zo staršieho importu.
    state.shifts.forEach(function (s) {
      var lm = Number(s.lunchMode);
      s.lunchMode = (isFinite(lm) && lm >= 0 && lm <= 2 && lm % 1 === 0) ? lm : 0;
      // Tvary čítané cez .map v enrich/render: coercuj namiesto pádu.
      if (!Array.isArray(s.tagIds)) s.tagIds = [];
      if (!Array.isArray(s.personIds)) s.personIds = [];
      if (!Array.isArray(s.segments)) s.segments = [];
      s.segments = s.segments.filter(function (sg) {
        return sg && typeof sg === "object" && isFinite(sg.startMs) && isFinite(sg.endMs);
      });
      s.segments.forEach(function (sg) { if (!Array.isArray(sg.tagIds)) sg.tagIds = []; });
      if (typeof s.notes !== "string") s.notes = s.notes == null ? "" : String(s.notes);
    });
    // Farby idú do style="" — validuj tvar #rrggbb, inak predvolená.
    // (esc() bráni únik z atribútu, nie CSS deklarácie/url() z importu.)
    function saneColor(c) { return (typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c)) ? c : "#1565C0"; }
    state.tags.forEach(function (t) { t.color = saneColor(t.color); if (typeof t.name !== "string") t.name = ""; });
    state.employers.forEach(function (e) { e.color = saneColor(e.color); if (typeof e.name !== "string") e.name = ""; });
    state.persons.forEach(function (pp) { if (typeof pp.name !== "string") pp.name = ""; });
    state.settings.accent = saneColor(state.settings.accent);
  }
  function loadState() {
    return PDStore.getState().then(function (saved) {
      if (validState(saved)) { applySaved(saved); lastGoodSnapshot = snapshotState(); return null; }
      // Hlavný stav chýba alebo je rozbitý — skús internú zálohu.
      return PDStore.getBackup().then(function (b) {
        if (validState(b)) { applySaved(b); lastGoodSnapshot = snapshotState(); return true; }
        return null;
      });
    }).then(function (restored) {
      if (restored === true) setTimeout(function () { toast(S("web_backup_restored", "Uložené dáta boli poškodené — obnovené z internej zálohy.")); }, 800);
      return null;
    }).catch(function () {
      // Čítanie zlyhalo (privátny režim, kvóta): nezačínaj s prázdnym stavom —
      // startupový saveState by prepísal aj zálohu. Bež s defaultom v pamäti,
      // ale povedz to a žiadny zápis neprepíše existujúce dáta.
      storageBroken = true;
      setTimeout(function () {
        toast(S("web_storage_unavailable", "Uložisko nie je dostupné — zmeny sa nestratia, ale po zatvorení stránky ich nenájdeš. Skús si stiahnuť JSON zálohu."));
      }, 1200);
      return null;
    });
  }

  // ------------------------------------------------------------ mapy ---
  var renderedKey = null; // kľúč routy, ktorej DOM je práve zobrazený
  // Zapamätané indexy + pravidlá: stavia sa raz (prvý prístup po zmene stavu
  // — saveState/loadState ich zneplatnia), nie raz na riadok zoznamu.
  var mapCache = null;
  function maps() {
    if (mapCache) return mapCache;
    var tb = {}, pb = {}, em = {};
    state.tags.forEach(function (t) { tb[t.id] = t; });
    state.persons.forEach(function (p) { pb[p.id] = p; });
    state.employers.forEach(function (e) { em[e.id] = e; });
    var rules = PDCalc.lunchRulesOf(
      { deductLunch: state.settings.deductLunch, lunchAfterHours: state.settings.lunchAfterHours }, em);
    var wm = {};
    state.employers.forEach(function (e) {
      wm[e.id] = e.customWallTime ? !!e.wallTime : !!state.settings.wallTime;
    });
    wm[0] = !!state.settings.wallTime;
    mapCache = { tb: tb, pb: pb, em: em, rules: rules, wm: wm };
    return mapCache;
  }
  function tagsById() { return maps().tb; }
  function employersById() {
    var m = maps().em;
    var out = {};
    for (var k in m) out[String(k)] = m[k];
    out["0"] = null;
    return out;
  }
  function personsById() { return maps().pb; }
  function enrichShift(sh, m) {
    m = m || maps();
    var tags = (sh.tagIds || []).map(function (id) { return m.tb[id]; }).filter(Boolean);
    var segs = (sh.segments || []).map(function (sg) {
      return { id: sg.id, startMs: sg.startMs, endMs: sg.endMs,
        tags: (sg.tagIds || []).map(function (id) { return m.tb[id]; }).filter(Boolean),
        lunchMinutes: sg.lunchMinutes == null ? -1 : sg.lunchMinutes,
        breakMinutes: sg.breakMinutes == null ? -1 : sg.breakMinutes,
        rate: sg.rate || 0, notes: sg.notes || "",
        latitude: sg.latitude != null ? sg.latitude : null,
        longitude: sg.longitude != null ? sg.longitude : null };
    });
    return { id: sh.id, startMs: sh.startMs, endMs: sh.endMs, notes: sh.notes || "",
      breakMinutes: sh.breakMinutes || 0, employerId: sh.employerId || 0, rate: sh.rate || 0,
      retroactive: !!sh.retroactive, lunchMode: sh.lunchMode || 0,
      latitude: sh.latitude != null ? sh.latitude : null,
      longitude: sh.longitude != null ? sh.longitude : null,
      tags: tags, segments: segs,
      people: (sh.personIds || []).map(function (id) { return m.pb[id]; }).filter(Boolean) };
  }
  function enrichAll(list) { var m = maps(); return list.map(function (s) { return enrichShift(s, m); }); }
  function lunchRules() { return maps().rules; }
  function wallMap() { return maps().wm; }
  function lunchWindow() { return { startMinutes: state.settings.lunchWindowStart == null ? 660 : state.settings.lunchWindowStart, endMinutes: state.settings.lunchWindowEnd == null ? 840 : state.settings.lunchWindowEnd }; }
  function employerOf(id) { return state.employers.find(function (e) { return String(e.id) === String(id); }) || null; }
  // Exportný názov zamestnávateľa: whitespace-only exportName padá na name
  // (Kotlin Employer.exportLabel používa ifBlank, nie ||).
  function employerExportLabel(e) {
    if (!e) return "";
    var x = e.exportName;
    return (typeof x === "string" && x.trim()) ? x : (e.name || "");
  }
  function nextFreeTagColor() {
    var used = {};
    state.tags.forEach(function (t) { if (t.color) used[String(t.color).toUpperCase()] = 1; });
    for (var i = 0; i < PDCalc.PRESETS.length; i++) if (!used[PDCalc.PRESETS[i]]) return PDCalc.PRESETS[i];
    return PDCalc.PRESETS[0];
  }
  function defaultEmployerId() {
    var d = state.employers.find(function (e) { return e.isDefault; });
    return d ? d.id : "";
  }

  // ---------------------------------------------------------- zaokrúhľ ---
  function roundNow(dateObj, employerId) {
    var emp = employerId ? employerOf(employerId) : null;
    var fb = { step: state.settings.roundingMinutes || 0, mode: state.settings.roundingMode || "nearest" };
    var r = PDCalc.employerRounding(emp, fb);
    var rt = PDCalc.roundTime(dateObj.getHours(), dateObj.getMinutes(), r.step, r.mode);
    var out = new Date(dateObj);
    out.setHours(rt.h, rt.m, 0, 0);
    return out;
  }

  // -------------------------------------------------------------- i18n ---
  var LANGS = ["sk", "cs", "de", "en", "es", "fr", "hr", "hu", "it", "nl", "pl", "pt", "ro", "sl", "uk"];
  function applyTheme() {
    var th = state.settings.theme || "system";
    // "system" nesmie nechať prázdny atribút — <html data-theme=""> by inak
    // sedel na selektor [data-theme] a bindNastavenia by si ho priviazal ako
    // chip (klik kdekoľvek na stránke by spálil render storm — atribút
    // prežije každý innerHTML, handlery sa hromadia).
    if (th === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = th;
    // Material You: celú MD3 farebnú schému postaví theme.js (presety sú
    // 1:1 z Androidu Theme.kt, vlastný hex sa rozvinie tonálne). Meta
    // theme-color (status bar) riadi tiež PDTheme — sleduje motív.
    if (window.PDTheme) window.PDTheme.apply(th, state.settings.accent || "#1565C0");
  }

  // ------------------------------------------------ výber farby appky ---
  // Presety ako na Androide (ColorSelector): okrúhle vzorky s titulkami
  // accent_* stringov; vlastná farba zostáva voliteľným type=color na konci
  // (kompatibilita so staršími uloženými nastaveniami — PDTheme z nej
  // postaví tonálnu schému).
  function accentPickerHtml(inputId) {
    var cur = PDTheme.normalizeHex(state.settings.accent || "#1565C0") || "";
    var h = '<div class="accentrow">';
    h += PDTheme.PRESETS.map(function (p) {
      return '<button type="button" class="preset' + (p.hex === cur ? " sel" : "") +
        '" data-accent="' + p.hex + '" title="' + esc(S("accent_" + p.key, p.key)) +
        '" style="background:' + p.hex + '" aria-label="' + esc(S("accent_" + p.key, p.key)) + '"></button>';
    }).join("");
    h += '<input type="color" id="' + esc(inputId) + '" value="' + esc(state.settings.accent || "#1565C0") +
      '" title="' + esc(S("accent_section", "Farba aplikácie")) + '">';
    h += "</div>";
    return h;
  }
  // Klik na preset → uloží hex do settings.accent (rovnaký kľúč ako doteraz).
  function bindAccentPicker(root, inputId, afterChange) {
    var row = root.querySelector(".accentrow");
    if (!row) return;
    function markSel() {
      var cur = PDTheme.normalizeHex(state.settings.accent || "#1565C0");
      row.querySelectorAll("[data-accent]").forEach(function (x) {
        x.classList.toggle("sel", x.getAttribute("data-accent") === cur);
      });
      var acc = row.querySelector("#" + inputId);
      if (acc) acc.value = state.settings.accent || "#1565C0";
    }
    row.querySelectorAll("[data-accent]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.settings.accent = b.getAttribute("data-accent");
        applyTheme();
        markSel();
        if (afterChange) afterChange();
      });
    });
    var acc = row.querySelector("#" + inputId);
    if (acc) acc.addEventListener("change", function () {
      state.settings.accent = acc.value;
      applyTheme();
      markSel();
      if (afterChange) afterChange();
    });
  }

  // -------------------------------------------------- ciferník (čas) ---
  // Analógový výber času v štýle Material TimePicker (Android): dvojitý
  // krúžok hodín (0–11 vnútro, 12–23 vonkajší), potom minúty s jemnými
  // tikami. Otvára sa klikom na pole času na desktope; mobilné prehliadače
  // nechajú systémový výber (Android otvára vlastný ciferník, iOS koliesko).
  var timePick = { wrap: null, input: null, mode: "h", h: 0, m: 0 };
  var DIAL_C = 120, DIAL_R = 92, DIAL_IN = 46, DIAL_OUT = 74;
  function dialPoint(deg, r) {
    var a = deg * Math.PI / 180;
    return { x: DIAL_C + r * Math.sin(a), y: DIAL_C - r * Math.cos(a) };
  }
  function timePickerSvg() {
    var h = '<circle cx="' + DIAL_C + '" cy="' + DIAL_C + '" r="' + DIAL_R + '" class="pd-dial-face"/>';
    var tipDeg, tipR;
    if (timePick.mode === "h") {
      for (var i = 0; i < 12; i++) {
        var inner = dialPoint(i * 30, DIAL_IN), outer = dialPoint(i * 30, DIAL_OUT);
        h += '<text x="' + inner.x.toFixed(1) + '" y="' + (inner.y + 4).toFixed(1) + '" class="pd-dial-num" text-anchor="middle">' + i + "</text>" +
          '<text x="' + outer.x.toFixed(1) + '" y="' + (outer.y + 4).toFixed(1) + '" class="pd-dial-num' + (timePick.h % 12 === i ? " cur" : "") + '" text-anchor="middle">' + (i === 0 ? 12 : i + 12) + "</text>" +
          '<line x1="' + dialPoint(i * 30, DIAL_R - 6).x.toFixed(1) + '" y1="' + dialPoint(i * 30, DIAL_R - 6).y.toFixed(1) +
          '" x2="' + dialPoint(i * 30, DIAL_R).x.toFixed(1) + '" y2="' + dialPoint(i * 30, DIAL_R).y.toFixed(1) + '" class="pd-dial-tick"/>';
      }
      var selIdx = timePick.h % 12;
      var selInner = dialPoint(selIdx * 30, DIAL_IN);
      h += '<text x="' + selInner.x.toFixed(1) + '" y="' + (selInner.y + 4).toFixed(1) + '" class="pd-dial-num cur" text-anchor="middle">' + selIdx + "</text>";
      tipDeg = selIdx * 30;
      tipR = timePick.h >= 12 ? DIAL_OUT : DIAL_IN;
    } else {
      for (var j = 0; j < 12; j++) {
        var num = dialPoint(j * 30, DIAL_OUT);
        h += '<text x="' + num.x.toFixed(1) + '" y="' + (num.y + 4).toFixed(1) + '" class="pd-dial-num' + (Math.round(timePick.m / 5) % 12 === j ? " cur" : "") + '" text-anchor="middle">' + (j * 5) + "</text>";
      }
      for (var t = 0; t < 60; t++) {
        // Jemné tiky kratšie (ďalej od čísel), päťminútové dlhšie.
        var p1 = dialPoint(t * 6, DIAL_R - (t % 5 ? 4 : 6)), p2 = dialPoint(t * 6, DIAL_R);
        h += '<line x1="' + p1.x.toFixed(1) + '" y1="' + p1.y.toFixed(1) + '" x2="' + p2.x.toFixed(1) + '" y2="' + p2.y.toFixed(1) + '" class="pd-dial-tick' + (t % 5 ? " fine" : "") + '"/>';
      }
      tipDeg = timePick.m * 6;
      tipR = DIAL_OUT;
    }
    var tip = dialPoint(tipDeg, tipR);
    h += '<line x1="' + DIAL_C + '" y1="' + DIAL_C + '" x2="' + tip.x.toFixed(1) + '" y2="' + tip.y.toFixed(1) + '" class="pd-dial-hand"/>' +
      '<circle cx="' + tip.x.toFixed(1) + '" cy="' + tip.y.toFixed(1) + '" r="11" class="pd-dial-knob"/>' +
      '<circle cx="' + DIAL_C + '" cy="' + DIAL_C + '" r="3" class="pd-dial-dot"/>';
    return h;
  }
  function timePickerRefresh() {
    if (!timePick.wrap) return;
    var svg = timePick.wrap.querySelector(".pd-dial");
    if (svg) svg.innerHTML = timePickerSvg();
    // Polia idú vždy za ciferníkom (hodnotu menia len jeho kliky alebo
    // vlastné apply() — caret tým nepriechodne neprekazí písanie).
    var hi = timePick.wrap.querySelector("#pd-tp-h"), mi = timePick.wrap.querySelector("#pd-tp-m");
    if (hi) hi.value = pad(timePick.h);
    if (mi) mi.value = pad(timePick.m);
  }
  function closeTimePicker() {
    if (timePick.wrap) { timePick.wrap.remove(); timePick.wrap = null; }
    timePick.input = null;
  }
  function openTimePicker(input) {
    var cur = parseHhMm(input.value) || { h: 0, m: 0 };
    timePick.input = input; timePick.mode = "h"; timePick.h = cur.h; timePick.m = cur.m;
    var wrap = document.createElement("div");
    wrap.className = "pd-timepick-wrap";
    wrap.innerHTML = '<div class="pd-timepick" role="dialog" aria-modal="true" aria-label="' + esc(S("web_time_picker_title", "Vybrať čas")) + '">' +
      '<h3>' + esc(S("web_time_picker_title", "Vybrať čas")) + "</h3>" +
      // Manuálne písanie: dve polia (hodiny : minúty) synchronizované s ciferníkom.
      '<div class="pd-timeval"><input type="text" inputmode="numeric" maxlength="2" id="pd-tp-h" autocomplete="off">' +
      '<span>:</span>' +
      '<input type="text" inputmode="numeric" maxlength="2" id="pd-tp-m" autocomplete="off"></div>' +
      '<svg viewBox="0 0 240 240" class="pd-dial"></svg>' +
      '<div class="row end" style="margin-top:0"><button class="btn text small" id="pd-tp-cancel" type="button">' + esc(S("cancel", "Zrušiť")) + '</button><button class="btn" id="pd-tp-ok" type="button">' + esc(S("save", "OK")) + "</button></div></div>";
    document.body.appendChild(wrap);
    timePick.wrap = wrap;
    timePickerRefresh();
    var svg = wrap.querySelector(".pd-dial");
    function pick(ev) {
      var rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var x = ((ev.clientX - rect.left) / rect.width) * 240 - DIAL_C;
      var y = ((ev.clientY - rect.top) / rect.height) * 240 - DIAL_C;
      var deg = Math.atan2(x, -y) * 180 / Math.PI;
      if (deg < 0) deg += 360;
      var rad = Math.sqrt(x * x + y * y);
      if (rad > DIAL_R + 22) return; // klik mimo ciferníka nič nezmení
      if (timePick.mode === "h") {
        var idx = Math.round(deg / 30) % 12;
        timePick.h = rad > (DIAL_IN + DIAL_OUT) / 2 ? (idx === 0 ? 12 : 12 + idx) : idx;
      } else {
        timePick.m = Math.round(deg / 6) % 60;
      }
      timePickerRefresh();
    }
    svg.addEventListener("pointerdown", function (ev) { ev.preventDefault(); if (svg.setPointerCapture) try { svg.setPointerCapture(ev.pointerId); } catch (e) {} pick(ev); });
    svg.addEventListener("pointermove", function (ev) { if (ev.buttons) pick(ev); });
    svg.addEventListener("pointerup", function () {
      if (timePick.mode === "h") { timePick.mode = "m"; timePickerRefresh(); }
    });
    wrap.addEventListener("click", function (ev) { if (ev.target === wrap) closeTimePicker(); });
    // Manuálne písanie: 2 cifry aplikujú hneď, inak pri odchodu z poľa
    // (Enter/blur) s orezaním na platný rozsah; ciferník sa synchronizuje.
    function bindTimeInput(el, isH) {
      if (!el) return;
      function apply() {
        var v = parseInt(el.value, 10);
        if (!isFinite(v)) v = isH ? timePick.h : timePick.m;
        v = Math.min(isH ? 23 : 59, Math.max(0, v));
        if (isH) timePick.h = v; else timePick.m = v;
        el.value = pad(v);
        timePickerRefresh();
      }
      el.addEventListener("input", function () {
        if (/^\d{2}$/.test(el.value)) apply(); // "15" → hneď skočí ručička
      });
      el.addEventListener("change", apply);
      el.addEventListener("focus", function () { try { el.select(); } catch (e) {} });
      el.addEventListener("keydown", function (e) { if (e.key === "Enter") { el.blur(); } });
    }
    bindTimeInput(wrap.querySelector("#pd-tp-h"), true);
    bindTimeInput(wrap.querySelector("#pd-tp-m"), false);
    wrap.querySelector("#pd-tp-cancel").addEventListener("click", closeTimePicker);
    wrap.querySelector("#pd-tp-ok").addEventListener("click", function () {
      if (timePick.input) {
        timePick.input.value = pad(timePick.h) + ":" + pad(timePick.m);
        try { timePick.input.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
      }
      closeTimePicker();
    });
  }

  // ------------------------------------------------------------- router ---
  function parseRoute() {
    var h = location.hash || "#prehlad";
    var parts = h.replace(/^#/, "").split("/");
    var name = parts[0] || "prehlad";
    // Malformovaný hash (#upravit/%) by URIErrorom zabil routera pri každom
    // načítaní — padneme späť na nespracovaný text.
    var param = null;
    if (parts[1]) {
      try { param = decodeURIComponent(parts.slice(1).join("/")); }
      catch (e) { param = parts.slice(1).join("/"); }
    }
    var ok = ["prehlad", "nova", "upravit", "suhrn", "znacky", "zamestnavatelia", "osoby", "nastavenia", "o-aplikacii"];
    if (ok.indexOf(name) < 0) name = "prehlad";
    // Odkaz bez účtu (#zmeny=<telo>): nie je to router — telo sa rozbalí do
    // importného náhľadu a z URL sa odoberie, aby reload nezopakoval náhľad.
    var linkImport = h.match(/^#zmeny=([^&]+)/);
    if (linkImport) {
      try { history.replaceState(null, "", location.pathname + location.search + "#prehlad"); } catch (e) {}
      route = { name: "prehlad", param: null };
      startShareImport(linkImport[1]);
      return;
    }
    route = { name: name, param: param };
    if (name === "nova") startEditor(null);
    if (name === "upravit" && param) startEditor(param);
    // #upravit bez id: editor nemá čo načítavať a Save by padol na null —
    // hodiť späť na prehľad.
    if (name === "upravit" && !param) { location.replace("#prehlad"); route = { name: "prehlad", param: null }; }
  }

  // ------------------------------------------------------------- hlavička ---
  function tabsHtml() {
    var tabs = [
      ["prehlad", S("web_overview", "Prehľad")],
      ["suhrn", S("summary_title", "Súhrn obdobia")],
      ["znacky", S("web_tag_list", "Značky")],
      ["zamestnavatelia", S("web_employer_list", "Zamestnávatelia")],
      ["osoby", S("web_people_list", "Osoby")],
      ["nastavenia", S("settings", "Nastavenia")],
      ["o-aplikacii", S("about", "O aplikácii")]
    ];
    return '<nav class="tabs">' + tabs.map(function (t) {
      return '<a href="#' + t[0] + '" class="' + (route.name === t[0] || (route.name === "nova" && t[0] === "prehlad") || (route.name === "upravit" && t[0] === "prehlad") ? "active" : "") + '">' + esc(t[1]) + "</a>";
    }).join("") + "</nav>";
  }

  // Ikonky bottom navigácie (inline SVG, stroke = currentColor).
  var NAV_ICONS = {
    prehlad: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
    suhrn: '<path d="M4 20h16"/><path d="M7 20v-8"/><path d="M12 20V5"/><path d="M17 20v-5"/>',
    znacky: '<path d="M20.6 13.4l-7.2 7.2a1.5 1.5 0 01-2.1 0l-7.9-7.9A1.5 1.5 0 013 11.6V4.5A1.5 1.5 0 014.5 3h7.1a1.5 1.5 0 011.1.4l7.9 7.9a1.5 1.5 0 010 2.1z"/><circle cx="7.8" cy="7.8" r="1.2"/>',
    zamestnavatelia: '<path d="M3 21h18"/><path d="M5 21V5a1 1 0 011-1h8a1 1 0 011 1v16"/><path d="M15 9h4a1 1 0 011 1v11"/><path d="M8.5 8h3m-3 4h3m-3 4h3"/>',
    osoby: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.3 6-5.3s6 2 6 5.3"/><circle cx="17.5" cy="9.5" r="2.4"/><path d="M16 14.9c2.8.3 5 2.1 5 5.1"/>',
    nastavenia: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v2.8m0 13.4v2.8M2.5 12h2.8m13.4 0h2.8M5.3 5.3l2 2m9.4 9.4l2 2m0-13.4l-2 2m-9.4 9.4l-2 2"/>'
  };
  function navIcon(name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + NAV_ICONS[name] + "</svg>";
  }
  // Mobilná spodná navigácia (CSS ukáže len <720px, chipy sa schovajú).
  function bottomNavHtml() {
    var items = [
      ["prehlad", S("web_overview", "Prehľad")],
      ["suhrn", S("web_month_summary", "Súhrn")],
      ["znacky", S("web_tag_list", "Značky")],
      ["zamestnavatelia", S("web_employer_list", "Firmy")],
      ["osoby", S("web_people_list", "Osoby")],
      ["nastavenia", S("settings", "Nastavenia")]
    ];
    return '<nav class="bottomnav">' + items.map(function (t) {
      return '<a href="#' + t[0] + '" class="' + (route.name === t[0] || (route.name === "nova" && t[0] === "prehlad") || (route.name === "upravit" && t[0] === "prehlad") ? "active" : "") + '">' +
        navIcon(t[0]) + "<span>" + esc(t[1]) + "</span></a>";
    }).join("") + "</nav>";
  }
  function headerHtml() {
    // Inštalácia má zmysel len v prehliadači — v stanicovom režime (už
    // nainštalovaná PWA) tlačidlo len mätie.
    var installBtn = (window.pdIsStandalone && window.pdIsStandalone()) ? "" :
      '<div class="row" style="margin:0"><button class="btn text small" id="pd-install-btn" type="button">' + esc(S("web_install_app", "Nainštalovať")) + "</button></div>";
    return '<header class="pd-head"><div class="brand"><img src="' + esc(headerLogoSrc()) + '" alt=""><div>' +
      '<div class="bt">' + esc(S("app_name", "Pracovná doba")) + '</div>' +
      '<div class="bs">' + esc(S("web_local_no_server", "Bez servera · dáta len v zariadení")) + "</div></div></div>" +
      installBtn + "</header>";
  }

  // -------------------------------------------------------------- render ---
  // Zapíše rozpísaný formulár do stavu, ale len keď zobrazený DOM patrí
  // aktuálnej route (po navigácii je DOM ešte starý — ten nezbierať).
  function preserveFormState() {
    try {
      if (renderedKey == null) return;
      var key = route.name + "/" + (route.param || "");
      if (key !== renderedKey) return;
      if (route.name === "nastavenia") { collectGeneralSilent(); collectEarnSilent(); }
      else if ((route.name === "nova" || route.name === "upravit") && ui.editor && $("pd-save")) { collectEditor(); }
    } catch (e) {}
  }

  function render() {
    if (locked) { renderLock(); bindGlobal(); return; }
    if (route.name !== "prehlad" && ongoingTimer) { clearInterval(ongoingTimer); ongoingTimer = null; }
    // Len fokus + scroll: rozpísané hodnoty zbiera preserveFormState() — ten volajú
    // len spontánne cesty (online/offline, notifikácie). Priamo v renderi zbierať
    // nesmieme: bind handlery najprv zapíšu do ui.editor a až potom volajú render
    // (pridať úsek/značku) — pre-pass by ich zmenu z DOM ešte bez nej zmazal.
    var focusId = null, selS = 0, selE = 0, keepScroll = 0;
    try {
      keepScroll = window.scrollY;
      var ae = document.activeElement;
      if (ae && ae.id && $("pd-app") && $("pd-app").contains(ae) && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(ae.tagName)) {
        focusId = ae.id;
        try { selS = ae.selectionStart || 0; selE = ae.selectionEnd || 0; } catch (e2) {}
      }
    } catch (e) {}
    var root = $("pd-app");
    var html = headerHtml() + tabsHtml();
    if (route.name === "prehlad") html += viewPrehlad();
    else if (route.name === "nova" || route.name === "upravit") html += viewEditor();
    else if (route.name === "suhrn") html += viewSuhrn();
    else if (route.name === "znacky") html += viewZnacky();
    else if (route.name === "zamestnavatelia") html += viewEmployers();
    else if (route.name === "osoby") html += viewOsoby();
    else if (route.name === "nastavenia") html += viewNastavenia();
    else if (route.name === "o-aplikacii") html += viewOaplikacii();
    html += '<footer class="appfoot">' + esc(S("web_local_no_server", "")) + "<br>" +
      esc("PWA · GitHub Pages · offline") + "</footer>";
    html += bottomNavHtml();
    root.innerHTML = html;
    bindGlobal();
    if (route.name === "prehlad") bindPrehlad();
    if (route.name === "nova" || route.name === "upravit") bindEditor();
    if (route.name === "suhrn") bindSuhrn();
    if (route.name === "znacky") bindZnacky();
    if (route.name === "zamestnavatelia") bindEmployers();
    if (route.name === "osoby") bindOsoby();
    if (route.name === "nastavenia") bindNastavenia();
    if (route.name === "o-aplikacii") {
      var ab2 = $("pd-about-export"); if (ab2) ab2.addEventListener("click", exportJson);
      refreshStorageLine();
    }
    bindOngoingActions();
    renderedKey = route.name + "/" + (route.param || "");
    // Čakajúca aktualizácia: keď užívateľ opustil editor (alebo bol pri
    // načítaní hneď v bezpečnom stave), pwa.js môže novú verziu prebrať
    // bez odklikávania. Reload pri zmene riadenia prichádza asynchrónne,
    // render má tak čas dobehnúť.
    if (window.pdMaybeApplyUpdate) window.pdMaybeApplyUpdate();
    try {
      if (focusId) {
        var fel = document.getElementById(focusId);
        if (fel) {
          fel.focus({ preventScroll: true });
          try {
            var ftype = (fel.type || "").toLowerCase();
            if ((fel.tagName === "TEXTAREA" || ftype === "text" || ftype === "search" || ftype === "password" || ftype === "url" || ftype === "tel") && fel.value != null) {
              var flen = String(fel.value).length;
              fel.setSelectionRange(Math.min(selS, flen), Math.min(selE, flen));
            }
          } catch (e2) {}
        }
      }
      window.scrollTo(0, keepScroll);
    } catch (e) {}
  }

  function bindGlobal() {
    var b = $("pd-install-btn");
    if (b) b.addEventListener("click", function () {
      if (window.pdCanInstall && window.pdCanInstall()) {
        window.pdInstall().then(function (r) {
          if (r === "unsupported") toast(S("web_install_unsupported", ""));
          else if (r === "accepted") toast(S("web_installed", ""));
        });
      } else {
        toast(window.pdIsIos && window.pdIsIos() ? S("web_install_ios_hint", "") : S("web_install_android_hint", ""));
      }
    });
    // Ciferník: raz globálne (delegovane) — desktop (myš/hover) otvorí
    // analógový výber pri kliku na ľubovoľné pole času v appke. Dotykové
    // zariadenia nechajú systémový výber (Android má vlastný ciferník).
    // window.PD_FORCE_CLOCK = true prepíše detekciu (testy).
    if (!window.__pdTimePickBound) {
      window.__pdTimePickBound = true;
      document.addEventListener("click", function (ev) {
        var force = false;
        try { force = window.PD_FORCE_CLOCK === true; } catch (e) {}
        if (!force) {
          if (!window.matchMedia) return;
          var fine = window.matchMedia("(pointer: fine)").matches || window.matchMedia("(any-hover: hover)").matches;
          if (!fine) return;
        }
        var t = ev.target;
        var inp = (t && t.closest) ? t.closest('input[type="time"]') : null;
        var app = $("pd-app");
        if (!inp || !app || !app.contains(inp)) return;
        openTimePicker(inp);
      }, true);
    }
  }

  // -------------------------------------------------------------- zámok ---
  // PIN: PBKDF2-SHA256 (soľ 16 B, 100k iterácií) — rovnaká latka ako
  // Android AppLock. Starý formát (holý SHA-256 hex) sa pri úspešnom
  // odomknutí prepíše na PBKDF2 ("upgrade on unlock"), inak by existujúci
  // používatelia po tejto zmene zostali zamknutí vonku.
  var PIN_ITERATIONS = 100000;
  function pinB64(bytes) {
    var bin = "", i;
    for (i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
    return btoa(bin);
  }
  function pinUnb64(text) {
    var bin = atob(text), out = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function sha256Hex(str) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(str)).then(function (buf) {
      var bytes = new Uint8Array(buf), hex = "", i;
      for (i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
      return hex;
    });
  }
  function hashPin(pin) {
    var salt = new Uint8Array(16);
    window.crypto.getRandomValues(salt);
    return crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]).then(function (key) {
      return crypto.subtle.deriveBits({ name: "PBKDF2", salt: salt, iterations: PIN_ITERATIONS, hash: "SHA-256" }, key, 256);
    }).then(function (bits) {
      return "pbkdf2$" + PIN_ITERATIONS + "$" + pinB64(salt) + "$" + pinB64(new Uint8Array(bits));
    });
  }
  function verifyPin(pin, stored) {
    if (typeof stored !== "string" || !stored || !(window.crypto && crypto.subtle)) return Promise.resolve(false);
    var parts = stored.split("$");
    if (parts[0] === "pbkdf2" && parts.length === 4) {
      var iter = parseInt(parts[1], 10);
      if (!isFinite(iter) || iter < 1) return Promise.resolve(false);
      var salt;
      try { salt = pinUnb64(parts[2]); } catch (e) { return Promise.resolve(false); }
      return crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]).then(function (key) {
        return crypto.subtle.deriveBits({ name: "PBKDF2", salt: salt, iterations: iter, hash: "SHA-256" }, key, 256);
      }).then(function (bits) {
        var got = pinB64(new Uint8Array(bits)), want = parts[3], diff = got.length ^ want.length, i;
        for (i = 0; i < got.length && i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
        return diff === 0;
      }).catch(function () { return false; });
    }
    return sha256Hex(pin).then(function (h) { return h === stored; }).catch(function () { return false; });
  }
  function renderLock() {
    $("pd-app").innerHTML =
      '<div class="pd-lock"><h1>' + esc(S("web_local_locked", "Appka je zamknutá")) + "</h1>" +
      '<p class="hint">' + esc(S("lock_unlock_hint", "")) + "</p>" +
      '<input id="pd-lock-input" type="password" inputmode="numeric" autocomplete="off" maxlength="64" placeholder="' + esc(S("web_pin_placeholder", "PIN")) + '">' +
      '<div class="pd-lock-msg" id="pd-lock-msg"></div>' +
      '<button id="pd-lock-btn" class="btn" type="button">' + esc(S("web_local_unlock", "Odomknúť")) + "</button></div>";
    var input = $("pd-lock-input");
    var lockAttempts = 0;
    function go() {
      var btn = $("pd-lock-btn");
      if (btn && btn.disabled) return;
      var pin = input.value || "";
      verifyPin(pin, state.lock.hash).then(function (ok) {
        if (ok) {
          locked = false;
          input.value = "";
          var done = function () {
            render();
            // Odomknutá appka dobehnú startupové dialógy (novinky sa zamknutému
            // užívateľovi inak nikdy neukážu).
            startupDialogs();
          };
          if (/^pbkdf2\$/.test(state.lock.hash || "")) { done(); return; }
          // Legacy SHA-256 hash: PIN je práve overený, prepíš na PBKDF2.
          hashPin(pin).then(function (h) { state.lock.hash = h; return saveState(); }).then(done).catch(done);
        }
        else {
          // Backoff: opakovaný brute-force má cenu len pri okamžitých pokusoch.
          lockAttempts++;
          var delay = Math.min(30000, 1000 * Math.pow(2, lockAttempts - 1));
          input.disabled = true;
          if (btn) btn.disabled = true;
          $("pd-lock-msg").textContent = S("lock_wrong_secret", "");
          setTimeout(function () { input.disabled = false; if (btn) btn.disabled = false; input.focus(); }, delay);
        }
      });
    }
    $("pd-lock-btn").addEventListener("click", go);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") go(); });
    input.focus();
  }

  // -------------------------------------------------------------- prehľad ---
  function currentMonthKey() {
    if (!ui.monthKey) {
      var now = new Date();
      var ym = PDCalc.monthOf(now, state.settings.monthStartDay || 1);
      ui.monthKey = PDCalc.ymKey(ym);
    }
    return ui.monthKey;
  }
  function monthRangeOf(key) {
    var p = key.split("-");
    var ym = { y: Number(p[0]), m: Number(p[1]) - 1 };
    var day = state.settings.monthStartDay || 1;
    return { from: PDCalc.monthStart(ym, day), to: PDCalc.monthEnd(ym, day), ym: ym };
  }
  function monthLabel(key) {
    var r = monthRangeOf(key);
    function d(x) { return x.getDate() + ". " + (x.getMonth() + 1) + ". " + x.getFullYear(); }
    if (r.from.getDate() === 1 && r.to.getDate() >= 28 && r.to.getMonth() === r.from.getMonth()) {
      try { return r.from.toLocaleDateString(PDI18n.current(), { month: "long", year: "numeric" }); }
      catch (e) { return (r.from.getMonth() + 1) + "/" + r.from.getFullYear(); }
    }
    return d(r.from) + " – " + d(r.to);
  }
  function shiftsInMonth(key) {
    var r = monthRangeOf(key);
    var fromMs = new Date(r.from.getFullYear(), r.from.getMonth(), r.from.getDate(), 0, 0, 0, 0).getTime();
    var toMs = new Date(r.to.getFullYear(), r.to.getMonth(), r.to.getDate(), 23, 59, 59, 999).getTime();
    var rules = lunchRules(), wm = wallMap();
    var list = state.shifts.filter(function (s) { return s.startMs >= fromMs && s.startMs <= toMs; });
    if (ui.empFilter) list = list.filter(function (s) {
      var eid = (s.employerId == null ? 0 : s.employerId);
      return String(eid) === String(ui.empFilter);
    });
    if (ui.tagFilter) list = list.filter(function (s) {
      var ids = shiftTagIds(s).map(String);
      return ids.indexOf(String(ui.tagFilter)) >= 0;
    });
    // Osoby prítomné v mesiaci (pre chipy filtra) — zbierajú sa PRED filtrom
    // osoby, inak by aktívny filter schoval ostatné osoby z chipov.
    var monthPeople = {};
    list.forEach(function (s) { (s.personIds || []).forEach(function (id) { monthPeople[String(id)] = 1; }); });
    if (ui.personFilter) list = list.filter(function (s) {
      var ids = (s.personIds || []).map(String);
      return ids.indexOf(String(ui.personFilter)) >= 0;
    });
    list.sort(function (a, b) { return b.startMs - a.startMs; });
    return { list: list, fromMs: fromMs, toMs: toMs, rules: rules, wm: wm, people: monthPeople };
  }
  function shiftTagIds(sh) {
    var ids = (sh.tagIds || []).slice();
    (sh.segments || []).forEach(function (sg) { ids = ids.concat(sg.tagIds || []); });
    return ids;
  }
  function todayShifts() {
    var now = new Date();
    var s = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
    var e = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0).getTime() - 1; // budúca polnoc, nie +86400 s (DST deň má 23/25 h)
    return state.shifts.filter(function (x) { return x.startMs >= s && x.startMs <= e; }).sort(function (a, b) { return a.startMs - b.startMs; });
  }

  // ------------------------------------------------------------ grafy ---
  // Trend: čisté hodiny za posledných 6 mesiacov (rovnaký monthStartDay).
  function monthNetMinutes(key) {
    var r = monthRangeOf(key);
    var fromMs = new Date(r.from.getFullYear(), r.from.getMonth(), r.from.getDate(), 0, 0, 0, 0).getTime();
    var toMs = new Date(r.to.getFullYear(), r.to.getMonth(), r.to.getDate(), 23, 59, 59, 999).getTime();
    var list = state.shifts.filter(function (s) { return s.startMs >= fromMs && s.startMs <= toMs; });
    if (!list.length) return 0;
    return PDCalc.summarize(enrichAll(list), lunchRules(), wallMap()).netMinutes;
  }
  function trendChartHtml(key, tf) {
    var p = key.split("-");
    var cur = { y: Number(p[0]), m: Number(p[1]) - 1 };
    var months = [];
    for (var i = 5; i >= 0; i--) {
      var ym = PDCalc.ymAdd(cur, -i);
      var k = PDCalc.ymKey(ym);
      months.push({ key: k, min: monthNetMinutes(k) });
    }
    if (!months.some(function (x) { return x.min > 0; })) return "";
    var max = Math.max.apply(null, months.map(function (x) { return x.min; }).concat([1]));
    var W = 360, H = 96, bw = W / months.length;
    var bars = months.map(function (x, i) {
      var h = x.min ? Math.max(3, Math.round(x.min / max * (H - 22))) : 1;
      var y = H - 16 - h;
      var cls = x.key === key ? "bar cur" : "bar";
      var lbl = new Date(Number(x.key.split("-")[0]), Number(x.key.split("-")[1]) - 1, 1);
      var mLabel;
      try { mLabel = lbl.toLocaleDateString(PDI18n.current(), { month: "short" }); }
      catch (e) { mLabel = (lbl.getMonth() + 1) + "."; }
      return '<g><rect class="' + cls + '" x="' + (i * bw + 6) + '" y="' + y + '" width="' + (bw - 12) + '" height="' + h + '" rx="4"><title>' +
        esc(monthLabel(x.key) + " — " + fmtDur(x.min, tf)) + "</title></rect>" +
        '<text x="' + (i * bw + bw / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(mLabel) + "</text></g>";
    }).join("");
    return '<div class="chartwrap"><svg class="chart" viewBox="0 0 ' + W + " " + H + '">' + bars + "</svg></div>";
  }
  // Denný graf pre Súhrn: minúty na začiatočný deň zmeny (krížiace polnoc
  // sa počítajú do dňa štartu, ako všade inde v appke).
  function dailyChartHtml(from, to, list, tf) {
    if (!from || !to) return "";
    var span = Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) -
      Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / 86400000) + 1; // UTC: lokálny rozdiel na DST dni nie je násobok 24 h
    if (span <= 0 || span > 92) return "";
    var m = maps();
    var days = [];
    var idx = {};
    for (var i = 0; i < span; i++) {
      var t = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i).getTime();
      idx[isoDate(new Date(t))] = days.length;
      days.push({ t: t, min: 0 });
    }
    list.forEach(function (s) {
      var k = isoDate(new Date(s.startMs));
      if (idx[k] == null) return;
      days[idx[k]].min += PDCalc.netDuration(s.startMs, s.endMs, PDCalc.lunchRuleFor(m.rules, s.employerId || 0, s.lunchMode || 0), s.breakMinutes || 0,
        (s.segments || []).map(function (sg) { return { startMs: sg.startMs, endMs: sg.endMs }; }), !!m.wm[s.employerId || 0]);
    });
    var max = Math.max.apply(null, days.map(function (x) { return x.min; }).concat([1]));
    var W = Math.max(320, Math.min(760, span * 16)), H = 110, pad = 4;
    var bw = (W - pad * 2) / span;
    var bars = days.map(function (x, i) {
      var h = x.min ? Math.max(2, Math.round(x.min / max * (H - 18))) : 1;
      var dow = new Date(x.t).getDay();
      var cls = (dow === 0 || dow === 6) ? "bar weekend" : "bar";
      var dd = new Date(x.t);
      return '<rect class="' + cls + '" x="' + (pad + i * bw + 1).toFixed(1) + '" y="' + (H - 12 - h) + '" width="' + Math.max(1.5, bw - 2).toFixed(1) + '" height="' + h + '" rx="2"><title>' +
        esc(dd.getDate() + ". " + (dd.getMonth() + 1) + ". — " + fmtDur(x.min, tf)) + "</title></rect>";
    }).join("");
    return '<div class="chartwrap"><svg class="chart" viewBox="0 0 ' + W + " " + H + '">' + bars + "</svg></div>";
  }

  function viewPrehlad() {
    var key = currentMonthKey();
    var data = shiftsInMonth(key);
    var enr = enrichAll(data.list);
    var sum = PDCalc.summarize(enr, data.rules, data.wm);
    var tf = state.settings.timeFormat === "hours_minutes" ? "hours_minutes" : "decimal";
    var html = "";

    // Dnes — rýchla cesta ako na Androide (pridať AJ upraviť dnešnú zmenu).
    var today = todayShifts();
    html += '<section class="card"><h2>' + esc(S("today", "Dnes")) + "</h2>";
    if (!today.length) html += '<p class="hint">' + esc(S("today_no_shift", "")) + "</p>";
    else html += today.map(function (s) { return shiftRowHtml(s); }).join("");
    html += '<div class="row"><a class="btn" href="#nova">' + esc(S("web_add_today_shift", S("web_add_shift", "Pridať zmenu"))) + "</a>";
    if (today.length) html += '<a class="btn outline" href="#upravit/' + esc(today[today.length - 1].id) + '">' + esc(S("web_edit_today_shift", "Upraviť dnešnú")) + "</a>";
    if (state.ongoing) html += '<button class="btn outline" id="pd-stop" type="button">' + esc(S("web_local_stop", "Ukončiť teraz")) + "</button>" +
      '<button class="btn text small" data-cancel-ongoing type="button" title="' + esc(S("web_cancel_ongoing_hint", "Zahodiť prebiehajúcu zmenu bez uloženia.")) + '">' + esc(S("cancel", "Zrušiť")) + "</button>";
    else html += '<button class="btn outline" id="pd-start" type="button">' + esc(S("ongoing_start", "Začať teraz")) + "</button>";
    html += "</div>";
    if (state.ongoing) html += '<p class="hint pd-ongoing-line">' + esc(S("ongoing_in_progress", "")) +
      " · <span class='pd-ongoing-elapsed'>" + esc(fmtDur(Math.floor((Date.now() - state.ongoing.startMs) / 60000), tf)) + "</span>" +
      " · " + esc(hhmm(state.ongoing.startMs)) + "</p>";
    html += "</section>";

    // Android APK: keď je detekovaný Android a appka nie je nainštalovaná,
    // ponukni natívnu verziu (odkaz na GitHub Releases). Karta sa dá skryť —
    // skrytie prežíva reload (localStorage).
    var apkUrl = window.pdApkUrl ? window.pdApkUrl() : null;
    var apkHidden = false;
    try { apkHidden = localStorage.getItem("pd_apk_hidden") === "1"; } catch (e) {}
    if (apkUrl && !(window.pdIsStandalone && window.pdIsStandalone()) && !apkHidden) {
      html += '<section class="card subtle" id="pd-apk-card"><div class="row" style="margin:0;justify-content:space-between;flex-wrap:wrap;gap:8px">' +
        '<span class="hint">' + esc(S("web_apk_hint", "Chceš natívnu appku? Stiahni si Android APK.")) + "</span>" +
        '<span class="row" style="margin:0"><a class="btn outline small" target="_blank" rel="noopener" href="' + esc(apkUrl) + '">' + esc(S("web_apk_button", "Stiahnuť APK")) + '</a>' +
        '<button class="btn text small" id="pd-apk-hide" type="button" title="' + esc(S("web_apk_hide", "Skryť")) + '">✕</button></span></div></section>';
    }

    // Mesačný súhrn.
    html += '<section class="card"><div class="monthnav"><button class="btn text" id="pd-month-prev" type="button">‹</button>' +
      "<b>" + esc(monthLabel(key)) + "</b>" +
      '<button class="btn text" id="pd-month-next" type="button">›</button></div>';
    html += '<div class="sumgrid">' +
      "<div><b>" + esc(fmtDur(sum.netMinutes, tf)) + "</b><br><span class='hint'>" + esc(S("web_worked", "Odpracované")) + "</span></div>" +
      "<div><b>" + sum.shiftCount + "</b><br><span class='hint'>" + esc(S("web_stat_shifts", "Zmeny")) + "</span></div>" +
      "<div><b>" + sum.lunchBreakCount + "</b><br><span class='hint'>" + esc(S("web_lunches", "Obedy")) + "</span></div>" +
      "<div><b>" + sum.breakMinutes + "</b><br><span class='hint'>" + esc(S("web_breaks", "Prestávky")) + "</span></div></div>";

    // Trend — hodiny za posledné mesiace (mini graf).
    var trend = trendChartHtml(key, tf);
    if (trend) html += "<h3>" + esc(S("web_chart_trend", "Trend — posledné mesiace")) + "</h3>" + trend;

    // Odhad podľa značky na úvodnej obrazovke (opt-in, len základ).
    if (state.settings.earningsEnabled && state.settings.earningsTagSummaryHome) {
      var byTag = PDCalc.summarizeByTag(enr, data.rules, lunchWindow(), true, data.wm);
      var earnTag = PDCalc.earningsByTag(byTag, employersById(), state.settings.earningsRate || 0)
        .filter(function (x) { return x.base > 0; });
      if (earnTag.length) {
        html += '<h3>' + esc(S("earnings_tag_summary", "Odhad podľa značky")) + "</h3>";
        html += earnTag.map(function (x) {
          return '<div class="kv"><span>' + esc(x.tag.name) + '</span><b>' + esc(PDCalc.money(x.base)) + "</b></div>";
        }).join("");
        html += '<p class="hint">' + esc(S("earnings_tag_summary_hint", "")) + "</p>";
      } else {
        html += '<h3>' + esc(S("earnings_tag_summary", "Odhad podľa značky")) + "</h3>";
        html += '<p class="hint">' + esc(S("earnings_tag_summary_hint", "Zadaj sadzbu v Nastaveniach → Odhad.")) + "</p>";
      }
    }
    // Odhad celkom — vždy viditeľný blok, keď je odhad zapnutý. Wall-time
    // rešpektuje mapu (rovnaké trvanie ako v súhrne), a blok sa nezobrazuje
    // len pre globalRate — značka/zmena/zamestnávateľ s vlastnou sadzbou ho
    // tiež oprávňujú (EarningsEngine.hasAnyRate).
    if (state.settings.earningsEnabled) {
      var earn = PDCalc.earningsTotals(enr, data.rules, lunchWindow(), employersById(), earningsOpts(), data.wm);
      html += '<h3>' + esc(S("web_earn_estimate", "Odhad")) + "</h3>";
      html += '<div class="kv"><span>' + esc(S("web_earn_estimate", "Odhad")) + " · " + esc(S("web_gross", "brutto")) + "</span><b>" + esc(PDCalc.money(earn.gross)) + "</b></div>";
      if (!PDCalc.hasAnyRate(enr, employersById(), state.settings.earningsRate || 0,
          state.settings.earningsTagRates, state.settings.earningsShiftRates)) {
        html += '<p class="hint">' + esc(S("web_earnings_local_hint", "Zadaj sadzbu v Nastaveniach → Odhad.")) + "</p>";
      }
    }
    // Hint pri vlastnom obede: pravidlá sa použijú aj keď multi-employer UI
    // je vypnuté (prepínač len schová UI), takže hint nesmiie byť vnútri podmienky.
    var ownLunchHint = state.employers.some(function (e) { return e.customLunch; });
    if (ownLunchHint) html += '<p class="hint">' + esc(S("lunch_employer_override_hint", "")) + "</p>";
    // Per-employer totals.
    if (state.settings.multiEmployer) {
      var byEmp = PDCalc.summarizeByEmployer(enr, employersById(), data.rules, data.wm);
      if (byEmp.length > 1 || (byEmp.length === 1 && byEmp[0].employerId !== 0)) {
        html += "<h3>" + esc(S("web_employer_list", "Zamestnávatelia")) + "</h3>";
        html += byEmp.map(function (x) {
          return '<div class="kv"><span>' + esc(x.employerName || S("web_local_none", "žiadny")) + " · " + x.shiftCount + "</span><b>" + esc(fmtDur(x.netMinutes, tf)) + "</b></div>";
        }).join("");
      }
    }
    // Filtre.
    if (state.settings.multiEmployer && state.employers.length) {
      html += '<div class="subhead">' + esc(S("web_filter_employer", "Filter")) + "</div><div class='chips'>";
      html += '<a class="chip' + (!ui.empFilter ? " on" : "") + '" href="#prehlad" data-emp="">' + esc(S("web_all_shifts", "Všetky")) + "</a>";
      html += state.employers.map(function (e) {
        return '<a class="chip' + (String(ui.empFilter) === String(e.id) ? " on" : "") + '" href="#prehlad" data-emp="' + esc(e.id) + '"><span class="dot" style="background:' + esc(e.color || "#1565C0") + '"></span>' + esc(e.name) + "</a>";
      }).join("") + "</div>";
    }
    if (state.tags.filter(function (t) { return !t.archived; }).length) {
      html += '<div class="subhead">' + esc(S("web_tag", "Značka")) + "</div><div class='chips'>";
      html += '<a class="chip' + (!ui.tagFilter ? " on" : "") + '" href="#prehlad" data-tag="">' + esc(S("web_all_shifts", "Všetky")) + "</a>";
      html += state.tags.filter(function (t) { return !t.archived; }).map(function (t) {
        return '<a class="chip' + (String(ui.tagFilter) === String(t.id) ? " on" : "") + '" href="#prehlad" data-tag="' + esc(t.id) + '"><span class="dot" style="background:' + esc(t.color || "#1565C0") + '"></span>' + esc(t.name) + "</a>";
      }).join("") + "</div>";
    }
    // Filter podľa osoby — jedna osoba naraz (ako zamestnávateľ), len osoby
    // prítomné v mesiaci, podľa názvu.
    var pbMap = personsById();
    var peopleList = Object.keys(data.people || {}).map(function (k) { return pbMap[k]; })
      .filter(Boolean)
      .sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base" }); });
    if (peopleList.length) {
      html += '<div class="subhead">' + esc(S("people", "Osoby")) + "</div><div class='chips'>";
      html += '<a class="chip' + (!ui.personFilter ? " on" : "") + '" href="#prehlad" data-person="">' + esc(S("person_all", "Všetky osoby")) + "</a>";
      html += peopleList.map(function (p) {
        return '<a class="chip' + (String(ui.personFilter) === String(p.id) ? " on" : "") + '" href="#prehlad" data-person="' + esc(p.id) + '">' + esc(p.name) + "</a>";
      }).join("") + "</div>";
    }
    html += '<div class="row"><button class="btn text small" id="pd-month-today" type="button">' + esc(S("go_to_current_month", "Aktuálny mesiac")) + "</button></div>";
    html += "</section>";

    // Zoznam (postupne načítavanie — dlhé mesiace nezaseknú scroll).
    html += '<section class="card"><h2>' + esc(S("shift_list", "Záznamy")) + "</h2>";
    if (!data.list.length) html += '<p class="hint">' + esc(S("empty_month", "")) + "</p>";
    else {
      var shown = data.list.slice(0, ui.listLimit);
      html += shown.map(function (s) { return shiftRowHtml(s, data); }).join("");
      if (data.list.length > shown.length) {
        html += '<div class="row"><button class="btn outline small" id="pd-more" type="button">' +
          esc(S("web_show_more", "Zobraziť viac")) + " (" + (data.list.length - shown.length) + ")</button></div>";
      }
    }
    html += "</section>";

    // Pripomienka JSON zálohy (dáta sú len v zariadení) — interval je
    // nastaviteľný (predvolené raz týždenne, 0 = vypnuté), 3.5 = dvakrát
    // do týždňa. Telo povie aj, koľko dní uplynulo od poslednej zálohy.
    var remindDays = Number(state.settings.backupRemindDays);
    if (!isFinite(remindDays) || remindDays < 0) remindDays = 7;
    var lastExp = Number(state.settings.lastExportAt) || 0;
    var snooze = Number(state.settings.backupSnoozeUntil) || 0;
    if (remindDays > 0 && (!lastExp || Date.now() - lastExp > remindDays * 86400000) && Date.now() >= snooze) {
      html += '<section class="card subtle"><div class="row" style="margin:0;justify-content:space-between;flex-wrap:wrap;gap:8px"><span class="hint">' +
        esc(backupRemindBody()) + "</span>" +
        '<button class="btn outline small" id="pd-backup-now" type="button">' + esc(S("web_local_export", "Záloha")) + "</button></div></section>";
    }
    // Obsadenosť úložiska: keď sa stránka blíži ku kvóte, navrhni stiahnutie
    // zálohy (pre archiváciu) a premazanie starých zmien.
    var st2 = ui.storage;
    if (st2 && st2.quota > 0 && st2.usage / st2.quota >= 0.85) {
      var mb = function (b) { return (Math.round(b / 1048576 * 10) / 10) + " MB"; };
      html += '<section class="card subtle"><h2>' + esc(F("web_storage_usage", [mb(st2.usage), mb(st2.quota)], "")) + "</h2>" +
        '<p class="hint">' + esc(S("web_storage_limit_hint", "")) + "</p>" +
        '<div class="row"><button class="btn outline small" id="pd-stor-export" type="button">' + esc(S("web_local_export", "Záloha")) + "</button>" +
        '<a class="btn outline small" href="#suhrn">' + esc(S("web_storage_cleanup", "Premazať staré zmeny")) + "</a></div></section>";
    }
    // Import zmien textom (zbaliteľná záložka, rovnaký štýl ako nastavenia).
    html += shareImportCardHtml();
    return html;
  }

  function fmtDur(min, tf) {
    if (tf === "hours_minutes") return PDCalc.fmtHoursMinutes(min);
    return PDCalc.decimalHours(min, " h");
  }

  function shiftRowHtml(sh, data) {
    var m = maps();
    var enr = enrichShift(sh, m);
    var rules = (data && data.rules) || m.rules, wm = (data && data.wm) || m.wm;
    // Manuálna voľba obedu na zmene prepíše pravidlo (lunchMode 1/2).
    var rule = PDCalc.lunchRuleFor(rules, sh.employerId || 0, enr.lunchMode || 0);
    var net = PDCalc.netDuration(sh.startMs, sh.endMs, rule, sh.breakMinutes || 0,
      (sh.segments || []).map(function (sg) { return { startMs: sg.startMs, endMs: sg.endMs }; }), !!wm[sh.employerId || 0]);
    var tf = state.settings.timeFormat === "hours_minutes" ? "hours_minutes" : "decimal";
    var emp = employerOf(sh.employerId);
    var tagNames = enr.segments.length
      ? enr.segments.reduce(function (a, sg) { return a.concat(sg.tags); }, []).filter(function (t, i, arr) { return arr.indexOf(t) === i; })
      : enr.tags;
    var d = new Date(sh.startMs);
    var dateStr = d.getDate() + ". " + (d.getMonth() + 1) + ". " + d.getFullYear();
    // Obedová prestávka: zmena presahuje prah (lunchBreakCount pravidlo)
    // → pri prestávke sa povie, či je to obed (WorkTimeCalc štetec).
    var worked = PDCalc.workDuration({ startMs: sh.startMs, endMs: sh.endMs }, sh.segments || [], !!wm[sh.employerId || 0]);
    var isLunch = (sh.breakMinutes || 0) > 0 && worked > (rule.thresholdMinutes || 0);
    // Automatický odpočet obedu (30 min po prekročení prahu) — v zozname
    // doteraz neviditeľný: čistý čas bol menší než Od–Do bez vysvetlenia.
    var lunchDed = PDCalc.lunchDeduction(sh.startMs, sh.endMs, rule, sh.segments || [], !!wm[sh.employerId || 0]);
    var h = '<article class="shift"><div class="shift-main">' +
      '<div class="shift-date">' + esc(dateStr) + " " + esc(hhmm(sh.startMs)) + "–" + esc(hhmm(sh.endMs)) + "</div>" +
      '<div class="shift-dur"><b>' + esc(fmtDur(net, tf)) + "</b>" +
      (sh.breakMinutes ? " · " + (sh.breakMinutes || 0) + " min " + esc(S("web_local_break", "Prestávka")) +
        (isLunch ? " (" + esc(S("web_lunch_break", "obedová prestávka")) + ")" : "") : "") +
      (lunchDed > 0 ? " · " + esc(F("web_lunch_deducted", [fmtDur(lunchDed, tf)], "Obed odpočítaný (%1$s)")) : "") +
      (emp ? " · " + esc(emp.name) : "") +
      ((sh.latitude != null && sh.longitude != null) ? " · " + esc(S("web_local_location", "Poloha")) : "") +
      (enr.people.length ? " · " + esc(enr.people.map(function (p) { return p.name; }).join(", ")) : "") +
      (sh.retroactive ? " · *" : "") + "</div>";
    if (sh.notes) h += '<div class="shift-note">' + esc(sh.notes) + "</div>";
    if (sh.segments && sh.segments.length) {
      h += '<div class="hint">' + sh.segments.map(function (sg) {
        return esc(hhmm(sg.startMs)) + "–" + esc(hhmm(sg.endMs));
      }).join("; ") + "</div>";
    }
    if (tagNames.length) h += '<div class="shift-tags">' + tagNames.map(function (t) {
      return '<span class="tag"><span class="dot" style="background:' + esc(t.color || "#1565C0") + '"></span> ' + esc(t.name) + "</span>";
    }).join("") + "</div>";
    h += '</div><div class="shift-actions"><a class="btn text small" href="#upravit/' + esc(sh.id) + '">' + esc(S("web_local_edit", "Upraviť")) + "</a>" +
      '<button class="btn text small" data-share="' + esc(sh.id) + '" type="button">' + esc(S("share", "Zdieľať")) + "</button>" +
      '<button class="btn text small danger" data-del="' + esc(sh.id) + '" type="button">' + esc(S("web_local_delete", "Zmazať")) + "</button></div></article>";
    return h;
  }

  var ongoingTimer = null;
  function bindPrehlad() {
    var pm = $("pd-month-prev"), nm = $("pd-month-next"), td = $("pd-month-today");
    function shiftMonth(d) {
      var p = currentMonthKey().split("-");
      var ym = { y: Number(p[0]), m: Number(p[1]) - 1 };
      var n = PDCalc.ymAdd(ym, d);
      ui.monthKey = PDCalc.ymKey(n);
      ui.listLimit = 30;
      render();
    }
    if (pm) pm.addEventListener("click", function () { shiftMonth(-1); });
    if (nm) nm.addEventListener("click", function () { shiftMonth(1); });
    if (td) td.addEventListener("click", function () {
      var now = new Date();
      ui.monthKey = PDCalc.ymKey(PDCalc.monthOf(now, state.settings.monthStartDay || 1));
      ui.listLimit = 30;
      render();
    });
    var more = $("pd-more");
    if (more) more.addEventListener("click", function () { ui.listLimit += 30; render(); });
    var bk = $("pd-backup-now");
    if (bk) bk.addEventListener("click", exportJson);
    var se = $("pd-stor-export");
    if (se) se.addEventListener("click", exportJson);
    // Import zmien z textu (hlavička + Base64, ako Android/desktop).
    // Pri načítaní sa postaví mapa značiek: každá značka z balíka dostane
    // voľbu „pridať ako novú“ (keď neexistuje), „spáriť s existujúcou“
    // (predvolené, keď sa nájde podľa názvu) alebo „vynechať“.
    var sl = $("pd-share-load");
    if (sl) sl.addEventListener("click", function () {
      var text = ($("pd-share-text").value || "");
      startShareImport(text);
    });
    document.querySelectorAll(".pd-share-sel").forEach(function (c) {
      c.addEventListener("change", function () {
        var si = ui.shareImport;
        if (!si) return;
        si.selected[Number(c.getAttribute("data-idx"))] = c.checked;
        render();
      });
    });
    // Mapovanie značiek: selecty menia len uloženú voľbu — render nie je
    // potrebný (nic ine na voľbe nezávisí) a re-render by užívateľovi skolísal
    // fokus aj rozbalený select.
    document.querySelectorAll(".pd-tagmap").forEach(function (sel) {
      sel.addEventListener("change", function () {
        var si = ui.shareImport;
        if (!si) return;
        var k = sel.getAttribute("data-name");
        var c = si.tagChoices[k];
        if (!c) return;
        var v = sel.value || "add";
        if (v === "add") { c.mode = "add"; c.tagId = null; }
        else if (v === "skip") { c.mode = "skip"; c.tagId = null; }
        else { c.mode = "map"; c.tagId = v.slice("map:".length); }
      });
    });
    var si2 = $("pd-share-import");
    if (si2) si2.addEventListener("click", function () {
      var si = ui.shareImport;
      if (!si) return;
      var chosen = si.shifts.filter(function (s, i) { return si.selected[i]; });
      if (!chosen.length) return;
      var added = importSharedShifts(chosen, si.tagChoices || {});
      ui.shareImport = null;
      saveState().then(function () { render(); toast(F("import_done", [added], "")); });
    });
    document.querySelectorAll("[data-share]").forEach(function (b) {
      b.addEventListener("click", function () { shareShift(b.getAttribute("data-share")); });
    });
    var ah = $("pd-apk-hide");
    if (ah) ah.addEventListener("click", function () {
      try { localStorage.setItem("pd_apk_hidden", "1"); } catch (e) {}
      render();
    });
    document.querySelectorAll("[data-emp]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        ui.empFilter = a.getAttribute("data-emp") || "";
        ui.listLimit = 30;
        render();
      });
    });
    document.querySelectorAll("[data-tag]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        ui.tagFilter = a.getAttribute("data-tag") || "";
        ui.listLimit = 30;
        render();
      });
    });
    document.querySelectorAll("[data-person]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        ui.personFilter = a.getAttribute("data-person") || "";
        ui.listLimit = 30;
        render();
      });
    });
    document.querySelectorAll("[data-del]").forEach(function (b) {
      b.addEventListener("click", function () { deleteShift(b.getAttribute("data-del")); });
    });
    // Živý čas prebiehajúcej zmeny — tiká len kým je element na stránke.
    if (ongoingTimer) { clearInterval(ongoingTimer); ongoingTimer = null; }
    var el = document.querySelector(".pd-ongoing-elapsed");
    if (el && state.ongoing) {
      ongoingTimer = setInterval(function () {
        var e2 = document.querySelector(".pd-ongoing-elapsed");
        if (!e2 || !state.ongoing) { clearInterval(ongoingTimer); ongoingTimer = null; return; }
        var min = Math.floor((Date.now() - state.ongoing.startMs) / 60000);
        e2.textContent = fmtDur(min, state.settings.timeFormat === "hours_minutes" ? "hours_minutes" : "decimal");
      }, 30000);
    }
    bindOngoingButtons();
  }

  function deleteShift(id) {
    var idx = -1;
    var sh = null;
    for (var i = 0; i < state.shifts.length; i++) {
      if (String(state.shifts[i].id) === String(id)) { idx = i; sh = state.shifts[i]; break; }
    }
    if (!sh) return;
    state.shifts.splice(idx, 1);
    saveState().then(render);
    undoToast(S("web_shift_deleted", "Zmena zmazaná."), function () {
      state.shifts.splice(Math.min(idx, state.shifts.length), 0, sh);
      saveState().then(render);
    });
  }

  function bindOngoingButtons() {
    var st = $("pd-start"), sp = $("pd-stop");
    if (st) st.addEventListener("click", startOngoing);
    if (sp) sp.addEventListener("click", stopOngoing);
    var c = document.querySelector("[data-cancel-ongoing]");
    if (c) c.addEventListener("click", function () {
      state.ongoing = null; saveState().then(render); clearOngoingNotif();
    });
  }
  function bindOngoingActions() {
    // po renderi: ak je PD_NOTIFICATION_URL mimo, nič.
  }
  function startOngoing() {
    preserveFormState();
    var empId = defaultEmployerId() || null;
    var now = roundNow(new Date(), empId);
    state.ongoing = { startMs: now.getTime(), employerId: empId, note: "" };
    saveState().then(render);
    var n = window.pdNotify ? window.pdNotify.settings() : { ongoing: false };
    if (n.ongoing) {
      if (window.pdShowOngoing) window.pdShowOngoing({ title: S("ongoing_in_progress", ""), body: hhmm(state.ongoing.startMs), url: "./#prehlad" });
      if (window.pdSetBadge) window.pdSetBadge(1);
    }
  }
  function stopOngoing() {
    preserveFormState();
    if (!state.ongoing) return;
    // Konečná podobne ako štart cez pravidlo zamestnávateľa (Android
    // OngoingShift stopper: maxOf(roundedNow, start + 60 s)).
    var rounded = roundNow(new Date(), state.ongoing.employerId || null);
    var nowMs = Math.max(rounded.getTime(), state.ongoing.startMs + 60000);
    var sh = { id: uid(), startMs: state.ongoing.startMs, endMs: nowMs,
      notes: state.ongoing.note || "", breakMinutes: 0, employerId: state.ongoing.employerId || 0,
      tagIds: [], personIds: [], latitude: null, longitude: null, rate: 0, retroactive: false,
      createdAt: Date.now(), updatedAt: Date.now(), segments: [] };
    if (sh.endMs <= sh.startMs) sh.endMs = sh.startMs + 60000;
    state.shifts.push(sh);
    state.ongoing = null;
    saveState().then(render);
    clearOngoingNotif();
    var n = window.pdNotify ? window.pdNotify.settings() : {};
    if (n.endEnabled && window.pdShowNotification) {
      var net = PDCalc.netDuration(sh.startMs, sh.endMs, lunchRules().get(sh.employerId || 0), 0, [], !!wallMap()[sh.employerId || 0]);
      var tfe = state.settings.timeFormat === "hours_minutes" ? "hours_minutes" : "decimal";
      window.pdShowNotification(S("ongoing_done_today", ""), { body: fmtDur(net, tfe), tag: "pd-shift-end", url: "./#prehlad" });
    }
  }
  function clearOngoingNotif() { if (window.pdClearOngoing) window.pdClearOngoing(); }

  window.pdOnNotificationAction = function (action) {
    if (action === "start" && !state.ongoing) startOngoing();
    if (action === "stop" && state.ongoing) stopOngoing();
    if (action === "add") { location.hash = "#nova"; }
  };

  // Návrat online / background sync len prekreslí; rozpísaný formulár ani
  // fokus sa nesmú stratiť, preto najprv preserveFormState() (render sám
  // innerHTML prepisuje).
  window.pdOnOfflineSync = function () { preserveFormState(); render(); };

  // -------------------------------------------------------------- editor ---
  // Poloha v aplikácii zariadenia (uložený bod): Androidovi geo: URI, iOS-u
  // Apple Maps (https odkaz otvorí appku Mapy). Ostatné platformy dostanú geo:
  // — desktop si ho aj tak otvorí len ak má asociáciu.
  function openInAppHref(lat, lon) {
    var q = lat + "," + lon;
    var ua = navigator.userAgent || "";
    var ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (ios) return "https://maps.apple.com/?ll=" + encodeURIComponent(q) + "&amp;q=" + encodeURIComponent(q);
    return "geo:" + q + "?q=" + q;
  }

  // ------------------------------------------------ zdieľanie textom ---
  // Rovnaký formát ako Android/desktop (ShiftShare.kt): hlavička
  // PRACOVNADOBA-SHARE1 + Base64URL telo JSON po riadkoch do 96 znakov.
  var SHARE_HEADER = "PRACOVNADOBA-SHARE1";
  function b64urlEncode(str) {
    var bytes = new TextEncoder().encode(str), bin = "";
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
    }
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlDecode(text) {
    var b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function sharedShiftOf(sh) {
    var enr = enrichShift(sh, maps());
    var emp = employerOf(sh.employerId);
    return { start: sh.startMs, end: sh.endMs, notes: sh.notes || "", retroactive: !!sh.retroactive,
      breakMinutes: sh.breakMinutes || 0,
      latitude: sh.latitude == null ? null : sh.latitude, longitude: sh.longitude == null ? null : sh.longitude,
      employer: emp ? ((emp.name || "").trim() || null) : null,
      // Značky značia riadok zmeny; pri delených idú na úseky (ShiftShare.toSharedShift).
      tags: enr.segments.length ? [] : enr.tags.map(function (t) { return t.name; }),
      segments: enr.segments.map(function (sg) {
        return { start: sg.startMs, end: sg.endMs, notes: sg.notes || "",
          lunchMinutes: sg.lunchMinutes, breakMinutes: sg.breakMinutes,
          latitude: sg.latitude == null ? null : sg.latitude, longitude: sg.longitude == null ? null : sg.longitude,
          tags: sg.tags.map(function (t) { return t.name; }) };
      }) };
  }
  function shareEncode(shifts) {
    var body = b64urlEncode(JSON.stringify({ v: 1, shifts: shifts }));
    var lines = body.match(/.{1,96}/g) || [];
    return ([SHARE_HEADER]).concat(lines).join("\r\n");
  }
  // --- Odkaz bez účtu ------------------------------------------------------
  // Obsah cestuje v URL frágmente (#zmeny=<Base64URL tela>), takže nič nie
  // je na serveri a odkaz sa dá vytvoriť aj bez synchronizácie. Dočasnosť
  // je v balíku (`exp`) — import ju odmietne, keď uplynie. Prijímateľ je
  // táto istá PWA (linkBase = vlastná adresa), takže funguje aj v podceste.
  var LINK_TTL_DAYS = 7;
  // QR zdieľanie je **zatiaľ deaktivované**: balík so smenami býva dlhý,
  // takže matica je často stovky modulov a neskenuje sa spoľahlivo. Zapne
  // sa spolu s ShiftShareLink.QR_ENABLED v :shared.
  var QR_ENABLED = false;
  var LINK_FRAGMENT_MARK = "zmeny";
  var LINK_KEY_MARK = "k";
  var LINK_ENVELOPE_HEADER = "PRACOVNADOBA-LINK1";
  function linkEncode(shifts) {
    return b64urlEncode(JSON.stringify({ v: 1, shifts: shifts, exp: Date.now() + LINK_TTL_DAYS * 86400000 }));
  }
  function linkBase() { return location.origin + location.pathname; }
  function buildOfflineLink(shifts) {
    return linkBase() + "#" + LINK_FRAGMENT_MARK + "=" + linkEncode(shifts);
  }
  // Hodnota za #<mark>= do konca riadku alebo & (rezerva pre ďalšie parametre).
  function linkMarkValue(text, mark) {
    var at = String(text || "").indexOf("#" + mark + "=");
    if (at < 0) return null;
    var rest = text.substring(at + mark.length + 2);
    var end = rest.search(/[&\r\n]/);
    var value = (end < 0 ? rest : rest.substring(0, end)).trim();
    return value || null;
  }
  /** Surové bajty Base64URL textu (opak b64urlEncode bez UTF dekódovania). */
  function b64urlBytes(text) {
    var b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  /**
   * Rozšifruje obálku (PRACOVNADOBA-LINK1 + Base64URL IV‖AES-GCM telo)
   * kľúčom z tokenu #k= — WebCrypto, rovnaký tvar ako ShiftShareLink na
   * Androide/desktope. Služba ani ktokoľvek medzi kľúč nevidia (frágment
   * prehliadač neposiela). Chyba = reject.
   */
  function decryptEnvelope(envelopeText, keyToken) {
    var text = String(envelopeText || "").replace(/\s+/g, "");
    var at = text.indexOf(LINK_ENVELOPE_HEADER);
    if (at < 0 || !keyToken) return Promise.reject(new Error("no envelope"));
    var blob = b64urlBytes(text.substring(at + LINK_ENVELOPE_HEADER.length));
    if (blob.length <= 12) return Promise.reject(new Error("bad blob"));
    var rawKey = b64urlBytes(keyToken);
    return crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"])
      .then(function (key) {
        return crypto.subtle.decrypt({ name: "AES-GCM", iv: blob.subarray(0, 12) }, key, blob.subarray(12));
      })
      .then(function (plain) { return new TextDecoder().decode(plain); });
  }
  // Surové bajty → Base64URL token (kľúč do frágmentu #k=).
  function bytesToB64url(bytes) {
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  /**
   * Šifrovanie pre paste službu (opačná strana [decryptEnvelope]): nový
   * AES-256 kľúč + náhodný IV, obálka v rovnakom tvare ako Android/desktop
   * (hlavička + Base64URL IV‖telo po riadkoch do 96 znakov).
   */
  function encryptEnvelope(jsonText) {
    return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"])
      .then(function (key) {
        var iv = crypto.getRandomValues(new Uint8Array(12));
        return Promise.all([
          key,
          crypto.subtle.exportKey("raw", key),
          crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, new TextEncoder().encode(jsonText)),
        ]).then(function (all) {
          var iv2 = iv, ct = new Uint8Array(all[2]);
          var blob = new Uint8Array(iv2.length + ct.length);
          blob.set(iv2, 0); blob.set(ct, iv2.length);
          var lines = bytesToB64url(blob).match(/.{1,96}/g) || [];
          return { envelope: ([LINK_ENVELOPE_HEADER]).concat(lines).join("\r\n"), keyRaw: new Uint8Array(all[1]) };
        });
      });
  }
  // Paste služby pre šifrovaný odkaz (mirror :shared PasteServices):
  // dpaste.com API v2 — form-urlencoded, expiry_days 1–365, odpoveď = URL;
  // raw čítanie je <id>.txt (CORS echo-uje Origin, takže funguje z PWA).
  var PASTE_SERVICES = [
    { id: "dpaste", label: "dpaste.com", host: "dpaste.com", maxTtl: 365,
      uploadUrl: "https://dpaste.com/api/v2/" },
  ];
  function pasteServiceById(id) {
    return PASTE_SERVICES.find(function (s) { return s.id === id; }) || PASTE_SERVICES[0];
  }
  function pasteUpload(service, envelope, ttlDays) {
    var body = new URLSearchParams();
    body.set("content", envelope);
    body.set("expiry_days", String(Math.max(1, Math.min(service.maxTtl, ttlDays))));
    return fetch(service.uploadUrl, { method: "POST", body: body }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.text();
    }).then(function (text) {
      var url = String(text).trim().split(/\r?\n/)[0].trim();
      if (!/^https?:\/\//i.test(url)) throw new Error("no url");
      return url;
    });
  }
  /**
   * Šifrovaný odkaz: balík (smeny + exp) → AES-256-GCM → upload na službu
   * → link s kľúčom vo frágmente. Služba vidí len náhodné bajty.
   */
  function createPasteLink(shared, service) {
    var json = JSON.stringify({ v: 1, shifts: shared, exp: Date.now() + LINK_TTL_DAYS * 86400000 });
    return encryptEnvelope(json).then(function (enc) {
      return pasteUpload(service, enc.envelope, LINK_TTL_DAYS).then(function (url) {
        return url.trimEnd("/") + "#k=" + bytesToB64url(enc.keyRaw);
      });
    });
  }
  /**
   * Raw URL ciphertextu: frágment sa odoberie a dpaste.com dáva obsah ako
   * `<id>.txt` (HTML stránka by rozšírenie rozhasil — telo je v texte).
   */
  function pasteRawUrl(url) {
    var u = String(url).trim(), at = u.indexOf("#");
    if (at >= 0) u = u.substring(0, at);
    if (/^https:\/\/dpaste\.com\//i.test(u) && !/\.txt$/i.test(u)) u += ".txt";
    return u;
  }
  /** SSRF stráž ako v Kotlin PasteServices.download: fetch smie len na
   *  presný host známej paste služby (HTTPS). Inak by vložený odkaz
   *  mohol ticho búchať do LAN/localhost služieb používateľa. */
  function pasteHostAllowed(url) {
    try {
      var u = new URL(String(url));
      return u.protocol === "https:" && PASTE_SERVICES.some(function (sv) { return u.hostname === sv.host; });
    } catch (e) { return false; }
  }
  /**
   * Dialóg šifrovaného odkazu: výber služby (zapamätaný), **povinný súhlas**
   * s odoslaním tretej strane (smeny sú osobné údaje) a vytvorenie —
   * šifrovanie aj upload sú async; tlačidlo počas behu blokuje. Hotový
   * link ostáva v dialógu a ide cez [shareOut] (navigator.share/schránka).
   */
  function showPasteDialog(shared) {
    var expiresAt = Date.now() + LINK_TTL_DAYS * 86400000;
    var expDate = new Date(expiresAt);
    var expStr = expDate.getDate() + ". " + (expDate.getMonth() + 1) + ". " + expDate.getFullYear();
    var remembered = "";
    try { remembered = localStorage.getItem("pd_paste_service") || ""; } catch (e) {}
    var wrap = document.createElement("div");
    wrap.className = "pd-backup-overlay";
    var radios = PASTE_SERVICES.map(function (s) {
      return '<label class="check"><input type="radio" name="pd-paste-svc" value="' + esc(s.id) + '"' +
        (s.id === pasteServiceById(remembered).id ? " checked" : "") + "> " + esc(s.label) + "</label>";
    }).join("");
    wrap.innerHTML = '<div class="pd-backup-card" role="dialog" aria-modal="true" aria-label="' + esc(S("share_paste", "")) + '">' +
      "<h3>" + esc(S("share_paste", "Šifrovaný odkaz (služba poznámok)")) + "</h3>" +
      '<p class="hint">' + esc(F("share_paste_hint", [pasteServiceById(remembered).label, expStr], "")) + "</p>" +
      radios +
      '<label class="check"><input type="checkbox" id="pd-paste-consent"> ' + esc(S("share_paste_consent", "")) + "</label>" +
      '<div class="row end" style="margin-top:12px">' +
      '<button class="btn text small" id="pd-paste-close" type="button">' + esc(S("close", "Zavrieť")) + "</button>" +
      '<button class="btn" id="pd-paste-create" type="button" disabled>' + esc(S("share_paste", "")) + "</button></div></div>";
    document.body.appendChild(wrap);
    function close() { wrap.remove(); }
    var consent = wrap.querySelector("#pd-paste-consent");
    var create = wrap.querySelector("#pd-paste-create");
    function chosenService() {
      var sel = wrap.querySelector('input[name="pd-paste-svc"]:checked');
      return pasteServiceById(sel ? sel.value : "");
    }
    function refreshHint() {
      var hint = wrap.querySelector("p.hint");
      hint.textContent = F("share_paste_hint", [chosenService().label, expStr], "");
    }
    consent.addEventListener("change", function () { create.disabled = !consent.checked; });
    wrap.querySelectorAll('input[name="pd-paste-svc"]').forEach(function (r) {
      r.addEventListener("change", function () {
        try { localStorage.setItem("pd_paste_service", r.value); } catch (e) {}
        refreshHint();
      });
    });
    wrap.addEventListener("click", function (ev) { if (ev.target === wrap) close(); });
    wrap.querySelector("#pd-paste-close").addEventListener("click", close);
    create.addEventListener("click", function () {
      create.disabled = true;
      createPasteLink(shared, chosenService())
        .then(function (link) {
          // Odkaz ostáva viditeľný v dialógu (parita Android/desktop):
          // upload trvá, takže transient activation pre navigator.share
          // medzitým vyprší a Firefox/Android navyše `text` ignoruje —
          // spoliehanie sa len na share/clipboard by odkaz zahodilo.
          // Tlačidlá Zdieľať/Kopírovať majú vlastný čerstvý tap.
          var card = wrap.querySelector(".pd-backup-card");
          card.innerHTML = "<h3>" + esc(S("share_paste", "Šifrovaný odkaz (služba poznámok)")) + "</h3>" +
            '<p class="hint">' + esc(F("share_paste_hint", [chosenService().label, expStr], "")) + "</p>" +
            '<label class="field"><span>' + esc(S("share_paste", "")) + "</span>" +
            '<textarea id="pd-paste-link" readonly rows="3">' + esc(link) + "</textarea></label>" +
            '<div class="row end" style="margin-top:12px">' +
            '<button class="btn text small" id="pd-paste-close2" type="button">' + esc(S("close", "Zavrieť")) + "</button>" +
            '<button class="btn outline small" id="pd-paste-copy" type="button">' + esc(S("web_copy", "Kopírovať")) + "</button>" +
            '<button class="btn small" id="pd-paste-share" type="button">' + esc(S("share", "Zdieľať")) + "</button></div>";
          wrap.querySelector("#pd-paste-close2").addEventListener("click", close);
          wrap.querySelector("#pd-paste-copy").addEventListener("click", function () {
            var ta = wrap.querySelector("#pd-paste-link");
            if (navigator.clipboard) {
              navigator.clipboard.writeText(link).then(function () { toast(S("share_paste_done", "Šifrovaný odkaz skopírovaný do schránky")); })
                .catch(function () { if (ta) { ta.focus(); ta.select(); } });
            } else if (ta) { ta.focus(); ta.select(); }
          });
          wrap.querySelector("#pd-paste-share").addEventListener("click", function () { shareOut(link, link); });
          shareOut(link, link);
        })
        .catch(function () {
          create.disabled = false;
          toast(S("share_paste_failed", "Odoslanie na službu sa nepodarilo."));
        });
    });
  }
  /** Import paste URL: doťah ciphertextu + dešifrovanie → hotový balík. */
  function pasteImport(url) {
    if (!pasteHostAllowed(url)) { toast(S("share_paste_failed", "Odoslanie na službu sa nepodarilo.")); return; }
    fetch(pasteRawUrl(url), { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.text();
      })
      .then(function (body) { return decryptEnvelope(body, linkMarkValue(url, LINK_KEY_MARK)); })
      .then(function (json) { startShareImport(json); })
      .catch(function () { toast(S("share_paste_failed", "Odoslanie na službu sa nepodarilo.")); });
  }
  // Nový tvar: balík sa číta raz (hlavička, JSON, frágment) — parse aj
  // hláška vypršania čerpajú z rovnakého dekódovania.
  function shareBodyOf(text) {
    text = String(text || "");
    var fragment = linkMarkValue(text, LINK_FRAGMENT_MARK);
    if (fragment) {
      try { return JSON.parse(b64urlDecode(fragment)); } catch (e) { return null; }
    }
    if (text.indexOf(SHARE_HEADER) >= 0) {
      var b = text.substring(text.indexOf(SHARE_HEADER) + SHARE_HEADER.length).replace(/[\r\n\s]+/g, "");
      if (!b) return null;
      try { return JSON.parse(b64urlDecode(b)); } catch (e) { return null; }
    }
    if (text.trim().indexOf("{") === 0) {
      try { return JSON.parse(text); } catch (e) { return null; }
    }
    return null;
  }
  function expiredBodyOf(body) { return !!body && body.exp > 0 && body.exp <= Date.now(); }
  function validShiftsOf(body) {
    if (!body || !Array.isArray(body.shifts)) return null;
    // Strop na surovom zozname, prísne číselné typy (isFinite("123") by
    // reťazec pustil — kotlinx dekodér ho odmietne). Parita: ShiftShare.parse.
    if (body.shifts.length > 10000) return null;
    var list = body.shifts.filter(function (s) { return s && typeof s === "object" && typeof s.start === "number" && typeof s.end === "number" && isFinite(s.start) && isFinite(s.end) && s.end > s.start; });
    return list.length ? list : null;
  }
  function shareParse(text) {
    // Rozsah ako ShiftShare.parse: prázdny balík aj desaťtisíce zmien = omylom.
    return validShiftsOf(shareBodyOf(text));
  }
  /**
   * Jednotný vstup importu: zdieľací text, odkaz s frágmentom, aj (async)
   * paste URL s kľúčom. Náhľad aj značkové voľby sú rovnaké ako pri
   * importe textu — nič sa nepíše bez potvrdenia.
   */
  function startShareImport(text) {
    var body = shareBodyOf(text);
    if (!body && String(text).indexOf(LINK_ENVELOPE_HEADER) >= 0 && linkMarkValue(text, LINK_KEY_MARK)) {
      // Skopírovaná šifrovaná obálka (napr. z raw stránky paste služby):
      // dešifruj a pokračuj ako obyčajný balík (Kotlin sharedFromText).
      decryptEnvelope(text, linkMarkValue(text, LINK_KEY_MARK)).then(function (json) {
        if (json) startShareImport(json);
        else toast(S("import_invalid", ""));
      }).catch(function () { toast(S("import_invalid", "")); });
      return;
    }
    if (!body) {
      // Paste URL bez obsahu v texte: ciphertext sa doťahuje fetchom
      // (kľúč zostáva v frágmente, prehliadač ho serveru nepošle).
      if (linkMarkValue(text, LINK_KEY_MARK) && /^https?:\/\//i.test(String(text).trim())) {
        pasteImport(String(text).trim());
        return;
      }
      if (expiredShareText(text)) { toast(S("import_expired", "Zdieľanie už vypršalo.")); return; }
      toast(S("import_invalid", "")); return;
    }
    if (expiredBodyOf(body)) { toast(S("import_expired", "Zdieľanie už vypršalo.")); return; }
    var parsed = validShiftsOf(body);
    if (!parsed) { toast(S("import_invalid", "")); return; }
    ui.shareImport = { shifts: parsed, selected: parsed.map(function () { return true; }),
      tagChoices: importTagChoices(parsed) };
    render();
  }
  // Hláška vypršania pre text bez čitateľného tela (hlavičkový tvar alebo
  // šifrovaný tvar, ktorý sa synchronne nečíta) — rovnaké pravidlá ako
  // ShiftShareLink.isExpiredText.
  function expiredShareText(text) {
    var body = shareBodyOf(text);
    if (body) return expiredBodyOf(body);
    return false;
  }
  // QR kód: matica z qrcode-generator (MIT, vendornutá) na plátno —
  // rovnaký obsah ako Android/desktop (QR kód odkazu alebo textu).
  function drawQr(canvas, content) {
    var qr;
    try {
      qr = qrcode(0, "M");
      qr.addData(content, "Byte");
      qr.make();
    } catch (e) { return false; }
    var n = qr.getModuleCount(), border = 2, cell = 8;
    canvas.width = (n + border * 2) * cell;
    canvas.height = (n + border * 2) * cell;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = getComputedStyle(document.body).color || "#000";
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (qr.isDark(r, c)) ctx.fillRect((c + border) * cell, (r + border) * cell, cell, cell);
      }
    }
    return true;
  }
  function showQrDialog(title, content) {
    var wrap = document.createElement("div");
    wrap.className = "pd-backup-overlay";
    wrap.innerHTML = '<div class="pd-backup-card" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      "<h3>" + esc(title) + "</h3>" +
      '<p class="hint">' + esc(S("share_qr_hint", "Adresát naskenuje kamerou.")) + "</p>" +
      '<canvas id="pd-qr-canvas" style="width:256px;max-width:100%"></canvas>' +
      '<div class="row end" style="margin-top:12px"><button class="btn text small" id="pd-qr-close" type="button">' +
      esc(S("close", "Zavrieť")) + "</button></div></div>";
    document.body.appendChild(wrap);
    function close() { wrap.remove(); }
    if (!drawQr(wrap.querySelector("#pd-qr-canvas"), content)) {
      close();
      toast(S("share_qr_too_long", "Obsah je príliš dlhý na QR kód."));
      return;
    }
    wrap.addEventListener("click", function (ev) { if (ev.target === wrap) close(); });
    wrap.querySelector("#pd-qr-close").addEventListener("click", close);
  }
  function shareOut(text, url) {
    // Odkaz ide v `url`, nie len v `text`: Firefox/Android 156+ title/text
    // pri navigator.share ignoruje a zdieľa len url (inak príde URL
    // aktuálnej stránky bez frágmentu #k=/#zmeny=). Textové zdieľanie
    // ostáva text-only.
    var data = url ? { title: S("app_name", "Pracovná doba"), url: url }
      : { title: S("app_name", "Pracovná doba"), text: text };
    function copyFallback() {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(function () { toast(S("share_text_shared", "Zdieľaný text skopírovaný do schránky")); })
          .catch(function () { toast(S("web_local_error", "Chyba")); });
      } else toast(text);
    }
    var canShare = true;
    try { canShare = !navigator.canShare || navigator.canShare(data); } catch (e) { canShare = true; }
    if (navigator.share && canShare) {
      var shared;
      try { shared = navigator.share(data); } catch (e) { copyFallback(); return; }
      // Zrušenie hárku (AbortError) aj vypršaná aktivácia po async uploade
      // skončia v schránke, aby vygenerovaný obsah používateľ nestratil.
      Promise.resolve(shared).catch(function () { copyFallback(); });
    } else copyFallback();
  }
  function shareShift(id) {
    var sh = state.shifts.find(function (s) { return String(s.id) === String(id); });
    if (!sh) return;
    var shared = [sharedShiftOf(sh)];
    // Menu zdieľania: text (navigator.share/schránka), odkaz bez účtu a
    // QR kód — QR ako voľba, nie samostatné tlačidlo pri zmeni.
    var wrap = document.createElement("div");
    wrap.className = "pd-backup-overlay";
    wrap.innerHTML = '<div class="pd-backup-card" role="dialog" aria-modal="true" aria-label="' + esc(S("share_title", "Zdieľanie")) + '">' +
      "<h3>" + esc(S("share_title", "Zdieľanie")) + "</h3>" +
      '<div class="row"><button class="btn" id="pd-sh-text" type="button">' + esc(S("share_text", "Zdieľať ako text")) + "</button></div>" +
      '<div class="row"><button class="btn" id="pd-sh-link" type="button">' + esc(S("share_link_offline", "Odkaz bez účtu")) + "</button></div>" +
      '<div class="row"><button class="btn" id="pd-sh-paste" type="button">' + esc(S("share_paste", "Šifrovaný odkaz (služba poznámok)")) + "</button></div>" +
      (QR_ENABLED ? '<div class="row"><button class="btn" id="pd-sh-qr" type="button">' + esc(S("share_qr", "QR kód")) + "</button></div>" : "") +
      '<div class="row end" style="margin-top:12px"><button class="btn text small" id="pd-sh-close" type="button">' +
      esc(S("close", "Zavrieť")) + "</button></div></div>";
    document.body.appendChild(wrap);
    function close() { wrap.remove(); }
    wrap.addEventListener("click", function (ev) { if (ev.target === wrap) close(); });
    wrap.querySelector("#pd-sh-close").addEventListener("click", close);
    wrap.querySelector("#pd-sh-text").addEventListener("click", function () {
      close();
      shareOut(shareEncode(shared));
    });
    wrap.querySelector("#pd-sh-link").addEventListener("click", function () {
      close();
      var link = buildOfflineLink(shared);
      shareOut(link, link);
    });
    wrap.querySelector("#pd-sh-paste").addEventListener("click", function () {
      close();
      showPasteDialog(shared);
    });
    var qrBtn = wrap.querySelector("#pd-sh-qr");
    if (qrBtn) qrBtn.addEventListener("click", function () {
      close();
      showQrDialog(S("share_qr_link_title", "QR kód odkazu"), buildOfflineLink(shared));
    });
  }
  // Import zmien z textu (port ShiftImporter): o značkách rozhodne mapa
  // voľby z náhľadu (pridať ako novú / spáriť s existujúcou / vynechať),
  // chýbajúca voľba sa rieši starým pravidlom (hľadať podľa názvu, nezakladať);
  // zmeny idú bez zamestnávateľa (nie je v balíku).
  function importTagChoices(shifts) {
    var names = {}; // lower → prvý zobrazený názov
    shifts.forEach(function (s) {
      (s.tags || []).concat((s.segments || []).reduce(function (a, sg) { return a.concat(sg.tags || []); }, []))
        .forEach(function (n) {
          var k = String(n || "").trim().toLowerCase();
          if (k && !(k in names)) names[k] = String(n).trim();
        });
    });
    var byName = {};
    state.tags.forEach(function (t) {
      var k = String(t.name || "").trim().toLowerCase();
      if (!(k in byName)) byName[k] = t;
    });
    var choices = {};
    for (var k in names) {
      var ex = byName[k];
      choices[k] = { name: names[k],
        mode: ex ? "map" : "add",
        tagId: ex ? ex.id : null };
    }
    return choices;
  }
  function importSharedShifts(shared, choices) {
    // Nové značky (voľba „pridať ako novú“) sa vytvoria raz pred zápisom zmien,
    // s prvou voľnou farbou; ak názov medzitým existuje, spári sa namiesto
    // duplikátu (známé pravidlo z dialógov).
    var resolver = {}, byName = {};
    state.tags.forEach(function (t) {
      var k = String(t.name || "").trim().toLowerCase();
      if (!(k in byName)) byName[k] = t;
    });
    for (var ck in (choices || {})) {
      var c = choices[ck];
      if (!c) continue;
      if (c.mode === "skip") { resolver[ck] = null; continue; }
      if (c.mode === "map") {
        var ex = state.tags.find(function (t) { return String(t.id) === String(c.tagId); });
        resolver[ck] = ex ? ex.id : null;
        continue;
      }
      var same = byName[ck];
      if (same) { resolver[ck] = same.id; continue; }
      var nt = { id: uid(), name: c.name, color: nextFreeTagColor(), separateInSummary: false,
        showInExport: true, archived: false, employerId: 0, rate: 0 };
      state.tags.push(nt);
      byName[ck] = nt;
      resolver[ck] = nt.id;
    }
    function resolveTag(n) {
      var k = String(n || "").trim().toLowerCase();
      if (!k) return null;
      if (k in resolver) return resolver[k];
      return byName[k] ? byName[k].id : null;
    }
    function dedupeIds(ids) { return ids.filter(function (v, i) { return ids.indexOf(v) === i; }); }
    function sanePair(lat, lon) {
      return (typeof lat === "number" && typeof lon === "number" && isFinite(lat) && isFinite(lon) &&
        lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) ? [lat, lon] : [null, null];
    }
    var now = Date.now(), added = 0;
    shared.forEach(function (s) {
      if (!(typeof s.start === "number" && typeof s.end === "number" && isFinite(s.start) && isFinite(s.end) && s.end > s.start)) return;
      var segs = (Array.isArray(s.segments) ? s.segments : []).slice().sort(function (a, b) { return (a.start || 0) - (b.start || 0); })
        .filter(function (sg) { return sg && typeof sg.start === "number" && typeof sg.end === "number" && sg.end > sg.start; })
        .map(function (sg) {
          var sp = sanePair(sg.latitude, sg.longitude);
          return { id: uid(), startMs: sg.start, endMs: sg.end,
            tagIds: dedupeIds((Array.isArray(sg.tags) ? sg.tags : []).map(resolveTag).filter(Boolean)),
            lunchMinutes: sg.lunchMinutes == null ? -1 : sg.lunchMinutes,
            breakMinutes: sg.breakMinutes == null ? -1 : sg.breakMinutes,
            latitude: sp[0],
            longitude: sp[1],
            notes: sg.notes || "", rate: 0 };
        });
      var hp = sanePair(s.latitude, s.longitude);
      state.shifts.push({ id: uid(), startMs: s.start, endMs: s.end, notes: s.notes || "",
        breakMinutes: s.breakMinutes || 0, employerId: 0, rate: 0, retroactive: !!s.retroactive,
        lunchMode: 0,
        tagIds: dedupeIds((Array.isArray(s.tags) ? s.tags : []).map(resolveTag).filter(Boolean)),
        personIds: [], latitude: hp[0],
        longitude: hp[1],
        createdAt: now, updatedAt: now, segments: segs });
      added++;
    });
    return added;
  }

  function blankEditor(shift) {
    var now = new Date();
    if (!shift) {
      var empId = defaultEmployerId();
      // Predvyplň zaokrúhlené TERAZ (ako ShiftEditViewModel), nie fixné 08:00.
      var from = roundNow(new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes()), empId);
      var len = state.settings.shiftLengthMinutes || 480;
      var to = new Date(from.getTime() + len * 60000);
      return { id: "", date: isoDate(now),
        from: pad(from.getHours()) + ":" + pad(from.getMinutes()),
        to: pad(to.getHours()) + ":" + pad(to.getMinutes()),
        notes: "", breakMinutes: 0, retroactive: false, rate: 0, employerId: empId || "",
        lunchMode: 0, tagIds: [], personIds: [], latitude: null, longitude: null, segments: [] };
    }
    var d = new Date(shift.startMs);
    // Rozdelené: úseky sa editujú ako časy v ten istý deň (nesmú cez polnoc).
    var segs = (shift.segments || []).map(function (sg) {
      return { id: sg.id || uid(), from: hhmm(sg.startMs), to: hhmm(sg.endMs),
        tagIds: (sg.tagIds || []).slice(), personIds: [],
        latitude: sg.latitude != null ? sg.latitude : null, longitude: sg.longitude != null ? sg.longitude : null,
        lunch: (sg.lunchMinutes == null || sg.lunchMinutes === -1) ? "auto" : String(sg.lunchMinutes),
        brk: (sg.breakMinutes == null || sg.breakMinutes === -1) ? "auto" : String(sg.breakMinutes),
        rate: sg.rate || 0, notes: sg.notes || "" };
    });
    return { id: shift.id, date: isoDate(d),
      from: hhmm(shift.startMs), to: hhmm(shift.endMs),
      notes: shift.notes || "", breakMinutes: shift.breakMinutes || 0,
      retroactive: !!shift.retroactive, rate: shift.rate || 0,
      employerId: shift.employerId ? String(shift.employerId) : "",
      lunchMode: shift.lunchMode || 0,
      tagIds: (shift.tagIds || []).slice(), personIds: (shift.personIds || []).slice(),
      latitude: shift.latitude != null ? shift.latitude : null,
      longitude: shift.longitude != null ? shift.longitude : null,
      segments: segs };
  }
  function startEditor(id) {
    if (ui.editor && ui.editor.id === (id || "")) return;
    var sh = id ? state.shifts.find(function (s) { return String(s.id) === String(id); }) : null;
    ui.editor = blankEditor(sh || null);
  }

  function employerOptions(sel) {
    var h = '<option value="">' + esc(S("web_local_none", "žiadny")) + "</option>";
    h += state.employers.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (String(sel) === String(e.id) ? " selected" : "") + ">" + esc(e.name) + "</option>";
    }).join("");
    return h;
  }
  function tagChipsHtml(selected, cls) {
    // Editor ponúka zdieľané značky + značky zamestnávateľa zmeny (ako
    // ShiftEditViewModel); už priradené (aj archívne/cudzie) zostanú vidno,
    // inak by ich re-save potichu odtrhol od zmeny.
    var edEmp = (cls === "pd-tag" && ui.editor) ? (ui.editor.employerId || "") : null;
    var vis = state.tags.filter(function (t) {
      if (selected.indexOf(t.id) >= 0) return true;
      if (t.archived) return false;
      if (edEmp != null) {
        var te = t.employerId || 0;
        if (te !== 0 && edEmp !== "" && String(te) !== String(edEmp)) return false;
        if (te !== 0 && edEmp === "") return false;
      }
      return true;
    });
    if (!vis.length) return '<p class="hint">' + esc(S("web_tags_empty", "")) + "</p>";
    return vis.map(function (t) {
      var on = selected.indexOf(t.id) >= 0;
      var locked = on && t.archived;
      return '<label class="chip' + (on ? " on" : "") + '"><input type="checkbox" class="' + cls + '" value="' + esc(t.id) + '"' + (on ? " checked" : "") + (locked ? " disabled" : "") + ">" +
        '<span class="dot" style="background:' + esc(t.color || "#1565C0") + '"></span>' + esc(t.name) + "</label>";
    }).join("");
  }
  function personChipsHtml(selected) {
    if (!state.persons.length) return '<p class="hint">' + esc(S("web_people_empty", "")) + "</p>";
    return state.persons.map(function (p) {
      var on = selected.indexOf(p.id) >= 0;
      return '<label class="chip' + (on ? " on" : "") + '"><input type="checkbox" class="pd-person" value="' + esc(p.id) + '"' + (on ? " checked" : "") + ">" + esc(p.name) + "</label>";
    }).join("");
  }

  // Náhľad odpracovaného času v editore: rovnaký prepočet ako v zozname
  // (netDuration so pravidlom obedu zamestnávateľa), takže číslo v editore
  // sedí s tým, čo sa po uložení ukáže v prehľade. Keď pravidlo obedu
  // zamestnávateľa hovorí, že sa 30 min odpočíta, hint to povie výslovne —
  // rozdiel Od–Do a "čistý čas" by inak nikto nevysvetlil.
  function editorLunchHintText(ed) {
    var date = parseIsoDate(ed.date);
    if (!date) return "";
    var wall = !!wallMap()[ed.employerId || 0];
    // Pravidlo obedu s manuálnym prepisom (lunchMode): obed bol → 30 min
    // vždy, obed nebol → nikdy, auto → pravidlo zamestnávateľa/aplikácie.
    var rule = PDCalc.lunchRuleFor(lunchRules(), ed.employerId || 0, ed.lunchMode || 0);
    var startMs = 0, endMs = 0, segs = [];
    if (ed.segments.length) {
      for (var i = 0; i < ed.segments.length; i++) {
        var sf = parseHhMm(ed.segments[i].from), st = parseHhMm(ed.segments[i].to);
        if (!sf || !st) return "";
        var s = new Date(date.getFullYear(), date.getMonth(), date.getDate(), sf.h, sf.m, 0, 0).getTime();
        var e = new Date(date.getFullYear(), date.getMonth(), date.getDate(), st.h, st.m, 0, 0).getTime();
        if (e > s) segs.push({ startMs: s, endMs: e });
      }
      if (!segs.length) return "";
    } else {
      var f = parseHhMm(ed.from), t = parseHhMm(ed.to);
      if (!f || !t) return "";
      startMs = new Date(date.getFullYear(), date.getMonth(), date.getDate(), f.h, f.m, 0, 0).getTime();
      endMs = new Date(date.getFullYear(), date.getMonth(), date.getDate(), t.h, t.m, 0, 0).getTime();
      if (endMs === startMs) return "";
      if (endMs < startMs) endMs = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, t.h, t.m, 0, 0).getTime(); // cez polnoc (stenový čas, nie +24 h — DST)
      if (endMs - startMs > 24 * 3600000) return "";
    }
    var tf = state.settings.timeFormat === "hours_minutes" ? "hours_minutes" : "decimal";
    var lunchDed = PDCalc.lunchDeduction(startMs, endMs, rule, segs, wall);
    var net = PDCalc.netDuration(startMs, endMs, rule, ed.breakMinutes || 0, segs, wall);
    var txt = S("web_worked", "Odpracované") + ": " + fmtDur(net, tf);
    if (lunchDed > 0) txt += " · " + F("web_lunch_deducted", [fmtDur(lunchDed, tf)], "Obed odpočítaný (%1$s)");
    return txt;
  }

  function viewEditor() {
    var ed = ui.editor || blankEditor(null);
    var isEdit = !!ed.id;
    var h = '<section class="card editor"><h2>' + esc(isEdit ? S("web_edit_shift", "Upraviť zmenu") : S("web_new_shift", "Nová zmena")) + "</h2>";
    var hasSegs = ed.segments.length > 0;
    h += '<div class="grid2">' +
      '<label class="field"><span>' + esc(S("web_local_date", "Dátum")) + '</span><input type="date" id="pd-date" value="' + esc(ed.date) + '"></label>' +
      '<label class="field"><span>' + esc(S("web_local_employer", "Zamestnávateľ")) + '</span><select id="pd-employer">' + employerOptions(ed.employerId) + "</select></label>" +
      // Pri delených zmeniach obálku neurážame — časy žijú len v úsekoch.
      (hasSegs ? "" :
      '<label class="field"><span>' + esc(S("web_local_from", "Od")) + '</span><div class="row" style="margin:0"><input type="time" id="pd-from" value="' + esc(ed.from) + '" style="flex:1"><button class="btn outline small" id="pd-now-from" type="button">' + esc(S("now", "Teraz")) + "</button></div></label>" +
      '<label class="field"><span>' + esc(S("web_local_to", "Do")) + '</span><div class="row" style="margin:0"><input type="time" id="pd-to" value="' + esc(ed.to) + '" style="flex:1"><button class="btn outline small" id="pd-now-to" type="button">' + esc(S("now", "Teraz")) + "</button></div></label>") +
      '<label class="field"><span>' + esc(S("web_extra_break_min", "Prestávka navyše (min)")) + '</span><input type="number" min="0" max="180" id="pd-break" value="' + esc(ed.breakMinutes) + '"></label>' +
      // Manuálna voľba obedu celej zmeny (auto / obed bol / obed nebol) —
      // prepíše pravidlo zamestnávateľa, pozri LunchRules.ruleFor.
      '<label class="field"><span>' + esc(S("web_lunch_legend", "Obed")) + '</span><select id="pd-lunch-mode">' +
      '<option value="0"' + (!(ed.lunchMode) ? " selected" : "") + ">" + esc(S("lunch_mode_auto", "Automaticky")) + "</option>" +
      '<option value="1"' + (ed.lunchMode === 1 ? " selected" : "") + ">" + esc(S("lunch_mode_taken", "Obed bol")) + "</option>" +
      '<option value="2"' + (ed.lunchMode === 2 ? " selected" : "") + ">" + esc(S("lunch_mode_skipped", "Obed nebol")) + "</option></select></label>" +
      '<label class="field"><span>' + esc(S("web_rate_per_hour", "Sadzba €/h")) + '</span><input type="text" inputmode="decimal" id="pd-rate" value="' + esc(ed.rate) + '"></label></div>' +
      // Živý náhľad: čistý čas + informácia, že sa odpočítal obed (pravidlo
      // zamestnávateľa). bindEditor ho aktualizuje pri zmene polí.
      '<p class="hint" id="pd-lunch-hint">' + esc(editorLunchHintText(ed)) + "</p>" +
      '<label class="check"><input type="checkbox" id="pd-retro"' + (ed.retroactive ? " checked" : "") + "> " + esc(S("web_retroactive", "Pridané spätne")) + "</label>" +
      '<label class="field"><span>' + esc(S("notes", "Poznámka")) + '</span><textarea id="pd-note" rows="2">' + esc(ed.notes) + "</textarea></label>";
    // Poloha (prepínač v Nastaveniach ju aj naozaj skryje — doteraz bol mŕtvy).
    if (state.settings.locationEnabled !== false) {
      var hasLoc = ed.latitude != null && ed.longitude != null;
      h += '<fieldset class="loc"><legend>' + esc(S("web_local_location", "Poloha")) + "</legend>" +
      '<input type="hidden" id="pd-lat" value="' + esc(ed.latitude != null ? ed.latitude : "") + '"><input type="hidden" id="pd-lon" value="' + esc(ed.longitude != null ? ed.longitude : "") + '">' +
      '<div class="loc-row"><span id="pd-loc-text" class="hint">' + (hasLoc ? esc(ed.latitude + ", " + ed.longitude) : esc(S("location_none", "nezadaná"))) + "</span>" +
      '<button class="btn outline small" type="button" id="pd-loc-use">' + esc(S("web_local_use_location", "Použiť moju polohu")) + "</button>" +
      '<button class="btn text small" type="button" id="pd-loc-clear">' + esc(S("location_clear", "Zmazať")) + "</button>" +
      (hasLoc ? '<a class="btn text small" target="_blank" rel="noopener" href="https://maps.google.com/?q=' + encodeURIComponent(ed.latitude + "," + ed.longitude) + '">' + esc(S("location_open", "Zobraziť na mape")) + "</a>" : "") +
      (hasLoc ? '<a class="btn text small" href="' + esc(openInAppHref(ed.latitude, ed.longitude)) + '">' + esc(S("web_open_in_app", "Otvoriť v aplikácii")) + "</a>" : "") +
      "</div></fieldset>";
    }
    // Značky + rýchle pridanie (default: zamestnávateľ zmeny + prvá voľná farba).
    h += '<div class="subhead">' + esc(S("web_shift_tags", "Značky zmeny")) + '</div><div class="chips" id="pd-tags">' + tagChipsHtml(ed.tagIds, "pd-tag") + "</div>" +
      '<div class="row"><input type="text" id="pd-new-tag" placeholder="' + esc(S("web_new_tag_placeholder", "Nová značka…")) + '">' +
      '<button class="btn text small" type="button" id="pd-add-tag">' + esc(S("add_tag", "Pridať značku")) + "</button></div>";
    // Osoby.
    h += '<div class="subhead">' + esc(S("web_people_list", "Osoby")) + '</div><div class="chips">' + personChipsHtml(ed.personIds) + '</div><div class="row"><a class="btn text small" href="#osoby">' + esc(S("web_edit_people", "Upraviť osoby")) + "</a></div>";
    // Úseky.
    h += '<div class="subhead">' + esc(S("segments_section", "Časti zmeny")) + ' (' + ed.segments.length + "/24)</div>";
    h += '<div id="pd-segs">' + ed.segments.map(function (sg, i) { return segHtml(sg, i); }).join("") + "</div>";
    h += '<div class="row"><button class="btn outline small" type="button" id="pd-seg-add">' + esc(S("web_add_segment", "Pridať úsek")) + '</button>' +
      (hasSegs ? "" : '<button class="btn text small" type="button" id="pd-fill-len">+' + esc(state.settings.shiftLengthMinutes || 480) + " min</button>") + "</div>";
    h += '<div class="row end"><a class="btn outline" href="#prehlad">' + esc(S("cancel", "Zrušiť")) + "</a>" +
      '<button class="btn" type="button" id="pd-save">' + esc(S("save", "Uložiť")) + "</button></div></section>";
    return h;
  }
  function segHtml(sg, i) {
    return '<div class="seg" data-seg="' + i + '"><div class="seg-head"><b>' + esc(F("web_segment_n", [i + 1], "Úsek " + (i + 1))) + "</b>" +
      '<button class="btn text small danger" type="button" data-seg-del="' + i + '">' + esc(S("remove_segment", "Odstrániť")) + "</button></div>" +
      '<div class="grid2"><label class="field"><span>' + esc(S("web_local_from", "Od")) + '</span><input type="time" id="pd-seg-from-' + i + '" data-seg-from="' + i + '" value="' + esc(sg.from) + '"></label>' +
      '<label class="field"><span>' + esc(S("web_local_to", "Do")) + '</span><input type="time" id="pd-seg-to-' + i + '" data-seg-to="' + i + '" value="' + esc(sg.to) + '"></label>' +
      '<label class="field"><span>' + esc(S("segment_lunch", "Obed úseku")) + '</span><select id="pd-seg-lunch-' + i + '" data-seg-lunch="' + i + '"><option value="auto"' + (sg.lunch === "auto" ? " selected" : "") + ">" + esc(S("segment_auto", "Automaticky")) + "</option>" +
      [0, 15, 30, 45, 60].map(function (v) { return '<option value="' + v + '"' + (String(sg.lunch) === String(v) ? " selected" : "") + ">" + v + " min</option>"; }).join("") + "</select></label>" +
      '<label class="field"><span>' + esc(S("segment_break", "Prestávka úseku")) + '</span><select id="pd-seg-brk-' + i + '" data-seg-brk="' + i + '"><option value="auto"' + (sg.brk === "auto" ? " selected" : "") + ">" + esc(S("segment_auto", "Automaticky")) + "</option>" +
      [0, 5, 10, 15, 30, 45, 60, 90, 120, 180].map(function (v) { return '<option value="' + v + '"' + (String(sg.brk) === String(v) ? " selected" : "") + ">" + v + " min</option>"; }).join("") + "</select></label></div>" +
      '<div class="subhead">' + esc(S("web_segment_tags", "Značky úseku")) + '</div><div class="chips">' +
      // Segment: rovnaké pravidlo ako značky zmeny — zdieľané + značky zamestnávateľa,
      // priradené (aj archívne) zostávajú.
      state.tags.filter(function (t) {
        if (sg.tagIds.indexOf(t.id) >= 0) return true;
        if (t.archived) return false;
        var te = t.employerId || 0, ee = ui.editor ? (ui.editor.employerId || "") : "";
        if (te !== 0 && ee !== "" && String(te) !== String(ee)) return false;
        if (te !== 0 && ee === "") return false;
        return true;
      }).map(function (t) {
        var on = sg.tagIds.indexOf(t.id) >= 0;
        var locked = on && t.archived;
        return '<label class="chip' + (on ? " on" : "") + '"><input type="checkbox" class="pd-seg-tag" data-seg-tag="' + i + '" value="' + esc(t.id) + '"' + (on ? " checked" : "") + (locked ? " disabled" : "") + '><span class="dot" style="background:' + esc(t.color || "#1565C0") + '"></span>' + esc(t.name) + "</label>";
      }).join("") + "</div>" +
      '<div class="grid2"><label class="field"><span>' + esc(S("web_rate_per_hour", "Sadzba")) + '</span><input type="text" inputmode="decimal" id="pd-seg-rate-' + i + '" data-seg-rate="' + i + '" value="' + esc(sg.rate || 0) + '"></label>' +
      '<label class="field"><span>' + esc(S("web_local_location", "Poloha")) + '</span><div class="row" style="margin:0"><input type="text" id="pd-seg-loc-' + i + '" data-seg-loc="' + i + '" placeholder="' + esc(S("web_latlon_placeholder", "lat, lon")) + '" value="' + esc(sg.latitude != null ? (sg.latitude + ", " + sg.longitude) : "") + '"><button class="btn outline small" type="button" data-seg-geo="' + i + '">' + esc(S("web_gps", "GPS")) + "</button></div></label></div>" +
      '<label class="field"><span>' + esc(S("notes", "Poznámka")) + '</span><input type="text" id="pd-seg-note-' + i + '" data-seg-note="' + i + '" value="' + esc(sg.notes || "") + '"></label>' +
      "</div>";
  }

  function collectEditor() {
    var ed = ui.editor;
    ed.date = $("pd-date").value;
    // Od/Do sú skryté pri delených zmenách — zachovaj uložené hodnoty.
    var fEl = $("pd-from"), tEl = $("pd-to");
    if (fEl) ed.from = fEl.value;
    if (tEl) ed.to = tEl.value;
    ed.breakMinutes = Math.min(180, Math.max(0, parseInt($("pd-break").value, 10) || 0));
    ed.rate = Math.min(10000, Math.max(0, parseDec($("pd-rate").value, 0)));
    ed.retroactive = $("pd-retro").checked;
    ed.employerId = $("pd-employer").value || "";
    ed.notes = $("pd-note").value || "";
    // Manuálna voľba obedu celej zmeny (0 auto, 1 obed bol, 2 obed nebol).
    var lmEl = $("pd-lunch-mode");
    if (lmEl) { var lm = parseInt(lmEl.value, 10); ed.lunchMode = (lm >= 0 && lm <= 2) ? lm : 0; }
    // Poloha: keď je fieldset skrytý (prepínač), zachovaj uložené hodnoty.
    var latEl = $("pd-lat"), lonEl = $("pd-lon");
    if (latEl && lonEl) {
      var latV = latEl.value, lonV = lonEl.value;
      ed.latitude = latV !== "" ? parseFloat(latV) : null;
      ed.longitude = lonV !== "" ? parseFloat(lonV) : null;
      if (ed.latitude != null && !isFinite(ed.latitude)) ed.latitude = null;
      if (ed.longitude != null && !isFinite(ed.longitude)) ed.longitude = null;
    }
    ed.tagIds = Array.prototype.slice.call(document.querySelectorAll(".pd-tag:checked")).map(function (c) { return c.value; });
    ed.personIds = Array.prototype.slice.call(document.querySelectorAll(".pd-person:checked")).map(function (c) { return c.value; });
    // Úseky z DOM (poradie = index).
    var segs = [];
    document.querySelectorAll("[data-seg]").forEach(function (box) {
      var i = box.getAttribute("data-seg");
      function v(sel) { var el = box.querySelector(sel); return el ? el.value : ""; }
      var loc = v('[data-seg-loc="' + i + '"]');
      var lat = null, lon = null;
      if (loc.trim()) {
        var p = loc.split(",");
        if (p.length === 2) { lat = parseFloat(p[0]); lon = parseFloat(p[1]); if (!isFinite(lat)) lat = null; if (!isFinite(lon)) lon = null; if (lat == null || lon == null) { lat = null; lon = null; } }
      }
      segs.push({ id: (ed.segments[Number(i)] || {}).id || uid(),
        from: v('[data-seg-from="' + i + '"]'), to: v('[data-seg-to="' + i + '"]'),
        lunch: v('[data-seg-lunch="' + i + '"]'), brk: v('[data-seg-brk="' + i + '"]'),
        rate: Math.min(10000, Math.max(0, parseDec(v('[data-seg-rate="' + i + '"]'), 0))),
        notes: v('[data-seg-note="' + i + '"]') || "",
        latitude: lat, longitude: lon,
        tagIds: Array.prototype.slice.call(box.querySelectorAll('[data-seg-tag="' + i + '"]:checked')).map(function (c) { return c.value; }) });
    });
    ed.segments = segs;
    return ed;
  }

  function bindEditor() {
    if (!$("pd-save")) return;
    // Živý náhľad obedu/čistého času: zmena dátumu, Od/Do, prestávky,
    // zamestnávateľa (pravidlo obedu) alebo časov úsekov ho prepočíta.
    var hintEl = $("pd-lunch-hint");
    if (hintEl) {
      var updHint = function () {
        collectEditor();
        hintEl.textContent = editorLunchHintText(ui.editor);
      };
      ["pd-date", "pd-from", "pd-to", "pd-break", "pd-employer", "pd-lunch-mode"].forEach(function (id) {
        var el = $(id);
        if (el) el.addEventListener("change", updHint);
      });
      document.querySelectorAll("[data-seg-from],[data-seg-to]").forEach(function (el) {
        el.addEventListener("change", updHint);
      });
    }
    var nf = $("pd-now-from"), nt = $("pd-now-to");
    if (nf) nf.addEventListener("click", function () {
      var emp = $("pd-employer").value;
      var r = roundNow(new Date(), emp);
      $("pd-from").value = pad(r.getHours()) + ":" + pad(r.getMinutes());
    });
    if (nt) nt.addEventListener("click", function () {
      var emp = $("pd-employer").value;
      var r = roundNow(new Date(), emp);
      $("pd-to").value = pad(r.getHours()) + ":" + pad(r.getMinutes());
    });
    var fl = $("pd-fill-len");
    if (fl) fl.addEventListener("click", function () {
      if (ui.editor && ui.editor.segments.length) return; // delená zmena: obálka z úsekov (Android applyDefaultLength)
      var f = parseHhMm($("pd-from").value);
      if (!f) { toast(S("web_editor_time_bad_start", "")); return; }
      var len = state.settings.shiftLengthMinutes || 480;
      var tot = f.h * 60 + f.m + len;
      // Celá zmena smie cez polnoc (obálka), netreba klampovať.
      $("pd-to").value = pad(Math.floor((tot % 1440) / 60)) + ":" + pad(tot % 60);
    });
    var lu = $("pd-loc-use"), lcl = $("pd-loc-clear");
    if (lu) lu.addEventListener("click", function () {
      if (!navigator.geolocation) { toast(S("location_failed", "")); return; }
      $("pd-loc-text").textContent = "…";
      navigator.geolocation.getCurrentPosition(function (pos) {
        $("pd-lat").value = pos.coords.latitude;
        $("pd-lon").value = pos.coords.longitude;
        $("pd-loc-text").textContent = Number(pos.coords.latitude).toFixed(5) + ", " + Number(pos.coords.longitude).toFixed(5);
      }, function (err) {
        $("pd-loc-text").textContent = (err && err.code === 1) ? S("location_no_permission", "") : S("location_failed", "");
      }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
    });
    if (lcl) lcl.addEventListener("click", function () {
      $("pd-lat").value = ""; $("pd-lon").value = "";
      $("pd-loc-text").textContent = S("location_none", "");
    });
    $("pd-add-tag").addEventListener("click", function () {
      var input = $("pd-new-tag");
      var name = (input.value || "").trim();
      if (!name) return;
      if (state.tags.some(function (t) { return t.name.toLowerCase() === name.toLowerCase(); })) {
        toast(S("tag_name_duplicate", "Značka s týmto názvom už existuje")); return;
      }
      var empSel = $("pd-employer").value || "";
      // Značka patrí zamestnávateľovi zmeny (inak by sa odfiltrovala), farba = prvá voľná.
      var empForTag = empSel || 0;
      state.tags.push({ id: uid(), name: name, color: nextFreeTagColor(), separateInSummary: false,
        showInExport: true, archived: false, employerId: empForTag || 0, rate: 0 });
      saveState().then(function () {
        // Zachovaj rozpísané, len prekresli chipy.
        collectEditor();
        ui.editor.tagIds.push(state.tags[state.tags.length - 1].id);
        render();
      });
    });
    $("pd-seg-add").addEventListener("click", function () {
      collectEditor();
      if (ui.editor.segments.length >= 24) { toast(F("web_editor_max_segments", [24], "")); return; }
      // Kotva = najneskorší koniec (nie posledný v zozname — zoznam sa radí až
      // pri uložení); bez úsekov = začiatok zmeny. Nový úsek musí končiť pred
      // polnocou: keď sa do zostávajúceho miesta nezmestí hodina, skrátime,
      // keď nie je miesto ani na minútu, nepridáme nič (Android addSegment).
      var starts = ui.editor.segments.map(function (s) { return parseHhMm(s.from); }).filter(Boolean);
      var ends = ui.editor.segments.map(function (s) { return parseHhMm(s.to); }).filter(Boolean);
      var f = parseHhMm(ui.editor.from);
      var base = f || { h: 8, m: 0 };
      if (ends.length) {
        var mx = ends.reduce(function (a, b) { return (a.h * 60 + a.m) > (b.h * 60 + b.m) ? a : b; });
        base = mx;
      }
      var anchor = base.h * 60 + base.m;
      var room = 1440 - anchor;
      var length = Math.min(60, room - 1);
      if (length < 1) { toast(S("web_editor_no_room", "Úsek sa už nezmestí do dňa.")); return; }
      var fromStr = pad(Math.floor(anchor / 60)) + ":" + pad(anchor % 60);
      var toMin = anchor + length;
      ui.editor.segments.push({ id: uid(), from: fromStr, to: pad(Math.floor(toMin / 60)) + ":" + pad(toMin % 60),
        tagIds: [], latitude: null, longitude: null, lunch: "auto", brk: "auto", rate: 0, notes: "" });
      render();
    });
    document.querySelectorAll("[data-seg-del]").forEach(function (b) {
      b.addEventListener("click", function () {
        collectEditor();
        ui.editor.segments.splice(Number(b.getAttribute("data-seg-del")), 1);
        render();
      });
    });
    document.querySelectorAll("[data-seg-geo]").forEach(function (b) {
      b.addEventListener("click", function () {
        var i = b.getAttribute("data-seg-geo");
        var inp = document.querySelector('[data-seg-loc="' + i + '"]');
        if (!navigator.geolocation) { toast(S("location_failed", "")); return; }
        navigator.geolocation.getCurrentPosition(function (pos) {
          inp.value = Number(pos.coords.latitude).toFixed(5) + ", " + Number(pos.coords.longitude).toFixed(5);
        }, function () { toast(S("location_failed", "")); }, { enableHighAccuracy: true, timeout: 20000 });
      });
    });
    $("pd-save").addEventListener("click", saveEditor);
  }

  function saveEditor() {
    var ed = collectEditor();
    var date = parseIsoDate(ed.date);
    if (!date) { toast(S("web_editor_time_missing", "")); return; }
    var startMs = 0, endMs = 0;
    // Obálka (Od/Do) sa zadáva len pri nedelených zmenách; pri úsekoch ju
    // dáva dokopy min(start)..max(end) dole.
    if (!ed.segments.length) {
      var f = parseHhMm(ed.from), t = parseHhMm(ed.to);
      if (!f || !t) { toast(S("web_editor_time_missing", "")); return; }
      startMs = new Date(date.getFullYear(), date.getMonth(), date.getDate(), f.h, f.m, 0, 0).getTime();
      endMs = new Date(date.getFullYear(), date.getMonth(), date.getDate(), t.h, t.m, 0, 0).getTime();
      if (endMs === startMs) {
        // Rovnaký čas je neplatná zmena (Android canSave: endTime != startTime) —
        // inak by sa „08:00–08:00“ poticho stalo celodennou smenou.
        toast(S("web_editor_equal_times", "Od a Do sa nesmú rovnať.")); return;
      }
      if (endMs < startMs) endMs = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, t.h, t.m, 0, 0).getTime(); // cez polnoc ako stenový čas (DST deň nemá 24 h)
      if (endMs - startMs > 24 * 3600000) { toast(S("web_editor_duration", "")); return; }
    }
    if (ed.breakMinutes < 0 || ed.breakMinutes > 180) { toast(S("web_editor_break_range", "")); return; }
    if (ed.rate < 0 || ed.rate > 10000) { toast(S("web_editor_rate_range", "")); return; }
    // Úseky: rovnaký dátum, koniec po začiatku (nesmú cez polnoc).
    var segs = [];
    for (var i = 0; i < ed.segments.length; i++) {
      var sg = ed.segments[i];
      var sf = parseHhMm(sg.from), st = parseHhMm(sg.to);
      if (!sf || !st) { toast(F("web_editor_segment_end", [i + 1], "")); return; }
      var sMs = new Date(date.getFullYear(), date.getMonth(), date.getDate(), sf.h, sf.m, 0, 0).getTime();
      var eMs = new Date(date.getFullYear(), date.getMonth(), date.getDate(), st.h, st.m, 0, 0).getTime();
      if (eMs <= sMs) { toast(F("web_editor_segment_end", [i + 1], "")); return; }
      segs.push({ id: sg.id, startMs: sMs, endMs: eMs, tagIds: sg.tagIds.slice(),
        latitude: sg.latitude, longitude: sg.longitude,
        lunchMinutes: sg.lunch === "auto" ? -1 : Math.max(0, parseInt(sg.lunch, 10) || 0),
        breakMinutes: sg.brk === "auto" ? -1 : Math.max(0, parseInt(sg.brk, 10) || 0),
        rate: Math.min(10000, Math.max(0, sg.rate || 0)), notes: sg.notes || "" });
    }
    // Obálka = min(start)..max(end) pri delených.
    if (segs.length) {
      startMs = Math.min.apply(null, segs.map(function (s) { return s.startMs; }));
      endMs = Math.max.apply(null, segs.map(function (s) { return s.endMs; }));
    }
    var empId = ed.employerId || 0;
    // Filtruj značky mimo zamestnávateľa? Android editor ponúka len shared + vybraného —
    // tu len varujeme, dáta nechávame (export ich aj tak rozlíši).
    var sh;
    if (ed.id) {
      sh = state.shifts.find(function (s) { return String(s.id) === String(ed.id); });
      if (!sh) { toast(S("shift_not_found", "")); return; }
      sh.startMs = startMs; sh.endMs = endMs; sh.notes = ed.notes; sh.breakMinutes = ed.breakMinutes;
      sh.employerId = empId; sh.tagIds = ed.tagIds.slice(); sh.personIds = ed.personIds.slice();
      sh.latitude = ed.latitude; sh.longitude = ed.longitude; sh.rate = ed.rate; sh.retroactive = ed.retroactive;
      sh.lunchMode = ed.lunchMode || 0;
      sh.segments = segs; sh.updatedAt = Date.now();
    } else {
      sh = { id: uid(), startMs: startMs, endMs: endMs, notes: ed.notes, breakMinutes: ed.breakMinutes,
        employerId: empId, tagIds: ed.tagIds.slice(), personIds: ed.personIds.slice(),
        latitude: ed.latitude, longitude: ed.longitude, rate: ed.rate, retroactive: ed.retroactive,
        lunchMode: ed.lunchMode || 0,
        createdAt: Date.now(), updatedAt: Date.now(), segments: segs };
      state.shifts.push(sh);
    }
    ui.editor = null;
    saveState().then(function () {
      // Koniec zmeny: naplánuj upozornenie (ak je zapnuté).
      if (window.pdScheduleShiftEnd) window.pdScheduleShiftEnd(sh.endMs);
      location.hash = "#prehlad";
      render();
      toast(S("web_local_saved", "Uložené"));
    });
  }

  // -------------------------------------------------------------- súhrn ---
  function earningsOpts() {
    var e = state.settings.earn || {};
    return { globalRate: state.settings.earningsRate || 0,
      tagRates: !!state.settings.earningsTagRates, shiftRates: !!state.settings.earningsShiftRates,
      surcharges: { saturdayPct: Number(e.saturdayPct) || 0, sundayPct: Number(e.sundayPct) || 0,
        nightPct: Number(e.nightPct) || 0,
        nightFromMin: Math.round((e.nightFrom == null || !isFinite(Number(e.nightFrom)) ? 22 : Number(e.nightFrom)) * 60), nightToMin: Math.round((e.nightTo == null || !isFinite(Number(e.nightTo)) ? 6 : Number(e.nightTo)) * 60),
        surchargeBase: Number(e.surchargeBase) || 0 }, wall: false,
      selfEmployed: !!e.selfEmployed };
  }
  // Platobné parametry pre payrollFromGross — jeden zdroj pre súhrn aj tlač
  // (režim živnostník/firma vypína % odvody a dáva fixné mesačné sumy).
  function payrollParams(e) {
    return {
      allowance: Number(e.allowance) || 0, taxMode: e.taxMode === "progressive" ? "progressive" : "flat",
      flatRate: Number(e.flatRate) || 0,
      brackets: parseBrackets(e.brackets || ""), health: Number(e.health) || 0, social: Number(e.social) || 0,
      fixed: Number(e.fixed) || 0, fixedMode: e.fixedMode === "add" ? "add" : "deduct",
      selfEmployed: !!e.selfEmployed, selfSocial: Number(e.selfSocial) || 0, selfHealth: Number(e.selfHealth) || 0 };
  }
  function summaryRange() {
    var from, to;
    if (ui.sumFrom && ui.sumTo) {
      from = parseIsoDate(ui.sumFrom); to = parseIsoDate(ui.sumTo);
      if (!from || !to) return null;
      from = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 0, 0, 0, 0);
      to = new Date(to.getFullYear(), to.getMonth(), to.getDate(), 23, 59, 59, 999);
    } else {
      var key = currentMonthKey();
      var r = monthRangeOf(key);
      from = new Date(r.from.getFullYear(), r.from.getMonth(), r.from.getDate(), 0, 0, 0, 0);
      to = new Date(r.to.getFullYear(), r.to.getMonth(), r.to.getDate(), 23, 59, 59, 999);
    }
    return { from: from, to: to };
  }
  function summaryShifts() {
    var r = summaryRange();
    if (!r) return { list: [], from: null, to: null, rules: lunchRules(), wm: wallMap(), people: {} };
    var rules = lunchRules(), wm = wallMap();
    var list = state.shifts.filter(function (s) { return s.startMs >= r.from.getTime() && s.startMs <= r.to.getTime(); });
    if (ui.empFilterSum) list = list.filter(function (s) {
      var eid = (s.employerId == null ? 0 : s.employerId);
      return String(eid) === String(ui.empFilterSum);
    });
    if (ui.tagFilterSum) list = list.filter(function (s) {
      var ids = shiftTagIds(s).map(String);
      return ids.indexOf(String(ui.tagFilterSum)) >= 0;
    });
    // Osoby prítomné v období (pre výber filtra) — PRED filtrom osoby, inak by
    // aktívny filter schoval ostatné osoby z ponuky.
    var sumPeople = {};
    list.forEach(function (s) { (s.personIds || []).forEach(function (id) { sumPeople[String(id)] = 1; }); });
    if (ui.personFilterSum) list = list.filter(function (s) {
      var ids = (s.personIds || []).map(String);
      return ids.indexOf(String(ui.personFilterSum)) >= 0;
    });
    list.sort(function (a, b) { return b.startMs - a.startMs; });
    return { list: list, from: r.from, to: r.to, rules: rules, wm: wm, people: sumPeople };
  }

  function viewSuhrn() {
    var d = summaryShifts();
    var enr = enrichAll(d.list);
    var tf = state.settings.timeFormat === "hours_minutes" ? "hours_minutes" : "decimal"; // zobrazovací formát (CSV má svoje nastavenie)
    var html = '<section class="card"><h2>' + esc(S("summary_title", "Súhrn obdobia")) + "</h2>";
    var key = currentMonthKey();
    html += '<div class="row"><button class="btn outline small" id="pd-sum-this" type="button">' + esc(S("web_this_month", "Tento mesiac")) + "</button>" +
      '<label class="field" style="flex:1"><span>' + esc(S("from", "Od")) + '</span><input type="date" id="pd-sum-from" value="' + esc(ui.sumFrom || isoDate(d.from || new Date())) + '"></label>' +
      '<label class="field" style="flex:1"><span>' + esc(S("to", "Do")) + '</span><input type="date" id="pd-sum-to" value="' + esc(ui.sumTo || isoDate(d.to || new Date())) + '"></label>' +
      '<button class="btn small" id="pd-sum-show" type="button">' + esc(S("web_show", "Zobraziť")) + "</button></div>";
    if (state.settings.multiEmployer && state.employers.length) {
      html += '<label class="field"><span>' + esc(S("web_filter_employer", "Filter")) + '</span><select id="pd-sum-emp"><option value="">' + esc(S("web_all_shifts", "Všetky")) + "</option>" +
        '<option value="0"' + (ui.empFilterSum === "0" ? " selected" : "") + ">" + esc(S("web_local_none", "žiadny")) + "</option>" +
        state.employers.map(function (e) { return '<option value="' + esc(e.id) + '"' + (String(ui.empFilterSum) === String(e.id) ? " selected" : "") + ">" + esc(e.name) + "</option>"; }).join("") + "</select></label>";
    }
    if (state.tags.length) {
      html += '<label class="field"><span>' + esc(S("web_tag", "Značka")) + '</span><select id="pd-sum-tag"><option value="">' + esc(S("web_all_shifts", "Všetky")) + "</option>" +
        state.tags.map(function (t) { return '<option value="' + esc(t.id) + '"' + (String(ui.tagFilterSum) === String(t.id) ? " selected" : "") + ">" + esc(t.name) + "</option>"; }).join("") + "</select></label>";
    }
    // Filter podľa osoby — osoby prítomné v období (podľa názvu).
    var pbSum = personsById();
    var sumPeopleList = Object.keys(d.people || {}).map(function (k) { return pbSum[k]; })
      .filter(Boolean)
      .sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base" }); });
    if (sumPeopleList.length) {
      html += '<label class="field"><span>' + esc(S("people", "Osoby")) + '</span><select id="pd-sum-person"><option value="">' + esc(S("person_all", "Všetky osoby")) + "</option>" +
        sumPeopleList.map(function (p) { return '<option value="' + esc(p.id) + '"' + (String(ui.personFilterSum) === String(p.id) ? " selected" : "") + ">" + esc(p.name) + "</option>"; }).join("") + "</select></label>";
    }
    if (!d.list.length) html += '<p class="hint">' + esc(S("web_range_empty", S("empty_range", ""))) + "</p>";
    else {
      var sum = PDCalc.summarize(enr, d.rules, d.wm);
      html += '<div class="sumgrid">' +
        "<div><b>" + esc(fmtDur(sum.netMinutes, tf)) + "</b><br><span class='hint'>" + esc(S("web_worked", "")) + "</span></div>" +
        "<div><b>" + sum.shiftCount + "</b><br><span class='hint'>" + esc(S("web_stat_shifts", "")) + "</span></div>" +
        "<div><b>" + sum.lunchBreakCount + "</b><br><span class='hint'>" + esc(S("web_lunches", "")) + "</span></div>" +
        "<div><b>" + sum.breakMinutes + "</b><br><span class='hint'>" + esc(S("web_breaks", "")) + "</span></div></div>";
      // Denný graf (pri dlhšom rozsahu ako 92 dní sa nepíše).
      var daily = dailyChartHtml(d.from, d.to, d.list, tf);
      if (daily) html += "<h3>" + esc(S("web_chart_daily", "Hodiny po dňoch")) + "</h3>" + daily;
      // Tag súhrn (vždy, ako server: pri filtri aj neseparované).
      var onlySep = !ui.tagFilterSum;
      var byTag = PDCalc.summarizeByTag(enr, d.rules, lunchWindow(), onlySep, d.wm);
      if (byTag.length) {
        html += "<h3>" + esc(S("web_tag", "Značka")) + " — " + esc(S("summary_title", "Súhrn")) + "</h3>";
        html += byTag.map(function (x) {
          return '<div class="kv"><span>' + esc(x.tag.name) + " · " + x.shiftCount + "</span><b>" + esc(fmtDur(x.netMinutes, tf)) + "</b></div>";
        }).join("");
      }
      // Employer súhrn.
      if (state.settings.multiEmployer) {
        var byEmp = PDCalc.summarizeByEmployer(enr, employersById(), d.rules, d.wm);
        if (byEmp.length) {
          html += "<h3>" + esc(S("web_employer_list", "")) + "</h3>";
          html += byEmp.map(function (x) {
            return '<div class="kv"><span>' + esc(x.employerName || S("web_local_none", "")) + " · " + x.shiftCount + "</span><b>" + esc(fmtDur(x.netMinutes, tf)) + "</b></div>";
          }).join("");
        }
      }
      // Person súhrn (port WorkTimeCalc.summarizeByPerson): každá osoba na
      // smene dostane plný čas; rozpad podľa značiek/zamestnávateľov je
      // zbaliteľný (<details>). Osoby bez smeny v období sa nevypisujú.
      var byPerson = PDCalc.summarizeByPerson(enr, d.rules, lunchWindow(), d.wm);
      if (byPerson.length) {
        html += "<h3>" + esc(S("people_summary_title", "Osoby")) + "</h3>";
        html += '<p class="hint">' + esc(S("people_summary_hint", "")) + "</p>";
        var tbMap = tagsById(), empMapAll = employersById();
        html += byPerson.map(function (x) {
          var tagRows = Object.keys(x.byTag).map(function (tid) {
            var t = tbMap[tid];
            if (!t) return "";
            return '<div class="kv"><span><span class="dot" style="background:' + esc(t.color || "#1565C0") + '"></span> ' + esc(t.name) + "</span><b>" + esc(fmtDur(x.byTag[tid], tf)) + "</b></div>";
          }).join("");
          var empRows = Object.keys(x.byEmployer).map(function (eid) {
            var e = empMapAll[eid];
            return '<div class="kv"><span>' + esc(e ? e.name : S("web_local_none", "žiadny")) + "</span><b>" + esc(fmtDur(x.byEmployer[eid], tf)) + "</b></div>";
          }).join("");
          return '<div class="kv"><span>' + esc(x.name) + " · " + x.shiftCount + "× " + esc(S("web_stat_shifts", "Zmeny")) + "</span><b>" + esc(fmtDur(x.netMinutes, tf)) + "</b></div>" +
            (tagRows ? '<details class="sumrow"><summary>' + esc(S("person_hours_by_tag", "Podľa značiek")) + "</summary>" + tagRows + "</details>" : "") +
            (empRows ? '<details class="sumrow"><summary>' + esc(S("person_hours_by_employer", "Podľa zamestnávateľov")) + "</summary>" + empRows + "</details>" : "");
        }).join("");
      }
      // Odhad zárobku.
      if (state.settings.earningsEnabled) {
        var earn = PDCalc.earningsTotals(enr, d.rules, lunchWindow(), employersById(), earningsOpts(), d.wm);
        var e = state.settings.earn || {};
        var pay = PDCalc.payrollFromGross(earn.gross, earn.surcharges, payrollParams(e));
        html += "<h3>" + esc(S("web_earn_estimate", "Odhad")) + "</h3>";
        html += '<div class="kv"><span>' + esc(S("web_earn_estimate", "Odhad")) + " · " + esc(S("web_gross", "brutto")) + "</span><b>" + esc(PDCalc.money(pay.gross)) + "</b></div>";
        // Živnostník/firma: jednotlivé riadky daň a odvody (na Androide rovnaké).
        if (e.selfEmployed) {
          html += '<div class="kv"><span>' + esc(S("earnings_tax_line", "Daň")) + "</span><b>" + esc(PDCalc.money(pay.tax)) + "</b></div>";
          html += '<div class="kv"><span>' + esc(S("earnings_social_line", "Odvody sociálnej poisťovne")) + "</span><b>" + esc(PDCalc.money(pay.selfSocial)) + "</b></div>";
          html += '<div class="kv"><span>' + esc(S("earnings_health_line", "Odvody zdravotnej poisťovne")) + "</span><b>" + esc(PDCalc.money(pay.selfHealth)) + "</b></div>";
        }
        html += '<div class="kv"><span>' + esc(S("web_netto", "Netto")) + "</span><b>" + esc(PDCalc.money(pay.net)) + "</b></div>";
        if (state.settings.earningsTagSummary) {
          var et = PDCalc.earningsByTag(byTag, employersById(), state.settings.earningsRate || 0).filter(function (x) { return x.base > 0; });
          if (et.length) {
            html += "<h3>" + esc(S("earnings_tag_summary", "")) + "</h3>";
            html += et.map(function (x) { return '<div class="kv"><span>' + esc(x.tag.name) + "</span><b>" + esc(PDCalc.money(x.base)) + "</b></div>"; }).join("");
          }
        }
      }
      // Tabuľka (limit riadkov — "Zobraziť viac" dole).
      html += '<div class="tablewrap"><table class="rep"><tr><th>' + esc(S("date", "Dátum")) + "</th><th>" + esc(S("web_time", "Čas")) + "</th><th>" + esc(S("web_worked", "")) + "</th><th>" + esc(S("notes", "")) + "</th></tr>";
      var shown = enr.slice(0, ui.sumLimit);
      html += shown.map(function (sh) {
        var net = PDCalc.netDuration(sh.startMs, sh.endMs, PDCalc.lunchRuleFor(d.rules, sh.employerId || 0, sh.lunchMode || 0), sh.breakMinutes,
          sh.segments.map(function (sg) { return { startMs: sg.startMs, endMs: sg.endMs }; }), !!d.wm[sh.employerId || 0]);
        var dd = new Date(sh.startMs);
        return "<tr><td>" + esc(dd.getDate() + ". " + (dd.getMonth() + 1) + ".") + "</td><td>" + esc(hhmm(sh.startMs)) + "–" + esc(hhmm(sh.endMs)) + "</td><td>" + esc(fmtDur(net, tf)) + "</td><td>" + esc((sh.notes || "").slice(0, 80)) + "</td></tr>";
      }).join("") + "</table></div>";
      if (enr.length > shown.length) {
        html += '<div class="row no-print"><button class="btn text small" id="pd-sum-more" type="button">' +
          esc(S("web_show_more", "Zobraziť viac")) + " (" + (enr.length - shown.length) + ")</button></div>";
      }
    }
    html += '<div class="row no-print"><button class="btn outline small" id="pd-exp-csv" type="button">CSV</button>' +
      '<button class="btn outline small" id="pd-exp-txt" type="button">TXT</button>' +
      '<button class="btn outline small" id="pd-exp-json" type="button">JSON</button>' +
      '<button class="btn outline small" id="pd-exp-print" type="button">' + esc(S("export_pdf", "Tlač / PDF")) + "</button>" +
      '<button class="btn outline small" id="pd-exp-share" type="button">' + esc(S("web_share_period", "Zdieľať")) + "</button>" +
      '<button class="btn text small" id="pd-exp-copy" type="button">' + esc(S("web_copy", "Kopírovať")) + "</button></div>";
    html += "</section>";
    // Premazanie starých zmien.
    html += '<section class="card"><h2>' + esc(S("web_changes_before_date", "Premazanie starých zmien")) + "</h2>" +
      '<p class="hint">' + esc(S("web_cleanup_hint", "Zmazané zmeny sa dajú vrátiť len obnovením zo zálohy.")) + "</p>" +
      '<div class="row"><input type="date" id="pd-clean-date" value="' + esc(ui.cleanupDate) + '">' +
      '<button class="btn outline small" id="pd-clean-prev" type="button">' + esc(S("web_check", "Skontrolovať")) + "</button></div>" +
      '<div id="pd-clean-out">' + (ui.cleanupPreview ? esc(ui.cleanupPreview) : "") + "</div>" +
      (ui.cleanupPreview ? '<div class="row"><button class="btn danger small" id="pd-clean-go" type="button">' + esc(S("delete", "Vymazať")) + "</button></div>" : "") +
      "</section>";
    return html;
  }

  // Import zmien textom — zbaliteľná záložka v Prehľade (rovnaký štýl ako
  // kategórie v Nastaveniach); pri načítanom náhľade sa otvorí sama.
  function shareImportCardHtml() {
    return '<details class="card set"' + (ui.shareImport ? " open" : "") + '><summary><span>' + esc(S("import_title", "Import zmien")) +
      '</span><span class="chev" aria-hidden="true"></span></summary><div class="setbody">' +
      '<p class="hint">' + esc(S("import_hint", "")) + "</p>" +
      '<textarea id="pd-share-text" rows="4" placeholder="' + esc(S("import_hint", "")) + '"></textarea>' +
      '<div class="row"><button class="btn outline small" id="pd-share-load" type="button">' + esc(S("import_load", "Načítať")) + "</button></div>" +
      '<div id="pd-share-out">' + shareImportHtml() + "</div>" +
      "</div></details>";
  }

  function shareImportHtml() {
    var si = ui.shareImport;
    if (!si) return "";
    var h = '<p>' + esc(F("import_preview", [si.shifts.length], "")) + "</p>";
    var dd0 = new Date(si.shifts[0].start), dd1 = si.shifts[0].start;
    si.shifts.forEach(function (s) { if (s.start < dd1) dd1 = s.start; });
    h += '<p class="hint">' + esc(dd0.getDate() + ". " + (dd0.getMonth() + 1) + ". " + dd0.getFullYear() + " – " +
      new Date(dd1).getDate() + ". " + (new Date(dd1).getMonth() + 1) + ". " + new Date(dd1).getFullYear()) + "</p>";
    h += si.shifts.map(function (s, i) {
      var dd = new Date(s.start);
      var line = dd.getDate() + ". " + (dd.getMonth() + 1) + ". " + dd.getFullYear() + " " +
        hhmm(s.start) + "–" + hhmm(s.end) + (s.retroactive ? " *" : "");
      var names = (s.tags || []).concat((s.segments || []).reduce(function (a, sg) { return a.concat(sg.tags || []); }, []))
        .filter(function (n, j, arr) { return arr.indexOf(n) === j; });
      if ((s.segments || []).length) line += " · " + s.segments.length + "× " + S("segments_section", "úseky");
      if (names.length) line += " · " + names.join(", ");
      if (s.notes) line += " · " + s.notes;
      return '<label class="check"><input type="checkbox" class="pd-share-sel" data-idx="' + i + '"' + (si.selected[i] ? " checked" : "") + "> " + esc(line) + "</label>";
    }).join("");
    if (si.selected.every(function (c) { return !c; })) h += '<p class="hint">' + esc(S("import_none_selected", "")) + "</p>";
    // Značky v balíku: pre každú voľba — pridať ako novú / spáriť s existujúcou / vynechať.
    var tagKeys = Object.keys(si.tagChoices || {});
    if (tagKeys.length) {
      h += '<div class="subhead">' + esc(S("web_import_tags_title", "Značky v importe")) + '</div>' +
        '<p class="hint">' + esc(S("web_import_tags_hint", "")) + "</p>";
      h += tagKeys.map(function (k) {
        var c = si.tagChoices[k];
        var opts = '<option value="add"' + (c.mode === "add" ? " selected" : "") + ">" + esc(S("web_import_tag_add", "Pridať ako novú")) + "</option>" +
          '<option value="skip"' + (c.mode === "skip" ? " selected" : "") + ">" + esc(S("web_import_tag_skip", "Vynechať")) + "</option>" +
          state.tags.map(function (t) {
            return '<option value="map:' + esc(t.id) + '"' + (c.mode === "map" && String(c.tagId) === String(t.id) ? " selected" : "") + ">" + esc(t.name) + "</option>";
          }).join("");
        return '<div class="row" style="justify-content:space-between"><span>' + esc(c.name) + "</span>" +
          '<select class="pd-tagmap" data-name="' + esc(k) + '" style="width:auto;min-width:40%;max-width:70%">' + opts + "</select></div>";
      }).join("");
    }
    h += '<div class="row"><button class="btn" id="pd-share-import" type="button">' + esc(S("import_confirm", "Importovať")) + "</button></div>";
    return h;
  }

  function parseBrackets(text) { return PDCalc.parseBrackets(text); }

  function summaryFilename(ext) {
    var r = summaryRange();
    var base = "pracovnadoba";
    if (r) base += "-" + isoDate(r.from) + "--" + isoDate(r.to);
    if (ui.empFilterSum) {
      var e = employerOf(ui.empFilterSum);
      var nm = e ? employerExportLabel(e) : "neznamy";
      base += "-" + nm.trim().replace(/[^a-zA-Z0-9._-]+/g, "_");
    }
    return base + "." + ext;
  }

  // Efektívne nastavenia reportu: pri filtri na zamestnávateľa s vlastným
  // exportom platia jeho stĺpce/voľby (parita s ReportData.customExportEmployer),
  // inak app-wide. `kind` je "csv" alebo "pdf".
  function reportExportSettings(kind) {
    var st = state.settings;
    var cols = (kind === "pdf" ? st.exportColumnsPdf : st.exportColumnsCsv) || [];
    var lunch = !!st.showLunchCount, shifts = !!st.showShiftCount;
    var emp = ui.empFilterSum ? employerOf(ui.empFilterSum) : null;
    if (emp && emp.customExport) {
      var own = emp[kind === "pdf" ? "exportColumnsPdf" : "exportColumnsCsv"] || "";
      var parsed = String(own).split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      if (parsed.length) {
        cols = parsed;
        // Pri filtri na zamestnávateľa stĺpec zamestnávateľa padá (Android
        // ExportColumnSettings.employerColumns: minus(EMPLOYER)) — inak by
        // každý riadok opakoval to isté meno.
        cols = cols.filter(function (c) { return c !== "employer"; });
      }
      lunch = !!emp.showLunchCount;
      shifts = !!emp.showShiftCount;
    }
    if (!cols.length) cols = ["date", "from", "to", "duration", "break", "segments", "tags", "notes", "employer"];
    return { cols: cols, lunch: lunch, shifts: shifts };
  }

  // Hlavička reportu: vlastný názov/používateľ zamestnávateľa, inak app-wide,
  // inak názov appky. Prázdne (aj medzery) znamená fallback (parita s ReportData).
  function reportHeaderInfo() {
    var st = state.settings;
    var emp = ui.empFilterSum ? employerOf(ui.empFilterSum) : null;
    function pick(own, app) {
      own = (own == null ? "" : String(own));
      if (own.trim() !== "") return own;
      return app;
    }
    var appName = S("app_name", "Pracovná doba");
    return {
      title: pick(emp && emp.pdfTitle, pick(st.pdfTitle, appName)),
      user: pick(emp && emp.userName, st.userName || ""),
      subtitle: pick(emp && emp.pdfSubtitle, st.pdfSubtitle || ""),
      footer: pick(emp && emp.pdfFooter, st.pdfFooter || ""),
      employerName: emp ? employerExportLabel(emp) : ""
    };
  }

  // Efektívny vzhľad PDF: pri filtri na zamestnávateľa s vlastným vzhľadom
  // platia jeho šablóna a farba, inak app-wide (parita s
  // ReportData.effectivePdfTemplate/effectivePdfColor — blank padne na
  // app-wide). Neznámy kľúč šablóny = klasická (PdfTemplate.fromKey),
  // MONO farbu ignoruje, aby čiernobiela tlač dostala čistý výstup.
  function reportPdfStyle() {
    var st = state.settings;
    var template = PDCalc.PDF_TEMPLATES.indexOf(st.pdfTemplate) >= 0 ? st.pdfTemplate : "classic";
    var accent = st.pdfColor || "#1565C0";
    var emp = ui.empFilterSum ? employerOf(ui.empFilterSum) : null;
    if (emp && emp.customPdfStyle) {
      if (PDCalc.PDF_TEMPLATES.indexOf(emp.pdfTemplate) >= 0) template = emp.pdfTemplate;
      if (emp.pdfColor) accent = emp.pdfColor;
    }
    if (template === "mono") accent = "#000000";
    return { template: template, accent: accent };
  }

  function segmentDetailText(sh) {
    if (!sh.segments.length) return "";
    return sh.segments.map(function (sg) {
      var r = hhmm(sg.startMs) + "–" + hhmm(sg.endMs);
      var tl = (sg.tags || []).filter(function (t) { return t.showInExport; }).map(function (t) { return t.name; }).join(", ");
      if (tl) r += " (" + tl + ")";
      var nt = String(sg.notes || "").trim().replace(/\n/g, " ");
      if (nt) r += ": " + nt;
      return r;
    }).join("; ");
  }

  function shiftTagLabel(sh) {
    var tags = sh.segments.length
      ? sh.segments.reduce(function (a, sg) { return a.concat(sg.tags); }, [])
      : sh.tags;
    return tags.filter(function (t) { return t.showInExport; }).map(function (t) { return t.name; }).join(", ");
  }

  // Tlačová zostava pre PDF (window.print → Uložiť ako PDF). Samostatný
  // obsah mimo #pd-app: hlavička, súhrny, tabuľka podľa PDF stĺpcov, päta.
  // Vzhľad (šablóna + farba) nasleduje Android PdfExporter: trieda t-<kláč>
  // a premenná --pd-accent riadia štýl v styles.css (@media print).
  // previewStyle: náhľad v Nastaveniach posiela neuloženú voľbu (šablóna/
  // farba rovno z ovládacích prvkov) — ostatné nastavenia ostávajú uložené.
  function buildPrintReport(previewStyle) {
    var d = summaryShifts();
    var enr = enrichAll(d.list);
    var st = state.settings;
    var rep = reportExportSettings("pdf");
    var cols = rep.cols;
    var tf = st.pdfTimeFormat === "hours_minutes" ? "hours_minutes" : "decimal";
    var info = reportHeaderInfo();
    var sty = previewStyle || reportPdfStyle();
    var wm = wallMap();
    function durFmt(min) { return tf === "hours_minutes" ? PDCalc.fmtHoursMinutes(min) : PDCalc.decimalHours(min, " h"); }
    var h = '<div class="pd-print t-' + esc(sty.template) + '" style="--pd-accent:' + esc(sty.accent) + '">';
    h += "<h1><span>" + esc(info.title) + "</span></h1>";
    if (info.subtitle) h += '<p class="pd-sub">' + esc(info.subtitle) + "</p>";
    if (d.from && d.to) h += "<p>" + esc(S("report_period", "Obdobie:")) + " " + esc(d.from.toLocaleDateString(PDI18n.current()) + " – " + d.to.toLocaleDateString(PDI18n.current())) + "</p>";
    if (info.user) h += "<p>" + esc(S("report_user", "Používateľ:")) + " " + esc(info.user) + "</p>";
    if (info.employerName) h += "<p>" + esc(S("web_local_employer", "Zamestnávateľ")) + ": <b>" + esc(info.employerName) + "</b></p>";
    var sum = PDCalc.summarize(enr, d.rules, wm);
    // Android PDF: „Celkový počet hodín:" na vlastnom riadku, potom
    // „Zmeny: N   Obedy: M" (každý riadok podľa svojho prepínača).
    h += '<p class="pd-tot">' + esc(S("report_total_hours", "Celkový počet hodín:")) + " <b>" + esc(durFmt(sum.netMinutes)) + "</b></p>";
    var countLine = [];
    if (rep.shifts) countLine.push(S("report_shifts_count", "Zmeny:") + " <b>" + sum.shiftCount + "</b>");
    if (rep.lunch) countLine.push(S("report_lunches_count", "Obedy:") + " <b>" + sum.lunchBreakCount + "</b>");
    if (countLine.length) h += "<p>" + countLine.join("&nbsp;&nbsp;&nbsp;") + "</p>";
    if (st.earningsEnabled && cols.indexOf("earnings") >= 0) {
      var earn = PDCalc.earningsTotals(enr, d.rules, lunchWindow(), employersById(), earningsOpts(), wm);
      var e = st.earn || {};
      var pay = PDCalc.payrollFromGross(earn.gross, earn.surcharges, payrollParams(e));
      h += "<p>" + esc(S("report_earnings_gross", "Odhad hrubého:")) + " <b>" + esc(PDCalc.money(pay.gross)) + "</b></p>";
      h += "<p>" + esc(S("report_earnings_net", "Odhad čistého:")) + " <b>" + esc(PDCalc.money(pay.net)) + "</b></p>";
    }
    var showTags = cols.indexOf("tags") >= 0 && enr.some(function (s) { return shiftTagLabel(s) !== ""; });
    var showSeg = st.includeSegmentDetails !== false && cols.indexOf("segments") >= 0 && enr.some(function (s) { return s.segments.length; });
    var showPos = cols.indexOf("position") >= 0 && enr.some(function (s) { return s.latitude != null && s.longitude != null; });
    var showEmp = st.multiEmployer && cols.indexOf("employer") >= 0;
    var showEarn = cols.indexOf("earnings") >= 0 && st.earningsEnabled;
    var showBreak = cols.indexOf("break") >= 0 && enr.some(function (s) {
      return PDCalc.totalBreak(s.startMs, s.endMs, d.rules.get(s.employerId || 0), s.breakMinutes,
        s.segments.map(function (sg) { return { startMs: sg.startMs, endMs: sg.endMs }; }), !!wm[s.employerId || 0]) > 0;
    });
    // Export PDF len súhrn (Android „Obsah PDF exportu"): bez zoznamu smien
    // aj bez hlavičky tabuľky, súhrny zostávajú.
    var showRows = !st.pdfSummaryOnly;
    // thead: pri viacstránkovej tlači sa hlavička tabuľky opakuje na každej strane.
    if (showRows) {
      h += '<table class="rep"><thead><tr>';
      if (cols.indexOf("date") >= 0) h += "<th>" + esc(S("date", "Dátum")) + "</th>";
      if (cols.indexOf("from") >= 0) h += "<th>" + esc(S("from", "Od")) + "</th>";
      if (cols.indexOf("to") >= 0) h += "<th>" + esc(S("to", "Do")) + "</th>";
      if (cols.indexOf("duration") >= 0) h += "<th>" + esc(S("report_duration", "Trvanie")) + "</th>";
      if (showBreak) h += "<th>" + esc(S("report_break", "Prestávka")) + "</th>";
      if (showSeg) h += "<th>" + esc(S("report_segments", "Úseky")) + "</th>";
      if (showTags) h += "<th>" + esc(S("tags", "Značky")) + "</th>";
      if (cols.indexOf("notes") >= 0) h += "<th>" + esc(S("notes", "Poznámka")) + "</th>";
      if (showPos) h += "<th>" + esc(S("report_position", "Poloha")) + "</th>";
      if (showEmp) h += "<th>" + esc(S("web_local_employer", "Zamestnávateľ")) + "</th>";
      if (showEarn) h += "<th>" + esc(S("report_earnings", "Zárobok")) + "</th>";
      h += "</tr></thead><tbody>";
      enr.forEach(function (sh) {
        var net = PDCalc.netDuration(sh.startMs, sh.endMs, PDCalc.lunchRuleFor(d.rules, sh.employerId || 0, sh.lunchMode || 0), sh.breakMinutes,
          sh.segments.map(function (sg) { return { startMs: sg.startMs, endMs: sg.endMs }; }), !!wm[sh.employerId || 0]);
        var brk = PDCalc.totalBreak(sh.startMs, sh.endMs, d.rules.get(sh.employerId || 0), sh.breakMinutes,
          sh.segments.map(function (sg) { return { startMs: sg.startMs, endMs: sg.endMs }; }), !!wm[sh.employerId || 0]);
        var dd = new Date(sh.startMs);
        var first = true;
        // Značka spätnej zmeny jazdí na prvom vykreslenom poli, prežije aj
        // vypnutý dátum (parita s PdfExporter — marker na row.first()).
        function cell(content) { return "<td>" + (first && sh.retroactive ? "*" : "") + esc(content) + "</td>"; }
        h += "<tr>";
        if (cols.indexOf("date") >= 0) { h += cell(dd.getDate() + ". " + (dd.getMonth() + 1) + ". " + dd.getFullYear()); first = false; }
        if (cols.indexOf("from") >= 0) { h += cell(hhmm(sh.startMs)); first = false; }
        if (cols.indexOf("to") >= 0) { h += cell(hhmm(sh.endMs)); first = false; }
        if (cols.indexOf("duration") >= 0) { h += cell(durFmt(net)); first = false; }
        if (showBreak) { h += cell(brk > 0 ? durFmt(brk) : ""); first = false; }
        if (showSeg) { h += cell(segmentDetailText(sh)); first = false; }
        if (showTags) { h += cell(shiftTagLabel(sh)); first = false; }
        if (cols.indexOf("notes") >= 0) { h += cell(sh.notes); first = false; }
        if (showPos) { h += cell(sh.latitude != null ? PDCalc.coordinates(sh.latitude, sh.longitude) : ""); first = false; }
        if (showEmp) { var e2 = employerOf(sh.employerId); h += cell(employerExportLabel(e2)); first = false; }
        if (showEarn) {
          var eo = PDCalc.earningsOfShift(sh, d.rules, lunchWindow(), employersById(), earningsOpts(), wm);
          h += cell(PDCalc.money(eo.gross));
        }
        h += "</tr>";
      });
      h += "</tbody></table>";
    }
    var onlySep = !ui.tagFilterSum;
    var byTag = PDCalc.summarizeByTag(enr, d.rules, lunchWindow(), onlySep, wm);
    if (byTag.length) {
      h += "<h2>" + esc(S("report_tag_summary", "Súhrn podľa značiek:")) + "</h2>";
      h += byTag.map(function (x) {
        return "<p>• " + esc(x.tag.name) + ": <b>" + esc(durFmt(x.netMinutes)) + "</b> " + esc(F("report_shifts_in_parens", [x.shiftCount], "")) + "</p>";
      }).join("");
    }
    if (enr.some(function (s) { return s.retroactive; })) h += '<p class="pd-foot">' + esc(S("pdf_retroactive_footnote", "* Spätne pridaná zmena")) + "</p>";
    if (info.footer) h += '<p class="pd-foot">' + esc(info.footer) + "</p>";
    h += "</div>";
    return h;
  }

  function doPrint() {
    var root = document.getElementById("pd-print-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "pd-print-root";
      document.body.appendChild(root);
    }
    root.innerHTML = buildPrintReport();
    window.print();
  }

  // Náhľad PDF v Nastaveniach: tá istá generovaná zostava, ako vyjde z
  // tlače, vykreslená na bielom „papieri“ (A4 pomer) mimo @media print.
  // Nič sa neukladá — zmena šablóny/farby sa len premaľuje (trieda t-<kláč>
  // + --pd-accent); uložiť musí používateľ tlačidlom Uložiť.
  function renderPdfPreview() {
    var box = $("pd-pdf-preview");
    if (!box) return;
    var tpl = $("pd-pdftpl"), color = $("pd-pdfcolor");
    var template = tpl ? tpl.value :
      (PDCalc.PDF_TEMPLATES.indexOf(state.settings.pdfTemplate) >= 0 ? state.settings.pdfTemplate : "classic");
    var accent = (color && color.value) || state.settings.pdfColor || "#1565C0";
    if (template === "mono") accent = "#000000";
    var rep = box.querySelector(".pd-print");
    if (rep) {
      rep.className = "pd-print t-" + template;
      rep.style.setProperty("--pd-accent", accent);
      return;
    }
    box.innerHTML = buildPrintReport({ template: template, accent: accent });
  }

  function exportCsv() {
    var d = summaryShifts();
    var enr = enrichAll(d.list);
    var st = state.settings;
    var tf = (st.csvTimeFormat === "hours_minutes") ? "hours_minutes" : "decimal";
    var rep = reportExportSettings("csv");
    var cols = rep.cols;
    var showLunchCount = rep.lunch, showShiftCount = rep.shifts;
    var withEmp = st.multiEmployer && cols.indexOf("employer") >= 0;
    var withPos = cols.indexOf("position") >= 0 && enr.some(function (s) { return s.latitude != null; });
    var withEarn = cols.indexOf("earnings") >= 0 && st.earningsEnabled;
    var withSeg = st.includeSegmentDetails !== false && cols.indexOf("segments") >= 0 && enr.some(function (s) { return s.segments.length; });
    // break/tags hlavičky len keď sú dáta (Android CsvExporter: withBreak/withTags) —
    // inak stĺpec v každom exporte s prázdnymi bunkami.
    var withBreakCol = cols.indexOf("break") >= 0 && enr.some(function (s) {
      return PDCalc.totalBreak(s.startMs, s.endMs, d.rules.get(s.employerId || 0), s.breakMinutes,
        s.segments.map(function (sg) { return { startMs: sg.startMs, endMs: sg.endMs }; }), !!d.wm[s.employerId || 0]) > 0;
    });
    var withTagsCol = cols.indexOf("tags") >= 0 && enr.some(function (s) { return shiftTagLabel(s); });
    var sb = "";
    var NL = "\r\n";
    function q(v) { return csvCell(v); }
    sb += q(S("summary_title", "Súhrn")) + NL;
    if (d.from && d.to) sb += q(S("web_period", "Obdobie")) + "," + q(d.from.toLocaleDateString(PDI18n.current()) + " – " + d.to.toLocaleDateString(PDI18n.current())) + NL;
    var sum = PDCalc.summarize(enr, d.rules, d.wm);
    sb += q(S("web_worked", "Odpracované")) + "," + PDCalc.durationCsv(sum.netMinutes, tf) + NL;
    if (showShiftCount) sb += q(S("web_stat_shifts", "Zmeny")) + "," + sum.shiftCount + NL;
    if (showLunchCount) sb += q(S("web_lunches", "Obedy")) + "," + sum.lunchBreakCount + NL;
    if (withEarn) {
      var earn = PDCalc.earningsTotals(enr, d.rules, lunchWindow(), employersById(), earningsOpts(), d.wm);
      sb += q(S("web_earn_estimate", "Odhad")) + "," + q(PDCalc.moneyCsv(earn.gross)) + NL;
    }
    if (ui.empFilterSum) {
      var ef = employerOf(ui.empFilterSum);
      sb += q(S("web_local_employer", "Zamestnávateľ")) + "," + q(employerExportLabel(ef)) + NL;
    }
    sb += NL;
    var head = [];
    if (cols.indexOf("date") >= 0) head.push(q(S("date", "Dátum")));
    if (cols.indexOf("from") >= 0) head.push(q(S("from", "Od")));
    if (cols.indexOf("to") >= 0) head.push(q(S("to", "Do")));
    if (cols.indexOf("duration") >= 0) head.push(q(S("web_worked", "Trvanie")));
    if (cols.indexOf("break") >= 0 && withBreakCol) head.push(q(S("web_breaks", "Prestávka")));
    if (cols.indexOf("segments") >= 0 && withSeg) head.push(q(S("segments_section", "Úseky")));
    if (cols.indexOf("tags") >= 0 && withTagsCol) head.push(q(S("web_tag", "Značky")));
    if (cols.indexOf("notes") >= 0) head.push(q(S("notes", "Poznámka")));
    if (withPos) head.push(q(S("web_local_location", "Poloha")));
    if (withEmp) head.push(q(S("web_local_employer", "Zamestnávateľ")));
    if (withEarn) head.push(q(S("web_earn_estimate", "Odhad")));
    sb += head.join(",") + NL;
    enr.forEach(function (sh) {
      var row = [];
      var net = PDCalc.netDuration(sh.startMs, sh.endMs, PDCalc.lunchRuleFor(d.rules, sh.employerId || 0, sh.lunchMode || 0), sh.breakMinutes,
        sh.segments.map(function (sg) { return { startMs: sg.startMs, endMs: sg.endMs }; }), !!d.wm[sh.employerId || 0]);
      var brk = PDCalc.totalBreak(sh.startMs, sh.endMs, d.rules.get(sh.employerId || 0), sh.breakMinutes,
        sh.segments.map(function (sg) { return { startMs: sg.startMs, endMs: sg.endMs }; }), !!d.wm[sh.employerId || 0]);
      var dd = new Date(sh.startMs);
      if (cols.indexOf("date") >= 0) row.push(q(dd.getDate() + ". " + (dd.getMonth() + 1) + ". " + dd.getFullYear()));
      if (cols.indexOf("from") >= 0) row.push(q(hhmm(sh.startMs)));
      if (cols.indexOf("to") >= 0) row.push(q(hhmm(sh.endMs)));
      // Trvanie bez úvodzoviek (číslo pre tabuľky), desatinná bodka!
      if (cols.indexOf("duration") >= 0) row.push(PDCalc.durationCsv(net, tf));
      if (cols.indexOf("break") >= 0 && withBreakCol) row.push(q(brk > 0 ? PDCalc.durationCsv(brk, tf) : ""));
      if (cols.indexOf("segments") >= 0 && withSeg) {
        row.push(q(sh.segments.length ? segmentDetailText(sh) : ""));
      }
      if (cols.indexOf("tags") >= 0 && withTagsCol) row.push(q(shiftTagLabel(sh)));
      if (cols.indexOf("notes") >= 0) row.push(q(sh.notes));
      if (withPos) row.push(q((sh.latitude != null && sh.longitude != null) ? (sh.latitude + "," + sh.longitude) : ""));
      if (withEmp) {
        var e2 = employerOf(sh.employerId);
        row.push(q(employerExportLabel(e2)));
      }
      if (withEarn) {
        var eo = PDCalc.earningsOfShift(sh, d.rules, lunchWindow(), employersById(), earningsOpts(), d.wm);
        row.push(q(PDCalc.moneyCsv(eo.gross)));
      }
      sb += row.join(",") + NL;
    });
    var byTag = PDCalc.summarizeByTag(enr, d.rules, lunchWindow(), !ui.tagFilterSum, d.wm);
    if (byTag.length) {
      sb += NL + q(S("web_tag", "Značky") + " — " + S("summary_title", "Súhrn")) + NL;
      byTag.forEach(function (x) {
        sb += q(x.tag.name) + "," + PDCalc.durationCsv(x.netMinutes, tf) + "," + x.shiftCount + NL;
      });
    }
    download(summaryFilename("csv"), "﻿" + sb, "text/csv;charset=utf-8");
  }

  function exportTxt() {
    var d = summaryShifts();
    var enr = enrichAll(d.list);
    var lines = [];
    lines.push(S("app_name", "Pracovná doba") + " — " + S("summary_title", "Súhrn"));
    if (d.from && d.to) lines.push(d.from.toLocaleDateString(PDI18n.current()) + " – " + d.to.toLocaleDateString(PDI18n.current()));
    var sum = PDCalc.summarize(enr, d.rules, d.wm);
    var tft = state.settings.timeFormat === "hours_minutes" ? "hours_minutes" : "decimal";
    lines.push(S("web_worked", "") + ": " + fmtDur(sum.netMinutes, tft) + " · " + S("web_stat_shifts", "") + ": " + sum.shiftCount + " · " + S("web_lunches", "") + ": " + sum.lunchBreakCount);
    lines.push("");
    enr.forEach(function (sh) {
      var dd = new Date(sh.startMs);
      lines.push(dd.getDate() + ". " + (dd.getMonth() + 1) + ". " + hhmm(sh.startMs) + "–" + hhmm(sh.endMs) + " · " + (sh.notes || ""));
    });
    download(summaryFilename("txt"), lines.join("\n"), "text/plain;charset=utf-8");
  }

  function exportJson() {
    state.settings.lastExportAt = Date.now();
    saveState();
    // Hash PIN-u do zálohy nepatrí: offline by sa z neho PIN dal zlomiť
    // (aj PBKDF2 je pri krátkom PIN-e rýchly). Obnovení importom = bez zámku.
    var copy = JSON.parse(JSON.stringify(state));
    if (copy.lock) copy.lock.hash = null;
    download("pracovnadoba-pwa-" + isoDate(new Date()) + ".json", JSON.stringify(copy, null, 2), "application/json");
    toast(S("web_local_saved", "Uložené"));
  }

  function sharePeriod() {
    var d = summaryShifts();
    var enr = enrichAll(d.list);
    var sum = PDCalc.summarize(enr, d.rules, d.wm);
    var text = S("app_name", "Pracovná doba") + " " + (d.from ? d.from.toLocaleDateString(PDI18n.current()) + "–" + d.to.toLocaleDateString(PDI18n.current()) : "") +
      ": " + fmtDur(sum.netMinutes, "decimal") + ", " + sum.shiftCount + "×";
    if (navigator.share) {
      navigator.share({ title: S("app_name", ""), text: text }).catch(function () {
        // Zdieľanie zrušené/zlyhalo → schránka ako fallback (bez tlačidla by
        // používateľ stratil vygenerovaný text).
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast(S("web_copied", "")); }).catch(function () {});
      });
    }
    else if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast(S("web_copied", "")); }).catch(function () { toast(S("web_local_error", "Chyba")); });
    else toast(text);
  }

  function bindSuhrn() {
    $("pd-sum-show").addEventListener("click", function () {
      ui.sumFrom = $("pd-sum-from").value; ui.sumTo = $("pd-sum-to").value;
      ui.sumLimit = 30;
      saveState().then(render);
    });
    var more = $("pd-sum-more");
    if (more) more.addEventListener("click", function () { ui.sumLimit += 30; render(); });
    var t = $("pd-sum-this");
    if (t) t.addEventListener("click", function () {
      ui.sumFrom = ""; ui.sumTo = "";
      ui.sumLimit = 30;
      var now = new Date();
      ui.monthKey = PDCalc.ymKey(PDCalc.monthOf(now, state.settings.monthStartDay || 1));
      saveState().then(render);
    });
    var se = $("pd-sum-emp");
    if (se) se.addEventListener("change", function () { ui.empFilterSum = se.value; ui.sumLimit = 30; render(); });
    var st = $("pd-sum-tag");
    if (st) st.addEventListener("change", function () { ui.tagFilterSum = st.value; ui.sumLimit = 30; render(); });
    var sp = $("pd-sum-person");
    if (sp) sp.addEventListener("change", function () { ui.personFilterSum = sp.value; ui.sumLimit = 30; render(); });
    $("pd-exp-csv").addEventListener("click", exportCsv);
    $("pd-exp-txt").addEventListener("click", exportTxt);
    $("pd-exp-json").addEventListener("click", exportJson);
    $("pd-exp-print").addEventListener("click", function () { doPrint(); });
    $("pd-exp-share").addEventListener("click", sharePeriod);
    $("pd-exp-copy").addEventListener("click", function () {
      var d = summaryShifts();
      var enr = enrichAll(d.list);
      var sum = PDCalc.summarize(enr, d.rules, d.wm);
      var tft = state.settings.timeFormat === "hours_minutes" ? "hours_minutes" : "decimal";
      var txt = S("web_worked", "") + ": " + fmtDur(sum.netMinutes, tft) + ", " + S("web_stat_shifts", "") + ": " + sum.shiftCount + ", " + S("web_lunches", "") + ": " + sum.lunchBreakCount;
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { toast(S("web_copied", "")); }).catch(function () { toast(S("web_local_error", "Chyba")); });
    });
    var cp = $("pd-clean-prev");
    if (cp) cp.addEventListener("click", function () {
      ui.cleanupDate = $("pd-clean-date").value;
      if (!parseIsoDate(ui.cleanupDate)) { toast(S("web_invalid_date", "")); return; }
      var cut = PDCalc.cutoffMillis(ui.cleanupDate);
      var prev = PDCalc.oldShiftsPreview(state.shifts, cut);
      ui.cleanupPreview = prev.count
        ? F("web_cleanup_preview", [prev.count, fmtDur(prev.minutes, "decimal")], "")
        : S("web_range_empty", "");
      saveState().then(render);
    });
    var go = $("pd-clean-go");
    if (go) go.addEventListener("click", function () {
      var cut = PDCalc.cutoffMillis(ui.cleanupDate);
      var removed = state.shifts.filter(function (s) { return s.startMs < cut; });
      // Správny kľúč s počtom (web_cleanup_confirm), nie vymazanie-všetkého text.
      if (!removed.length || !window.confirm(F("web_cleanup_confirm", [removed.length], ""))) return;
      var before = state.shifts.length;
      state.shifts = state.shifts.filter(function (s) { return s.startMs >= cut; });
      ui.cleanupPreview = F("web_cleaned_up", [before - state.shifts.length], "");
      saveState().then(render);
      undoToast(F("web_cleaned_up", [removed.length], ""), function () {
        state.shifts = state.shifts.concat(removed);
        ui.cleanupPreview = "";
        saveState().then(render);
      });
    });
  }

  // -------------------------------------------------------------- značky ---
  function viewZnacky() {
    var h = '<section class="card"><h2>' + esc(S("web_tag_list", "Značky")) + "</h2>";
    h += '<p class="hint">' + esc(S("web_tags_hint", "")) + "</p>";
    h += '<label class="check"><input type="checkbox" id="pd-show-arch"' + (ui.showArchivedTags ? " checked" : "") + "> " + esc(S("web_archived", "(archivovaná)")) + "</label>";
    var list = state.tags.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base" }); });
    if (!ui.showArchivedTags) list = list.filter(function (t) { return !t.archived; });
    if (!list.length) h += '<p class="hint">' + esc(S("web_tags_empty", "")) + "</p>";
    else h += list.map(function (t) {
      var emp = t.employerId ? employerOf(t.employerId) : null;
      return '<div class="kv"><span><span class="dot" style="background:' + esc(t.color || "#1565C0") + '"></span> ' + esc(t.name) +
        (t.archived ? " " + esc(S("web_archived", "")) : "") +
        (t.rate > 0 ? " · " + esc(PDCalc.money(t.rate)) + "/h" : "") +
        (emp ? " · " + esc(emp.name) : "") + "</span>" +
        '<span><button class="btn text small" data-tag-edit="' + esc(t.id) + '" type="button">' + esc(S("edit", "Upraviť")) + '</button><button class="btn text small danger" data-tag-del="' + esc(t.id) + '" type="button">' + esc(S("delete", "Vymazať")) + "</button></span></div>";
    }).join("");
    h += '<div class="row"><input type="text" id="pd-tag-name" placeholder="' + esc(S("web_new_tag_placeholder", "")) + '"><button class="btn small" id="pd-tag-add" type="button">+ ' + esc(S("add", "Pridať")) + "</button></div>";
    h += "</section>";
    if (ui.editingTag) h += tagDialogHtml();
    return h;
  }
  function tagDialogHtml() {
    var t = state.tags.find(function (x) { return String(x.id) === String(ui.editingTag); });
    if (!t) return "";
    var h = '<section class="card"><h2>' + esc(F("web_edit_tag_named", [t.name], t.name)) + "</h2>";
    h += '<label class="field"><span>' + esc(S("web_name", "Názov")) + '</span><input type="text" id="pd-t-name" value="' + esc(t.name) + '"></label>';
    h += '<div class="subhead">' + esc(S("web_color_label", "Farba")) + '</div><div>' + PDCalc.PRESETS.map(function (c) {
      return '<span class="preset' + (String(t.color).toUpperCase() === c ? " sel" : "") + '" data-color="' + c + '" style="background:' + c + '"></span>';
    }).join("") + '</div><label class="field"><span>' + esc(S("color_custom_label", "Hex")) + '</span><input type="text" id="pd-t-color" value="' + esc(t.color || "") + '"></label>';
    h += '<label class="field"><span>' + esc(S("web_tag_rate_label", "Sadzba")) + '</span><input type="text" inputmode="decimal" id="pd-t-rate" value="' + esc(t.rate || 0) + '"></label>';
    h += '<label class="field"><span>' + esc(S("web_tag_employer_filter", "")) + '</span><select id="pd-t-emp"><option value="">' + esc(S("web_all_shifts", "Všetky")) + "</option>" +
      state.employers.map(function (e) { return '<option value="' + esc(e.id) + '"' + (String(t.employerId) === String(e.id) ? " selected" : "") + ">" + esc(e.name) + "</option>"; }).join("") + "</select></label>";
    h += '<label class="check"><input type="checkbox" id="pd-t-sep"' + (t.separateInSummary ? " checked" : "") + "> " + esc(S("web_separate_in_summary", "")) + "</label>";
    h += '<label class="check"><input type="checkbox" id="pd-t-exp"' + (t.showInExport ? " checked" : "") + "> " + esc(S("web_in_export", "v exporte")) + "</label>";
    h += '<label class="check"><input type="checkbox" id="pd-t-arch"' + (t.archived ? " checked" : "") + "> " + esc(S("web_archived_label", "")) + "</label>";
    h += '<div class="row end"><button class="btn outline" id="pd-t-cancel" type="button">' + esc(S("cancel", "")) + '</button><button class="btn" id="pd-t-save" type="button">' + esc(S("save", "")) + "</button></div></section>";
    return h;
  }
  function bindZnacky() {
    var sa = $("pd-show-arch");
    if (sa) sa.addEventListener("change", function () { ui.showArchivedTags = sa.checked; render(); });
    $("pd-tag-add").addEventListener("click", function () {
      var name = ($("pd-tag-name").value || "").trim();
      if (!name) { toast(S("web_enter_tag_name", "")); return; }
      if (state.tags.some(function (t) { return t.name.toLowerCase() === name.toLowerCase(); })) { toast(S("tag_name_duplicate", "")); return; }
      state.tags.push({ id: uid(), name: name, color: nextFreeTagColor(), separateInSummary: false, showInExport: true, archived: false, employerId: 0, rate: 0 });
      saveState().then(render);
    });
    document.querySelectorAll("[data-tag-edit]").forEach(function (b) {
      b.addEventListener("click", function () { ui.editingTag = b.getAttribute("data-tag-edit"); render(); });
    });
    document.querySelectorAll("[data-tag-del]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-tag-del");
        var t = state.tags.find(function (x) { return String(x.id) === String(id); });
        if (!window.confirm(F("web_delete_tag_confirm", [t ? t.name : ""], ""))) return;
        state.tags = state.tags.filter(function (x) { return String(x.id) !== String(id); });
        // Aktívny filter po zmazanej značke zmyť — inak by mesiac tiho zostal
        // prázdny bez viditeľného spôsobu resetu.
        if (String(ui.tagFilter) === String(id)) ui.tagFilter = "";
        if (String(ui.tagFilterSum) === String(id)) ui.tagFilterSum = "";
        state.shifts.forEach(function (s) {
          s.tagIds = (s.tagIds || []).filter(function (x) { return String(x) !== String(id); });
          (s.segments || []).forEach(function (sg) { sg.tagIds = (sg.tagIds || []).filter(function (x) { return String(x) !== String(id); }); });
        });
        saveState().then(render);
      });
    });
    document.querySelectorAll("[data-color]").forEach(function (el) {
      el.addEventListener("click", function () { $("pd-t-color").value = el.getAttribute("data-color"); document.querySelectorAll("[data-color]").forEach(function (x) { x.classList.remove("sel"); }); el.classList.add("sel"); });
    });
    var c = $("pd-t-cancel"), sv = $("pd-t-save");
    if (c) c.addEventListener("click", function () { ui.editingTag = null; render(); });
    if (sv) sv.addEventListener("click", function () {
      var t = state.tags.find(function (x) { return String(x.id) === String(ui.editingTag); });
      if (!t) return;
      var name = ($("pd-t-name").value || "").trim();
      if (!name) { toast(S("web_enter_tag_name", "")); return; }
      if (state.tags.some(function (x) { return String(x.id) !== String(t.id) && x.name.toLowerCase() === name.toLowerCase(); })) { toast(S("tag_name_duplicate", "")); return; }
      var col = PDCalc.parseHex($("pd-t-color").value) || t.color;
      t.name = name; t.color = col;
      t.rate = Math.min(10000, Math.max(0, parseDec($("pd-t-rate").value, 0)));
      t.employerId = $("pd-t-emp").value || 0;
      t.separateInSummary = $("pd-t-sep").checked;
      t.showInExport = $("pd-t-exp").checked;
      t.archived = $("pd-t-arch").checked;
      ui.editingTag = null;
      saveState().then(render);
    });
  }

  // -------------------------------------------------------- zamestnávatelia ---
  function viewEmployers() {
    var h = '<section class="card"><h2>' + esc(S("web_employer_list", "Zamestnávatelia")) + "</h2>";
    h += '<p class="hint">' + esc(S("web_employers_hint", "")) + "</p>";
    h += '<label class="check"><input type="checkbox" id="pd-multi"' + (state.settings.multiEmployer ? " checked" : "") + "> " + esc(S("multi_employer_label", "Zaznamenávať zmeny pre viacerých zamestnávateľov")) + "</label>";
    var unassigned = state.shifts.filter(function (s) { return !s.employerId; }).length;
    if (unassigned) h += '<p class="hint">' + esc(F("web_unassigned_count", [unassigned], "")) + '</p><div class="row"><select id="pd-assign-sel">' + employerOptions("") + '</select><button class="btn outline small" id="pd-assign-all" type="button">' + esc(S("web_assign_all_unassigned", "")) + "</button></div>";
    if (!state.employers.length) h += '<p class="hint">—</p>';
    else h += state.employers.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base" }); }).map(function (e) {
      var flags = [];
      if (e.isDefault) flags.push(S("web_default_suffix", "(predvolený)"));
      if (e.customLunch) flags.push(S("web_flag_custom_lunch", "obed"));
      if (e.customRate) flags.push(PDCalc.money(e.rate || 0) + "/h");
      if (e.customRounding) flags.push("±" + (e.roundingMinutes || 0));
      if (e.customPdfStyle) flags.push(S("web_flag_custom_pdf", "PDF"));
      return '<div class="kv"><span><span class="dot" style="background:' + esc(e.color || "#1565C0") + '"></span> ' + esc(e.name) + " " + esc(flags.join(" · ")) + "</span>" +
        '<span><button class="btn text small" data-emp-edit="' + esc(e.id) + '" type="button">' + esc(S("edit", "")) + '</button><button class="btn text small danger" data-emp-del="' + esc(e.id) + '" type="button">' + esc(S("delete", "")) + "</button></span></div>";
    }).join("");
    h += '<div class="row"><input type="text" id="pd-emp-name" placeholder="' + esc(S("web_name", "Názov")) + '"><button class="btn small" id="pd-emp-add" type="button">+ ' + esc(S("add", "")) + "</button></div>";
    h += "</section>";
    if (ui.editingEmployer) h += employerDialogHtml();
    return h;
  }
  function employerDialogHtml() {
    var e = state.employers.find(function (x) { return String(x.id) === String(ui.editingEmployer); });
    if (!e) return "";
    function num(id, val, label) { return '<label class="field"><span>' + esc(label) + '</span><input type="text" inputmode="decimal" id="' + id + '" value="' + esc(val) + '"></label>'; }
    var h = '<section class="card"><h2>' + esc(F("web_edit_employer_named", [e.name], e.name)) + "</h2>";
    h += '<label class="field"><span>' + esc(S("web_name", "")) + '</span><input type="text" id="pd-e-name" value="' + esc(e.name) + '"></label>';
    h += '<div class="subhead">' + esc(S("web_color_label", "Farba")) + '</div><div>' + PDCalc.PRESETS.map(function (c) {
      return '<span class="preset' + (String(e.color).toUpperCase() === c ? " sel" : "") + '" data-ecolor="' + c + '" style="background:' + c + '"></span>';
    }).join("") + '</div><label class="field"><span>' + esc(S("color_custom_label", "Hex")) + '</span><input type="text" id="pd-e-color" value="' + esc(e.color || "") + '"></label>';
    h += '<label class="check"><input type="checkbox" id="pd-e-def"' + (e.isDefault ? " checked" : "") + "> " + esc(S("web_default_suffix", "")) + "</label>";
    h += '<label class="field"><span>' + esc(S("web_export_name_label", "")) + '</span><input type="text" id="pd-e-export" value="' + esc(e.exportName || "") + '"></label>';
    h += '<label class="field"><span>' + esc(S("user_name_label", "")) + '</span><input type="text" id="pd-e-user" value="' + esc(e.userName || "") + '"></label>';
    h += '<label class="field"><span>' + esc(S("web_pdf_title_label", "Názov PDF")) + '</span><input type="text" id="pd-e-ptitle" value="' + esc(e.pdfTitle || "") + '"></label>';
    h += '<h3>' + esc(S("web_lunch_legend", "Obed")) + '</h3><label class="check"><input type="checkbox" id="pd-e-clunch"' + (e.customLunch ? " checked" : "") + "> " + esc(S("web_custom_lunch_rules", "")) + "</label>";
    h += '<div class="grid2"><label class="check"><input type="checkbox" id="pd-e-deduct"' + (e.deductLunch ? " checked" : "") + "> " + esc(S("web_deduct_lunch", "")) + "</label>" +
      num("pd-e-after", e.lunchAfterHours || 6, S("web_lunch_after_hours", "")) + "</div>";
    h += '<h3>' + esc(S("web_rate_legend", "Sadzba")) + '</h3><label class="check"><input type="checkbox" id="pd-e-crate"' + (e.customRate ? " checked" : "") + "> " + esc(S("employer_custom_rate", "Vlastná sadzba")) + "</label>" +
      num("pd-e-rate", e.rate || 0, S("web_rate_per_hour", "")) +
      '<label class="check"><input type="checkbox" id="pd-e-ctag"' + (e.customTagRates ? " checked" : "") + "> " + esc(S("employer_custom_tag_rates", "Vlastné sadzby značiek")) + '</label><label class="check"><input type="checkbox" id="pd-e-utag"' + (e.useTagRates ? " checked" : "") + "> " + esc(S("web_use_tag_rates", "Použiť")) + "</label>" +
      '<label class="check"><input type="checkbox" id="pd-e-cshift"' + (e.customShiftRates ? " checked" : "") + "> " + esc(S("employer_custom_shift_rates", "Vlastné sadzby zmien")) + '</label><label class="check"><input type="checkbox" id="pd-e-ushift"' + (e.useShiftRates ? " checked" : "") + "> " + esc(S("web_use_shift_rates", "Použiť")) + "</label>";
    h += '<h3>' + esc(S("rounding_section", "Zaokrúhľovanie")) + "</h3>" + '<label class="check"><input type="checkbox" id="pd-e-cround"' + (e.customRounding ? " checked" : "") + "> " + esc(S("employer_custom_rounding", "Vlastné")) + "</label>" +
      '<div class="grid2"><label class="field"><span>' + esc(S("web_step", "")) + '</span><select id="pd-e-rmin">' + [0, 5, 10, 15, 20, 30].map(function (v) { return '<option value="' + v + '"' + (Number(e.roundingMinutes) === v ? " selected" : "") + ">" + (v === 0 ? esc(S("rounding_off", "Vyp.")) : v) + "</option>"; }).join("") + '</select></label>' +
      '<label class="field"><span>' + esc(S("rounding_mode_label", "Spôsob")) + '</span><select id="pd-e-rmode">' + [["nearest", S("rounding_mode_nearest", "Najbližšie")], ["up", S("rounding_mode_up", "Nahor")], ["down", S("rounding_mode_down", "Nadol")]].map(function (x) { return '<option value="' + x[0] + '"' + (e.roundingMode === x[0] ? " selected" : "") + ">" + esc(x[1]) + "</option>"; }).join("") + "</select></label></div>";
    h += '<h3>' + esc(S("web_export_heading", "Export")) + '</h3><label class="check"><input type="checkbox" id="pd-e-cexp"' + (e.customExport ? " checked" : "") + "> " + esc(S("web_custom_columns", "")) + "</label>";
    h += '<div class="grid2"><label class="field"><span>' + esc(S("web_columns_csv", "Stĺpce CSV")) + '</span><input type="text" id="pd-e-cols-csv" value="' + esc(e.exportColumnsCsv || "") + '"></label>' +
      '<label class="field"><span>' + esc(S("web_columns_pdf", "Stĺpce PDF")) + '</span><input type="text" id="pd-e-cols-pdf" value="' + esc(e.exportColumnsPdf || "") + '"></label></div>' +
      '<p class="hint">date, from, to, duration, break, segments, tags, notes, position, employer, earnings</p>' +
      '<div class="grid2"><label class="check"><input type="checkbox" id="pd-e-lunchcount"' + (e.showLunchCount !== false ? " checked" : "") + "> " + esc(S("web_lunches", "Obedy")) + '</label><label class="check"><input type="checkbox" id="pd-e-shiftcount"' + (e.showShiftCount !== false ? " checked" : "") + "> " + esc(S("export_shift_count_label", "Počet zmien")) + "</label></div>";
    h += '<label class="field"><span>' + esc(S("web_pdf_subtitle_label", "Poznámka pod nadpisom PDF")) + '</span><input type="text" id="pd-e-psub" value="' + esc(e.pdfSubtitle || "") + '"></label>';
    h += '<label class="field"><span>' + esc(S("web_pdf_footer_label", "Text na spodok PDF")) + '</span><input type="text" id="pd-e-pfoot" value="' + esc(e.pdfFooter || "") + '"></label>';
    h += '<h3>' + esc(S("pdf_style_section", "Vzhľad PDF exportu")) + '</h3><label class="check"><input type="checkbox" id="pd-e-cpdf"' + (e.customPdfStyle ? " checked" : "") + "> " + esc(S("employer_custom_pdf_style", "Vlastný vzhľad PDF")) + "</label>" +
      '<div class="grid2" id="pd-e-pdfstyle"' + (e.customPdfStyle ? "" : ' style="display:none"') + ">" +
      '<label class="field"><span>' + esc(S("pdf_template_label", "Šablóna PDF")) + '</span><select id="pd-e-ptpl">' + PDCalc.PDF_TEMPLATES.map(function (t) {
        var cur = PDCalc.PDF_TEMPLATES.indexOf(e.pdfTemplate) >= 0 ? e.pdfTemplate : state.settings.pdfTemplate;
        return '<option value="' + t + '"' + (cur === t ? " selected" : "") + ">" + esc(S("pdf_template_" + t, t)) + "</option>";
      }).join("") + '</select></label>' +
      '<label class="field"><span>' + esc(S("pdf_color_label", "Farba PDF")) + '</span><input type="color" id="pd-e-pcolor" value="' + esc(e.pdfColor || state.settings.pdfColor || "#1565C0") + '"></label></div>' +
      '<p class="hint">' + esc(S("employer_custom_pdf_style_hint", "")) + "</p>";
    h += '<h3>' + esc(S("wall_time_section", "Čas bez zmeny pásma")) + '</h3><label class="check"><input type="checkbox" id="pd-e-cwall"' + (e.customWallTime ? " checked" : "") + "> " + esc(S("employer_custom_wall_time", "")) + "</label>" +
      '<label class="check"><input type="checkbox" id="pd-e-wall"' + (e.wallTime ? " checked" : "") + "> " + esc(S("employer_wall_time", "")) + "</label>";
    h += '<div class="row end"><button class="btn outline" id="pd-e-cancel" type="button">' + esc(S("cancel", "")) + '</button><button class="btn" id="pd-e-save" type="button">' + esc(S("save", "")) + "</button></div></section>";
    return h;
  }
  function bindEmployers() {
    var m = $("pd-multi");
    if (m) m.addEventListener("change", function () {
      state.settings.multiEmployer = m.checked;
      // Vypnutie multi-employer počas aktívneho filtra by tiho filtrovalo
      // mesiac ďalej — vynuluj, UI preto že filter sa aj tak schová.
      if (!state.settings.multiEmployer) { ui.empFilter = ""; ui.empFilterSum = ""; }
      saveState().then(render);
    });
    var add = $("pd-emp-add");
    if (add) add.addEventListener("click", function () {
      var name = ($("pd-emp-name").value || "").trim();
      if (!name) { toast(S("web_enter_employer_name", "")); return; }
      if (state.employers.some(function (e) { return e.name.toLowerCase() === name.toLowerCase(); })) { toast(S("employer_name_duplicate", "")); return; }
      var isFirst = !state.employers.length;
      state.employers.push({ id: uid(), name: name, color: nextFreeTagColor(), isDefault: isFirst,
        exportName: "", userName: "", pdfTitle: "", pdfSubtitle: "", pdfFooter: "",
        customLunch: false, deductLunch: true, lunchAfterHours: 6,
        customRate: false, rate: 0, customTagRates: false, useTagRates: true,
        customShiftRates: false, useShiftRates: true,
        customRounding: false, roundingMinutes: 0, roundingMode: "nearest",
        customWallTime: false, wallTime: false, customExport: false,
        exportColumnsCsv: "", exportColumnsPdf: "", showLunchCount: true, showShiftCount: true,
        customPdfStyle: false, pdfTemplate: "", pdfColor: "" });
      saveState().then(render);
    });
    var aa = $("pd-assign-all");
    if (aa) aa.addEventListener("click", function () {
      var sel = $("pd-assign-sel").value;
      if (!sel) { toast(S("web_pick_employer", "")); return; }
      state.shifts.forEach(function (s) { if (!s.employerId) s.employerId = sel || 0; });
      saveState().then(render);
    });
    document.querySelectorAll("[data-emp-edit]").forEach(function (b) {
      b.addEventListener("click", function () { ui.editingEmployer = b.getAttribute("data-emp-edit"); render(); });
    });
    document.querySelectorAll("[data-emp-del]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-emp-del");
        var e = employerOf(id);
        if (!window.confirm(F("web_delete_employer_confirm", [e ? e.name : ""], ""))) return;
        state.employers = state.employers.filter(function (x) { return String(x.id) !== String(id); });
        // Aktívny filter po zmazanom zamestnávateľovi zmyť (rovnaké tihe prázdno).
        if (String(ui.empFilter) === String(id)) ui.empFilter = "";
        if (String(ui.empFilterSum) === String(id)) ui.empFilterSum = "";
        state.shifts.forEach(function (s) { if (String(s.employerId) === String(id)) s.employerId = 0; });
        state.tags.forEach(function (t) { if (String(t.employerId) === String(id)) t.employerId = 0; });
        // Bez predvoleného zamestnávateľa povýš prvého — nová zmena inak
        // predvyplní nezaradené (Android: default vždy existuje).
        if (state.employers.length && !state.employers.some(function (x) { return x.isDefault; })) state.employers[0].isDefault = true;
        saveState().then(render);
      });
    });
    document.querySelectorAll("[data-ecolor]").forEach(function (el) {
      el.addEventListener("click", function () { $("pd-e-color").value = el.getAttribute("data-ecolor"); });
    });
    // Vlastný vzhľad PDF: polia šablóny/farby sa ukážu až so zaškrtnutým
    // prepínačom (parita s Androidom — bez vlastného vzhľadu sa nezobrazujú).
    var cpdf = $("pd-e-cpdf");
    if (cpdf) cpdf.addEventListener("change", function () {
      var box = $("pd-e-pdfstyle");
      if (box) box.style.display = cpdf.checked ? "" : "none";
    });
    var c = $("pd-e-cancel"), sv = $("pd-e-save");
    if (c) c.addEventListener("click", function () { ui.editingEmployer = null; render(); });
    if (sv) sv.addEventListener("click", function () {
      var e = state.employers.find(function (x) { return String(x.id) === String(ui.editingEmployer); });
      if (!e) return;
      var name = ($("pd-e-name").value || "").trim();
      if (!name) { toast(S("web_enter_employer_name", "")); return; }
      e.name = name;
      e.color = PDCalc.parseHex($("pd-e-color").value) || e.color;
      var wasDef = e.isDefault;
      e.isDefault = $("pd-e-def").checked;
      if (e.isDefault && !wasDef) state.employers.forEach(function (x) { if (String(x.id) !== String(e.id)) x.isDefault = false; });
      e.exportName = $("pd-e-export").value || "";
      e.userName = $("pd-e-user").value || "";
      e.pdfTitle = $("pd-e-ptitle").value || "";
      e.customLunch = $("pd-e-clunch").checked;
      e.deductLunch = $("pd-e-deduct").checked;
      // Obed po X hodín: klamp 0–24 (inak by záporný/desatinný vstup poticho
      // zmenil prah obedu všetkým zmenám tohto zamestnávateľa).
      e.lunchAfterHours = Math.min(12, Math.max(4, parseDec($("pd-e-after").value, 6)));
      e.customRate = $("pd-e-crate").checked;
      e.rate = Math.min(10000, Math.max(0, parseDec($("pd-e-rate").value, 0)));
      e.customTagRates = $("pd-e-ctag").checked;
      e.useTagRates = $("pd-e-utag").checked;
      e.customShiftRates = $("pd-e-cshift").checked;
      e.useShiftRates = $("pd-e-ushift").checked;
      e.customRounding = $("pd-e-cround").checked;
      e.roundingMinutes = parseInt($("pd-e-rmin").value, 10) || 0;
      e.roundingMode = $("pd-e-rmode").value || "nearest";
      e.customExport = $("pd-e-cexp").checked;
      e.exportColumnsCsv = ($("pd-e-cols-csv").value || "").trim();
      e.exportColumnsPdf = ($("pd-e-cols-pdf").value || "").trim();
      e.showLunchCount = $("pd-e-lunchcount").checked;
      e.showShiftCount = $("pd-e-shiftcount").checked;
      e.pdfSubtitle = $("pd-e-psub").value || "";
      e.pdfFooter = $("pd-e-pfoot").value || "";
      e.customPdfStyle = $("pd-e-cpdf").checked;
      e.pdfTemplate = ($("pd-e-ptpl").value || "").trim();
      e.pdfColor = ($("pd-e-pcolor").value || "").trim();
      e.customWallTime = $("pd-e-cwall").checked;
      e.wallTime = $("pd-e-wall").checked;
      ui.editingEmployer = null;
      saveState().then(render);
    });
  }

  // ---------------------------------------------------------------- osoby ---
  function viewOsoby() {
    var h = '<section class="card"><h2>' + esc(S("web_people_list", "Osoby")) + "</h2>";
    if (!state.persons.length) h += '<p class="hint">' + esc(S("web_people_empty", "")) + "</p>";
    else h += state.persons.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base" }); }).map(function (p) {
      var n = state.shifts.filter(function (s) { return (s.personIds || []).indexOf(p.id) >= 0; }).length;
      return '<div class="kv"><span>' + esc(p.name) + " · " + n + "</span>" +
        '<span><button class="btn text small" data-person-edit="' + esc(p.id) + '" type="button">' + esc(S("edit", "")) + '</button><button class="btn text small danger" data-person-del="' + esc(p.id) + '" type="button">' + esc(S("delete", "")) + "</button></span></div>";
    }).join("");
    h += '<div class="row"><input type="text" id="pd-person-name" placeholder="' + esc(S("web_name", "")) + '"><button class="btn small" id="pd-person-add" type="button">+ ' + esc(S("add", "")) + "</button></div>";
    h += "</section>";
    if (ui.editingPerson) {
      var p = state.persons.find(function (x) { return String(x.id) === String(ui.editingPerson); });
      if (p) h += '<section class="card"><h2>' + esc(F("web_edit_person_named", [p.name], p.name)) + '</h2><label class="field"><span>' + esc(S("web_name", "")) + '</span><input type="text" id="pd-p-name" value="' + esc(p.name) + '"></label><div class="row end"><button class="btn outline" id="pd-p-cancel" type="button">' + esc(S("cancel", "")) + '</button><button class="btn" id="pd-p-save" type="button">' + esc(S("save", "")) + "</button></div></section>";
    }
    return h;
  }
  function bindOsoby() {
    $("pd-person-add").addEventListener("click", function () {
      var name = ($("pd-person-name").value || "").trim();
      if (!name) { toast(S("web_enter_person_name", "")); return; }
      if (state.persons.some(function (p) { return p.name.toLowerCase() === name.toLowerCase(); })) { toast(S("person_name_duplicate", "")); return; }
      state.persons.push({ id: uid(), name: name });
      saveState().then(render);
    });
    document.querySelectorAll("[data-person-edit]").forEach(function (b) {
      b.addEventListener("click", function () { ui.editingPerson = b.getAttribute("data-person-edit"); render(); });
    });
    document.querySelectorAll("[data-person-del]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-person-del");
        var p = state.persons.find(function (x) { return String(x.id) === String(id); });
        if (!window.confirm(F("web_delete_person_confirm", [p ? p.name : ""], ""))) return;
        state.persons = state.persons.filter(function (x) { return String(x.id) !== String(id); });
        state.shifts.forEach(function (s) { s.personIds = (s.personIds || []).filter(function (x) { return String(x) !== String(id); }); });
        // Aktívny filter podľa zmazanej osoby by inak schoval všetky zmeny.
        if (String(ui.personFilter) === String(id)) ui.personFilter = "";
        if (String(ui.personFilterSum) === String(id)) ui.personFilterSum = "";
        saveState().then(render);
      });
    });
    var c = $("pd-p-cancel"), sv = $("pd-p-save");
    if (c) c.addEventListener("click", function () { ui.editingPerson = null; render(); });
    if (sv) sv.addEventListener("click", function () {
      var p = state.persons.find(function (x) { return String(x.id) === String(ui.editingPerson); });
      var name = ($("pd-p-name").value || "").trim();
      if (!p || !name) return;
      p.name = name; ui.editingPerson = null;
      saveState().then(render);
    });
  }

  // ------------------------------------------------------------ nastavenia ---
  // Kategórie sú <details> — zbaliteľné a predvolene zbalené, dlhý zoznam
  // tak nepreteká celou stránkou (parita s Android submenu).
  function setOpen(title) {
    return '<details class="card set"><summary><span>' + esc(title) + "</span><span class=\"chev\" aria-hidden=\"true\"></span></summary><div class=\"setbody\">";
  }
  function setClose() { return "</div></details>"; }
  function viewNastavenia() {
    var st = state.settings, e = st.earn || {};
    var h = "";
    h += setOpen(S("web_language", "Jazyk")) + "<div class='chips'>" +
      LANGS.map(function (l) { return '<button class="chip' + (PDI18n.current() === l ? " on" : "") + '" data-lang="' + l + '" type="button">' + esc(l) + "</button>"; }).join("") + "</div>" + setClose();
    h += setOpen(S("theme_section", "Téma")) + "<div class='chips'>" +
      [["system", S("theme_system", "Systém")], ["light", S("theme_light", "Svetlá")], ["dark", S("theme_dark", "Tmavá")], ["amoled", S("theme_amoled", "AMOLED")]].map(function (x) {
        return '<button class="chip' + (st.theme === x[0] ? " on" : "") + '" data-theme="' + x[0] + '" type="button">' + esc(x[1]) + "</button>";
      }).join("") + "</div>" +
      '<div class="field"><span>' + esc(S("accent_section", "Farba aplikácie")) + "</span>" + accentPickerHtml("pd-accent") + "</div>" +
      '<label class="field"><span>' + esc(S("web_time_format_label", "Zobrazovanie rozsahu času")) + '</span><select id="pd-tf"><option value="decimal"' + (st.timeFormat !== "hours_minutes" ? " selected" : "") + ">" + esc(S("web_time_format_decimal", "Desiatkovo")) + '</option><option value="hours_minutes"' + (st.timeFormat === "hours_minutes" ? " selected" : "") + ">" + esc(S("web_time_format_hhmm", "Hodiny:minúty")) + "</option></select></label>" + setClose();
    h += setOpen(S("web_shifts_card_title", "Zmeny")) +
      '<div class="grid2"><label class="field"><span>' + esc(S("web_month_start_label", "Začiatok mesiaca")) + '</span><input type="number" min="1" max="28" id="pd-monthstart" value="' + esc(st.monthStartDay || 1) + '"></label>' +
      '<label class="field"><span>' + esc(S("web_set_shift_length", "Dĺžka novej zmeny")) + '</span><input type=\'number\' min=\'60\' max=\'960\' step=\'15\' id=\'pd-shiftlen\' value=\'' + esc(st.shiftLengthMinutes || 480) + "'></label>" +
      '<label class="field"><span>' + esc(S("rounding_section", "Zaokrúhľovanie")) + '</span><select id="pd-round"><option value="0"' + (!st.roundingMinutes ? " selected" : "") + ">" + esc(S("rounding_off", "Vypnuté")) + "</option>" + [5, 10, 15, 20, 30].map(function (v) { return '<option value="' + v + '"' + (st.roundingMinutes === v ? " selected" : "") + ">" + esc(F("rounding_minutes", [v], v + " min")) + "</option>"; }).join("") + "</select></label>" +
      '<label class="field"><span>' + esc(S("rounding_mode_label", "Spôsob")) + '</span><select id="pd-roundmode">' + [["nearest", S("rounding_mode_nearest", "Najbližšie")], ["up", S("rounding_mode_up", "Nahor")], ["down", S("rounding_mode_down", "Nadol")]].map(function (x) { return '<option value="' + x[0] + '"' + (st.roundingMode === x[0] ? " selected" : "") + ">" + esc(x[1]) + "</option>"; }).join("") + "</select></label></div>" +
      '<p class="hint">' + esc(S("web_set_hint_month", "")) + "</p>" +
      '<p class="hint">' + esc(S("web_set_hint_shift_length", "")) + "</p>" +
      '<p class="hint">' + esc(S("rounding_hint", "")) + "</p>" +
      '<label class="check"><input type="checkbox" id="pd-deduct"' + (st.deductLunch ? " checked" : "") + "> " + esc(S("web_deduct_lunch", "Odpočítavať obed")) + "</label>" +
      '<div class="grid2"><label class="field"><span>' + esc(S("web_lunch_after_hours", "Obed po hodinách")) + '</span><input type="text" inputmode="decimal" id="pd-after" value="' + esc(st.lunchAfterHours) + '"></label>' +
      '<label class="field"><span>' + esc(S("lunch_window_section", "Obedové okno")) + '</span><div class="row" style="margin:0"><input type="time" id="pd-win-from" value="' + pad(Math.floor((st.lunchWindowStart == null ? 660 : st.lunchWindowStart) / 60)) + ":" + pad((st.lunchWindowStart == null ? 660 : st.lunchWindowStart) % 60) + '"><input type="time" id="pd-win-to" value="' + pad(Math.floor((st.lunchWindowEnd == null ? 840 : st.lunchWindowEnd) / 60)) + ":" + pad((st.lunchWindowEnd == null ? 840 : st.lunchWindowEnd) % 60) + '"></div></label></div>' +
      '<p class="hint">' + esc(S("lunch_window_hint", "")) + "</p>" +
      '<label class="check"><input type="checkbox" id="pd-wall"' + (st.wallTime ? " checked" : "") + "> " + esc(S("wall_time_label", "Bez zmeny pásma")) + "</label>" +
      '<p class="hint">' + esc(S("wall_time_hint", "")) + "</p>" +
      '<label class="check"><input type="checkbox" id="pd-locen"' + (st.locationEnabled ? " checked" : "") + "> " + esc(S("location_section", "Poloha")) + "</label>" +
      '<p class="hint">' + esc(S("web_set_hint_location", "")) + "</p>" +
      '<div class="row"><button class="btn small" id="pd-set-save" type="button">' + esc(S("web_save_settings", "Uložiť")) + "</button></div>" + setClose();
    // Export stĺpce.
    var allCols = ["date", "from", "to", "duration", "break", "segments", "tags", "notes", "position", "employer", "earnings"];
    var curTpl = PDCalc.PDF_TEMPLATES.indexOf(st.pdfTemplate) >= 0 ? st.pdfTemplate : "classic";
    var colLabel = { date: S("date", "Dátum"), from: S("from", "Od"), to: S("to", "Do"), duration: S("web_worked", "Trvanie"), break: S("web_breaks", "Prestávka"), segments: S("segments_section", "Úseky"), tags: S("web_tag", "Značky"), notes: S("notes", "Poznámka"), position: S("web_local_location", "Poloha"), employer: S("web_local_employer", "Zamestnávateľ"), earnings: S("web_earn_estimate", "Odhad") };
    h += setOpen(S("web_export_heading", "Export")) +
      '<div class="subhead">CSV</div><div class="chips">' + allCols.map(function (c) {
        var on = (st.exportColumnsCsv || []).indexOf(c) >= 0;
        return '<label class="chip' + (on ? " on" : "") + '"><input type="checkbox" class="pd-csvcol" value="' + c + '"' + (on ? " checked" : "") + ">" + esc(colLabel[c] || c) + "</label>";
      }).join("") + "</div>" +
      '<p class="hint">' + esc(S("web_set_hint_columns", "")) + "</p>" +
      '<label class="check"><input type="checkbox" id="pd-lunchcount"' + (st.showLunchCount ? " checked" : "") + "> " + esc(S("export_lunch_count_label", "Počet obedov")) + "</label>" +
      '<p class="hint">' + esc(S("export_lunch_count_hint", "")) + "</p>" +
      '<label class="check"><input type="checkbox" id="pd-shiftcount"' + (st.showShiftCount ? " checked" : "") + "> " + esc(S("export_shift_count_label", "Počet zmien")) + "</label>" +
      '<p class="hint">' + esc(S("export_shift_count_hint", "")) + "</p>" +
      '<label class="field"><span>CSV ' + esc(S("web_time", "Čas")) + '</span><select id="pd-csvtf"><option value="decimal"' + (st.csvTimeFormat !== "hours_minutes" ? " selected" : "") + '>7.50</option><option value="hours_minutes"' + (st.csvTimeFormat === "hours_minutes" ? " selected" : "") + '>7:30</option></select></label>' +
      '<div class="subhead">PDF</div><div class="chips">' + allCols.map(function (c) {
        var on = (st.exportColumnsPdf || []).indexOf(c) >= 0;
        return '<label class="chip' + (on ? " on" : "") + '"><input type="checkbox" class="pd-pdfcol" value="' + c + '"' + (on ? " checked" : "") + ">" + esc(colLabel[c] || c) + "</label>";
      }).join("") + "</div>" +
      '<label class="field"><span>PDF ' + esc(S("web_time", "Čas")) + '</span><select id="pd-pdftf"><option value="decimal"' + (st.pdfTimeFormat !== "hours_minutes" ? " selected" : "") + '>7.50</option><option value="hours_minutes"' + (st.pdfTimeFormat === "hours_minutes" ? " selected" : "") + '>7:30</option></select></label>' +
      '<p class="hint">' + esc(S("web_set_hint_timeformat", "")) + "</p>" +
      '<div class="grid2"><label class="field"><span>' + esc(S("pdf_template_label", "Šablóna PDF")) + '</span><select id="pd-pdftpl">' + PDCalc.PDF_TEMPLATES.map(function (t) {
        return '<option value="' + t + '"' + (curTpl === t ? " selected" : "") + ">" + esc(S("pdf_template_" + t, t)) + "</option>";
      }).join("") + '</select></label>' +
      '<label class="field"><span>' + esc(S("pdf_color_label", "Farba PDF")) + '</span><input type="color" id="pd-pdfcolor" value="' + esc(st.pdfColor || "#1565C0") + '"></label></div>' +
      '<p class="hint">' + esc(S("pdf_style_hint", "")) + "</p>" +
      '<label class="check"><input type="checkbox" id="pd-pdfsum"' + (st.pdfSummaryOnly ? " checked" : "") + "> " + esc(S("export_pdf_summary_only", "Export PDF len súhrn")) + "</label>" +
      '<p class="hint">' + esc(S("pdf_export_mode_title", "Obsah PDF exportu")) + ": " + esc(S("export_pdf_full", "Export PDF so zoznamom smien")) + " / " + esc(S("export_pdf_summary_only", "Export PDF len súhrn")) + "</p>" +
      // Náhľad PDF: generovaný na mieste z aktuálnych dát (rovnaká zostava,
      // ako vyjde z tlače), s live prepínaním šablóny/farby pred uložením.
      '<div class="subhead">' + esc(S("web_pdf_preview", "Náhľad PDF")) + '</div><div class="pd-preview no-print" id="pd-pdf-preview"></div>' +
      '<p class="hint">' + esc(S("web_pdf_preview_hint", "Náhľad sa generuje z aktuálnych dát súhrnu a mení sa so šablónou a farbou.")) + "</p>" +
      '<div class="grid2"><label class="field"><span>' + esc(S("web_report_user", "Používateľ")) + '</span><input type="text" id="pd-username" value="' + esc(st.userName || "") + '"></label>' +
      '<label class="field"><span>' + esc(S("web_pdf_title_label", "Názov PDF")) + '</span><input type="text" id="pd-pdftitle" value="' + esc(st.pdfTitle || "") + '"></label>' +
      '<label class="field"><span>' + esc(S("web_pdf_subtitle_label", "Poznámka")) + '</span><input type="text" id="pd-pdfsub" value="' + esc(st.pdfSubtitle || "") + '"></label>' +
      '<label class="field"><span>' + esc(S("web_pdf_footer_label", "Spodok PDF")) + '</span><input type="text" id="pd-pdffoot" value="' + esc(st.pdfFooter || "") + '"></label></div>' +
      '<p class="hint">' + esc(S("user_name_description", "")) + " " + esc(S("web_set_hint_pdftitle", "")) + " " + esc(S("web_set_hint_pdffoot", "")) + "</p>" +
      '<div class="row"><button class="btn small" id="pd-set-save2" type="button">' + esc(S("web_save_settings", "Uložiť")) + "</button></div>" + setClose();
    // Odhad.
    var selfEmp = !!e.selfEmployed;
    h += setOpen(S("web_earn_estimate", "Odhad")) +
      '<p class="hint">' + esc(S("web_earnings_local_hint", "")) + "</p>" +
      '<label class="check"><input type="checkbox" id="pd-earn-en"' + (st.earningsEnabled ? " checked" : "") + "> " + esc(S("web_include_earnings", "")) + "</label>" +
      '<div class="grid2"><label class="field"><span>' + esc(S("web_earn_rate", "Sadzba")) + '</span><input type="text" inputmode="decimal" id="pd-earn-rate" value="' + esc(st.earningsRate || 0) + '"></label>' +
      '<label class="field"><span>' + esc(S("earnings_type", "Typ odhadu")) + '</span><select id="pd-earn-type"><option value="employee"' + (!selfEmp ? " selected" : "") + ">" + esc(S("earnings_type_employee", "Zamestnanec")) + '</option><option value="self"' + (selfEmp ? " selected" : "") + ">" + esc(S("earnings_type_self", "Živnostník / firma")) + "</option></select></label></div>" +
      '<p class="hint">' + esc(S("web_set_hint_earn_rate", "")) + (selfEmp ? " " + esc(S("earnings_self_hint", "")) : "") + "</p>" +
      '<label class="field"><span>' + esc(S("earnings_allowance", "Nezdaniteľná čiastka")) + '</span><input type="text" inputmode="decimal" id="pd-earn-allow" value="' + esc(e.allowance || 0) + '"></label>' +
      (selfEmp ? "" :
      '<div id="pd-earn-surgwrap"><div class="grid2"><label class="field"><span>' + esc(S("web_earn_base", "Základ príplatkov")) + '</span><input type="text" inputmode="decimal" id="pd-earn-base" value="' + esc(e.surchargeBase || 0) + '"></label>' +
      '<label class="field"><span>' + esc(S("web_earn_saturday", "Sobota")) + ' %</span><input type="text" inputmode="decimal" id="pd-earn-sat" value="' + esc(e.saturdayPct || 0) + '"></label>' +
      '<label class="field"><span>' + esc(S("web_earn_sunday", "Nedeľa")) + ' %</span><input type="text" inputmode="decimal" id="pd-earn-sun" value="' + esc(e.sundayPct || 0) + '"></label>' +
      '<label class="field"><span>' + esc(S("web_earn_night", "Noc")) + ' %</span><input type="text" inputmode="decimal" id="pd-earn-night" value="' + esc(e.nightPct || 0) + '"></label>' +
      '<label class="field"><span>' + esc(S("web_earn_night_from", "Noc od")) + '</span><input type="text" inputmode="decimal" id="pd-earn-nfrom" value="' + esc(e.nightFrom == null ? 22 : e.nightFrom) + '"></label>' +
      '<label class="field"><span>' + esc(S("web_earn_night_to", "Noc do")) + '</span><input type="text" inputmode="decimal" id="pd-earn-nto" value="' + esc(e.nightTo == null ? 6 : e.nightTo) + '"></label></div>' +
      '<p class="hint">' + esc(S("earnings_surcharge_base_hint", "")) + " " + esc(S("web_set_hint_earn_pct", "")) + "</p></div>") +
      '<div class="grid2"><label class="field"><span>' + esc(S("earnings_tax_mode", "Daň")) + '</span><select id="pd-earn-taxm"><option value="flat"' + (e.taxMode !== "progressive" ? " selected" : "") + ">" + esc(S("earnings_tax_flat", "Rovná")) + '</option><option value="progressive"' + (e.taxMode === "progressive" ? " selected" : "") + ">" + esc(S("earnings_tax_progressive", "Progresívna")) + "</option></select></label>" +
      '<label class="field"><span>' + esc(S("web_earn_flat", "")) + '</span><input type="text" inputmode="decimal" id="pd-earn-flat" value="' + esc(e.flatRate || 0) + '"></label>' +
      (selfEmp ? "" :
      '<label class="field"><span>' + esc(S("web_earn_health", "")) + '</span><input type="text" inputmode="decimal" id="pd-earn-health" value="' + esc(e.health || 0) + '"></label>' +
      '<label class="field"><span>' + esc(S("web_earn_social", "")) + '</span><input type="text" inputmode="decimal" id="pd-earn-social" value="' + esc(e.social || 0) + '"></label>') + "</div>" +
      '<p class="hint">' + esc(S("web_set_hint_earn_tax", "")) + "</p>" +
      '<label class="field"><span>' + esc(S("web_earn_brackets", "")) + '</span><input type="text" id="pd-earn-brackets" value="' + esc(e.brackets || "") + '"></label>' +
      '<p class="hint">' + esc(S("earnings_brackets_hint", "")) + "</p>" +
      (selfEmp ?
      '<div class="grid2"><label class="field"><span>' + esc(S("earnings_self_social", "Odvody do sociálnej poisťovne (mesačne)")) + '</span><input type="text" inputmode="decimal" id="pd-earn-selfsocial" value="' + esc(e.selfSocial || 0) + '"></label>' +
      '<label class="field"><span>' + esc(S("earnings_self_health", "Odvody do zdravotnej poisťovne (mesačne)")) + '</span><input type="text" inputmode="decimal" id="pd-earn-selfhealth" value="' + esc(e.selfHealth || 0) + '"></label></div>' : "") +
      '<div class="grid2"><label class="field"><span>' + esc(S("web_earn_fixed", "Fixné náklady")) + '</span><input type="text" inputmode="decimal" id="pd-earn-fixed" value="' + esc(e.fixed || 0) + '"></label>' +
      '<label class="field"><span>' + esc(S("web_mode", "Spôsob")) + '</span><select id="pd-earn-fixedmode"><option value="deduct"' + (e.fixedMode !== "add" ? " selected" : "") + ">" + esc(S("earnings_fixed_deduct", "Odpočítať")) + '</option><option value="add"' + (e.fixedMode === "add" ? " selected" : "") + ">" + esc(S("earnings_fixed_add", "Pripočítať")) + "</option></select></label></div>" +
      '<p class="hint">' + esc(S("earnings_fixed_costs_hint", "")) + "</p>" +
      '<label class="check"><input type="checkbox" id="pd-earn-tag"' + (st.earningsTagRates ? " checked" : "") + "> " + esc(S("web_use_tag_rates", "Sadzby značiek")) + "</label>" +
      '<label class="check"><input type="checkbox" id="pd-earn-shift"' + (st.earningsShiftRates ? " checked" : "") + "> " + esc(S("web_use_shift_rates", "Sadzby zmien")) + "</label>" +
      '<p class="hint">' + esc(S("web_set_hint_tagshift_rates", "")) + "</p>" +
      '<label class="check"><input type="checkbox" id="pd-earn-tagsum"' + (st.earningsTagSummary ? " checked" : "") + "> " + esc(S("earnings_tag_summary", "")) + "</label>" +
      '<label class="check"><input type="checkbox" id="pd-earn-taghome"' + (st.earningsTagSummaryHome ? " checked" : "") + "> " + esc(S("earnings_tag_summary_home", "")) + "</label>" +
      '<p class="hint">' + esc(S("web_set_hint_tagsum", "")) + "</p>" +
      '<div class="row"><button class="btn small" id="pd-earn-save" type="button">' + esc(S("web_save_earnings", "Uložiť")) + "</button></div>" + setClose();
    // Upozornenia.
    var n = window.pdNotify ? window.pdNotify.settings() : { enabled: false, days: [1, 2, 3, 4, 5], times: [1080], endEnabled: false, ongoing: false };
    var dayNames = [S("web_day_1", "Po"), S("web_day_2", "Ut"), S("web_day_3", "St"), S("web_day_4", "Št"), S("web_day_5", "Pi"), S("web_day_6", "So"), S("web_day_7", "Ne")];
    h += setOpen(S("notification_section", "Upozornenia")) +
      '<p class="hint">' + esc(S("web_notifications_hint", "")) + "</p>" +
      '<label class="check"><input type="checkbox" id="pd-notif-en"' + (n.enabled ? " checked" : "") + "> " + esc(S("reminder_enabled", "")) + "</label>" +
      '<div class="subhead">' + esc(S("reminder_days", "")) + '</div><div class="chips">' + [1, 2, 3, 4, 5, 6, 7].map(function (dd) {
        return '<label class="chip' + (n.days.indexOf(dd) >= 0 ? " on" : "") + '"><input type="checkbox" class="pd-rem-day" value="' + dd + '"' + (n.days.indexOf(dd) >= 0 ? " checked" : "") + ">" + dayNames[dd - 1] + "</label>";
      }).join("") + "</div>" +
      '<div class="subhead">' + esc(S("reminder_times", "")) + '</div><div class="chips" id="pd-rem-times">' + n.times.slice().sort(function (a, b) { return a - b; }).map(function (m) {
        return '<span class="chip on">' + pad(Math.floor(m / 60)) + ":" + pad(m % 60) + ' <button type="button" class="pd-rem-del" data-time="' + m + '">×</button></span>';
      }).join("") + '</div><div class="row"><input type="time" id="pd-rem-add" value="18:00"><button class="btn text small" id="pd-rem-add-btn" type="button">' + esc(S("reminder_add_time", "")) + '</button><button class="btn outline small" id="pd-rem-test" type="button">' + esc(S("reminder_test", "")) + "</button></div>" +
      '<label class="check"><input type="checkbox" id="pd-rem-end"' + (n.endEnabled ? " checked" : "") + "> " + esc(S("reminder_end_enabled", "")) + "</label>" +
      '<label class="check"><input type="checkbox" id="pd-rem-ongoing"' + (n.ongoing ? " checked" : "") + "> " + esc(S("ongoing_enabled", "")) + "</label>";
    // Stlmenie (DND) — inak by stlmenie nemalo UI a mutedUntil by nedal nastaviť nikto.
    var mutedUntil = Number(n.mutedUntil) || 0;
    if (mutedUntil > Date.now()) {
      h += '<p class="hint" id="pd-mute-hint">' + esc(F("web_unmuted_hint", [new Date(mutedUntil).toLocaleTimeString(PDI18n.current(), { hour: "2-digit", minute: "2-digit" })], "")) +
        ' <button class="btn text small" id="pd-unmute" type="button">' + esc(S("web_unmute", "Zrušiť stlmenie")) + "</button></p>";
    } else {
      h += '<div class="row">' + [1, 8, 24].map(function (hrs) {
        return '<button class="btn outline small" data-mute="' + hrs + '" type="button">' + esc(hrs === 1 ? S("web_mute_1h", "") : (hrs === 8 ? S("web_mute_8h", "") : S("web_mute_24h", ""))) + "</button>";
      }).join("") + "</div>";
    }
    h += setClose();
    // Zámok + záloha + inštalácia.
    h += setOpen(S("web_local_lock", "Zámok")) +
      '<p class="hint">' + esc(S("web_set_hint_lock", "")) + "</p>" +
      (state.lock.enabled
        ? '<button class="btn outline small" id="pd-lock-remove" type="button">' + esc(S("web_local_lock_remove", "")) + "</button>"
        : '<div class="row"><input type="password" inputmode="numeric" id="pd-lock-new" maxlength="64" placeholder="' + esc(S("lock_new_pin", "")) + '">' +
          '<input type="password" inputmode="numeric" id="pd-lock-confirm" maxlength="64" placeholder="' + esc(S("lock_confirm_secret", "")) + '">' +
          '<button class="btn outline small" id="pd-lock-set" type="button">' + esc(S("web_local_lock_set", "")) + "</button></div>") + setClose();
    var remindSel = Number(st.backupRemindDays);
    if (!isFinite(remindSel) || remindSel < 0) remindSel = 7;
    var remindOpts = backupIntervalOptions();
    var remindVal = remindOpts.some(function (o) { return o[0] === remindSel; }) ? remindSel : 7;
    h += setOpen(S("backup_section", "Záloha")) +
      '<p class="hint">' + esc(S("web_local_no_server", "")) + "</p>" +
      '<label class="field"><span>' + esc(S("web_backup_interval", "Pripomínať stiahnutie zálohy")) + '</span><select id="pd-backup-interval">' +
      remindOpts.map(function (o) {
        return '<option value="' + o[0] + '"' + (remindVal === o[0] ? " selected" : "") + ">" + esc(S(o[1], o[2])) + "</option>";
      }).join("") + "</select></label>" +
      (state.settings.lastExportAt
        ? '<p class="hint">' + esc(F("web_last_export", [new Date(state.settings.lastExportAt).toLocaleString(PDI18n.current())], "")) + "</p>"
        : "") +
      // Odhad použitého miesta: číta sa pri otvorení Nastavení (refreshStorageLine).
      '<p class="hint" id="pd-storage-line">' + esc(storageLine()) + "</p>" +
      '<div class="row"><button class="btn outline small" id="pd-export" type="button">' + esc(S("web_local_export", "")) + "</button>" +
      '<label class="btn outline small">' + esc(S("web_local_import", "")) + '<input type="file" accept="application/json" id="pd-import" hidden></label>' +
      '<button class="btn danger small" id="pd-clear" type="button">' + esc(S("web_local_clear", "")) + "</button></div>" +
      '<p class="hint">' + esc(location.protocol) + " · " + esc(location.host || "offline") + "</p>" + setClose();
    h += setOpen(S("web_icon_section", "Ikona aplikácie")) +
      '<p class="hint">' + esc(S("web_icon_hint", "")) + "</p>" +
      (state.icon
        ? '<div class="row"><img src="' + esc(state.icon.p192) + '" alt="" style="width:48px;height:48px;border-radius:10px"></div>'
        : "") +
      '<div class="row"><label class="btn outline small">' + esc(S("web_icon_pick", "Vybrať vlastnú ikonu")) +
      '<input type="file" accept="image/*" id="pd-icon-file" hidden></label>' +
      (state.icon
        ? '<button class="btn text small" id="pd-icon-reset" type="button">' + esc(S("web_icon_reset", "Obnoviť predvolenú")) + "</button>"
        : "") + "</div>" + setClose();
    h += setOpen(S("web_install_app", "")) + "<p class='hint'>" + esc(S("web_install_hint", "")) + "</p><p class='hint'>" + esc(S("web_install_ios_hint", "")) + "</p><div class='row'><button class='btn small' id='pd-install2' type='button'>" + esc(S("web_install_app", "")) + "</button></div>" + setClose();
    h += '<div class="row"><a class="btn text small" href="#o-aplikacii">' + esc(PDI18n.tr("about", "O aplikácii")) + "</a></div>";
    return h;
  }

  function collectGeneralSilent() {
    var ms = $("pd-monthstart"), sl = $("pd-shiftlen"), rr = $("pd-round"), rm = $("pd-roundmode");
    var dd = $("pd-deduct"), af = $("pd-after"), wf = $("pd-win-from"), wt = $("pd-win-to");
    var wall = $("pd-wall"), loc = $("pd-locen");
    var lc = $("pd-lunchcount"), sc = $("pd-shiftcount"), csvtf = $("pd-csvtf");
    var bi = $("pd-backup-interval");
    // Interval môže byť aj desatinný (3.5 = dvakrát do týždňa) — parseInt
    // by ho odrazil na 3, preto parseFloat s klampom na ≥ 0.
    if (bi) state.settings.backupRemindDays = Math.max(0, parseFloat(bi.value) || 0);
    if (ms) state.settings.monthStartDay = Math.min(28, Math.max(1, parseInt(ms.value, 10) || 1));
    if (sl) state.settings.shiftLengthMinutes = Math.min(960, Math.max(60, parseInt(sl.value, 10) || 480));
    if (rr) state.settings.roundingMinutes = parseInt(rr.value, 10) || 0;
    if (rm) state.settings.roundingMode = rm.value || "nearest";
    if (dd) state.settings.deductLunch = dd.checked;
    // Android LunchSettings: 4–12 h po 0,5.
    if (af) state.settings.lunchAfterHours = Math.min(12, Math.max(4, parseDec(af.value, 6)));
    function toMin(v) { var p = String(v || "").split(":"); return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0); }
    if (wf) state.settings.lunchWindowStart = toMin(wf.value);
    if (wt) state.settings.lunchWindowEnd = toMin(wt.value);
    // Obrátené/nulové okno by atríbuciu obeda úplne vyplo — min sa nesmiie
    // prekročiť (prostredníctvom min sa toto okno v appke použije).
    if (wf && wt && state.settings.lunchWindowEnd <= state.settings.lunchWindowStart) {
      state.settings.lunchWindowStart = 660; state.settings.lunchWindowEnd = 840;
      toast(S("web_lunch_window_reset", "Obedové okno bolo obnovené na 11:00–14:00."));
    }
    if (wall) state.settings.wallTime = wall.checked;
    if (loc) state.settings.locationEnabled = loc.checked;
    var cols = Array.prototype.slice.call(document.querySelectorAll(".pd-csvcol:checked")).map(function (c) { return c.value; });
    if (cols.length) state.settings.exportColumnsCsv = cols;
    var pcols = Array.prototype.slice.call(document.querySelectorAll(".pd-pdfcol:checked")).map(function (c) { return c.value; });
    if (pcols.length) state.settings.exportColumnsPdf = pcols;
    if (lc) state.settings.showLunchCount = lc.checked;
    if (sc) state.settings.showShiftCount = sc.checked;
    if (csvtf) state.settings.csvTimeFormat = csvtf.value;
    var pdftf = $("pd-pdftf"), un = $("pd-username"), pt = $("pd-pdftitle"), ps = $("pd-pdfsub"), pf = $("pd-pdffoot");
    if (pdftf) state.settings.pdfTimeFormat = pdftf.value;
    var ptpl = $("pd-pdftpl"), pcolor = $("pd-pdfcolor"), psum = $("pd-pdfsum");
    if (ptpl) state.settings.pdfTemplate = ptpl.value;
    if (pcolor) state.settings.pdfColor = pcolor.value || "#1565C0";
    if (psum) state.settings.pdfSummaryOnly = psum.checked;
    if (un) state.settings.userName = un.value || "";
    if (pt) state.settings.pdfTitle = pt.value || "";
    if (ps) state.settings.pdfSubtitle = ps.value || "";
    if (pf) state.settings.pdfFooter = pf.value || "";
  }

  function collectEarnSilent() {
    var ee = $("pd-earn-en"), er = $("pd-earn-rate"), eb = $("pd-earn-base");
    var sat = $("pd-earn-sat"), sun = $("pd-earn-sun"), ni = $("pd-earn-night");
    var nf = $("pd-earn-nfrom"), nt = $("pd-earn-nto"), al = $("pd-earn-allow");
    var tm = $("pd-earn-taxm"), fl = $("pd-earn-flat"), he = $("pd-earn-health");
    var so = $("pd-earn-social"), br = $("pd-earn-brackets");
    var ty = $("pd-earn-type");
    var ss = $("pd-earn-selfsocial"), sh = $("pd-earn-selfhealth");
    var tg = $("pd-earn-tag"), shr = $("pd-earn-shift");
    var ts = $("pd-earn-tagsum"), th = $("pd-earn-taghome");
    if (ee) state.settings.earningsEnabled = ee.checked;
    if (er) state.settings.earningsRate = Math.min(10000, Math.max(0, parseDec(er.value, 0)));
    if (eb) state.settings.earn.surchargeBase = Math.max(0, parseDec(eb.value, 0));
    if (sat) state.settings.earn.saturdayPct = Math.min(100, Math.max(0, parseDec(sat.value, 0)));
    if (sun) state.settings.earn.sundayPct = Math.min(100, Math.max(0, parseDec(sun.value, 0)));
    if (ni) state.settings.earn.nightPct = Math.min(100, Math.max(0, parseDec(ni.value, 0)));
    if (nf) state.settings.earn.nightFrom = Math.min(24, Math.max(0, parseDec(nf.value, 22)));
    if (nt) state.settings.earn.nightTo = Math.min(24, Math.max(0, parseDec(nt.value, 6)));
    if (al) state.settings.earn.allowance = Math.max(0, parseDec(al.value, 0));
    if (tm) state.settings.earn.taxMode = tm.value;
    if (fl) state.settings.earn.flatRate = Math.min(100, Math.max(0, parseDec(fl.value, 0)));
    if (he) state.settings.earn.health = Math.min(100, Math.max(0, parseDec(he.value, 0)));
    if (so) state.settings.earn.social = Math.min(100, Math.max(0, parseDec(so.value, 0)));
    if (br) state.settings.earn.brackets = br.value || "";
    if (ty) state.settings.earn.selfEmployed = ty.value === "self";
    if (ss) state.settings.earn.selfSocial = Math.max(0, parseDec(ss.value, 0));
    if (sh) state.settings.earn.selfHealth = Math.max(0, parseDec(sh.value, 0));
    var fx = $("pd-earn-fixed"), fxm = $("pd-earn-fixedmode");
    if (fx) state.settings.earn.fixed = Math.max(0, parseDec(fx.value, 0));
    if (fxm) state.settings.earn.fixedMode = fxm.value === "add" ? "add" : "deduct";
    if (tg) state.settings.earningsTagRates = tg.checked;
    if (shr) state.settings.earningsShiftRates = shr.checked;
    if (ts) state.settings.earningsTagSummary = ts.checked;
    if (th) state.settings.earningsTagSummaryHome = th.checked;
  }

  function bindNastavenia() {
    // Čerstvý odhad úložiska (hlavička sa počítala pri štarte appky).
    refreshStorageLine();
    document.querySelectorAll("[data-lang]").forEach(function (b) {
      b.addEventListener("click", function () {
        collectGeneralSilent();
        collectEarnSilent();
        saveState().then(function () {
          return PDI18n.setLang(b.getAttribute("data-lang"));
        }).then(function () { render(); toast(S("web_language_saved", "")); });
      });
    });
    // Len čipy v rámci #pd-app: [data-theme] bez obmedzenia by chytil aj
    // <html data-theme="..."> (ten atribút drží CSS motívu) a priviazal by
    // handler na element, ktorý prežije každý render — handlery by sa
    // hromadili a každý klik na stránke by spálil render storm.
    document.querySelectorAll("#pd-app [data-theme]").forEach(function (b) {
      b.addEventListener("click", function () {
        collectGeneralSilent();
        collectEarnSilent();
        state.settings.theme = b.getAttribute("data-theme");
        applyTheme(); saveState().then(render);
      });
    });
    bindAccentPicker($("pd-app"), "pd-accent", function () { saveState(); });
    var tf = $("pd-tf");
    if (tf) tf.addEventListener("change", function () {
      // Zobrazovací formát mení len zobrazenie — CSV/PDF majú svoje voľby
      // (pd-csvtf / pd-pdftf); prepísanie by tiho zmenilo aj exporty.
      collectGeneralSilent(); collectEarnSilent();
      state.settings.timeFormat = tf.value;
      saveState().then(render);
    });
    function saveAllSettings() {
      collectGeneralSilent();
      collectEarnSilent();
      saveState().then(function () {
        var now = new Date();
        ui.monthKey = PDCalc.ymKey(PDCalc.monthOf(now, state.settings.monthStartDay || 1));
        render(); toast(S("web_local_saved", "Uložené"));
      });
    }
    function saveGeneralSettings() { saveAllSettings(); }
    var s1 = $("pd-set-save"), s2 = $("pd-set-save2");
    if (s1) s1.addEventListener("click", saveGeneralSettings);
    if (s2) s2.addEventListener("click", saveGeneralSettings);
    // Náhľad PDF: generuje sa raz (z aktuálnych dát súhrnu) a mení sa len
    // so šablónou/farbou — bez ukladania, kým nepôjde cez Uložiť.
    renderPdfPreview();
    var ptpl = $("pd-pdftpl"), pcolor = $("pd-pdfcolor");
    if (ptpl) ptpl.addEventListener("change", renderPdfPreview);
    if (pcolor) pcolor.addEventListener("input", renderPdfPreview);
    var es = $("pd-earn-save");
    if (es) es.addEventListener("click", function () { saveAllSettings(); });
    // Typ odhadu (zamestnanec / živnostník-firma): prepína, ktoré polia sú
    // viditeľné — uložíme rozpísané hodnoty a prekreslíme sekciu.
    var et = $("pd-earn-type");
    if (et) et.addEventListener("change", function () {
      collectGeneralSilent(); collectEarnSilent();
      saveState().then(render);
    });
    // Notifikácie (per-zariadenie). Pred každým prekreslením najprv zapíšeme
    // rozpísané nastavenia do stavu, aby ich render nezahodil.
    var ne = $("pd-notif-en");
    if (ne) ne.addEventListener("change", function () {
      if (!window.pdNotify) return;
      collectGeneralSilent(); collectEarnSilent();
      if (ne.checked) window.pdNotify.enable().then(function () { saveState().then(render); });
      else { window.pdNotify.disable(); saveState().then(render); }
    });
    document.querySelectorAll(".pd-rem-day").forEach(function (c) {
      c.addEventListener("change", function () {
        var days = Array.prototype.slice.call(document.querySelectorAll(".pd-rem-day:checked")).map(function (x) { return parseInt(x.value, 10); });
        if (!days.length) days = [1];
        window.pdNotify.setSettings({ days: days });
        collectGeneralSilent(); collectEarnSilent(); saveState().then(render);
      });
    });
    var ab = $("pd-rem-add-btn");
    if (ab) ab.addEventListener("click", function () {
      var v = $("pd-rem-add").value;
      if (!v || !window.pdNotify) return;
      var p = v.split(":"), min = (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
      var cur = window.pdNotify.settings().times.slice();
      if (cur.indexOf(min) < 0) cur.push(min);
      window.pdNotify.setSettings({ times: cur.sort(function (a, b) { return a - b; }) });
      collectGeneralSilent(); collectEarnSilent(); saveState().then(render);
    });
    document.querySelectorAll(".pd-rem-del").forEach(function (b) {
      b.addEventListener("click", function () {
        var min = parseInt(b.getAttribute("data-time"), 10);
        var cur = window.pdNotify.settings().times.filter(function (m) { return m !== min; });
        if (!cur.length) cur = [1080];
        window.pdNotify.setSettings({ times: cur });
        collectGeneralSilent(); collectEarnSilent(); saveState().then(render);
      });
    });
    var re = $("pd-rem-end"), ro = $("pd-rem-ongoing"), rt = $("pd-rem-test");
    if (re) re.addEventListener("change", function () { window.pdNotify.setSettings({ endEnabled: re.checked }); });
    if (ro) ro.addEventListener("change", function () { window.pdNotify.setSettings({ ongoing: ro.checked }); });
    document.querySelectorAll("[data-mute]").forEach(function (b) {
      b.addEventListener("click", function () {
        window.pdNotify.muteFor(Number(b.getAttribute("data-mute")));
        collectGeneralSilent(); collectEarnSilent(); saveState().then(render);
      });
    });
    var um = $("pd-unmute");
    if (um) um.addEventListener("click", function () { window.pdNotify.unmute(); collectGeneralSilent(); collectEarnSilent(); saveState().then(render); });
    if (rt) rt.addEventListener("click", function () {
      if (window.pdNotify && !window.pdNotify.supported()) { toast(S("web_notifications_unsupported", "")); return; }
      window.pdNotify.test().then(function (p) {
        toast(p === "denied" ? S("web_notifications_denied", "") : S("web_notifications_test_sent", ""));
      });
    });
    var ls = $("pd-lock-set"), lr = $("pd-lock-remove");
    if (ls) ls.addEventListener("click", function () {
      // Bez crypto.subtle (plain HTTP) je „SHA-256“ len triviálny 32-bit hash —
      // PIN by bol zo súboru zálohy spätne odvoditeľný. Skôr ho odmietni.
      if (!(window.crypto && crypto.subtle && crypto.subtle.deriveBits)) {
        toast(S("web_lock_no_https", "PIN vyžaduje zabezpečený kontext (HTTPS alebo localhost)."));
        return;
      }
      var a = $("pd-lock-new").value || "", b = $("pd-lock-confirm").value || "";
      if (a.length < 4 || a.length > 64 || a !== b) { toast(S("lock_mismatch", "")); return; }
      collectGeneralSilent(); collectEarnSilent();
      hashPin(a).then(function (h) { state.lock = { enabled: true, hash: h }; return saveState(); }).then(function () { render(); });
    });
    if (lr) lr.addEventListener("click", function () {
      collectGeneralSilent(); collectEarnSilent();
      state.lock = { enabled: false, hash: null }; saveState().then(render);
    });
    var ex = $("pd-export"), im = $("pd-import"), cl = $("pd-clear");
    if (ex) ex.addEventListener("click", exportJson);
    if (im) im.addEventListener("change", function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onerror = function () { toast(S("web_backup_corrupt", "")); };
      rd.onload = function () {
        try {
          var data = JSON.parse(rd.result);
          // Statická PWA: import nahradí celý stav po potvrdení (jednoduché a predvídateľné).
          if (!validState(data)) throw new Error("bad");
          if (!window.confirm(S("backup_import_confirm_message", ""))) return;
          applySaved(data);
          // lastGoodSnapshot sa NEVYMAZÁVA: saveState si ho zapíše do backup/v1
          // — zlý (ale tvarom platný) import sa dá vrátiť, záloha nezostane
          // zamenená za importované dáta.
          ui.editor = null;
          saveState().then(function () { render(); toast(S("web_local_saved", "")); });
        } catch (err) { toast(S("web_backup_corrupt", "")); }
      };
      rd.readAsText(f);
    });
    if (cl) cl.addEventListener("click", function () {
      if (!window.confirm(S("web_local_clear_confirm", ""))) return;
      state = defaultState();
      // Vymazanie je vymazanie: predčistiť snapshot, inak saveState zapíše
      // predvymazacový stav späť do backup/v1 a neskoršie poškodenie ho
      // ticho vráti — teda dáta, ktoré používateľ výslovne zmazal.
      lastGoodSnapshot = null;
      mapCache = null;
      PDStore.clear().catch(function () {}).then(function () { return saveState(); }).then(render);
    });
    var i2 = $("pd-install2");
    if (i2) i2.addEventListener("click", function () {
      if (window.pdCanInstall && window.pdCanInstall()) window.pdInstall();
      else toast(S("web_install_android_hint", ""));
    });
    var icf = $("pd-icon-file"), icr = $("pd-icon-reset");
    if (icf) icf.addEventListener("change", function () {
      processIconFile(icf.files && icf.files[0]);
      icf.value = "";
    });
    if (icr) icr.addEventListener("click", function () {
      state.icon = null;
      applyCustomIcon();
      saveState().then(render);
    });
  }

  // ---------------------------------------------------------- o aplikácii ---
  function viewOaplikacii() {
    var nSh = state.shifts.length, nT = state.tags.length, nE = state.employers.length, nP = state.persons.length;
    var h = '<section class="card"><h2>' + esc(PDI18n.tr("about", "O aplikácii")) + "</h2>";
    h += '<p class="hint">' + esc(S("web_about_tagline", "")) + "</p>";
    h += '<div class="kv"><span>' + esc(S("web_stat_shifts", "Zmeny")) + "</span><b>" + nSh + "</b></div>";
    h += '<div class="kv"><span>' + esc(S("web_stat_tags", "Značky")) + "</span><b>" + nT + "</b></div>";
    h += '<div class="kv"><span>' + esc(S("web_stat_employers", "Zamestnávatelia")) + "</span><b>" + nE + "</b></div>";
    h += '<div class="kv"><span>' + esc(S("web_people_list", "Osoby")) + "</span><b>" + nP + "</b></div>";
    h += '<p class="hint">PWA · GitHub Pages · ' + esc(location.host || "offline") + " · " + esc(S("web_data_local", "Dáta len v zariadení")) + "</p>";
    // Odhad použitého miesta — číta sa pri otvorení záložky (refreshStorageLine).
    h += '<p class="hint" id="pd-storage-line">' + esc(storageLine()) + "</p>";
    h += '<p class="hint">' + esc(S("web_timezone_label", "Časové pásmo")) + ": " + esc(Intl.DateTimeFormat().resolvedOptions().timeZone || "") + " · " + esc(new Date().toString().slice(0, 33)) + "</p>";
    h += '<p class="hint">SW: ' + esc(window.pdVersion || "—") + " · " + esc(S("web_version", "Verzia")) + ": " + esc(APP_VERSION) + "</p>";
    h += '<div class="row"><button class="btn outline small" id="pd-about-export" type="button">' + esc(S("web_local_export", "")) + "</button></div>";
    h += "</section>";
    // Kompletný zoznam vylepšení — všetky verzie z WHATS_NEW (nie len
    // najnovšia), rovnaké kľúče ako v dialógu Novinky. Zbaliteľná karta,
    // rovnaký vzor ako kategórie nastavení, inak dlhý zoznam pretečie kartu.
    if (WHATS_NEW.length) {
      h += '<details class="card set"><summary><span>' + esc(S("web_whats_new_title", "Novinky")) +
        '</span><span class="chev" aria-hidden="true"></span></summary><div class="setbody">' +
        WHATS_NEW.map(function (e) {
          return '<div class="kv"><b>' + esc(F("web_whats_new_version", [e.version], "")) + "</b></div><ul>" +
            e.keys.map(function (k) { return "<li>" + esc(S(k, "")) + "</li>"; }).join("") + "</ul>";
        }).join("") + "</div></details>";
    }
    return h;
  }

  // -------------------------------------------------- úvodný sprievodca ---
  // Samostatný príznak state.wizardDone (nie viazanosť na existenciu dát),
  // takže sa spustí aj ľuďom zo staršej verzie — raz, kým si ho neprejdú
  // alebo nepreskočia. Zmeny sa aplikujú naživo, uložia pri Dokončiť/Preskočiť.
  var WIZARD_STEPS = ["theme_section", "web_earn_estimate", "backup_section", "web_lunch_legend", "web_local_lock"];
  var WIZARD_FALLBACK = ["Téma", "Odhad", "Záloha", "Obed", "Zámok"];
  var wizard = { open: false, step: 0, wrap: null, lockOn: false };
  function showWizard() {
    if (wizard.open) return;
    wizard = { open: true, step: 0, wrap: null, lockOn: false };
    var wrap = document.createElement("div");
    wrap.className = "pd-wizard-overlay";
    wrap.innerHTML = '<div class="pd-wizard-card" role="dialog" aria-modal="true" aria-label="' + esc(S("web_wizard_title", "Úvodný sprievodca")) + '">' +
      '<div class="pd-wizard-top"><h3>' + esc(S("web_wizard_title", "Úvodný sprievodca")) + '</h3>' +
      '<button class="btn text small" id="pd-wz-skip" type="button">' + esc(S("web_wizard_skip", "Preskočiť")) + "</button></div>" +
      '<p class="hint">' + esc(S("web_wizard_hint", "")) + "</p>" +
      '<div class="pd-wizard-dots" id="pd-wz-dots"></div>' +
      '<div class="pd-wizard-step" id="pd-wz-stepname"></div>' +
      '<div id="pd-wz-body"></div>' +
      '<div class="row end" style="margin-top:12px">' +
      '<button class="btn outline small" id="pd-wz-back" type="button">' + esc(S("web_wizard_back", "Späť")) + "</button>" +
      '<button class="btn" id="pd-wz-next" type="button"></button></div></div>';
    document.body.appendChild(wrap);
    wizard.wrap = wrap;
    wizardRenderStep();
    wrap.querySelector("#pd-wz-skip").addEventListener("click", function () {
      wizardCollectStep();
      saveState();
      wizardComplete();
    });
    wrap.querySelector("#pd-wz-back").addEventListener("click", function () {
      if (wizard.step === 0) return;
      wizardCollectStep();
      wizard.step--;
      wizardRenderStep();
    });
    wrap.querySelector("#pd-wz-next").addEventListener("click", wizardNext);
  }
  function wizardComplete() {
    state.wizardDone = true;
    // Prvé použitie = nulový bod pripomienky zálohy: bez zálohy sa výzva
    // ukázala okamžite po sprievodcovi, teraz čaká jeden zadaný interval
    // (backupRemindDays) od dokončenia nastavenia. Staré inštancie s
    // wizardDone=true a bez kľúča sa nedotkne (reminduje ďalej hneď).
    if (!state.settings.backupSinceAt) state.settings.backupSinceAt = Date.now();
    wizard.open = false;
    if (wizard.wrap) { wizard.wrap.remove(); wizard.wrap = null; }
    saveState().then(function () {
      render();
      // Po sprievodcovi sa novinky potichu potvrdia (prvé spustenie nie je
      // aktualizácia), potom príde na rad pripomienka zálohy a výzva na
      // stiahnutie Android APK.
      whatsNewConfirmSilent();
      showBackupOverlay(showApkPrompt);
    });
  }
  function wizardNext() {
    wizardCollectStep();
    if (wizard.step < WIZARD_STEPS.length - 1) {
      wizard.step++;
      wizardRenderStep();
      return;
    }
    // Posledný krok (zámok): zámok sa zapína výslovne políčkom; bez neho
    // Dokončiť len uloží a skončí (žiadny vynútený PIN). S políčkom platia
    // pravidlá zámku: PIN podľa pravidiel, prázdne = bez zmeny.
    var on = document.getElementById("pd-wz-lock");
    if (on && !on.checked) { wizard.lockOn = false; wizardComplete(); return; }
    var a = document.getElementById("pd-wz-pin"), b = document.getElementById("pd-wz-pin2");
    if (a && a.value) {
      if (!(window.crypto && crypto.subtle && crypto.subtle.deriveBits)) { toast(S("web_lock_no_https", "PIN vyžaduje zabezpečený kontext (HTTPS alebo localhost).")); return; }
      if (a.value.length < 4 || a.value.length > 64 || a.value !== (b ? b.value : "")) { toast(S("lock_mismatch", "")); return; }
      hashPin(a.value).then(function (h) { state.lock = { enabled: true, hash: h }; wizardComplete(); });
      return;
    }
    if (wizard.lockOn) { toast(S("lock_mismatch", "")); return; }
    wizardComplete();
  }
  function wizardCollectStep() {
    var st = state.settings;
    if (wizard.step === 0) {
      var tf = document.getElementById("pd-wz-tf");
      if (tf) st.timeFormat = tf.value === "hours_minutes" ? "hours_minutes" : "decimal";
    } else if (wizard.step === 1) {
      var en = document.getElementById("pd-wz-earn");
      if (en) st.earningsEnabled = en.checked;
      var r = document.getElementById("pd-wz-rate");
      if (r) st.earningsRate = Math.min(10000, Math.max(0, parseDec(r.value, st.earningsRate || 0)));
    } else if (wizard.step === 2) {
      var s = document.getElementById("pd-wz-backup");
      // 3.5 = dvakrát do týždňa — parseFloat, parseInt by odrazil na 3.
      if (s) st.backupRemindDays = Math.max(0, parseFloat(s.value) || 0);
    } else if (wizard.step === 3) {
      var d = document.getElementById("pd-wz-deduct");
      if (d) st.deductLunch = d.checked;
      var af = document.getElementById("pd-wz-after");
      if (af) st.lunchAfterHours = Math.min(12, Math.max(4, parseDec(af.value, st.lunchAfterHours)));
    }
  }
  function wizardRenderStep() {
    var w = wizard.wrap;
    if (!w) return;
    var n = WIZARD_STEPS.length;
    var dots = "";
    for (var i = 0; i < n; i++) dots += '<span class="' + (i <= wizard.step ? "on" : "") + '"></span>';
    w.querySelector("#pd-wz-dots").innerHTML = dots;
    w.querySelector("#pd-wz-stepname").textContent =
      S(WIZARD_STEPS[wizard.step], WIZARD_FALLBACK[wizard.step]) + " · " + (wizard.step + 1) + " / " + n;
    w.querySelector("#pd-wz-body").innerHTML = wizardStepHtml();
    w.querySelector("#pd-wz-back").disabled = wizard.step === 0;
    w.querySelector("#pd-wz-next").textContent = wizard.step === n - 1 ? S("web_wizard_finish", "Dokončiť") : S("web_wizard_next", "Ďalej");
    wizardBindStep();
  }
  function wizardStepHtml() {
    var st = state.settings;
    if (wizard.step === 0) {
      var chips = [["system", "theme_system", "Systém"], ["light", "theme_light", "Svetlá"],
        ["dark", "theme_dark", "Tmavá"], ["amoled", "theme_amoled", "AMOLED"]].map(function (x) {
        return '<button class="chip' + (st.theme === x[0] ? " on" : "") + '" data-wz-theme="' + x[0] + '" type="button">' + esc(S(x[1], x[2])) + "</button>";
      }).join("");
      return '<div class="chips">' + chips + "</div>" +
        '<div class="field"><span>' + esc(S("accent_section", "Farba aplikácie")) + "</span>" + accentPickerHtml("pd-wz-accent") + "</div>" +
        '<label class="field"><span>' + esc(S("web_time_format_label", "Zobrazovanie rozsahu času")) + '</span><select id="pd-wz-tf"><option value="decimal"' + (st.timeFormat !== "hours_minutes" ? " selected" : "") + ">" + esc(S("web_time_format_decimal", "Desiatkovo")) + '</option><option value="hours_minutes"' + (st.timeFormat === "hours_minutes" ? " selected" : "") + ">" + esc(S("web_time_format_hhmm", "Hodiny:minúty")) + "</option></select></label>";
    }
    if (wizard.step === 1) {
      return '<label class="check"><input type="checkbox" id="pd-wz-earn"' + (st.earningsEnabled ? " checked" : "") + "> " + esc(S("web_include_earnings", "Započítať odhad")) + "</label>" +
        '<label class="field"><span>' + esc(S("web_earn_rate", "Sadzba €/h")) + '</span><input type="text" inputmode="decimal" id="pd-wz-rate" value="' + esc(st.earningsRate || 0) + '"></label>' +
        '<div class="row"><a class="btn text small" href="#nastavenia" id="pd-wz-earn-more">' + esc(S("web_wizard_details", "Podrobné nastavenia")) + "</a></div>";
    }
    if (wizard.step === 2) {
      var days = Number(st.backupRemindDays);
      if (!isFinite(days) || days < 0) days = 7;
      var opts = backupIntervalOptions();
      var sel = opts.some(function (o) { return o[0] === days; }) ? days : 7;
      return '<label class="field"><span>' + esc(S("web_backup_interval", "Pripomínať stiahnutie zálohy")) + '</span><select id="pd-wz-backup">' +
        opts.map(function (o) { return '<option value="' + o[0] + '"' + (sel === o[0] ? " selected" : "") + ">" + esc(S(o[1], o[2])) + "</option>"; }).join("") + "</select></label>" +
        '<p class="hint">' + esc(S("web_local_no_server", "")) + "</p>";
    }
    if (wizard.step === 3) {
      return '<label class="check"><input type="checkbox" id="pd-wz-deduct"' + (st.deductLunch ? " checked" : "") + "> " + esc(S("web_deduct_lunch", "Odpočítavať obed")) + "</label>" +
        '<label class="field"><span>' + esc(S("web_lunch_after_hours", "Obed po hodinách")) + '</span><input type="text" inputmode="decimal" id="pd-wz-after" value="' + esc(st.lunchAfterHours) + '"></label>';
    }
    // Krok 4: zámok (bez crypto.subtle sa PIN nedá bezpečne nastaviť).
    if (!(window.crypto && crypto.subtle && crypto.subtle.deriveBits)) {
      return '<p class="hint">' + esc(S("web_lock_no_https", "PIN vyžaduje zabezpečený kontext (HTTPS alebo localhost).")) + "</p>";
    }
    // Políčko rozhoduje: bez neho kroku len prejde (užívateľ, ktorý zámok
    // nechce, nie je nútený nič "preskočiť" — polia PIN sa ani neukážu).
    // Predvolené je vypnuté.
    var h = '<label class="check"><input type="checkbox" id="pd-wz-lock"' + (wizard.lockOn ? " checked" : "") + "> " +
      esc(S("web_wizard_lock_enable", "Zapnúť zámok aplikácie")) + "</label>";
    if (!wizard.lockOn) return h + '<p class="hint">' + esc(S("web_set_hint_lock", "")) + "</p>";
    return h + '<p class="hint">' + esc(S("web_set_hint_lock", "")) + "</p>" +
      '<div class="row"><input type="password" inputmode="numeric" id="pd-wz-pin" maxlength="64" autocomplete="new-password" placeholder="' + esc(S("lock_new_pin", "")) + '">' +
      '<input type="password" inputmode="numeric" id="pd-wz-pin2" maxlength="64" autocomplete="new-password" placeholder="' + esc(S("lock_confirm_secret", "")) + '"></div>';
  }
  function wizardBindStep() {
    var w = wizard.wrap;
    if (!w) return;
    if (wizard.step === 0) {
      w.querySelectorAll("[data-wz-theme]").forEach(function (b) {
        b.addEventListener("click", function () {
          state.settings.theme = b.getAttribute("data-wz-theme");
          applyTheme();
          w.querySelectorAll("[data-wz-theme]").forEach(function (x) { x.classList.toggle("on", x === b); });
        });
      });
      bindAccentPicker(w, "pd-wz-accent", null);
    } else if (wizard.step === 1) {
      var more = w.querySelector("#pd-wz-earn-more");
      if (more) more.addEventListener("click", function () {
        // Ide ručne do podrobných nastavení — sprievodca považuj za prejdený,
        // inak by sa pri každom ďalšom načítaní vracal.
        wizardCollectStep();
        saveState();
        wizardComplete();
      });
    } else if (wizard.step === WIZARD_STEPS.length - 1) {
      // Krok zámku: políčko hneď ukáže/schoval polia PIN (wizardRenderStep
      // by prekreslil celý krok, stačí telo — cesty Späť/Ďalej ich čítajú znova).
      var lk = w.querySelector("#pd-wz-lock");
      if (lk) lk.addEventListener("change", function () {
        wizard.lockOn = lk.checked;
        w.querySelector("#pd-wz-body").innerHTML = wizardStepHtml();
        wizardBindStep();
      });
    }
  }

  // ------------------------------------------------- vlastná ikona ---
  // Používateľova ikona: canvas → PNG dataURL (192/512 „any“, maskable s
  // bezpečnou zónou + favicon 32). Uloží sa v stave; aplikuje sa na
  // favicon, apple-touch-icon, hlavičku a dynamický manifest (blob), takže
  // nainštalovaná PWA si ikonu pri ďalšom spustení môže prekresliť.
  function iconCornerColor(img) {
    try {
      var c = document.createElement("canvas"); c.width = 1; c.height = 1;
      var ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
      var d = ctx.getImageData(0, 0, 1, 1).data;
      return "rgb(" + d[0] + "," + d[1] + "," + d[2] + ")";
    } catch (e) { return "#1565C0"; }
  }
  function drawSquareIcon(ctx, img, size) {
    var side = Math.min(img.width, img.height);
    var sx = (img.width - side) / 2, sy = (img.height - side) / 2;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
  }
  function drawMaskableIcon(ctx, img, size, bg) {
    // Maskable: bezpečná zóna ~80 %, okraj vyplnený farbou rohu obrázka.
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
    var side = Math.min(img.width, img.height) * 0.8;
    var sx = (img.width - side) / 2, sy = (img.height - side) / 2;
    ctx.drawImage(img, sx, sy, side, side, size * 0.1, size * 0.1, size * 0.8, size * 0.8);
  }
  function processIconFile(file) {
    if (!file || !/^image\//.test(file.type)) { toast(S("web_icon_bad", "Obrázok sa nepodarilo načítať.")); return; }
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      try {
        var bg = iconCornerColor(img);
        var out = {};
        [[192, "p192"], [512, "p512"], [32, "fav"]].forEach(function (sz) {
          var c = document.createElement("canvas"); c.width = sz[0]; c.height = sz[0];
          drawSquareIcon(c.getContext("2d"), img, sz[0]);
          out[sz[1]] = c.toDataURL("image/png");
        });
        [[192, "m192"], [512, "m512"]].forEach(function (sz) {
          var c = document.createElement("canvas"); c.width = sz[0]; c.height = sz[0];
          drawMaskableIcon(c.getContext("2d"), img, sz[0], bg);
          out[sz[1]] = c.toDataURL("image/png");
        });
        state.icon = out;
        applyCustomIcon();
        saveState().then(function () { render(); toast(S("web_local_saved", "Uložené")); });
      } catch (e) {
        toast(S("web_icon_bad", "Obrázok sa nepodarilo načítať."));
      }
    };
    img.onerror = function () { URL.revokeObjectURL(url); toast(S("web_icon_bad", "Obrázok sa nepodarilo načítať.")); };
    img.src = url;
  }
  var customManifestUrl = null;
  function updateDynamicManifest(ic) {
    var link = document.querySelector('link[rel="manifest"]');
    if (!link) return;
    if (customManifestUrl) { try { URL.revokeObjectURL(customManifestUrl); } catch (e) {} customManifestUrl = null; }
    if (!ic) { link.href = "manifest.webmanifest"; return; }
    fetch("manifest.webmanifest").then(function (r) { return r.ok ? r.json() : null; }).then(function (m) {
      if (!m) return;
      m.icons = [
        { src: ic.p192, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: ic.p512, sizes: "512x512", type: "image/png", purpose: "any" },
        { src: ic.m192, sizes: "192x192", type: "image/png", purpose: "maskable" },
        { src: ic.m512, sizes: "512x512", type: "image/png", purpose: "maskable" }
      ];
      // Blob manifest viaže relatívne cesty na blob: URL — absolutizuj.
      var base = location.href.replace(/#.*$/, "");
      ["id", "start_url", "scope"].forEach(function (k) {
        if (typeof m[k] === "string") { try { m[k] = new URL(m[k], base).href; } catch (e) {} }
      });
      (m.shortcuts || []).forEach(function (sc) {
        if (typeof sc.url === "string") { try { sc.url = new URL(sc.url, base).href; } catch (e) {} }
      });
      var blob = new Blob([JSON.stringify(m)], { type: "application/manifest+json" });
      customManifestUrl = URL.createObjectURL(blob);
      link.href = customManifestUrl;
    }).catch(function () {});
  }
  function applyCustomIcon() {
    var ic = state.icon;
    var fav = document.querySelector('link[rel="icon"]');
    var apple = document.querySelector('link[rel="apple-touch-icon"]');
    if (fav) {
      fav.href = ic ? (ic.fav || ic.p192) : "icons/logo-32.png";
      fav.type = "image/png";
    }
    if (apple) apple.href = ic ? ic.p192 : "icons/logo-180.png";
    updateDynamicManifest(ic);
  }
  function headerLogoSrc() { return state.icon ? state.icon.p192 : "icons/logo-192.png"; }

  // -------------------------------------------------------------- štart ---
  // Obsadenosť úložiska (kvóta originu): pre upozornenie na prečerpanie.
  function estimateStorage() {
    if (!navigator.storage || !navigator.storage.estimate) return Promise.resolve(null);
    return navigator.storage.estimate().then(function (est) {
      if (!est || !est.quota) return null;
      return { usage: est.usage || 0, quota: est.quota };
    }).catch(function () { return null; });
  }
  // Odhad použitého miesta ako riadok textu — "Úložisko: X MB z Y MB (Z %)".
  // Bez údaje (privátny režim, starý prehliadač) vráti prázdny reťazec.
  function storageLine() {
    var s = ui.storage;
    if (!s || !(s.quota > 0)) return "";
    var mb = function (b) { return (Math.round(b / 1048576 * 10) / 10) + " MB"; };
    var pct = Math.round(s.usage / s.quota * 100);
    return F("web_storage_usage", [mb(s.usage), mb(s.quota)], "") + " (" + pct + " %)";
  }
  // Čerstvý prepočet pri otvorení obrazovky, kde sa číslo ukazuje — zapisuje
  // priamo do elementu (žiadny re-render, aby nerozbil rozpísaný formulár).
  function refreshStorageLine() {
    estimateStorage().then(function (est) {
      ui.storage = est;
      var el = $("pd-storage-line");
      if (el) el.textContent = storageLine();
    });
  }
  // Jednorazové notifikačné pripomienky zálohy (karta v prehľade svieti
  // vždy; notifikácia ide raz za interval, keď sú upozornenia zapnuté).
  function backupIntervalOptions() {
    return [[0, "web_backup_interval_off", "Vypnuté"], [1, "web_backup_interval_daily", "Raz denne"],
      [3.5, "web_backup_interval_twice_weekly", "Dvakrát do týždňa"], [7, "web_backup_interval_weekly", "Raz týždenne"],
      [14, "web_backup_interval_biweekly", "Raz za dva týždne"], [30, "web_backup_interval_monthly", "Raz mesačne"],
      [90, "web_backup_interval_quarterly", "Raz za štvrťrok"]];
  }
  // Telo pripomienky zálohy — posledná záloha + poznámka o počte dní od nej
  // (karta Prehľadu, notifikácia aj priehľadné okno používajú to isté).
  function backupRemindBody() {
    var lastExp = Number(state.settings.lastExportAt) || 0;
    var body = lastExp ? F("web_backup_remind", [new Date(lastExp).toLocaleDateString(PDI18n.current())], "")
      : S("web_backup_never", "");
    if (lastExp) {
      var days = Math.floor((Date.now() - lastExp) / 86400000);
      if (days > 0) body += " · " + F("web_backup_days_since", [days], "");
    }
    return body;
  }
  function backupDue() {
    var days = Number(state.settings.backupRemindDays);
    if (!isFinite(days) || days <= 0) return false;
    var lastExp = Number(state.settings.lastExportAt) || 0;
    // Bez žiadnej zálohy sa ráta od prvého použitia (dokončenie sprievodcu),
    // nie od epochy — inak by výzva prišla hneď po prvom nastavení.
    var base = lastExp || Number(state.settings.backupSinceAt) || 0;
    if (base && Date.now() - base <= days * 86400000) return false;
    return Date.now() >= (Number(state.settings.backupSnoozeUntil) || 0);
  }
  function maybeBackupNotify() {
    var days = Number(state.settings.backupRemindDays);
    if (!isFinite(days) || days <= 0 || !window.pdNotify) return;
    var s = window.pdNotify.settings();
    if (!s.enabled || window.pdNotify.permission() !== "granted" || !window.pdShowNotification) return;
    var now = Date.now();
    var lastExp = Number(state.settings.lastExportAt) || 0;
    var lastN = Number(state.settings.lastBackupNotifyAt) || 0;
    var due = backupDue();
    if (!due || now - lastN < days * 86400000) return;
    state.settings.lastBackupNotifyAt = now;
    saveState();
    window.pdShowNotification(S("backup_section", "Záloha"), { body: backupRemindBody(), tag: "pd-backup", url: "./#nastavenia" });
  }
  // Pripomienka zálohy — priehľadné okno cez obrazovku: stiahnuť /
  // pripomenúť neskôr (snooze na deň) / zrušiť (len túto session).
  // onDone: nasledujúci startupový dialóg (APK výzva) čaká, kým sa toto
  // zavrie — prekrytie by odišlo do dvoch okien naraz.
  var backupOverlayDismissed = false;
  function showBackupOverlay(onDone) {
    if (backupOverlayDismissed || !backupDue()) { if (onDone) onDone(); return; }
    var body = backupRemindBody();
    var wrap = document.createElement("div");
    wrap.className = "pd-backup-overlay";
    wrap.innerHTML = '<div class="pd-backup-card" role="dialog" aria-modal="true" aria-label="' + esc(S("backup_section", "Záloha")) + '">' +
      "<h3>" + esc(S("backup_section", "Záloha")) + "</h3>" +
      '<p class="hint">' + esc(body) + "</p>" +
      '<div class="row end" style="margin-top:12px">' +
      '<button class="btn text small" id="pd-bk-later" type="button">' + esc(S("web_remind_later", "Pripomenúť neskôr")) + "</button>" +
      '<button class="btn text small" id="pd-bk-cancel" type="button">' + esc(S("cancel", "Zrušiť")) + "</button>" +
      '<button class="btn" id="pd-bk-download" type="button">' + esc(S("web_local_export", "Záloha")) + "</button></div></div>";
    document.body.appendChild(wrap);
    function close() { wrap.remove(); if (onDone) onDone(); }
    wrap.addEventListener("click", function (ev) { if (ev.target === wrap) close(); });
    wrap.querySelector("#pd-bk-download").addEventListener("click", function () { close(); exportJson(); render(); });
    wrap.querySelector("#pd-bk-later").addEventListener("click", function () {
      state.settings.backupSnoozeUntil = Date.now() + 86400000;
      saveState().then(render);
      close();
    });
    wrap.querySelector("#pd-bk-cancel").addEventListener("click", function () { backupOverlayDismissed = true; close(); });
  }
  // Android APK — pri prvom spustení priamy návrh na stiahnutie natívnej
  // Android verzie (len keď je detekovaný Android a PWA nie je nainštalovaná
  // na plochu). Zapamätá sa hneď po zobrazení: odmietnutie aj zatvorenie
  // znamená, že sa výzva už nikdy neopakuje (odkaz zostáva v karte na
  // Prehľade, kým si ju užívateľ neskryje).
  function showApkPrompt() {
    var apkUrl = window.pdApkUrl ? window.pdApkUrl() : null;
    if (!apkUrl) return;
    if (window.pdIsStandalone && window.pdIsStandalone()) return;
    var seen = false;
    try {
      seen = localStorage.getItem("pd_apk_prompt") === "1";
      localStorage.setItem("pd_apk_prompt", "1");
    } catch (e) {}
    if (seen) return;
    var wrap = document.createElement("div");
    wrap.className = "pd-backup-overlay";
    wrap.innerHTML = '<div class="pd-backup-card" role="dialog" aria-modal="true" aria-label="' + esc(S("web_apk_prompt_title", "Android appka")) + '">' +
      "<h3>" + esc(S("web_apk_prompt_title", "Android appka")) + "</h3>" +
      '<p class="hint">' + esc(S("web_apk_hint", "Chceš natívnu appku? Stiahni si Android APK.")) + "</p>" +
      '<div class="row end" style="margin-top:12px">' +
      '<button class="btn text small" id="pd-apk-no" type="button">' + esc(S("web_apk_prompt_decline", "Nie, ďakujem")) + "</button>" +
      '<a class="btn" target="_blank" rel="noopener" href="' + esc(apkUrl) + '">' + esc(S("web_apk_button", "Stiahnuť APK")) + "</a></div></div>";
    document.body.appendChild(wrap);
    function close() { wrap.remove(); }
    wrap.addEventListener("click", function (ev) { if (ev.target === wrap) close(); });
    wrap.querySelector("#pd-apk-no").addEventListener("click", close);
  }
  // ---- Novinky po aktualizácii ----
  // Po prechode na novú verziu sa ukáže dialóg „Novinky“ a **vydrží**:
  // zobrazuje sa pri každom štarte, kým ich užívateľ nepotvrdí tlačidlom
  // (OK), najviac 3-krát — auto-aktualizácia ani zatvorenie klikom mimo
  // karty ich nestratia (počítadlo je v localStorage, prežije reload).
  // Úplne prvé spustenie nič nezobrazuje — rieši ho sprievodca (po jeho
  // dokončení sa verzia potvrdí potichu). Zo záložky O aplikácii sa dajú
  // otvoriť manuálne (vždy všetky verzie).
  function whatsNewEntries() {
    var raw = null;
    try { raw = localStorage.getItem("pd_whatsnew_seen"); } catch (e) {}
    var o = {};
    try { o = JSON.parse(raw || "{}") || {}; } catch (e) { o = {}; }
    if (!o || typeof o !== "object" || Array.isArray(o)) o = {};
    // Starší formát (číslo) = zobrazené, ale NIE potvrdené tlačidlom —
    // ukážu sa znova (najviac do 3 zobrazení), inak by sa užívateľom
    // medzibuildy stratili.
    for (var k in o) if (typeof o[k] !== "object" || o[k] === null) o[k] = { n: 1, ok: false };
    return { entries: o };
  }
  function whatsNewSave(o) { try { localStorage.setItem("pd_whatsnew_seen", JSON.stringify(o)); } catch (e) {} }
  // Potvrdenie tlačidlom: všetky známe verzie sa už neopakujú.
  function whatsNewConfirm(o) {
    WHATS_NEW.forEach(function (e) {
      var v = o[e.version] || { n: 0, ok: false };
      o[e.version] = { n: v.n || 0, ok: true };
    });
    whatsNewSave(o);
  }
  // Prvé spustenie (sprievodca) — novinky sa nezobrazujú, len sa zapíše verzia.
  function whatsNewConfirmSilent() { whatsNewConfirm(whatsNewEntries().entries); }
  function showWhatsNew(onDone, manual) {
    var sn = whatsNewEntries();
    var fresh = manual ? WHATS_NEW.slice() : WHATS_NEW.filter(function (e) {
      var v = sn.entries[e.version] || { n: 0, ok: false };
      return !v.ok && (v.n || 0) < 3;
    });
    if (!fresh.length) { if (onDone) onDone(); return; }
    // Započítaj zobrazenie hneď — reload uprostred čítania ich nezabije,
    // ale 3. zobrazenie je posledné aj bez potvrdenia.
    fresh.forEach(function (e) {
      var v = sn.entries[e.version] || { n: 0, ok: false };
      sn.entries[e.version] = { n: (v.n || 0) + 1, ok: false };
    });
    whatsNewSave(sn.entries);
    var body = fresh.map(function (e) {
      return '<h4>' + esc(F("web_whats_new_version", [e.version], "")) + "</h4><ul>" +
        e.keys.map(function (k) { return "<li>" + esc(S(k, "")) + "</li>"; }).join("") + "</ul>";
    }).join("");
    var wrap = document.createElement("div");
    wrap.className = "pd-news-overlay";
    wrap.innerHTML = '<div class="pd-backup-card pd-news-card" role="dialog" aria-modal="true" aria-label="' + esc(S("web_whats_new_title", "Novinky")) + '">' +
      "<h3>" + esc(S("web_whats_new_title", "Novinky")) + "</h3>" + body +
      '<div class="row end" style="margin-top:12px"><button class="btn" id="pd-news-ok" type="button">' + esc(S("web_whats_new_ok", "Zavrieť")) + "</button></div></div>";
    document.body.appendChild(wrap);
    function close() { wrap.remove(); if (onDone) onDone(); }
    function confirmAndClose() { whatsNewConfirm(sn.entries); close(); }
    wrap.addEventListener("click", function (ev) { if (ev.target === wrap) close(); });
    wrap.querySelector("#pd-news-ok").addEventListener("click", confirmAndClose);
  }
  // Startupové dialógy (sprievodca / novinky / pripomienka zálohy) — raz za
  // session. Volá sa pri štarte, ale aj po odomknutí PIN zámku (zamknutý
  // užívateľ by inak novinky nikdy nevidel).
  var startupDialogsDone = false;
  function startupDialogs() {
    if (locked) return; // odomknutie zavolá startupDialogs znova
    if (startupDialogsDone) return;
    startupDialogsDone = true;
    if (!state.wizardDone) showWizard(); // wizardComplete potvrdí novinky potichu
    else showWhatsNew(function () { showBackupOverlay(showApkPrompt); });
  }
  function start() {
    var lang = PDI18n.detect();
    PDI18n.ensure(lang).then(function () {
      document.documentElement.lang = PDI18n.current();
      return loadState().then(function () { return estimateStorage(); }).then(function (est) { ui.storage = est; });
    }).then(function () {
      // Time-zone detekcia (parita: Android last_zone/pending_zone).
      try {
        var tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
        if (state.lastZone && state.lastZone !== tz) {
          // Len info: história sa číta v novej zóne, epoch ostáva (DST nič nemení).
          console.info("zone change", state.lastZone, "->", tz);
        }
        state.lastZone = tz;
      } catch (e) {}
      applyTheme();
      applyCustomIcon();
      locked = !!(state.lock && state.lock.enabled && state.lock.hash);
      // Počiatočný mesiac = mesiac dátumu (monthStartDay).
      var now = new Date();
      ui.monthKey = PDCalc.ymKey(PDCalc.monthOf(now, state.settings.monthStartDay || 1));
      parseRoute();
      render();
      // Ongoing zmena prežila reload: trvalá notifikácia + badge sa obnovia —
      // inak po reštarte prehliadača zmiznú, kým používateľ niečo nestlačí.
      if (state.ongoing && !locked) {
        var nset = window.pdNotify ? window.pdNotify.settings() : {};
        if (nset.ongoing && window.pdShowOngoing) {
          window.pdShowOngoing({ title: S("ongoing_in_progress", ""), body: hhmm(state.ongoing.startMs), url: "./#prehlad" });
        }
        if (window.pdSetBadge) window.pdSetBadge(1);
      }
      saveState();
      maybeBackupNotify();
      // Úvodný sprievodca: raz, aj pre staršie inštalácie (vlastný príznak).
      // Kým nie je prejdený, pripomienka zálohy aj novinky ho neprekrývajú —
      // novinky sa ukážu po jeho dokončení, inak hneď.
      // Aktualizácia aplikácie: toast po auto-reloade zo strany service workera.
      try {
        if (sessionStorage.getItem("pd_updated_reload") === "1") {
          sessionStorage.removeItem("pd_updated_reload");
          setTimeout(function () { toast(S("web_updated_toast", "Appka bola aktualizovaná.")); }, 600);
        }
      } catch (e) {}
      // Novinky a pripomienka zálohy čakajú, kým čakajúca aktualizácia
      // nepreberie novú verziu (auto-reload by ich zabil v polovici čítania).
      // Fallback 6 s: keby sa update z nejakého dôvodu neaplikoval, dialógy
      // sa predsa len ukážu.
      if (window.pdUpdatePending && window.pdUpdatePending() === true) {
        setTimeout(startupDialogs, 6000);
      } else startupDialogs();
      window.addEventListener("hashchange", function () { parseRoute(); render(); window.scrollTo(0, 0); });
      // Online/offline prekreslenie badge.
      if (window.pdScheduleReminders) window.pdScheduleReminders();
      // Druhá karta: IndexedDB je zdieľaná, každá karta drží vlastnú kópiu
      // stavu — bez tejto notifikácie by sa zmeny poticho prepisovali
      // (posledný zápis vyhrá). Zmeny v inej karte sa do tejto doľoadujú.
      if (typeof BroadcastChannel !== "undefined") {
        try {
          var bc = new BroadcastChannel("pd-pwa");
          bc.onmessage = function () {
            if (route.name === "nova" || route.name === "upravit") return; // rozpísaný editor sa neprepisuje
            preserveFormState(); // nastavenia: nediskutovať rozpísané hodnoty
            loadState().then(function () { render(); });
          };
          var origSetState = PDStore.setState;
          PDStore.setState = function (s) {
            // Správa až po zápise — iná karta musí čítať už nový snapshot,
            // nie predzápisovú kópiu (ktorú by potom prepísala späť).
            return origSetState.call(PDStore, s).then(function (r) {
              try { bc.postMessage({ t: Date.now() }); } catch (e) {}
              return r;
            });
          };
        } catch (e) {}
      }
      // Pôlnoč: karta otvorená cez polnoc drží včerajší „Dnes“ — ľahký
      // re-render hneď po zmene dňa.
      var dayStamp = new Date().getDate();
      setInterval(function () {
        var now2 = new Date();
        var d2 = now2.getDate();
        if (d2 !== dayStamp) {
          dayStamp = d2;
          // Reset len keď používateľ sedel na dovtedy aktuálnom mesiaci —
          // manuálne zvolený minulý mesiac cez polnoc nemizne.
          var yesterday = new Date(now2.getFullYear(), now2.getMonth(), now2.getDate() - 1);
          var prevKey = PDCalc.ymKey(PDCalc.monthOf(yesterday, state.settings.monthStartDay || 1));
          if (ui.monthKey === prevKey) {
            ui.monthKey = PDCalc.ymKey(PDCalc.monthOf(now2, state.settings.monthStartDay || 1));
          }
          if (route.name === "prehlad") render();
        }
      }, 60000);
    });
  }
  if (document.readyState !== "loading") start();
  else document.addEventListener("DOMContentLoaded", start);
})();
