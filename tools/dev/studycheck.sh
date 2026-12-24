#!/bin/bash
# Fast headless visual & functional verification for UI, page turns, study views, watch, notes, map.
# Starts its own headless Chrome on port 9334 with temp profile, and cleans up on EXIT.
# Optionally spawns a fresh local serve.py on port 8766 when SPAWN_SERVER=1.
#
# Usage:
#   tools/dev/studycheck.sh [OUT]
#   SUITE=ui,turn tools/dev/studycheck.sh /tmp/sc
#   SPAWN_SERVER=1 SUITE=study tools/dev/studycheck.sh /tmp/sc
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
OUT="${1:-${TMPDIR:-/tmp}/studycheck}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
PORT="${PORT:-9334}"
P=$(mktemp -d "${TMPDIR:-/tmp}/scprof.XXXX")
SP=""
CP=""

cleanup() {
  local ec=$?
  [ -n "$CP" ] && { kill "$CP" 2>/dev/null || true; sleep 0.3; kill -9 "$CP" 2>/dev/null || true; }
  pkill -9 -f "$P" 2>/dev/null || true
  rm -rf "$P"
  [ -n "$SP" ] && { kill "$SP" 2>/dev/null || true; sleep 0.2; kill -9 "$SP" 2>/dev/null || true; }
  return $ec
}
trap cleanup EXIT INT TERM

BASE="${BASE:-http://127.0.0.1:8766}"          # (a test server, on a copy of the notes: never the reader's own 8765)
case "$BASE" in *:8765*) echo "studycheck.sh: set BASE to a test server (not the user's 8765)" >&2; exit 2 ;; esac
if [ "${SPAWN_SERVER:-0}" = "1" ]; then
  SPORT="${SPORT:-8766}"
  python3 -E "$root/serve.py" "$SPORT" >/dev/null 2>&1 &
  SP=$!
  BASE="http://127.0.0.1:$SPORT"
  for _ in $(seq 50); do curl -s "$BASE/data/books.json" >/dev/null && break; sleep 0.2; done
fi

"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --mute-audio --remote-debugging-port="$PORT" \
  --force-device-scale-factor=2 --user-data-dir="$P" --no-first-run about:blank >/dev/null 2>&1 &
CP=$!
for _ in $(seq 50); do curl -s "127.0.0.1:$PORT/json/version" >/dev/null && break; sleep 0.2; done

PORT="$PORT" BASE="$BASE" OUT="$OUT" node "$here/studycheck.mjs"
