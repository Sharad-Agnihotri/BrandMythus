"""
Standalone Local Wan 2.1 (1.3B) GPU Worker.
All HuggingFace and Torch model caches remain self-contained inside <wan_dir>/cache.
Optimized for 4 GB - 16 GB VRAM NVIDIA GPUs using sequential CPU offload + VAE tiling.
"""

import argparse
import json
import os
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
CACHE_DIR = Path(os.environ.get("WAN_CACHE_DIR", str(BASE_DIR / "cache")))
CACHE_DIR.mkdir(parents=True, exist_ok=True)

os.environ.setdefault("HF_HOME", str(CACHE_DIR / "huggingface"))
os.environ.setdefault("TORCH_HOME", str(CACHE_DIR / "torch"))
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")


def emit(stage: str, progress: int, detail: str = "") -> None:
    print(json.dumps({"stage": stage, "progress": progress, "detail": detail}), flush=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Wan 2.1 standalone video clip worker")
    parser.add_argument("--prompt", required=True, help="Visual scene prompt")
    parser.add_argument(
        "--negative-prompt",
        default="blurry, distorted, low quality, watermark, text overlay, jittery, deformed",
    )
    parser.add_argument("--output", required=True, help="Output MP4 file path")
    parser.add_argument("--width", type=int, default=480)
    parser.add_argument("--height", type=int, default=832)
    parser.add_argument("--frames", type=int, default=33, help="Must satisfy 4k + 1 (e.g. 33, 49, 65)")
    parser.add_argument("--steps", type=int, default=24)
    parser.add_argument("--fps", type=int, default=16)
    parser.add_argument("--guidance", type=float, default=5.0)
    parser.add_argument("--seed", type=int, default=-1)
    parser.add_argument("--model-id", default="Wan-AI/Wan2.1-T2V-1.3B-Diffusers")
    args = parser.parse_args()

    emit("loading_deps", 5, "Initializing PyTorch and Diffusers runtime")

    try:
        import torch
        from diffusers import AutoencoderKLWan, WanPipeline
        from diffusers.utils import export_to_video
    except Exception as exc:
        print(
            json.dumps(
                {
                    "error": f"Missing Python dependencies ({exc}). Run setup-wan21.ps1 or setup-wan21.sh inside the wan folder."
                }
            ),
            file=sys.stderr,
            flush=True,
        )
        return 2

    has_cuda = torch.cuda.is_available()
    device_name = torch.cuda.get_device_name(0) if has_cuda else "CPU"
    dtype = torch.float16 if has_cuda else torch.float32

    emit("loading_model", 18, f"Loading {args.model_id} onto {device_name}")

    vae = AutoencoderKLWan.from_pretrained(
        args.model_id,
        subfolder="vae",
        torch_dtype=torch.float32,
        cache_dir=os.environ["HF_HOME"],
    )
    pipe = WanPipeline.from_pretrained(
        args.model_id,
        vae=vae,
        torch_dtype=dtype,
        cache_dir=os.environ["HF_HOME"],
    )

    if has_cuda:
        pipe.enable_sequential_cpu_offload()
        if hasattr(pipe.vae, "enable_tiling"):
            pipe.vae.enable_tiling()
        if hasattr(pipe.vae, "enable_slicing"):
            pipe.vae.enable_slicing()

    generator = None
    if args.seed >= 0:
        generator = torch.Generator(device="cuda" if has_cuda else "cpu").manual_seed(args.seed)

    def step_callback(_pipe, step_idx: int, _timestep, callback_kwargs):
        pct = 25 + int(((step_idx + 1) / max(1, args.steps)) * 65)
        emit("denoising", min(90, pct), f"Denoising step {step_idx + 1}/{args.steps}")
        return callback_kwargs

    emit("denoising", 25, "Starting Wan 2.1 diffusion sampling")
    result = pipe(
        prompt=args.prompt,
        negative_prompt=args.negative_prompt,
        height=args.height,
        width=args.width,
        num_frames=args.frames,
        num_inference_steps=args.steps,
        guidance_scale=args.guidance,
        generator=generator,
        callback_on_step_end=step_callback,
    )

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    emit("encoding", 94, f"Writing {out_path.name} ({args.fps} fps)")
    export_to_video(result.frames[0], str(out_path), fps=args.fps)

    if has_cuda:
        torch.cuda.empty_cache()

    emit("done", 100, str(out_path))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
