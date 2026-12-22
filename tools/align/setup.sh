#!/bin/sh
# Once, for tools/align: its own Python (torch, LaBSE: about 1 GB here and 1.9 GB of model in
# ~/.cache/huggingface at the first run) and Bertalign (GPL-3.0, kept out of the repository).
set -e
cd "$(dirname "$0")/../.."
[ -x .venv-align/bin/python ] || uv venv -q --python 3.11 .venv-align
VIRTUAL_ENV="$PWD/.venv-align" uv pip install -q torch "sentence-transformers==3.2.1" "transformers<4.47" \
  faiss-cpu numba "numpy<2.1" "sentence-splitter==1.4"
[ -d bitext/_bertalign ] || git clone -q https://github.com/bfsujason/bertalign bitext/_bertalign
git -C bitext/_bertalign checkout -q 681c84f
