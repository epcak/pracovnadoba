#!/usr/bin/env bash
# Test notifikácií/pripomienok statickej PWA na desktope (bez telefónu).
# Headless google-chrome + CDP: SW registrácia, permission, test notifikácia,
# sloty pripomienok (fire/grace/mute/tiché prepaľovanie), koniec zmeny,
# ongoing, vypnuté nastavenia. Žiadne npm balíky, server + prehliadač sa
# čistia po skončení.
# Použitie: ./pwa/check-notifications.sh
set -u
cd "$(dirname "$0")/.."

if ! command -v node >/dev/null 2>&1; then echo "FAIL node absent"; exit 1; fi
if [ ! -x /usr/bin/google-chrome ] && ! command -v google-chrome >/dev/null 2>&1; then echo "FAIL chrome absent"; exit 1; fi
node --check scripts/pwa-notification-test.mjs || exit 1

mkdir -p /tmp/opencode 2>/dev/null
TMP=$(mktemp -d /tmp/opencode/pwa-notif-XXXXXX 2>/dev/null || mktemp -d)
cleanup() {
  kill "$SRV" 2>/dev/null
  pkill -f "user-data-dir=$TMP" 2>/dev/null
  rm -rf "$TMP"
}
trap cleanup EXIT

# Dočasný server na náhodnom porte (python vypíše 'port NNNN' do logu;
# bez PYTHONUNBUFFERED=1 si výstup pri presmerovaní podrží v buffri).
PYTHONUNBUFFERED=1 python3 -m http.server 0 --directory pwa >"$TMP/server.log" 2>&1 &
SRV=$!
PORT=""
for _ in $(seq 1 50); do
  PORT=$(grep -oE "port [0-9]+" "$TMP/server.log" 2>/dev/null | head -1 | awk '{print $2}')
  if [ -n "$PORT" ] && curl -sf -o /dev/null "http://127.0.0.1:$PORT/"; then break; fi
  PORT=""
  sleep 0.2
done
if [ -z "$PORT" ]; then
  echo "FAIL server"
  cat "$TMP/server.log"
  exit 1
fi

node scripts/pwa-notification-test.mjs "http://127.0.0.1:$PORT/"
exit $?
