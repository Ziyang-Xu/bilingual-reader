#!/usr/bin/env bash
# 一键重新对齐并发布《追忆似水年华》七星本 1–4 卷到双语阅读器（tools/align）
#
# 用法:
#   tools/align/rebind_proust.sh                 # 4 卷全量重绑（复用 Bertalign 与 PDF 缓存，~15 秒）
#   tools/align/rebind_proust.sh 1               # 仅重绑第 1 卷（~4 秒）
#   tools/align/rebind_proust.sh 1 2             # 仅重绑第 1、2 卷
#   tools/align/rebind_proust.sh 2 --with-ocr    # 先用 OCR_Clean/fixes.json 热修重封第 2 卷 PDF，再重绑（~20 秒）
#   tools/align/rebind_proust.sh all --fetch     # 拉取上游最新译文仓库，再全量重绑
#   tools/align/rebind_proust.sh 1 --review      # 仅查看第 1 卷双算法分歧列表（用于填 decisions.json）
#   tools/align/rebind_proust.sh 1 --web /tmp/x  # 试发布到临时目录，不改线上 web/data
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PY_ALIGN="$ROOT/.venv-align/bin/python"
BITEXT="$ROOT/tools/align/bitext.py"
OCR_DIR="$HOME/Desktop/books/literature/fr/à la recherche du temps perdu"
PY_OCR="$OCR_DIR/.venv-ocr/bin/python"
REOCR="$OCR_DIR/reocr_pleiade.py"

VOLS=()
WITH_OCR=0
DO_FETCH=0
DO_REVIEW=0
WEB_DIR="$ROOT/web"

while [[ $# -gt 0 ]]; do
  case "$1" in
    all)        VOLS=(1 2 3 4); shift ;;
    1|2|3|4)    VOLS+=("$1"); shift ;;
    proust[1-4]) VOLS+=("${1#proust}"); shift ;;
    --with-ocr|--ocr) WITH_OCR=1; shift ;;
    --fetch)    DO_FETCH=1; shift ;;
    --review)   DO_REVIEW=1; shift ;;
    --web)      WEB_DIR="$2"; shift 2 ;;
    -h|--help)
      sed -n '2,12p' "$0"
      exit 0
      ;;
    *)
      echo "未知参数: $1（用法见 --help）" >&2
      exit 2
      ;;
  esac
done

if [[ ${#VOLS[@]} -eq 0 ]]; then
  VOLS=(1 2 3 4)
fi

NAMES=()
for v in "${VOLS[@]}"; do
  NAMES+=("proust${v}")
done

export HF_HUB_OFFLINE="${HF_HUB_OFFLINE:-1}"

if [[ "$DO_FETCH" -eq 1 ]]; then
  echo "== [1/3] 拉取上游最新译文仓库 (bitext/proust1/source) =="
  "$PY_ALIGN" "$BITEXT" fetch proust1
fi

if [[ "$WITH_OCR" -eq 1 ]]; then
  echo "== [OCR] 用 OCR_Clean/fixes.json 热修重封 PDF（卷：${VOLS[*]}） =="
  "$PY_OCR" "$REOCR" "${VOLS[@]}" --rebuild-only
fi

if [[ "$DO_REVIEW" -eq 1 ]]; then
  exec "$PY_ALIGN" "$BITEXT" review "${NAMES[@]}"
fi

echo "== [rebind] 重新对齐并发布到 $WEB_DIR（${NAMES[*]}） =="
"$PY_ALIGN" "$BITEXT" rebind "${NAMES[@]}" --web "$WEB_DIR"

echo "== [核验] 发布页面与译注统计 =="
"$PY_ALIGN" - "$WEB_DIR" "${NAMES[@]}" <<'PY'
import json, sys
from pathlib import Path

web = Path(sys.argv[1])
names = set(sys.argv[2:])
books = json.loads((web / "data" / "books.json").read_text(encoding="utf-8"))
for b in books:
    bid = b["id"]
    if not any(bid.startswith(n + "-") or bid == n for n in names):
        continue
    d = web / "data" / bid
    pfiles = sorted(d.glob("p*.json"))
    sents = empty_zh = notes = 0
    for f in pfiles:
        j = json.loads(f.read_text(encoding="utf-8"))
        for pa in j.get("paras", []):
            for st in pa:
                sents += 1
                if not (st.get("zh") or "").strip():
                    empty_zh += 1
                notes += len(st.get("tn") or [])
    print(f"  {bid:16s} | 已发布 {len(pfiles):4d} 页 (p{b['pages'][0]}-p{b['pages'][-1]}) | "
          f"句块 {sents:6,d} | 空译文 {empty_zh} | 译注 {notes:4,d}")
PY
echo "完成。刷新阅读器页面即可看到更新（如改过 serve.py 需重启阅读器服务）。"
