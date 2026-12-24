#!/bin/bash
# The whole light bake: walk the study in a headless Chrome (export.mjs), trace it (bake.cpp), put
# web/assets/bake/room.bin and room.json in place. Needs Node, clang++, Google Chrome; about 1.5 min on 10 cores.
#   bash tools/bake/bake.sh [options for the tracer: --seed N --rays N --photons k ...]
# env: BASE (a test server already running; else one is started on SERVE, 8772, never the user's 8765),
#      SERVE, PORT (Chrome's debugging port, 9349), NOEXPORT=1 (trace the scene.txt / scene.bin already there)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd); out="$root/web/assets/bake"
SERVE=${SERVE:-8772}; PORT=${PORT:-9349}
[ "$SERVE" != 8765 ] || { echo "bake.sh: 8765 is the user's server" >&2; exit 2; }
mkdir -p "$out"; tmp=$(mktemp -d "$out/.new.XXXXXX"); server=; chrome=
cleanup() {   # only what was started here, by pid
  [ -z "$chrome" ] || { kill "$chrome" 2>/dev/null || true; wait "$chrome" 2>/dev/null || true; }
  [ -z "$server" ] || { kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; }
  rm -rf "$tmp"
}
trap cleanup EXIT

# the tracer first (a mistake in it shows at once); built again whenever bake.cpp is newer than what was built
bin="$out/bake.bin"
if [ ! -x "$bin" ] || [ "$here/bake.cpp" -nt "$bin" ]; then
  clang++ -O3 -std=c++17 -pthread "$here/bake.cpp" -o "$tmp/bake" && mv "$tmp/bake" "$bin"
fi

if [ -z "${NOEXPORT:-}" ]; then
  if [ -z "${BASE:-}" ]; then
    if curl -s -o /dev/null "http://127.0.0.1:$SERVE/"; then echo "bake.sh: port $SERVE is taken (set SERVE, or BASE to use that server)" >&2; exit 2; fi
    (cd "$root" && exec python3 serve.py "$SERVE") >"$tmp/serve.log" 2>&1 & server=$!
    BASE="http://127.0.0.1:$SERVE"
  fi
  if curl -s -o /dev/null "http://127.0.0.1:$PORT/json/version"; then echo "bake.sh: port $PORT is taken (set PORT)" >&2; exit 2; fi
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --mute-audio --remote-debugging-port="$PORT" --force-device-scale-factor=1 \
    --window-size=1512,900 --enable-unsafe-swiftshader --user-data-dir="$tmp/prof" --no-first-run about:blank >/dev/null 2>&1 & chrome=$!
  for _ in $(seq 100); do curl -s -o /dev/null "http://127.0.0.1:$PORT/json/version" && curl -s -o /dev/null "$BASE/" && break; sleep 0.2; done
  BASE="$BASE" PORT="$PORT" OUT="$out" node "$here/export.mjs"
fi

"$bin" "$out" "$tmp" "$@"
# (each file whole or not at all: a page open meanwhile never reads half of one)
mv "$tmp/flat.bin" "$out/flat.bin"
mv "$tmp/room.bin" "$out/room.bin"
mv "$tmp/room.json" "$out/room.json"
ls -l "$out/room.bin" "$out/flat.bin" "$out/room.json"
