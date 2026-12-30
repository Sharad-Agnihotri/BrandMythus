"""AI product photoshoot: the client's REAL product, placed into an AI-made scene.

The AI paints only the empty set (a desk, a kitchen counter, a festive table...). The product is the client's own cut-out,
composited on top with a contact shadow and the scene's light - so the pack, logo and colours stay exactly right, which
no image model can promise when it redraws a product."""
import hashlib
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from ..production import frames
from . import media

SCENES = {
    "desk": "a clean modern office desk by a window, soft morning light, laptop and plant blurred in the background",
    "kitchen": "a bright Indian home kitchen counter, warm natural light, spices and utensils softly blurred behind",
    "cafe": "a cosy cafe table top, warm evening light, bokeh of hanging bulbs in the background",
    "festive": "a festive Diwali table with diyas and marigold flowers, warm golden light, softly blurred background",
    "studio": "a minimal photo studio set with a soft gradient backdrop and a smooth podium, premium product lighting",
    "outdoor": "a sunny outdoor stone ledge with green leaves softly blurred behind, natural daylight",
    "gym": "a modern gym bench, clean light, dumbbells softly blurred in the background",
    "bathroom": "a calm marble bathroom shelf, soft diffused daylight, a folded towel blurred behind",
}


def _shadow(size: tuple[int, int], box: tuple[int, int, int, int], strength: float = 0.8) -> Image.Image:
    """A soft contact shadow under the product (an ellipse, blurred), plus a faint drop shadow."""
    W, H = size
    x0, y0, x1, y1 = box
    layer = Image.new("L", size, 0)
    from PIL import ImageDraw
    d = ImageDraw.Draw(layer)
    w = x1 - x0
    d.ellipse([x0 - w * 0.02, y1 - w * 0.05, x1 + w * 0.02, y1 + w * 0.07], fill=int(255 * strength))
    return layer.filter(ImageFilter.GaussianBlur(max(6, w * 0.05)))


def _match_light(product: Image.Image, scene: Image.Image) -> Image.Image:
    """Nudges the product toward the scene's overall colour of light (subtle - the product must stay true)."""
    s = np.asarray(scene.convert("RGB").resize((32, 32))).reshape(-1, 3).mean(0)
    tint = s / max(1.0, s.mean())
    a = np.asarray(product).astype(np.float32)
    a[..., :3] = np.clip(a[..., :3] * (0.9 + 0.1 * tint), 0, 255)
    return Image.fromarray(a.astype(np.uint8), "RGBA")


async def shoot(cutout: Path, scene: str, aspect: str = "4:5", size: float = 0.5) -> dict:
    w, h = {"1:1": (1080, 1080), "9:16": (864, 1536)}.get(aspect, (1024, 1280))
    setting = SCENES.get(scene, scene)[:400]
    seed = int(time.time()) % 100000
    name = f"shoot-{hashlib.sha1(f'{cutout}{setting}{seed}{aspect}'.encode()).hexdigest()[:14]}"
    bg_path = media.LIB / f"{name}-bg.jpg"
    prompt = (f"{setting}. Low camera angle. The front half of the surface is completely clear and empty, ready for one product. "
              "No products, no packaging, no people, no hands, no text, no logos. Professional product photography set, sharp focus.")
    kind = await frames.generate(prompt, bg_path, seed, w, h)
    if kind != "ai":
        return {"error": "busy", "wait": round(frames.limited_wait()) or 45}
    scene_img = Image.open(bg_path).convert("RGB")
    prod = Image.open(cutout).convert("RGBA")
    box = prod.getbbox()
    if box:
        prod = prod.crop(box)
    target_w = int(w * size)
    scale = min(target_w / prod.width, (h * 0.6) / prod.height)
    prod = prod.resize((max(1, int(prod.width * scale)), max(1, int(prod.height * scale))), Image.LANCZOS)
    prod = _match_light(prod, scene_img)
    x = (w - prod.width) // 2
    y = int(h * 0.9) - prod.height  # standing on the clear front of the surface
    shadow = _shadow((w, h), (x, y, x + prod.width, y + prod.height))
    out = scene_img.copy()
    out.paste((10, 8, 6), (0, 0), shadow)
    out.paste(prod, (x, y), prod)
    path = media.LIB / f"{name}.jpg"
    out.save(path, quality=93)
    bg_path.unlink(missing_ok=True)
    return media.asset("shoot", path, f"AI scene · your real product")
