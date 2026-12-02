#!/bin/bash
# TranslateGemma 12B (4-bit, MLX) as a local server for build.py --engine mlx.
# Concurrent requests are decoded together (batch of 4 = ~2.5x faster than one at a time on an M4).
# Small prompt cache: the default (10 caches, no byte cap) ran a 16 GB Mac out of GPU memory.
cd "$(dirname "$0")"
# offline once the model is cached (no network check at every start); first run downloads ~6.7 GB
if [ -d "$HOME/.cache/huggingface/hub/models--mlx-community--translategemma-12b-it-4bit" ]; then
  export HF_HUB_OFFLINE=1
fi
exec .venv-mlx/bin/mlx_lm.server --model mlx-community/translategemma-12b-it-4bit \
  --host 127.0.0.1 --port 8090 --decode-concurrency 4 --prompt-concurrency 1 --prefill-step-size 256 --temp 0 --max-tokens 512 \
  --prompt-cache-size 4 --prompt-cache-bytes 512M
