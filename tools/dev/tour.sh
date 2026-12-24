#!/bin/bash
# Every animation of the reader from launch, recorded and laid out on contact sheets to be looked
# through: BASE=http://127.0.0.1:8766 tools/dev/tour.sh [OUT]
# (a test server must be running at BASE: never the user's 8765). A headless Chrome of its own on
# port 9333, gone after, the raw frames too (KEEP=1 keeps them). OUT keeps report.md, sheet_*.jpg.
# env: BOOK=id:page, W, H, ONLY=scenario,scenario (names in tour.mjs)
here="$(cd "$(dirname "$0")" && pwd)"
case "$BASE" in
  ''|*:8765*) echo "tour.sh: set BASE to a test server (not the user's 8765)" >&2; exit 2 ;;
esac
OUT="${1:-${TMPDIR:-/tmp}/tour}"; mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
rm -f "$OUT"/f*.jpg "$OUT"/sheet_*.jpg
P=$(mktemp -d "${TMPDIR:-/tmp}/tourprof.XXXX")
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --mute-audio --remote-debugging-port=9333 \
  --force-device-scale-factor=2 --user-data-dir="$P" --no-first-run about:blank >/dev/null 2>&1 &
CP=$!
cleanup() {
  kill $CP 2>/dev/null; sleep 1; kill -9 $CP 2>/dev/null; pkill -9 -f "$P" 2>/dev/null; rm -rf "$P"
  [ "$KEEP" = 1 ] || rm -f "$OUT"/f*.jpg
}
trap cleanup EXIT INT TERM
for i in $(seq 50); do curl -s 127.0.0.1:9333/json/version >/dev/null && break; sleep 0.2; done
OUT="$OUT" node "$here/tour.mjs" || exit 1
python3 -E "$here/tour.py" "$OUT"
echo "report: $OUT/report.md"
