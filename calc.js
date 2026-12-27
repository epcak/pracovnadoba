"use strict";
/* calc.js — port zdieľanej logiky :shared pre statickú PWA (bez servera).
 * Zdroj pravdy: shared/.../WorkTimeCalc.kt, LunchRules.kt, MonthPeriods.kt,
 *   Format.kt (decimalHours/durationCsv!), EarningsEngine.kt, EarningsCalc.kt,
 *   LunchWindow.kt, ExportColumn.kt, TagColorValues.kt, OldShifts.kt.
 * Všetky časy sú epoch millis (Long → Number). DST: epoch-rozdiel ako Android;
 *   voliteľný wall režim počíta rozdiel hodinových časov.
 */
var PDCalc = (function () {
  var LUNCH_AFTER_MINUTES = 6 * 60;
  var LUNCH_DEDUCTION_MINUTES = 30;
  var AUTO = -1;

  function durationMinutes(start, end) { return Math.max(0, Math.floor((end - start) / 60000)); }

  function wallDurationMinutes(start, end) {
    if (end <= start) return 0;
    // Rozdiel hodinových časov ako čisté kalendárne polia (Duration.between v
    // Kotline) — NIE rozdiel epoch: epochový rozdiel by na deň zmeny času
    // posunul výsledok o hodinu (jarné posunie pod, jesenné nad).
    var s = new Date(start), e = new Date(end);
    var a = Date.UTC(s.getFullYear(), s.getMonth(), s.getDate(), s.getHours(), s.getMinutes(), s.getSeconds(), s.getMilliseconds());
    var b = Date.UTC(e.getFullYear(), e.getMonth(), e.getDate(), e.getHours(), e.getMinutes(), e.getSeconds(), e.getMilliseconds());
    return Math.max(0, Math.floor((b - a) / 60000));
  }
  function dur(start, end, wall) { return wall ? wallDurationMinutes(start, end) : durationMinutes(start, end); }

  function lunchThreshold(lunchAfterHours) {
    // Kotlin: (lunchAfterHours * 60f).toLong() — oreže, 0 ostáva 0.
    var h = Number(lunchAfterHours);
    if (!isFinite(h)) h = 6;
    return Math.max(0, Math.trunc(h * 60));
  }

  function workDuration(shift, segments, wall) {
    if (!segments || !segments.length) return dur(shift.startMs, shift.endMs, wall);
    var sum = 0;
    for (var i = 0; i < segments.length; i++) sum += dur(segments[i].startMs, segments[i].endMs, wall);
    return sum;
  }

  function lunchDeduction(start, end, rule, segments, wall) {
    var gross = (!segments || !segments.length)
      ? dur(start, end, wall)
      : segments.reduce(function (a, s) { return a + dur(s.startMs, s.endMs, wall); }, 0);
    if (rule.deduct && gross > rule.thresholdMinutes) return LUNCH_DEDUCTION_MINUTES;
    return 0;
  }

  function totalBreak(start, end, rule, breakMin, segments, wall) {
    return lunchDeduction(start, end, rule, segments, wall) + Math.max(0, breakMin || 0);
  }

  function netDuration(start, end, rule, breakMin, segments, wall) {
    var gross = (!segments || !segments.length)
      ? dur(start, end, wall)
      : segments.reduce(function (a, s) { return a + dur(s.startMs, s.endMs, wall); }, 0);
    return Math.max(0, gross - totalBreak(start, end, rule, breakMin, segments, wall));
  }

  function minuteOfDay(ms) { var d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); }

  function distribute(total, weights) {
    var sum = weights.reduce(function (a, b) { return a + b; }, 0);
    var out = weights.map(function () { return 0; });
    if (total <= 0 || sum <= 0) return out;
    var base = weights.map(function (w) { return Math.floor(total * w / sum); });
    var rest = total - base.reduce(function (a, b) { return a + b; }, 0);
    // Zostupne podľa zvyšku (sortedByDescending v Kotline): najväčší zlomok
    // dostane zostatkovú minútu prvý. Komparátor je r[b] - r[a] — vzostupné
    // triedenie podľa (r[a] - r[b]) by zostatok dalo najmenšiemu zlomku.
    var order = weights.map(function (w, i) { return i; }).sort(function (a, b) {
      return ((total * weights[b]) % sum) - ((total * weights[a]) % sum);
    });
    for (var k = 0; k < order.length && rest > 0; k++) { base[order[k]]++; rest--; }
    return base;
  }

  function attributeSegmentShares(durations, overlaps, lunchTotal, breakTotal, manualLunch, manualBreak) {
    if (!durations.length) return [];
    function scaled(manual, total) {
      var vals = manual.filter(function (v) { return v >= 0; });
      var s = vals.reduce(function (a, b) { return a + b; }, 0);
      if (s <= total || s <= 0) return manual.slice();
      var sc = distribute(total, vals);
      var next = 0;
      return manual.map(function (v) { return v < 0 ? v : sc[next++]; });
    }
    var lunch = scaled(manualLunch, lunchTotal);
    var brk = scaled(manualBreak, breakTotal);
    var lunchRem = Math.max(0, lunchTotal - lunch.filter(function (v) { return v >= 0; }).reduce(function (a, b) { return a + b; }, 0));
    var breakRem = Math.max(0, breakTotal - brk.filter(function (v) { return v >= 0; }).reduce(function (a, b) { return a + b; }, 0));
    var lunchPool = durations.map(function (_, i) { return i; }).filter(function (i) { return lunch[i] < 0; });
    if (!lunchPool.length) lunchPool = durations.map(function (_, i) { return i; });
    var overlapSum = lunchPool.reduce(function (a, i) { return a + overlaps[i]; }, 0);
    var lunchWeights = lunchPool.map(function (i) { return overlapSum > 0 ? overlaps[i] : durations[i]; });
    var breakPool = durations.map(function (_, i) { return i; }).filter(function (i) { return brk[i] < 0; });
    if (!breakPool.length) breakPool = durations.map(function (_, i) { return i; });
    var lunchShares = distribute(lunchRem, lunchWeights);
    var lunchMap = {};
    lunchPool.forEach(function (idx, k) { lunchMap[idx] = lunchShares[k]; });
    var breakShares = distribute(breakRem, breakPool.map(function (i) { return durations[i]; }));
    var breakMap = {};
    breakPool.forEach(function (idx, k) { breakMap[idx] = breakShares[k]; });
    return durations.map(function (_, i) {
      return {
        lunchMinutes: lunch[i] >= 0 ? lunch[i] : (lunchMap[i] || 0),
        breakMinutes: brk[i] >= 0 ? brk[i] : (breakMap[i] || 0)
      };
    });
  }

  function lunchRulesOf(fallback, employers) {
    // fallback: {deduct, lunchAfterHours}; employers: mapa id -> employer
    var byEmployer = {};
    Object.keys(employers || {}).forEach(function (id) {
      var e = employers[id];
      if (e && e.customLunch) byEmployer[id] = { deduct: !!e.deductLunch, thresholdMinutes: lunchThreshold(e.lunchAfterHours) };
    });
    var fb = { deduct: !!fallback.deductLunch, thresholdMinutes: lunchThreshold(fallback.lunchAfterHours) };
    return { fallback: fb, byEmployer: byEmployer,
      get: function (eid) { return byEmployer[eid] || fb; } };
  }

  // Manuálna voľba obedu na zmene (lunchMode): 0 = auto (rozhodne pravidlo
  // zamestnávateľa/aplikácie), 1 = obed bol (30 min sa vždy odpočíta a
  // započíta, aj krátkej zmene), 2 = obed nebol (nikdy sa neodpočíta ani
  // nezapočíta). Prepis pravidla — ekvivalent LunchRules.ruleFor v Kotline.
  function lunchRuleFor(rules, employerId, lunchMode) {
    var m = Number(lunchMode) || 0;
    if (m === 1) return { deduct: true, thresholdMinutes: 0 };
    if (m === 2) return { deduct: false, thresholdMinutes: Infinity };
    return rules.get(employerId || 0);
  }

  function summarize(shifts, rules, wallOf) {
    var gross = 0, lunchDed = 0, lunchCount = 0, brk = 0;
    shifts.forEach(function (sh) {
      var wall = wallOf ? !!wallOf[sh.employerId] : false;
      var worked = workDuration({ startMs: sh.startMs, endMs: sh.endMs }, sh.segments, wall);
      var rule = lunchRuleFor(rules, sh.employerId, sh.lunchMode);
      gross += worked;
      if (worked > rule.thresholdMinutes) {
        lunchCount++;
        if (rule.deduct) lunchDed += LUNCH_DEDUCTION_MINUTES;
      }
      brk += Math.max(0, sh.breakMinutes || 0);
    });
    return { shiftCount: shifts.length, grossMinutes: gross, lunchDeductedMinutes: lunchDed, lunchBreakCount: lunchCount,
      breakMinutes: brk, netMinutes: Math.max(0, gross - lunchDed - brk) };
  }

  function summarizeByTag(shifts, rules, window, onlySeparate, wallOf) {
    var acc = {}, tagById = {};
    shifts.forEach(function (s) {
      var wall = wallOf ? !!wallOf[s.employerId] : false;
      var worked = workDuration({ startMs: s.startMs, endMs: s.endMs }, s.segments, wall);
      var rule = lunchRuleFor(rules, s.employerId, s.lunchMode);
      var deducted = (rule.deduct && worked > rule.thresholdMinutes) ? LUNCH_DEDUCTION_MINUTES : 0;
      var hasLunch = worked > rule.thresholdMinutes;
      var tagged = {}, taggedLunch = {}, taggedBreak = {};
      function addTag(tag, part, l, b) {
        if (!tag) return;
        tagById[tag.id] = tag;
        if (onlySeparate && !tag.separateInSummary) return;
        tagged[tag.id] = (tagged[tag.id] || 0) + part;
        taggedLunch[tag.id] = (taggedLunch[tag.id] || 0) + l;
        taggedBreak[tag.id] = (taggedBreak[tag.id] || 0) + b;
      }
      if (!s.segments || !s.segments.length) {
        var gross = dur(s.startMs, s.endMs, wall);
        (s.tags || []).forEach(function (tag) { addTag(tag, gross, deducted, Math.max(0, s.breakMinutes || 0)); });
      } else {
        var durations = s.segments.map(function (sg) { return dur(sg.startMs, sg.endMs, wall); });
        var overlaps = s.segments.map(function (sg) {
          return overlapMinutes(window, minuteOfDay(sg.startMs), minuteOfDay(sg.endMs));
        });
        var shares = attributeSegmentShares(durations, overlaps, deducted, Math.max(0, s.breakMinutes || 0),
          s.segments.map(function (sg) { return sg.lunchMinutes == null ? AUTO : sg.lunchMinutes; }),
          s.segments.map(function (sg) { return sg.breakMinutes == null ? AUTO : sg.breakMinutes; }));
        s.segments.forEach(function (sg, idx) {
          (sg.tags || []).forEach(function (tag) {
            addTag(tag, durations[idx], shares[idx].lunchMinutes, shares[idx].breakMinutes);
          });
        });
      }
      Object.keys(tagged).forEach(function (tagId) {
        var a = acc[tagId] || (acc[tagId] = { gross: 0, count: 0, lunchDed: 0, lunchN: 0, brk: 0 });
        a.gross += tagged[tagId]; a.count++;
        a.lunchDed += taggedLunch[tagId] || 0; a.brk += taggedBreak[tagId] || 0;
        if (hasLunch) a.lunchN++;
      });
    });
    return Object.keys(acc).map(function (tagId) {
      var a = acc[tagId];
      return { tag: tagById[tagId], shiftCount: a.count, grossMinutes: a.gross,
        lunchDeductedMinutes: a.lunchDed, lunchBreakCount: a.lunchN, breakMinutes: a.brk,
        netMinutes: Math.max(0, a.gross - a.lunchDed - a.brk) };
    }).sort(function (x, y) {
      return String(x.tag.name).localeCompare(String(y.tag.name), undefined, { sensitivity: "base" });
    });
  }

  function summarizeByEmployer(shifts, employers, rules, wallOf) {
    var acc = {};
    shifts.forEach(function (s) {
      var wall = wallOf ? !!wallOf[s.employerId] : false;
      var worked = workDuration({ startMs: s.startMs, endMs: s.endMs }, s.segments, wall);
      var rule = lunchRuleFor(rules, s.employerId, s.lunchMode);
      var a = acc[s.employerId || 0] || (acc[s.employerId || 0] = { gross: 0, count: 0, lunchDed: 0, lunchN: 0, brk: 0 });
      a.gross += worked; a.count++;
      if (worked > rule.thresholdMinutes) { a.lunchN++; if (rule.deduct) a.lunchDed += LUNCH_DEDUCTION_MINUTES; }
      a.brk += Math.max(0, s.breakMinutes || 0);
    });
    return Object.keys(acc).map(function (eid) {
      var a = acc[eid], e = (employers || {})[eid];
      return { employerId: eid, employerName: e ? e.name : "", employerColor: e ? e.color : 0,
        shiftCount: a.count, grossMinutes: a.gross, lunchDeductedMinutes: a.lunchDed,
        lunchBreakCount: a.lunchN, breakMinutes: a.brk, netMinutes: Math.max(0, a.gross - a.lunchDed - a.brk) };
    }).sort(function (x, y) {
      return String(x.employerName).localeCompare(String(y.employerName), undefined, { sensitivity: "base" }) ||
        // remíza podľa číselného id (thenBy { employerId } v Kotline), ak sú ids číselné
        (function () {
          var nx = parseFloat(x.employerId), ny = parseFloat(y.employerId);
          if (isFinite(nx) && isFinite(ny)) return nx - ny;
          return String(x.employerId).localeCompare(String(y.employerId));
        })();
    });
  }

  // Súhrny podľa osoby prítomnej na smene (port WorkTimeCalc.summarizeByPerson).
  // Smena bez osôb do žiadneho súhrnu nepatrí; smena s viacerými osobami dáva
  // každej z nich plný čas (rovnaká sémantika ako značky: každé počítadlo má
  // kompletnú dobu, práca sa medzi ľudí nerozdeľuje). Rozpad podľa značiek
  // používa rovnaké pravidlá ako summarizeByTag (úseky, obedové okno,
  // manuálne hodnoty úsekov), rozpad podľa zamestnávateľov čistý čas po
  // zamestnávateľoch. Osoby bez smeny v období sa nevypisujú.
  function summarizeByPerson(shifts, rules, window, wallOf) {
    // Rozdeľ smeny medzi osoby raz; smena bez osôb sa preskočí.
    var byPerson = {}, personById = {};
    shifts.forEach(function (s) {
      (s.people || []).forEach(function (p) {
        if (!p) return;
        personById[p.id] = p;
        (byPerson[p.id] || (byPerson[p.id] = [])).push(s);
      });
    });
    return Object.keys(byPerson).map(function (pid) {
      var shiftsOf = byPerson[pid];
      var gross = 0, lunchDed = 0, lunchCount = 0, brk = 0;
      var byEmployer = {};
      shiftsOf.forEach(function (s) {
        var wall = wallOf ? !!wallOf[s.employerId] : false;
        var worked = workDuration({ startMs: s.startMs, endMs: s.endMs }, s.segments, wall);
        var rule = lunchRuleFor(rules, s.employerId, s.lunchMode);
        var d = (rule.deduct && worked > rule.thresholdMinutes) ? LUNCH_DEDUCTION_MINUTES : 0;
        var sb = Math.max(0, s.breakMinutes || 0);
        gross += worked; lunchDed += d; brk += sb;
        if (worked > rule.thresholdMinutes) lunchCount++;
        var k = String(s.employerId || 0);
        var e = byEmployer[k] || (byEmployer[k] = { gross: 0, ded: 0, brk: 0 });
        e.gross += worked; e.ded += d; e.brk += sb;
      });
      var empMap = {};
      Object.keys(byEmployer).forEach(function (k) {
        var e = byEmployer[k];
        var net = Math.max(0, e.gross - e.ded - e.brk);
        if (net > 0) empMap[k] = net; // zamestnávateľ bez času sa nevypisuje
      });
      var tagMap = {};
      summarizeByTag(shiftsOf, rules, window, false, wallOf).forEach(function (ts) {
        if (ts.netMinutes > 0) tagMap[ts.tag.id] = ts.netMinutes;
      });
      var name = (personById[pid] && personById[pid].name) || "";
      return { personId: pid, name: name, shiftCount: shiftsOf.length,
        grossMinutes: gross, lunchDeductedMinutes: lunchDed, lunchBreakCount: lunchCount,
        breakMinutes: brk, netMinutes: Math.max(0, gross - lunchDed - brk),
        byTag: tagMap, byEmployer: empMap };
    }).sort(function (x, y) {
      return String(x.name).localeCompare(String(y.name), undefined, { sensitivity: "base" });
    });
  }

  function overlapMinutes(window, segStart, segEnd) {
    // Parita s Kotlin LunchWindow.overlapMinutes: obyčajný clamp páru
    // minút dňa (segment cez polnoc má segEnd < segStart → prekryv 0).
    return Math.max(0, Math.min(segEnd, window.endMinutes) - Math.max(segStart, window.startMinutes));
  }

  // ---- MonthPeriods (začiatok mesiaca 1..28) ----
  function clampDay(v) { v = parseInt(v, 10); if (!isFinite(v)) return 1; return Math.min(28, Math.max(1, v)); }
  function ymOf(date) { return { y: date.getFullYear(), m: date.getMonth() }; }
  function ymKey(ym) { return ym.y + "-" + String(ym.m + 1).padStart(2, "0"); }
  function ymAdd(ym, d) { var dt = new Date(ym.y, ym.m + d, 1); return { y: dt.getFullYear(), m: dt.getMonth() }; }
  function monthStart(ym, day) { day = clampDay(day); return new Date(ym.y, ym.m, day); }
  function monthEnd(ym, day) {
    day = clampDay(day);
    var next = ymAdd(ym, 1);
    var end = new Date(next.y, next.m, day);
    end.setDate(end.getDate() - 1);
    end.setHours(23, 59, 59, 999);
    return end;
  }
  function monthOf(date, day) {
    day = clampDay(day);
    var ym = ymOf(date);
    if (date.getDate() >= day) return ym;
    return ymAdd(ym, -1);
  }

  // ---- Format (decimalHours/durationCsv s '.' pre CSV!) ----
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function fmtHhMm(totalMin) {
    totalMin = Math.round(totalMin);
    if (totalMin <= 0) return "—";
    return Math.floor(totalMin / 60) + ":" + pad2(totalMin % 60);
  }
  function fmtHoursMinutes(totalMin) {
    totalMin = Math.round(totalMin);
    if (totalMin <= 0) return "—";
    var h = Math.floor(totalMin / 60), m = totalMin % 60;
    return m === 0 ? h + " h" : h + " h " + m + " min";
  }
  function decimalHours(totalMin, suffix, sep) {
    sep = (sep === undefined) ? "," : sep;
    var hundredths = Math.round(Math.max(0, totalMin) * 100 / 60); // záporný vstup (kruhové zaokrúhlenie hore) nikdy
    var h = Math.floor(hundredths / 100), c = hundredths % 100;
    return h + sep + String(c).padStart(2, "0") + (suffix || "");
  }
  function fmtDuration(totalMin, format) {
    if (format === "hours_minutes") return fmtHoursMinutes(totalMin);
    return decimalHours(totalMin, " h");
  }
  function durationCsv(totalMin, format) {
    if (format === "hours_minutes") return Math.floor(Math.max(0, totalMin) / 60) + ":" + pad2(Math.floor(Math.max(0, totalMin) % 60));
    return decimalHours(totalMin, "", ".");
  }
  function money(amount) {
    var r = Math.round(amount * 100) / 100;
    // Formát podľa zvoleného jazyka appky (i18n.js), nie prehliadača —
    // calc.js beží aj samostatne (node testy), tam ostáva undefined.
    var loc = (typeof PDI18n !== "undefined" && PDI18n && PDI18n.current) ? PDI18n.current() : undefined;
    try { return r.toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    catch (e) { return r.toFixed(2); }
  }
  function moneyCsv(v) { return (Math.round(v * 100) / 100).toFixed(2); }
  function coordinates(lat, lon) {
    if (lat == null || lon == null) return "";
    function one(v, p, n) { return Math.abs(v).toFixed(4) + "° " + (v < 0 ? n : p); }
    return one(lat, "N", "S") + ", " + one(lon, "E", "W");
  }

  // ---- Rounding (Nearest/Up/Down, krok 0/5/10/15/20/30) ----
  function roundMinutes(minOfDay, step, mode) {
    if (!step) return minOfDay;
    var r;
    if (mode === "up") r = Math.ceil(minOfDay / step) * step;
    else if (mode === "down") r = Math.floor(minOfDay / step) * step;
    else r = Math.round(minOfDay / step) * step;
    if (r >= 1440) return 1440 - step;
    return r;
  }
  function roundTime(h, m, step, mode) {
    if (!step) return { h: h, m: m };
    var r = roundMinutes(h * 60 + m, step, mode);
    return { h: Math.floor(r / 60), m: r % 60 };
  }
  // Kotlin RoundSettings.fromMinutes: neznámy krok = vypnuté; neznámy režim = nearest.
  var ROUNDING_STEPS = { 0: 1, 5: 1, 10: 1, 15: 1, 20: 1, 30: 1 };
  var ROUNDING_MODES = { nearest: 1, up: 1, down: 1 };
  function employerRounding(employer, fallback) {
    if (employer && employer.customRounding) {
      var step = Number(employer.roundingMinutes) || 0;
      if (!ROUNDING_STEPS[step]) step = 0;
      var mode = employer.roundingMode;
      if (!ROUNDING_MODES[mode]) mode = "nearest";
      return { step: step, mode: mode };
    }
    return fallback;
  }

  // ---- Earnings (port EarningsEngine + EarningsCalc) ----
  function tagRateOf(tags) {
    var best = 0;
    (tags || []).forEach(function (t) { var r = Math.max(0, Number(t.rate) || 0); if (r > best) best = r; });
    return best;
  }
  function employerRateOf(eid, employers, globalRate) {
    var e = (employers || {})[eid];
    var own = (e && e.customRate) ? (Number(e.rate) || 0) : 0;
    return (own > 0 ? own : Math.max(0, Number(globalRate) || 0));
  }
  function tagRatesEffective(eid, employers, globalEnabled) {
    var e = (employers || {})[eid];
    if (e && e.customTagRates) return !!e.useTagRates;
    return !!globalEnabled;
  }
  function shiftRatesEffective(eid, employers, globalEnabled) {
    var e = (employers || {})[eid];
    if (e && e.customShiftRates) return !!e.useShiftRates;
    return !!globalEnabled;
  }
  function rateOfShift(shift, employers, globalRate, tagRates, shiftRates) {
    if (shiftRates) { var own = Math.max(0, Number(shift.rate) || 0); if (own > 0) return own; }
    if (tagRates) { var tr = tagRateOf(shift.tags); if (tr > 0) return tr; }
    return employerRateOf(shift.employerId || 0, employers, globalRate);
  }
  function rateOfSegment(shift, segIdx, employers, globalRate, tagRates, shiftRates) {
    var seg = shift.segments[segIdx];
    if (shiftRates) {
      var own = Math.max(0, Number(seg.rate) || 0);
      if (own > 0) return own;
      var shOwn = Math.max(0, Number(shift.rate) || 0);
      if (shOwn > 0) return shOwn;
    }
    if (tagRates) {
      var tr = tagRateOf(seg.tags);
      if (tr > 0) return tr;
      var sht = tagRateOf(shift.tags);
      if (sht > 0) return sht;
    }
    return employerRateOf(shift.employerId || 0, employers, globalRate);
  }
  function surchargeOfInterval(start, end, rate, inputs) {
    if (start >= end || !(rate > 0)) return 0;
    var from = Math.min(1439, Math.max(0, inputs.nightFromMin == null ? 1320 : inputs.nightFromMin));
    var to = Math.min(1439, Math.max(0, inputs.nightToMin == null ? 360 : inputs.nightToMin));
    var sat = 0, sun = 0, night = 0;
    var minute = Math.floor(start / 60000) * 60000;
    while (minute < end) {
      var d = new Date(minute);
      if (d.getDay() === 6) sat++;
      if (d.getDay() === 0) sun++;
      var mod = d.getHours() * 60 + d.getMinutes();
      var inNight = (from <= to) ? (mod >= from && mod < to) : (mod >= from || mod < to);
      if (inNight) night++;
      minute += 60000;
    }
    var base = (inputs.surchargeBase > 0) ? inputs.surchargeBase : rate;
    // pct sa koercuje ≥ 0 ako v Kotline (coerceAtLeast(0.0))
    function pct(v) { return Math.max(0, Number(v) || 0); }
    return (sat / 60) * base * pct(inputs.saturdayPct) / 100 +
      (sun / 60) * base * pct(inputs.sundayPct) / 100 +
      (night / 60) * base * pct(inputs.nightPct) / 100;
  }
  function earningsOfShift(shift, rules, window, employers, opts, wallOf) {
    // opts: {globalRate, tagRates, shiftRates, surcharges:{saturdayPct,...}, wall, selfEmployed}
    // wallOf: mapa employerId -> wall (má prednosť pred opts.wall, ako Kotlin wallTimes)
    // Režim živnostník/firma: percentuálne príplatky sa nepočítajú — vstup
    // do surchargeOfInterval dostane nulové %, gross = base (ako na Androide).
    var surchargeInputs = opts.selfEmployed
      ? { saturdayPct: 0, sundayPct: 0, nightPct: 0, surchargeBase: 0 }
      : (opts.surcharges || {});
    var tagR = tagRatesEffective(shift.employerId || 0, employers, opts.tagRates);
    var shiftR = shiftRatesEffective(shift.employerId || 0, employers, opts.shiftRates);
    var rule = lunchRuleFor(rules, shift.employerId, shift.lunchMode);
    var wall = wallOf ? !!wallOf[shift.employerId || 0] : !!opts.wall;
    if (!shift.segments || !shift.segments.length) {
      var net = netDuration(shift.startMs, shift.endMs, rule, shift.breakMinutes, [], wall);
      var rate = rateOfShift(shift, employers, opts.globalRate, tagR, shiftR);
      if (!(rate > 0)) return { base: 0, surcharges: 0, gross: 0 };
      var base = (net / 60) * rate;
      var sur = surchargeOfInterval(shift.startMs, shift.endMs, rate, surchargeInputs);
      return { base: base, surcharges: sur, gross: base + sur };
    }
    var durations = shift.segments.map(function (sg) { return dur(sg.startMs, sg.endMs, wall); });
    var deducted = lunchDeduction(shift.startMs, shift.endMs, rule, shift.segments, wall);
    var overlaps = shift.segments.map(function (sg) {
      return overlapMinutes(window, minuteOfDay(sg.startMs), minuteOfDay(sg.endMs));
    });
    var shares = attributeSegmentShares(durations, overlaps, deducted, Math.max(0, shift.breakMinutes || 0),
      shift.segments.map(function (sg) { return sg.lunchMinutes == null ? AUTO : sg.lunchMinutes; }),
      shift.segments.map(function (sg) { return sg.breakMinutes == null ? AUTO : sg.breakMinutes; }));
    var b = 0, s = 0;
    shift.segments.forEach(function (sg, i) {
      var r = rateOfSegment(shift, i, employers, opts.globalRate, tagR, shiftR);
      if (!(r > 0)) return;
      var netS = Math.max(0, durations[i] - shares[i].lunchMinutes - shares[i].breakMinutes);
      b += (netS / 60) * r;
      s += surchargeOfInterval(sg.startMs, sg.endMs, r, surchargeInputs);
    });
    return { base: b, surcharges: s, gross: b + s };
  }
  function earningsTotals(shifts, rules, window, employers, opts, wallOf) {
    var b = 0, s = 0;
    shifts.forEach(function (sh) {
      var e = earningsOfShift(sh, rules, window, employers, opts, wallOf);
      b += e.base; s += e.surcharges;
    });
    return { base: b, surcharges: s, gross: b + s };
  }
  function earningsByTag(tagSummaries, employers, globalRate) {
    return tagSummaries.map(function (sm) {
      var own = Math.max(0, Number(sm.tag.rate) || 0);
      var rate = own > 0 ? own : employerRateOf(sm.tag.employerId || 0, employers, globalRate);
      return { tag: sm.tag, rate: rate, base: (sm.netMinutes / 60) * rate };
    });
  }
  // True, keď aspoň jedna zmena dosiahne kladnú sadzbu (EarningsEngine.hasAnyRate).
  function hasAnyRate(shifts, employers, globalRate, globalTagRates, globalShiftRates) {
    return shifts.some(function (shift) {
      var tagR = tagRatesEffective(shift.employerId || 0, employers, globalTagRates);
      var shiftR = shiftRatesEffective(shift.employerId || 0, employers, globalShiftRates);
      if (!shift.segments || !shift.segments.length) {
        return rateOfShift(shift, employers, globalRate, tagR, shiftR) > 0;
      }
      return shift.segments.some(function (_, i) {
        return rateOfSegment(shift, i, employers, globalRate, tagR, shiftR) > 0;
      });
    });
  }
  // Prísny port EarningsCalc.parseBrackets: `limit:rate` páry oddelené `;`,
  // limity striktne rastúce; nevalidný vstup → null (progresívne daňové pásmo
  // sa potom úplne vypne, ako na Androide — nie čiastočný zoznam).
  function parseBrackets(text) {
    var trimmed = String(text || "").trim().replace(/,/g, ".");
    if (!trimmed) return [];
    var brackets = [];
    var parts = trimmed.split(";");
    for (var i = 0; i < parts.length; i++) {
      var fields = parts[i].trim().split(":");
      if (fields.length !== 2) return null;
      var numRe = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
      var limitText = fields[0].trim();
      var rateRaw = fields[1].trim().replace(/%\s*$/, "").trim();
      if (!numRe.test(limitText) || !numRe.test(rateRaw)) return null;
      var limit = parseFloat(limitText);
      var rate = parseFloat(rateRaw);
      if (!isFinite(limit) || !isFinite(rate) || limit <= 0 || rate < 0 || rate > 100) return null;
      brackets.push({ limit: limit, rate: rate });
    }
    var sorted = brackets.slice().sort(function (a, b) { return a.limit - b.limit; });
    for (var j = 1; j < sorted.length; j++) {
      if (sorted[j].limit <= sorted[j - 1].limit) return null;
    }
    return sorted;
  }

  function payrollFromGross(gross, surcharges, p) {    // p: {allowance, taxMode, flatRate, brackets:[{limit,rate}], health, social, fixed, fixedMode, selfEmployed, selfSocial, selfHealth}
    var fixed = Math.max(0, Number(p.fixed) || 0);
    var withFixed = (p.fixedMode === "add") ? gross + fixed : gross;
    var taxable = Math.max(0, withFixed - Math.max(0, Number(p.allowance) || 0));
    var tax;
    if (p.taxMode === "progressive" && p.brackets && p.brackets.length) {
      tax = 0; var lower = 0;
      var sorted = p.brackets.slice().sort(function (a, b) { return a.limit - b.limit; });
      sorted.forEach(function (br) {
        if (taxable <= lower) return;
        tax += (Math.min(taxable, br.limit) - lower) * br.rate / 100;
        lower = br.limit;
      });
      if (taxable > lower && sorted.length) tax += (taxable - lower) * sorted[sorted.length - 1].rate / 100;
    } else {
      tax = taxable * Math.min(100, Math.max(0, Number(p.flatRate) || 0)) / 100;
    }
    // Režim živnostník/firma (port Android EarningsSettings.TYPE_SELF_EMPLOYED):
    // percentuálne % odvody sa nepočítajú; odvody do sociálnej a zdravotnej
    // poisťovne sú fixné mesačné sumy, odpočítané z čistého odhadu.
    var selfMode = !!p.selfEmployed;
    var selfSocial = selfMode ? Math.max(0, Number(p.selfSocial) || 0) : 0;
    var selfHealth = selfMode ? Math.max(0, Number(p.selfHealth) || 0) : 0;
    var health = selfMode ? 0 : withFixed * Math.min(100, Math.max(0, Number(p.health) || 0)) / 100;
    var social = selfMode ? 0 : withFixed * Math.min(100, Math.max(0, Number(p.social) || 0)) / 100;
    var netBefore = withFixed - tax - health - social - selfSocial - selfHealth;
    var net = (p.fixedMode === "add") ? netBefore : netBefore - fixed;
    return { gross: withFixed, taxable: taxable, tax: tax, health: health, social: social,
      selfSocial: selfSocial, selfHealth: selfHealth, net: net, surcharges: surcharges, fixed: fixed };
  }

  // ---- OldShifts (hranica = začiatok dňa v lokálnej zóne, porovnáva sa start) ----
  function cutoffMillis(dateIso) {
    // Bez offsetu sa "YYYY-MM-DDT00:00:00" berie ako lokálna polnoc; číslovaný
    // konštruktor je odolnejší — parsuj polia ručne.
    var p = String(dateIso || "").split("-");
    var y = parseInt(p[0], 10), m = parseInt(p[1], 10), d = parseInt(p[2], 10);
    if (isFinite(y) && isFinite(m) && isFinite(d)) return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    return new Date(dateIso + "T00:00:00").getTime();
  }
  function oldShiftsPreview(shifts, cutoff) {
    var old = shifts.filter(function (s) { return s.startMs < cutoff; });
    // Kotlin OldShifts: surové (end - start) / 60000 orezané — floor, nie round.
    var minutes = old.reduce(function (a, s) { return a + Math.max(0, Math.floor((s.endMs - s.startMs) / 60000)); }, 0);
    return { count: old.length, minutes: minutes };
  }

  // Port PdfTemplate zo :shared — kľúče sa ukladajú do nastavení, neznámy
  // kľúč padne na klasickú (rovnako ako PdfTemplate.fromKey).
  var PDF_TEMPLATES = ["classic", "modern", "minimal", "compact", "bold", "elegant",
    "slate", "banner", "grid", "mono", "soft", "large"];
  var PRESETS = ["#1565C0", "#2E7D32", "#C62828", "#EF6C00", "#6A1B9A", "#00838F",
    "#AD1457", "#F9A825", "#4527A0", "#558B2F", "#4E342E", "#616161"];
  function parseHex(text) {
    // Kotlin TagColorValues: 6-ciferné = opačné (#RRGGBB), 8-ciferné #AARRGGBB
    // sa kanonizuje — neúplne nepriehľadné (alpha != FF) odmietnuť, inak by CSS
    // čítalo RRGGBBAA a bodka bola neviditeľná.
    var c = String(text || "").trim().replace(/^#/, "");
    if (c.length !== 6 && c.length !== 8) return null;
    if (!/^[0-9a-fA-F]+$/.test(c)) return null;
    if (c.length === 8) {
      if (c.slice(0, 2).toUpperCase() !== "FF") return null;
      c = c.slice(2);
    }
    return "#" + c.toUpperCase();
  }

  return {
    LUNCH_DEDUCTION_MINUTES: LUNCH_DEDUCTION_MINUTES, AUTO: AUTO,
    durationMinutes: durationMinutes, wallDurationMinutes: wallDurationMinutes,
    workDuration: workDuration, lunchDeduction: lunchDeduction, totalBreak: totalBreak, netDuration: netDuration,
    minuteOfDay: minuteOfDay, distribute: distribute, attributeSegmentShares: attributeSegmentShares,
    lunchRulesOf: lunchRulesOf, lunchThreshold: lunchThreshold, lunchRuleFor: lunchRuleFor,
    summarize: summarize, summarizeByTag: summarizeByTag, summarizeByEmployer: summarizeByEmployer,
    summarizeByPerson: summarizeByPerson,
    overlapMinutes: overlapMinutes,
    clampDay: clampDay, ymKey: ymKey, ymAdd: ymAdd, ymOf: ymOf, monthStart: monthStart, monthEnd: monthEnd, monthOf: monthOf,
    pad2: pad2, fmtHhMm: fmtHhMm, fmtHoursMinutes: fmtHoursMinutes, decimalHours: decimalHours,
    fmtDuration: fmtDuration, durationCsv: durationCsv, money: money, moneyCsv: moneyCsv, coordinates: coordinates,
    roundMinutes: roundMinutes, roundTime: roundTime, employerRounding: employerRounding,
    earningsOfShift: earningsOfShift, earningsTotals: earningsTotals, earningsByTag: earningsByTag, payrollFromGross: payrollFromGross,
    hasAnyRate: hasAnyRate, parseBrackets: parseBrackets,
    cutoffMillis: cutoffMillis, oldShiftsPreview: oldShiftsPreview,
    PDF_TEMPLATES: PDF_TEMPLATES,
    PRESETS: PRESETS, parseHex: parseHex
  };
})();
