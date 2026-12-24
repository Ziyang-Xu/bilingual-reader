#!/bin/bash
# One-command dev check: syntax, imports, unit tests, and optional browser suites.
# Usage:
#   tools/dev/verify.sh                # fast static + unit tests (zero browser, sandbox-safe)
#   tools/dev/verify.sh --study        # + studycheck visual/functional suite
#   tools/dev/verify.sh --full         # + studycheck + tools/bookcheck full regression
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"

echo "== 1. Static syntax & import check =="
python3 "$here/bump.py" --check

echo "== 2. Python unit tests =="
python3 "$here/test_unit.py"

echo "== 2b. Backend concurrency & static-file tests =="
python3 "$here/test_backend.py"

echo "== 2c. Sentence splitting tests =="
python3 "$here/test_split.py"

echo "== 2d. Cloud library tests (stubs never opened, the rack, tools/library; BR_E2E=1 BR_E2E_REPO=<clone> adds a server on :8772) =="
python3 "$here/test_cloud.py"

echo "== 2e. Cover tests (bookcovers.py: EPUB / PDF / scan covers, the cache keyed by fingerprint, stubs never opened, /api/cover, the background round, tools/library/covers.py) =="
python3 "$here/test_cover.py"

echo "== 2f. Place names in books (places.py) =="
python3 "$here/test_places.py"

echo "== 3. JS unit tests =="
node "$here/test_unit.mjs"

if [[ "${1:-}" == "--study" || "${1:-}" == "--full" ]]; then
  echo "== 4. Study & UI browser verification =="
  bash "$here/studycheck.sh" "${OUT:-${TMPDIR:-/tmp}/studycheck}"
fi

if [[ "${1:-}" == "--full" ]]; then
  echo "== 5. Bookcheck full regression =="
  bash "$root/tools/bookcheck/run.sh" "${BOOKCHECK_OUT:-${TMPDIR:-/tmp}/bookcheck}"
fi

echo "== Verify complete =="
