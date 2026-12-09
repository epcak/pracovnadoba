"use strict";
/* i18n.js — načítanie prekladov pre statickú PWA.
 * Súbory pwa/i18n/<lang>.json (generované scripts/generate-pwa-i18n.py).
 * Fallback: <lang> → sk → kľúč. Žiadny server, fetch + SW cache.
 */
var PDI18n = (function () {
  var cache = {}; // lang -> dict
  var skCache = null;
  var current = "sk";
  var listeners = [];

  function normLang(l) {
    l = String(l || "").toLowerCase();
    if (l.indexOf("-") >= 0) l = l.split("-")[0];
    if (l.indexOf("_") >= 0) l = l.split("_")[0];
    return l || "sk";
  }
  function detect() {
    try {
      var saved = localStorage.getItem("pd_lang");
      if (saved) return normLang(saved);
    } catch (e) {}
    var nav = (navigator.language || navigator.userLanguage || "sk");
    return normLang(nav);
  }
  function fetchLang(lang) {
    if (cache[lang]) return Promise.resolve(cache[lang]);
    return fetch("i18n/" + lang + ".json").then(function (r) {
      if (!r.ok) throw new Error("404");
      return r.json();
    }).then(function (j) { cache[lang] = j; return j; });
  }
  function ensure(lang) {
    lang = normLang(lang);
    return fetchLang(lang).catch(function () {
      if (lang !== "sk") return fetchLang("sk");
      return {};
    }).then(function () {
      if (!cache.sk && lang !== "sk") return fetchLang("sk").catch(function () { return {}; });
    }).then(function () {
      current = cache[lang] ? lang : "sk";
    });
  }
  function tr(key, fallback) {
    var d = cache[current] || {};
    var v = d[key];
    if (v === undefined || v === null || v === "") {
      if (current !== "sk") {
        var sk = cache.sk || {};
        v = sk[key];
      }
    }
    if (v === undefined || v === null || v === "") v = (fallback !== undefined ? fallback : key);
    return v;
  }
  function fmt(key, args, fallback) {
    var s = tr(key, fallback === undefined ? key : fallback);
    (args || []).forEach(function (a, i) {
      s = s.split("%" + (i + 1) + "$s").join(String(a));
      s = s.split("%" + (i + 1) + "$d").join(String(a));
    });
    s = s.replace(/%1\$[sd]/g, function () { return String((args || [])[0] == null ? "" : (args || [])[0]); });
    s = s.replace(/%2\$[sd]/g, function () { return String((args || [])[1] == null ? "" : (args || [])[1]); });
    s = s.replace(/%3\$[sd]/g, function () { return String((args || [])[2] == null ? "" : (args || [])[2]); });
    s = s.replace(/%[sd]/g, function () { return String((args || [])[0] == null ? "" : (args || [])[0]); });
    return s;
  }
  function setLang(lang) {
    lang = normLang(lang);
    return ensure(lang).then(function () {
      // Ulož aktuálne vyriešený jazyk (nie vstup) — inak by nepodporovaná
      // voľka refetchla 404 pri každom načítaní.
      try { localStorage.setItem("pd_lang", current); } catch (e) {}
      document.documentElement.lang = current;
      listeners.forEach(function (fn) { try { fn(current); } catch (e) {} });
    });
  }
  function onChange(fn) { listeners.push(fn); }
  return { current: function () { return current; }, detect: detect, ensure: ensure, tr: tr, fmt: fmt, setLang: setLang, onChange: onChange };
})();
