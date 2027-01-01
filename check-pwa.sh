#!/usr/bin/env bash
# Smoke test statickej PWA (GitHub Pages verzia, bez servera).
# python http.server + curl: index, manifest, SW, i18n, ikony, offline.
set -u
cd "$(dirname "$0")/.."
PORT=${1:-8932}
TMP=$(mktemp -d /tmp/pwa-check-XXXXXX)
cleanup() { kill "$SRV" 2>/dev/null; rm -rf "$TMP"; }
trap cleanup EXIT
python3 -m http.server "$PORT" --directory pwa >"$TMP/server.log" 2>&1 &
SRV=$!
for _ in $(seq 1 50); do curl -sf -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.2; done
fail=0
check() { # $1 meno $2 url $3 grep
  if curl -sf "http://127.0.0.1:$PORT/$2" | grep -q "$3"; then echo "PASS $1"; else echo "FAIL $1"; fail=1; fi
}
check "index shell" "" "id=\"pd-app\""
check "manifest scope" "manifest.webmanifest" '"scope": "./"'
check "manifest start_url" "manifest.webmanifest" '"start_url": "./"'
check "sw precache" "sw.js" 'PRECACHE'
check "sw scope rel" "sw.js" 'self.location.origin'
check "calc port" "calc.js" 'lunchRulesOf'
check "app hash router" "app.js" 'parseRoute'
check "styles" "styles.css" ':root'
check "i18n sk" "i18n/sk.json" '"app_name"'
check "i18n en" "i18n/en.json" '"app_name"'
for lang in cs de es fr hr hu it nl pl pt ro sl uk; do
  if curl -sf -o /dev/null "http://127.0.0.1:$PORT/i18n/$lang.json"; then echo "PASS i18n $lang"; else echo "FAIL i18n $lang"; fail=1; fi
done
for icon in logo-32.png logo-180.png logo-192.png logo-512.png logo-maskable-192.png logo-maskable-512.png; do
  if curl -sf -o /dev/null "http://127.0.0.1:$PORT/icons/$icon"; then echo "PASS icon $icon"; else echo "FAIL icon $icon"; fail=1; fi
done
# Ikonky navigácie: SVG spodnej navigácie má piluľku 52x32 (padding 5x15 pri
# 22px boxe mal nulovú šírku a glyf zmizol — regresia z Material You).
check "styles bottomnav icon pill" "styles.css" '.bottomnav a svg{width:52px;height:32px'
check "styles tabs icon" "styles.css" '.tabs a svg{width:18px;height:18px'
check "app nav icons" "app.js" 'function navIcon'
check "offline" "offline.html" 'Offline'
check "health liveness" "health" '"status":"ok"'
# Notifikácie/pripomienky: SW hooky + page cesta + i18n kľúče.
check "sw push hook" "sw.js" 'addEventListener("push"'
check "sw notificationclick" "sw.js" 'addEventListener("notificationclick"'
check "sw periodicsync" "sw.js" 'addEventListener("periodicsync"'
check "sw sync" "sw.js" 'addEventListener("sync"'
check "pwa pdNotify" "pwa.js" 'window.pdNotify'
check "pwa sw showNotification" "pwa.js" 'reg.showNotification'
check "pwa page fallback" "pwa.js" 'basicNotification'
check "pwa slot fired store" "pwa.js" 'pd_reminder_fired'
check "pwa shift end store" "pwa.js" 'pd_shift_ends'
# Opravy z auditu: SW jasne ohraničené, plánovač sync-uje konce, mute nespotrebuje slot.
check "sw activate prefix" "sw.js" 'pd-pwa-pages-'
check "sw cachePut waitUntil" "sw.js" 'cachePut'
check "pwa pdSyncShiftEnds" "pwa.js" 'pdSyncShiftEnds'
check "pwa mute keeps slot" "pwa.js" 'if (muted) continue'
check "pwa silent option" "pwa.js" 'opts.silent'
check "pwa version msg" "sw.js" 'GET_VERSION'
# Android APK: detekcia + odkaz na GitHub Releases (repo odvodené z URL).
check "pwa apk detect" "pwa.js" 'pdApkUrl'
check "pwa apk releases link" "pwa.js" 'releases/latest'
check "app apk card" "app.js" 'pd-apk-hide'
check "i18n apk sk" "i18n/sk.json" '"web_apk_hint"'
check "i18n apk en" "i18n/en.json" '"web_apk_hint"'
check "i18n apk de" "i18n/de.json" '"web_apk_hint"'
# APK výzva pri prvom spustení: dialóg + odmietnutie sa zapamätá.
check "app apk prompt" "app.js" 'pd-apk-no'
check "app apk prompt flag" "app.js" 'pd_apk_prompt'
check "i18n apk prompt sk" "i18n/sk.json" '"web_apk_prompt_decline"'
check "i18n apk prompt en" "i18n/en.json" '"web_apk_prompt_decline"'
check "i18n whatsnew 151 sk" "i18n/sk.json" '"web_whatsnew_151_apk"'
check "i18n whatsnew 151 en" "i18n/en.json" '"web_whatsnew_151_apk"'
# PDF export — parita s Androidom: šablóny, farba, export len so súhrnom.
check "calc pdf templates" "calc.js" 'PDF_TEMPLATES'
check "app pdf style" "app.js" 'reportPdfStyle'
check "app pdf template class" "app.js" 'pd-print t-'
check "app pdf summary only" "app.js" 'pdfSummaryOnly'
check "app employer custom pdf" "app.js" 'pd-e-cpdf'
check "app settings pdf tpl" "app.js" 'pd-pdftpl'
check "app pdf net estimate" "app.js" 'report_earnings_net'
check "app pdf preview" "app.js" 'renderPdfPreview'
check "app pdf preview box" "app.js" 'pd-pdf-preview'
check "styles pdf preview" "styles.css" '.pd-preview'
check "styles pdf templates" "styles.css" 't-banner'
check "i18n pdf tpl sk" "i18n/sk.json" '"pdf_template_label"'
check "i18n pdf tpl en" "i18n/en.json" '"pdf_template_label"'
check "i18n whatsnew 151 pdf sk" "i18n/sk.json" '"web_whatsnew_151_pdf"'
check "i18n whatsnew 151 pdf en" "i18n/en.json" '"web_whatsnew_151_pdf"'
# Editor/údaje: rovnaký čas zamietnutý, úsek sa pridáva s miestom do polnoci.
check "app equal-times guard" "app.js" 'web_editor_equal_times'
check "app addSegment room" "app.js" 'web_editor_no_room'
check "app time format label" "app.js" 'web_time_format_label'
check "i18n time format label sk" "i18n/sk.json" '"web_time_format_label"'
check "i18n time format label en" "i18n/en.json" '"web_time_format_label"'
check "app backup twice weekly" "app.js" 'web_backup_interval_twice_weekly'
check "app backup days since" "app.js" 'web_backup_days_since'
check "app backup first use" "app.js" 'backupSinceAt'
check "app storage line" "app.js" 'pd-storage-line'
check "app storage line helper" "app.js" 'function storageLine'
check "i18n backup twice sk" "i18n/sk.json" '"web_backup_interval_twice_weekly"'
check "i18n backup days en" "i18n/en.json" '"web_backup_days_since"'
check "app ongoing stop rounds" "app.js" 'Math.max(rounded.getTime(), state.ongoing.startMs + 60000)'
check "app tags employer filter" "app.js" 'cls === "pd-tag" && ui.editor'
check "app tablewrap" "app.js" 'class="tablewrap"'
check "styles tablewrap" "styles.css" '.tablewrap'
if grep -q 'grantPermissions' scripts/pwa-notification-test.mjs 2>/dev/null; then echo "PASS notif test driver"; else echo "FAIL notif test driver"; fail=1; fi
check "i18n reminder sk" "i18n/sk.json" '"reminder_notification_title"'
check "i18n reminder en" "i18n/en.json" '"reminder_notification_title"'
for lang in cs de es fr hr hu it nl pl pt ro sl uk; do
  check "i18n reminder $lang" "i18n/$lang.json" '"reminder_notification_title"'
done
if [ -f pwa/.nojekyll ]; then echo "PASS nojekyll"; else echo "FAIL nojekyll"; fail=1; fi
for f in calc.js store.js i18n.js theme.js pwa.js app.js sw.js; do
  if node --check "pwa/$f"; then echo "PASS node $f"; else echo "FAIL node $f"; fail=1; fi
done
# Každý súbor z PRECACHE musí existovať, inak offline režim tíško chýba.
precache=$(python3 - <<'EOF'
import re
src = open("pwa/sw.js", encoding="utf-8").read()
block = re.search(r"var PRECACHE = \[(.*?)\];", src, re.S).group(1)
for item in re.findall(r'"([^"]+)"', block):
    print(item)
EOF
)
missing=0
while IFS= read -r item; do
  [ -z "$item" ] && continue
  if [ "$item" = "./" ]; then continue; fi
  if [ ! -f "pwa/$item" ]; then echo "FAIL precache chýba: $item"; missing=1; fail=1; fi
done <<< "$precache"
[ $missing -eq 0 ] && echo "PASS precache súbory existujú"
if python3 -c 'import json,sys; json.load(open("pwa/manifest.webmanifest", encoding="utf-8"))'; then echo "PASS manifest JSON"; else echo "FAIL manifest JSON"; fail=1; fi
# Relatívne cesty: žiadny absolútny /logo, /sw.js, /manifest ani /lokalne v PWA shelli.
if grep -Rn '"/logo-\|"/sw.js\|"/manifest\|"/lokalne\|"/prehlad' pwa/index.html pwa/app.js pwa/sw.js pwa/pwa.js | grep -v '^\s*\*' | grep -v '://'; then echo "FAIL absolutne cesty"; fail=1; else echo "PASS relativne cesty"; fi
echo "pwa check exit: $fail"
exit $fail
