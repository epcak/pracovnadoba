"use strict";
/* Material You (Material Design 3) motív pre statickú PWA na GitHub Pages.
 *
 * Schémy presetov sú prevzaté 1:1 z Androidu (ui/theme/Theme.kt): rovnaké
 * primary/onPrimary/primaryContainer/onPrimaryContainer dvojice pre svetlý aj
 * tmavý režim — takto web vyzerá rovnako ako appka pri rovnakom presete.
 * Neutral roly (surface kontajnery, outline, error) dopĺňajú štandardné MD3
 * hodnoty neutrálnej palety v tóne modrej, ktorú Android používa ako pozadie
 * (#F6F9FF / #101418). AMOLED prepína neutral paletu na čiernu, primary rodinu
 * necháva z tmavej schémy (rovnako ako Android).
 *
 * Vlastná farba (voľný hex, kompatibilita so staršími uloženými nastaveniami)
 * sa rozvinie do tonálnej schémy cez OKLCH — približný port tonal palette
 * z material-color-utilities: rovnaký odtieň, chroma podľa semienka,
 * tonálne úrovne 40/90/10 (svetlý) a 80/30/90 (tmavý).
 *
 * PDTheme.apply(theme, accentHex) nastaví --md-* CSS premenné na :root,
 * color-scheme a meta theme-color (status bar). Pri motíve „system“
 * sleduje zmenu prefers-color-scheme aj bez rerendru.
 */
var PDTheme = (function () {

  // ----------------------------------------------------------- oklch ---
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function lin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function delin(c) { return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055); }
  function hexToRgb(hex) {
    var h = hex.replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (!isFinite(n)) n = 0x1565C0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(r, g, b) {
    function cl(x) { return Math.max(0, Math.min(255, Math.round(x))); }
    var h = "#" + ((1 << 24) | (cl(r) << 16) | (cl(g) << 8) | cl(b)).toString(16).slice(1);
    return h.toUpperCase();
  }
  // sRGB → OKLab (Björn Ottosson). Vracia [L, a, b].
  function srgbToOk(rgb) {
    var r = lin(rgb[0]), g = lin(rgb[1]), b = lin(rgb[2]);
    var l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
    var m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
    var s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
    var l_ = Math.cbrt(l), m_ = Math.cbrt(m), s_ = Math.cbrt(s);
    return [0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
      1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
      0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_];
  }
  function okToSrgb(L, a, b) {
    var l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    var m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    var s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    var l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    return [
      +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    ];
  }
  function oklchHex(L, C, Hdeg) {
    var rad = Hdeg * Math.PI / 180;
    var rgb = okToSrgb(L, C * Math.cos(rad), C * Math.sin(rad));
    return rgbToHex(delin(rgb[0]), delin(rgb[1]), delin(rgb[2]));
  }

  // ------------------------------------------- Android preset schémy ---
  // Poradie: [primary, onPrimary, primaryContainer, onPrimaryContainer].
  // Hodnoty = Theme.kt (BlueLight…CyanDark).
  var PRESETS = [
    { key: "blue", hex: "#1565C0", l: ["#1565C0", "#FFFFFF", "#D7E3FF", "#0A3B6B"], d: ["#A9C7FF", "#0A3B6B", "#0A3B6B", "#D7E3FF"] },
    { key: "green", hex: "#2E7D32", l: ["#2E7D32", "#FFFFFF", "#B3F1B6", "#00390A"], d: ["#97D89C", "#00390A", "#0F571F", "#B3F1B6"] },
    { key: "teal", hex: "#00695C", l: ["#00695C", "#FFFFFF", "#9BF2E0", "#00201A"], d: ["#7DD8C7", "#00382F", "#005C4E", "#9BF2E0"] },
    { key: "orange", hex: "#E65100", l: ["#E65100", "#FFFFFF", "#FFDBCB", "#350B00"], d: ["#FFB686", "#571D00", "#7A3300", "#FFDBCB"] },
    { key: "pink", hex: "#C2185B", l: ["#C2185B", "#FFFFFF", "#FFDADE", "#3E001F"], d: ["#FFB1C3", "#5C0036", "#7A0E41", "#FFDADE"] },
    { key: "purple", hex: "#6A1B9A", l: ["#6A1B9A", "#FFFFFF", "#F0D9FF", "#2A0044"], d: ["#DDB0FF", "#460064", "#520183", "#F0D9FF"] },
    { key: "red", hex: "#D32F2F", l: ["#D32F2F", "#FFFFFF", "#FFDAD6", "#410002"], d: ["#FFB4AB", "#690005", "#93000A", "#FFDAD6"] },
    { key: "amber", hex: "#F9A825", l: ["#F9A825", "#000000", "#FFF0C4", "#2B1700"], d: ["#FFCC66", "#422D00", "#5E4200", "#FFF0C4"] },
    { key: "brown", hex: "#6D4C41", l: ["#6D4C41", "#FFFFFF", "#EEDDD7", "#261A15"], d: ["#D7BFB8", "#3E2C27", "#563F39", "#EEDDD7"] },
    { key: "indigo", hex: "#3F51B5", l: ["#3F51B5", "#FFFFFF", "#DEE1FF", "#000C62"], d: ["#BBC3FF", "#1B1083", "#2726A1", "#DEE1FF"] },
    { key: "cyan", hex: "#0097A7", l: ["#0097A7", "#FFFFFF", "#B3ECF1", "#002026"], d: ["#6DD8E3", "#00373F", "#005A63", "#B3ECF1"] }
  ];

  // Neutral + secondary + error roly sú zdieľané medzi presetmi (Theme.kt
  // používa pre všetky schémy rovnaké LightSecondary/DarkSecondary a neutrál
  // #F6F9FF / #101418). Kľúče zodpovedajú MD3 tokenom.
  var NEUTRAL = {
    light: {
      surface: "#F6F9FF", dim: "#D7DAE2", lowest: "#FFFFFF", low: "#F0F3FA",
      container: "#EAEDF4", high: "#E4E8EF", highest: "#DEE2E9",
      onSurface: "#191C20", onSurfaceVariant: "#44474E",
      outline: "#73777F", outlineVariant: "#C3C7D0",
      inverseSurface: "#2E3136", inverseOnSurface: "#F0F0F7"
    },
    dark: {
      surface: "#101418", dim: "#101418", lowest: "#0B0E13", low: "#191C20",
      container: "#1D2025", high: "#272A2F", highest: "#32353A",
      onSurface: "#E2E2E9", onSurfaceVariant: "#C4C6D0",
      outline: "#8C9199", outlineVariant: "#43474E",
      inverseSurface: "#E2E2E9", inverseOnSurface: "#2E3136"
    },
    amoled: {
      surface: "#000000", dim: "#000000", lowest: "#000000", low: "#0A0A0A",
      container: "#0F0F0F", high: "#141414", highest: "#1A1A1A",
      onSurface: "#E2E2E9", onSurfaceVariant: "#C4C6D0",
      outline: "#8C9199", outlineVariant: "#2A2A2A",
      inverseSurface: "#E2E2E9", inverseOnSurface: "#121212"
    }
  };
  // [secondary, onSecondary, secondaryContainer, onSecondaryContainer].
  var SECONDARY = {
    light: ["#545F71", "#FFFFFF", "#DBE2F9", "#131C2B"],
    dark: ["#BEC6DC", "#1F2836", "#3E4759", "#DBE2F9"]
  };
  // [error, onError, errorContainer, onErrorContainer].
  var ERROR = {
    light: ["#BA1A1A", "#FFFFFF", "#FFDAD6", "#410002"],
    dark: ["#FFB4AB", "#690005", "#93000A", "#FFDAD6"]
  };

  // ------------------------------------------------- vlastné semienko ---
  function famFromSeed(hex, dark) {
    var ok = srgbToOk(hexToRgb(hex));
    var H = Math.atan2(ok[2], ok[1]) * 180 / Math.PI;
    var C = Math.sqrt(ok[1] * ok[1] + ok[2] * ok[2]);
    // Chroma floor: takmer sivé semienko by dalo šedú schému — MD3 aj tak
    // drží nízku chromu neutrálov, primary necháme trochu farebné.
    C = Math.max(0.05, Math.min(0.28, C));
    function c(f, cap) { return Math.min(C * f, cap); }
    if (dark) return [
      oklchHex(0.80, c(0.85, 0.14), H),
      oklchHex(0.24, c(1, 0.10), H),
      oklchHex(0.30, c(0.6, 0.10), H),
      oklchHex(0.88, c(0.5, 0.08), H)
    ];
    return [
      oklchHex(0.48, c(1, 0.17), H),
      "#FFFFFF",
      oklchHex(0.90, c(0.5, 0.09), H),
      oklchHex(0.25, c(1, 0.11), H)
    ];
  }

  function normalizeHex(hex) {
    if (typeof hex !== "string") return null;
    var h = hex.trim();
    if (h[0] !== "#") return null;
    var body = h.slice(1);
    if (body.length !== 3 && body.length !== 6) return null;
    if (!/^[0-9a-fA-F]+$/.test(body)) return null;
    return rgbToHex.apply(null, hexToRgb("#" + body));
  }

  function presetFor(hex) {
    var n = normalizeHex(hex);
    if (!n) return null;
    for (var i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].hex === n) return PRESETS[i];
    }
    return null;
  }

  function build(mode, accentHex) {
    var dark = mode !== "light";
    var n = NEUTRAL[mode] || NEUTRAL[dark ? "dark" : "light"];
    var preset = presetFor(accentHex);
    // AMOLED: neutral paleta čierna, primary rodina z tmavej schémy.
    var famMode = dark ? "d" : "l";
    var fam = preset ? preset[famMode] : famFromSeed(normalizeHex(accentHex) || "#1565C0", dark);
    var sec = SECONDARY[dark ? "dark" : "light"];
    var err = ERROR[dark ? "dark" : "light"];
    return {
      "primary": fam[0], "on-primary": fam[1],
      "primary-container": fam[2], "on-primary-container": fam[3],
      "secondary": sec[0], "on-secondary": sec[1],
      "secondary-container": sec[2], "on-secondary-container": sec[3],
      "surface": n.surface, "surface-dim": n.dim,
      "surface-container-lowest": n.lowest, "surface-container-low": n.low,
      "surface-container": n.container, "surface-container-high": n.high,
      "surface-container-highest": n.highest,
      "on-surface": n.onSurface, "on-surface-variant": n.onSurfaceVariant,
      "outline": n.outline, "outline-variant": n.outlineVariant,
      "inverse-surface": n.inverseSurface, "inverse-on-surface": n.inverseOnSurface,
      "error": err[0], "on-error": err[1],
      "error-container": err[2], "on-error-container": err[3],
      "scrim": "#000000"
    };
  }

  // ------------------------------------------------------------- apply ---
  var last = { th: null, accent: null };
  var mq = (typeof window !== "undefined" && window.matchMedia) ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function resolveMode(th) {
    if (th === "dark") return "dark";
    if (th === "amoled") return "amoled";
    if (th === "light") return "light";
    return (mq && mq.matches) ? "dark" : "light";
  }

  function apply(th, accentHex) {
    last = { th: th || "system", accent: accentHex || "#1565C0" };
    var mode = resolveMode(last.th);
    var tokens = build(mode, last.accent);
    var st = document.documentElement.style;
    for (var k in tokens) {
      if (Object.prototype.hasOwnProperty.call(tokens, k)) st.setProperty("--md-" + k, tokens[k]);
    }
    st.colorScheme = mode === "light" ? "light" : "dark";
    // Status bar inštalovanej PWA = povrch (rovnako ako Android scaffold).
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", tokens["surface"]);
    return tokens;
  }

  // Systémový motív mení farby aj bez rerendru appky (app.js re-aplikuje len
  // na svojich udalostiach; tu reagujeme priamo).
  if (mq && mq.addEventListener) {
    mq.addEventListener("change", function () {
      if (last.th === "system") apply(last.th, last.accent);
    });
  }

  return { apply: apply, build: build, PRESETS: PRESETS, presetFor: presetFor, normalizeHex: normalizeHex };
})();
