#!/usr/bin/env bash
set -euo pipefail

WAN_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV_DIR="$WAN_ROOT/.venv"
CACHE_DIR="$WAN_ROOT/cache"

export HF_HOME="$CACHE_DIR/huggingface"
export TORCH_HOME="$CACHE_DIR/torch"
export PIP_CACHE_DIR="$CACHE_DIR/pip"

mkdir -p "$HF_HOME" "$TORCH_HOME" "$PIP_CACHE_DIR"

PYTHON_BIN="${PYTHON_BIN:-python3}"
if [ ! -d "$VENV_DIR" ]; then
  "$PYTHON_BIN" -m venv "$VENV_DIR"
fi

"$VENV_DIR/bin/python" -m pip install --upgrade pip
"$VENV_DIR/bin/pip" install torch torchvision torchaudio
"$VENV_DIR/bin/pip" install "diffusers>=0.32.2" "transformers>=4.49.0" accelerate safetensors ftfy sentencepiece "imageio[ffmpeg]" huggingface_hub

"$VENV_DIR/bin/python" -c "import os; from huggingface_hub import snapshot_download; snapshot_download('Wan-AI/Wan2.1-T2V-1.3B-Diffusers', cache_dir=os.environ['HF_HOME']); print('Wan 2.1 weights ready!')"
