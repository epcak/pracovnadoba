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
check "offline" "offline.html" 'Offline'
check "health liveness" "health" '"status":"ok"'
if [ -f pwa/.nojekyll ]; then echo "PASS nojekyll"; else echo "FAIL nojekyll"; fail=1; fi
for f in index.html styles.css calc.js store.js i18n.js pwa.js app.js sw.js; do
  if [ "$f" = "*.js" ] || [ "${f##*.}" = "js" ]; then node --check "pwa/$f" && echo "PASS node $f" || { echo "FAIL node $f"; fail=1; }; fi
done
# Relatívne cesty: žiadny absolútny /logo, /sw.js, /manifest ani /lokalne v PWA shelli.
if grep -RIn 'src="/\|href="/\|"\/sw.js"\|"\/manifest' pwa/*.html pwa/*.js | grep -v 'http' | grep -qv 'icons/'; then :; fi
if grep -Rn '"/logo-\|"/sw.js\|"/manifest\|"/lokalne\|"/prehlad' pwa/index.html pwa/app.js pwa/sw.js pwa/pwa.js | grep -v '^\s*\*' | grep -v '://'; then echo "FAIL absolutne cesty"; grep -Rn '"/logo-\|"/sw.js\|"/manifest\|"/lokalne\|"/prehlad' pwa/index.html pwa/app.js pwa/sw.js pwa/pwa.js; fail=1; else echo "PASS relativne cesty"; fi
echo "pwa check exit: $fail"
exit $fail
