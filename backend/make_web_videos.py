"""Small copies of finished reels for the website and presentations (the downloads stay full quality).
Run:  python -m backend.make_web_videos [run_id ...]   (no ids: the homepage's samples and every reel over 8 MB)"""
import asyncio
import json
import sys

from .app import config
from .app.production.common import RUNS_DIR, ffmpeg


async def one(reel) -> None:
    out = reel.with_name("reel_web.mp4")
    if out.exists():
        return
    await ffmpeg("-i", reel.name, "-vf", "scale=720:-2", "-c:v", "libx264", "-preset", "medium", "-crf", "27", "-maxrate", "1800k", "-bufsize", "3600k",
                 "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out.name, cwd=reel.parent)
    print(reel.parent.parent.name, f"{reel.stat().st_size / 1e6:.0f} MB -> {out.stat().st_size / 1e6:.1f} MB")


async def main() -> None:
    show = config.DATA_DIR / "showcase.json"
    ids = sys.argv[1:] or (json.loads(show.read_text()) if show.exists() else [])
    reels = [RUNS_DIR / i / "kit" / "reel.mp4" for i in ids]
    if not sys.argv[1:]:
        reels += [r for r in RUNS_DIR.glob("*/kit/reel.mp4") if r.stat().st_size > 8e6]
    for r in dict.fromkeys(reels):
        if r.exists():
            await one(r)


if __name__ == "__main__":
    asyncio.run(main())
