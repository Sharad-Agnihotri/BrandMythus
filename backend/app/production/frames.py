"""Storyboard frames: real AI images from Pollinations (free, no key), with a designed fallback."""
import asyncio
import io
import re
import hashlib
import time
import urllib.parse
from pathlib import Path

import httpx
from PIL import Image, ImageDraw, ImageFilter

from .. import config
from .common import H, HALDI, INK, KUMKUM, W

STYLE = ("cinematic 35mm film still, Indian setting, natural warm light, shallow depth of field, "
         "vertical 9:16 composition, expressive comedic acting, fully clothed, family-friendly, "
         "no text, no captions, no logos, no watermark")
_sem = asyncio.Semaphore(3)
_anon = asyncio.Semaphore(1)


def prompt_for(scene: dict, idx: int, total: int, brief: dict, ai_prompt: str = "") -> str:
    base = ai_prompt or scene.get("visual", "")
    if idx == total - 1:
        base = (f"hero product shot of {brief.get('product') or brief['brand']}, held up triumphantly, "
                f"clean dramatic lighting, {scene.get('visual', '')}")
    return f"{base}. {scene.get('shot', '')}. {STYLE}"[:900]


def _fallback(path: Path, seed: int, label: str) -> None:
    """Designed card when generation fails: warm gradient blobs, no text (captions are added later)."""
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    rng = seed
    for i in range(5):
        rng = (rng * 1103515245 + 12345) & 0x7FFFFFFF
        x, y, r = rng % W, (rng // 7) % H, 220 + rng % 260
        col = [KUMKUM, HALDI, (60, 40, 30), (90, 50, 35), (40, 45, 70)][i]
        d.ellipse([x - r, y - r, x + r, y + r], fill=col)
    img = img.filter(ImageFilter.GaussianBlur(120))
    img.save(path, quality=90)


_BLUR = re.compile(r"\b(candid\s+)?(motion[- ]blur(red)?|blurry|blurred|out of focus)\b,?\s*", re.I)


def sharpness(path: Path) -> float:
    """How crisp the sharpest parts of a photo are (90th percentile of local detail). Smeared AI photos score ~25-40,
    usable ones 85+."""
    import numpy as np
    g = np.asarray(Image.open(path).convert("L").resize((512, 640))).astype(np.float32)
    lap = g[1:-1, 1:-1] * 4 - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]
    t = 64
    tiles = [lap[y:y + t, x:x + t].var() for y in range(0, lap.shape[0] - t, t) for x in range(0, lap.shape[1] - t, t)]
    return float(np.percentile(tiles, 90))


SHARP_ENOUGH = 60


def unblur(prompt: str) -> str:
    """Writers love 'motion blur' and 'bokeh'; the free model turns that into a smeared photo."""
    return _BLUR.sub("", prompt)


_limited_until = [0.0]  # anonymous tier: 1 image / 45 s per IP


async def _fal(prompt: str, path: Path, seed: int, w: int, h: int) -> bool:
    """Paid upgrade (only with FAL_KEY): FLUX on fal.ai - sharper, faster, no watermark."""
    if not config.FAL_KEY:
        return False
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(90.0, connect=10.0)) as c:
            r = await c.post(f"https://fal.run/{config.FAL_MODEL}", headers={"Authorization": f"Key {config.FAL_KEY}"},
                             json={"prompt": prompt, "image_size": {"width": w - w % 16, "height": h - h % 16}, "seed": seed,
                                   "num_images": 1, "enable_safety_checker": True})
            if r.status_code >= 400:
                print(f"fal image ({r.status_code}):", r.text[:200])
                return False
            img_url = r.json()["images"][0]["url"]
            img = await c.get(img_url)
            img.raise_for_status()
        _cover(Image.open(io.BytesIO(img.content)).convert("RGB"), w, h).save(path, quality=93)
        from ..agents.llm import meter
        meter("fal", config.FAL_MODEL, "image", {})
        return True
    except Exception as e:
        print("fal image error:", type(e).__name__, str(e)[:160])
        return False


async def generate_video(prompt: str, path: Path, aspect: str = "9:16", seed: int | None = None) -> tuple[bool, str]:
    """Generates a short video clip via fal.ai queue API. Returns (ok, error_message)."""
    if not config.FAL_KEY:
        return False, "FAL_KEY is not configured."
    ratio = aspect if aspect in ("9:16", "16:9", "1:1") else "9:16"
    headers = {"Authorization": f"Key {config.FAL_KEY}"}
    payload = {
        "prompt": prompt[:900],
        "aspect_ratio": ratio,
        "enable_safety_checker": True,
    }
    if seed is not None:
        payload["seed"] = seed
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=10.0), follow_redirects=True) as c:
            sub = await c.post(f"https://queue.fal.run/{config.FAL_VIDEO_MODEL}", headers=headers, json=payload)
            if sub.status_code >= 400:
                try:
                    detail = sub.json().get("detail") or sub.text[:200]
                except Exception:
                    detail = sub.text[:200]
                print(f"fal video ({sub.status_code}):", detail)
                return False, str(detail)
            q = sub.json()
            status_url = q.get("status_url")
            response_url = q.get("response_url")
            video_url = (q.get("video") or {}).get("url")
            deadline = time.time() + 180.0
            while not video_url and response_url and time.time() < deadline:
                if status_url:
                    st = await c.get(status_url, headers=headers)
                    if st.status_code >= 400:
                        return False, f"Status check failed ({st.status_code})"
                    sj = st.json()
                    state = sj.get("status")
                    if state in ("FAILED", "CANCELLED"):
                        return False, str(sj.get("error") or state)
                    if state != "COMPLETED":
                        await asyncio.sleep(2.5)
                        continue
                res = await c.get(response_url, headers=headers)
                if res.status_code >= 400:
                    try:
                        detail = res.json().get("detail") or res.text[:200]
                    except Exception:
                        detail = res.text[:200]
                    return False, str(detail)
                rj = res.json()
                video_url = (rj.get("video") or {}).get("url")
                if not video_url:
                    return False, "No video URL returned by fal.ai."
            if not video_url:
                return False, "Video generation timed out."
            vid = await c.get(video_url, timeout=httpx.Timeout(120.0, connect=10.0))
            vid.raise_for_status()
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(vid.content)
        from ..agents.llm import meter
        meter("fal", config.FAL_VIDEO_MODEL, "video", {})
        return True, ""
    except Exception as e:
        print("fal video error:", type(e).__name__, str(e)[:160])
        return False, str(e)[:160]


async def generate(prompt: str, path: Path, seed: int, w: int = W, h: int = H, *, free_only: bool = False) -> str:
    """Returns 'ai', or 'limited' when the free tier is exhausted (caller reframes another shot)."""
    if not free_only and config.FAL_KEY and await _fal(prompt, path, seed, w, h):
        return "ai"
    token = None if free_only else config.POLLINATIONS_TOKEN
    q = urllib.parse.quote(prompt)
    # the free tier stamps a watermark along the bottom edge: shoot a little taller and crop it off
    tall = h if token else int(h * 1.07)
    params = {"width": w, "height": tall, "seed": seed, "nologo": "true", "model": "flux", "referrer": config.POLLINATIONS_REFERRER}
    if token:
        params["token"] = token
    url = f"https://image.pollinations.ai/prompt/{q}?{urllib.parse.urlencode(params)}"
    async with (_sem if token else _anon):
        for attempt in range(3):
            if not token and time.time() < _limited_until[0]:
                return "limited"
            try:
                async with httpx.AsyncClient(timeout=httpx.Timeout(75.0, connect=10.0), follow_redirects=True,
                                             headers={"User-Agent": config.USER_AGENT}) as c:
                    r = await c.get(url)
                if r.status_code == 200 and r.headers.get("content-type", "").startswith("image"):
                    img = Image.open(io.BytesIO(r.content)).convert("RGB")
                    if tall != h:
                        img = img.crop((0, 0, img.width, int(img.height * h / tall)))
                    _cover(img, w, h).save(path, quality=93)
                    from ..agents.llm import meter
                    meter("pollinations", "flux", "image", {})  # one image made
                    return "ai"
                if r.status_code in (402, 429):
                    _limited_until[0] = time.time() + 45
                    if not token:
                        return "limited"
                await asyncio.sleep(3 + attempt * 4)
            except Exception:
                await asyncio.sleep(2 + attempt * 3)
    return "limited"


# crop boxes (fractions) that read as different camera set-ups of the same scene
REFRAMES = [(0.18, 0.10, 0.92, 0.62), (0.0, 0.38, 0.72, 0.98), (0.25, 0.30, 1.0, 0.85), (0.05, 0.0, 0.8, 0.55), (0.3, 0.45, 0.95, 1.0)]
GRADES = [(1.08, 1.0, 0.9), (0.95, 1.0, 1.08), (1.12, 0.98, 0.86), (1.0, 1.0, 1.0), (1.05, 0.95, 0.95)]


def reframe(src: Path, path: Path, k: int) -> None:
    """A new 'camera angle' from an existing AI frame: tighter crop, its own colour grade, vignette."""
    img = Image.open(src).convert("RGB")
    l, t, r, b = REFRAMES[k % len(REFRAMES)]
    crop = img.crop((int(l * img.width), int(t * img.height), int(r * img.width), int(b * img.height)))
    crop = _cover(crop)
    rr, gg, bb = GRADES[k % len(GRADES)]
    chans = crop.split()
    crop = Image.merge("RGB", [chans[0].point(lambda v: min(255, v * rr)), chans[1].point(lambda v: min(255, v * gg)),
                               chans[2].point(lambda v: min(255, v * bb))])
    vig = Image.new("L", (W, H), 0)
    ImageDraw.Draw(vig).ellipse([-W * 0.25, -H * 0.15, W * 1.25, H * 1.15], fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(160))
    Image.composite(crop, Image.new("RGB", (W, H), INK), vig).save(path, quality=92)


def fallback(path: Path, seed: int) -> None:
    _fallback(path, seed, "")


def _cover(img: Image.Image, w: int = W, h: int = H) -> Image.Image:
    s = max(w / img.width, h / img.height)
    img = img.resize((round(img.width * s), round(img.height * s)), Image.LANCZOS)
    left, top = (img.width - w) // 2, (img.height - h) // 2
    return img.crop((left, top, left + w, top + h))


def seed_for(run_id: str, idx: int) -> int:
    return int(hashlib.md5(f"{run_id}:{idx}".encode()).hexdigest()[:6], 16)


def limited_wait() -> float:
    """Seconds until the anonymous image tier accepts another request."""
    return 0.0 if config.POLLINATIONS_TOKEN else max(0.0, _limited_until[0] - time.time())
