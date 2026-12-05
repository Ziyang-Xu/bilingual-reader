#!/bin/bash
# The book scenario, played and checked: tools/bookcheck/run.sh [OUT]
# (the reader's server must be running on 127.0.0.1:8765). A headless Chrome of its own on
# port 9333, its own profile, both gone after; the frames deleted after (KEEP=1 keeps them):
# OUT keeps report.md, the contact sheets and the handoff pictures.
# env: BOOKS="id:page,id:page,..." (the first opened, the others switched to from the library),
#      W, H (window), SLOW (animation slowed n times), JUMP / JUMPB (pages jumped forwards / back),
#      LAMP=1 (the desk lamp lit: the scene's light and the reader's the same at the handoff),
#      ONLY=turns (open the first book and turn its pages only), ONLY=shelf (the bookcase only)
here="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-${TMPDIR:-/tmp}/bookcheck}"; mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
P=$(mktemp -d "${TMPDIR:-/tmp}/bkprof.XXXX")
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --remote-debugging-port=9333 \
  --force-device-scale-factor=2 --user-data-dir="$P" --no-first-run about:blank >/dev/null 2>&1 &
CP=$!
cleanup() {
  kill $CP 2>/dev/null; sleep 1; kill -9 $CP 2>/dev/null; pkill -9 -f "$P" 2>/dev/null; rm -rf "$P"
  [ "$KEEP" = 1 ] || rm -f "$OUT"/f*.jpg
}
trap cleanup EXIT INT TERM
for i in $(seq 50); do curl -s 127.0.0.1:9333/json/version >/dev/null && break; sleep 0.2; done
OUT="$OUT" node "$here/drive.mjs" || exit 1
python3 "$here/analyze.py" "$OUT"
echo "report: $OUT/report.md"
