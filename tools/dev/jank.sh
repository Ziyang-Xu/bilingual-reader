#!/bin/bash
# Frame times of every change of view (reading ⇄ study, desk ⇄ shelf, fill, turns, lamp, sky): which
# frames are long and what held them up. BASE=http://127.0.0.1:8766 tools/dev/jank.sh [OUT.json]
# (a test server must be running at BASE: never the user's 8765). A headless Chrome of its own on port
# 9333, gone after. env: W, H, DPR, BOOK=id:page, SKY, LAMP, ONLY=scene,scene (names in jank.mjs)
here="$(cd "$(dirname "$0")" && pwd)"
case "$BASE" in
  ''|*:8765*) echo "jank.sh: set BASE to a test server (not the user's 8765)" >&2; exit 2 ;;
esac
P=$(mktemp -d "${TMPDIR:-/tmp}/jankprof.XXXX")
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --mute-audio --remote-debugging-port=9333 \
  --force-device-scale-factor=${DPR:-2} --user-data-dir="$P" --no-first-run about:blank >/dev/null 2>&1 &
CP=$!
cleanup() { kill $CP 2>/dev/null; sleep 1; kill -9 $CP 2>/dev/null; pkill -9 -f "$P" 2>/dev/null; rm -rf "$P"; }
trap cleanup EXIT INT TERM
for i in $(seq 50); do curl -s 127.0.0.1:9333/json/version >/dev/null && break; sleep 0.2; done
OUT="$1" node "$here/jank.mjs"
