<#
.SYNOPSIS
Self-contained installer for the Wan 2.1 (1.3B) local GPU worker.
Everything (venv, pip cache, HF weights) is kept strictly inside this wan\ folder.
#>

$ErrorActionPreference = "Stop"

$WanRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvDir = Join-Path $WanRoot ".venv"
$CacheDir = Join-Path $WanRoot "cache"
$HfCache = Join-Path $CacheDir "huggingface"
$TorchCache = Join-Path $CacheDir "torch"
$PipCache = Join-Path $CacheDir "pip"

New-Item -ItemType Directory -Force -Path $HfCache, $TorchCache, $PipCache | Out-Null

$env:HF_HOME = $HfCache
$env:TORCH_HOME = $TorchCache
$env:PIP_CACHE_DIR = $PipCache

Write-Host "=== Portable Wan 2.1 Backend Setup ===" -ForegroundColor Cyan
Write-Host "Install root: $WanRoot"
Write-Host "Caches & weights: $CacheDir"

$PythonCmd = $null
foreach ($ver in @("-3.12", "-3.11", "-3.10")) {
  try {
    $resolved = & py $ver -c "import sys; print(sys.executable)" 2>$null
    if ($LASTEXITCODE -eq 0 -and $resolved) {
      $PythonCmd = $resolved.Trim()
      break
    }
  } catch {}
}

if (-not $PythonCmd) {
  Write-Host "Installing Python 3.11 for PyTorch CUDA compatibility..." -ForegroundColor Yellow
  winget install -e --id Python.Python.3.11 --accept-package-agreements --accept-source-agreements
  $PythonCmd = (& py -3.11 -c "import sys; print(sys.executable)").Trim()
}

if (-not (Test-Path (Join-Path $VenvDir "Scripts\python.exe"))) {
  Write-Host "Creating Python virtual environment at $VenvDir..."
  & $PythonCmd -m venv $VenvDir
}

$VenvPy = Join-Path $VenvDir "Scripts\python.exe"
$VenvPip = Join-Path $VenvDir "Scripts\pip.exe"

Write-Host "Installing PyTorch CUDA 12.1 + Diffusers + HuggingFace Hub..." -ForegroundColor Cyan
& $VenvPy -m pip install --upgrade pip
& $VenvPip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu121
& $VenvPip install "diffusers>=0.32.2" "transformers>=4.49.0" accelerate safetensors ftfy sentencepiece "imageio[ffmpeg]" huggingface_hub

Write-Host "Downloading Wan-AI/Wan2.1-T2V-1.3B-Diffusers into $HfCache..." -ForegroundColor Cyan
& $VenvPy -c "import os; from huggingface_hub import snapshot_download; snapshot_download('Wan-AI/Wan2.1-T2V-1.3B-Diffusers', cache_dir=os.environ['HF_HOME']); print('Wan 2.1 1.3B weights downloaded!')"

Write-Host "Setup complete!" -ForegroundColor Green
