#!/bin/bash
# The scene's consistency probe (docs/physics.md, step 0): is every view one real camera, do the
# pieces of the scene land where that camera puts them, is the path of the camera continuous?
#   BASE=http://127.0.0.1:8766 tools/dev/consistency.sh [OUT]      (a test server running at BASE: never 8765)
# A headless Chrome of its own on port 9334, gone after. OUT keeps consistency.json and report.txt
# (the numbers the scenes were measured by; no screenshots are kept).
# env: BOOK=id:page (default the thick der-zauberberg), W, H, ONLY=open,study,back,turn (scenario names)
here="$(cd "$(dirname "$0")" && pwd)"
case "$BASE" in
  ''|*:8765*) echo "consistency.sh: set BASE to a test server (not the user's 8765)" >&2; exit 2 ;;
esac
OUT="${1:-${TMPDIR:-/tmp}/consistency}"; mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
P=$(mktemp -d "${TMPDIR:-/tmp}/consprof.XXXX")
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --mute-audio --remote-debugging-port=9334 \
  --force-device-scale-factor=${DPR:-1} --user-data-dir="$P" --no-first-run about:blank >/dev/null 2>&1 &
CP=$!
cleanup() { kill $CP 2>/dev/null; sleep 1; kill -9 $CP 2>/dev/null; pkill -9 -f "$P" 2>/dev/null; rm -rf "$P"; }
trap cleanup EXIT INT TERM
for i in $(seq 50); do curl -s 127.0.0.1:9334/json/version >/dev/null && break; sleep 0.2; done
OUT="$OUT" PORT=9334 node "$here/consistency.mjs" || exit 1
echo "report: $OUT/report.txt"
