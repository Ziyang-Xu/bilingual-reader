#!/bin/bash
# The book scenario, played and checked: tools/bookcheck/run.sh [OUT]
# (a test server must be running at BASE: never the user's 8765). A headless Chrome of its own on
# port 9333, its own profile, both gone after; the frames deleted after (KEEP=1 keeps them):
# OUT keeps report.md, the contact sheets and the handoff pictures.
# env: BOOKS="id:page,id:page,..." (the first opened, the others switched to from the library),
#      W, H (window), SLOW (animation slowed n times), JUMP / JUMPB (pages jumped forwards / back),
#      TTSLOW=n (the true book's page turns slowed n times: a jump's comb of leaves, sampled at real speed, trips the flash test by aliasing),
#      LAMP=1 (the desk lamp lit: the scene's light and the reader's the same at the handoff),
#      ONLY=turns (open the first book and turn its pages only), ONLY=jumps (its two jumps only), ONLY=shelf (the bookcase only), ONLY=switch (the books switched to only),
#      BASE=http://127.0.0.1:8766 (a test server; the default), SLOWJUMP=0 (leave out the second run, below)
# Unless TTSLOW is set, the jumps are played once more at TTSLOW=6 (the true book's turns six times slower: ONLY=jumps, into OUT/jump6, its own
# report): at real speed the comb of leaves of a jump is sampled too coarsely to tell a flash from the comb coming round (analyze.py), slowed it is not.
# Exit status: 1 if either run has a FAIL.
export BASE="${BASE:-http://127.0.0.1:8766}"
case "$BASE" in *:8765*) echo "run.sh: set BASE to a test server (not the user's 8765)" >&2; exit 2 ;; esac
here="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-${TMPDIR:-/tmp}/bookcheck}"; mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
P=$(mktemp -d "${TMPDIR:-/tmp}/bkprof.XXXX")
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --mute-audio --remote-debugging-port=9333 \
  --force-device-scale-factor=2 --user-data-dir="$P" --no-first-run about:blank >/dev/null 2>&1 &
CP=$!
cleanup() {
  kill $CP 2>/dev/null; sleep 1; kill -9 $CP 2>/dev/null; pkill -9 -f "$P" 2>/dev/null; rm -rf "$P"
  [ "$KEEP" = 1 ] || rm -f "$OUT"/f*.jpg "$OUT"/jump6/f*.jpg
}
trap cleanup EXIT INT TERM
for i in $(seq 50); do curl -s 127.0.0.1:9333/json/version >/dev/null && break; sleep 0.2; done
OUT="$OUT" node "$here/drive.mjs" || exit 1
python3 "$here/analyze.py" "$OUT"; rc=$?
echo "report: $OUT/report.md"
if [ -z "$TTSLOW" ] && [ "$SLOWJUMP" != 0 ] && [ -z "$ONLY" -o "$ONLY" = turns -o "$ONLY" = jumps ]; then
  echo "== the jumps again at TTSLOW=6 =="
  mkdir -p "$OUT/jump6"
  OUT="$OUT/jump6" TTSLOW=6 ONLY=jumps NOPINCH=1 node "$here/drive.mjs" || exit 1
  TTSLOW=6 ONLY=jumps python3 "$here/analyze.py" "$OUT/jump6"; rc2=$?
  echo "report: $OUT/jump6/report.md"
  [ $rc2 -ne 0 ] && rc=$rc2
fi
exit $rc
