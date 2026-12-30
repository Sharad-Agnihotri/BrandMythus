"""The editor's media desk.

Real photos & footage (Pexels with a free key, else Openverse / Wikimedia Commons), sharp AI images,
product cut-outs and logo colours. Everything is copied into the local library, because a browser canvas
can only export images that come from our own server."""
import asyncio
import hashlib
import io
import re
import time
import urllib.parse
from pathlib import Path

import httpx
import numpy as np
from PIL import Image, ImageFilter

from .. import config
from ..intel import intake
from ..production import frames
from ..production.common import RUNS_DIR

LIB = config.DATA_DIR / "library"
LIB.mkdir(parents=True, exist_ok=True)
UA = {"User-Agent": config.USER_AGENT}


def _hid(s: str) -> str:
    return hashlib.sha1(s.encode("utf-8", "ignore")).hexdigest()[:14]


def asset(kind: str, path: Path, credit: str = "", **extra) -> dict:
    """A library entry the editor understands."""
    if path.suffix.lower() == ".mp4":
        return {"id": path.stem, "kind": kind, "url": f"/library/{path.name}", "video": True, "credit": credit, **extra}
    with Image.open(path) as im:
        w, h = im.size
    return {"id": path.stem, "kind": kind, "url": f"/library/{path.name}", "w": w, "h": h, "credit": credit, **extra}


def local(url: str) -> Path | None:
    """Maps one of our own media URLs back to its file (and refuses anything else)."""
    url = (url or "").split("?")[0]
    for prefix, root in (("/library/", LIB), ("/uploads/", intake.UPLOADS), ("/media/", RUNS_DIR)):
        if url.startswith(prefix):
            p = (root / url[len(prefix):]).resolve()
            if root.resolve() in p.parents and p.exists():
                return p
    return None


def _save_image(img: Image.Image, name: str, alpha: bool = False, max_side: int = 1800) -> Path:
    img.thumbnail((max_side, max_side))
    if alpha:
        path = LIB / f"{name}.png"
        img.convert("RGBA").save(path)
    else:
        path = LIB / f"{name}.jpg"
        img.convert("RGB").save(path, quality=92)
    return path


def import_file(src: Path, kind: str, credit: str = "", crop_bottom: float = 0.0) -> dict:
    """Copies a run/upload image into the library (optionally trimming a watermark band)."""
    name = f"{kind}-{_hid(str(src) + str(crop_bottom))}"
    for ext in (".png", ".jpg"):
        if (LIB / f"{name}{ext}").exists():
            return asset(kind, LIB / f"{name}{ext}", credit)
    img = Image.open(src)
    img.load()
    has_alpha = img.mode in ("RGBA", "LA") and img.getextrema()[-1][0] < 250
    if crop_bottom:
        img = img.crop((0, 0, img.width, int(img.height * (1 - crop_bottom))))
    return asset(kind, _save_image(img, name, alpha=has_alpha), credit)


def save_bytes(data: bytes, kind: str = "photo") -> dict:
    img = Image.open(io.BytesIO(data))
    img.load()
    has_alpha = img.mode in ("RGBA", "LA", "P") and img.convert("RGBA").getextrema()[-1][0] < 250
    return asset(kind, _save_image(img, f"{kind}-{_hid(str(time.time()) + str(len(data)))}", alpha=has_alpha), "Your upload")


# ------------------------------------------------------------------ real photo / video search
async def _pexels(q: str, video: bool, orientation: str) -> list[dict]:
    if not config.PEXELS_API_KEY:
        return []
    url = "https://api.pexels.com/videos/search" if video else "https://api.pexels.com/v1/search"
    async with httpx.AsyncClient(timeout=12, headers={"Authorization": config.PEXELS_API_KEY}) as c:
        r = await c.get(url, params={"query": q, "per_page": 18, "orientation": orientation})
    if r.status_code != 200:
        return []
    out = []
    if video:
        for v in r.json().get("videos", []):
            files = [f for f in v.get("video_files", []) if f.get("file_type") == "video/mp4" and (f.get("width") or 0) >= 540]
            if not files:
                continue
            best = min(files, key=lambda f: abs((f.get("height") or 0) - 1280) + abs((f.get("width") or 0) - 720))
            slug_m = re.search(r"/video/([a-z0-9-]+?)-\d+/?$", str(v.get("url") or ""))
            title = slug_m.group(1).replace("-", " ").capitalize() if slug_m else ""
            out.append({"thumb": v.get("image"), "full": best["link"], "w": best.get("width"), "h": best.get("height"), "video": True, "duration": v.get("duration"),
                        **({"title": title} if title else {}),
                        "source_url": v.get("url"), "credit": f"{v.get('user', {}).get('name', 'Pexels')} / Pexels", "source": "pexels"})
    else:
        for p in r.json().get("photos", []):
            out.append({"thumb": p["src"]["medium"], "full": p["src"]["large2x"], "w": p.get("width"), "h": p.get("height"),
                        "credit": f"{p.get('photographer', 'Pexels')} / Pexels", "source": "pexels"})
    return out


async def _openverse(q: str) -> list[dict]:
    async with httpx.AsyncClient(timeout=22, headers=UA) as c:
        r = await c.get("https://api.openverse.org/v1/images/",
                        params={"q": q, "page_size": 20, "license_type": "commercial", "mature": "false"})
    if r.status_code != 200:
        return []
    out = []
    for p in r.json().get("results", []):
        if (p.get("width") or 0) < 700:
            continue
        out.append({"thumb": p.get("thumbnail") or p["url"], "full": p["url"], "w": p.get("width"), "h": p.get("height"),
                    "credit": f"{p.get('creator') or 'Unknown'} / {p.get('license', '').upper()}", "source": "openverse"})
    return out


async def _commons(q: str) -> list[dict]:
    params = {"action": "query", "format": "json", "generator": "search", "gsrsearch": f"filetype:bitmap {q}",
              "gsrnamespace": 6, "gsrlimit": 24, "prop": "imageinfo", "iiprop": "url|size|extmetadata", "iiurlwidth": 1400}
    async with httpx.AsyncClient(timeout=10, headers=UA) as c:
        r = await c.get("https://commons.wikimedia.org/w/api.php", params=params)
    if r.status_code != 200:
        return []
    out = []
    for page in (r.json().get("query", {}).get("pages") or {}).values():
        info = (page.get("imageinfo") or [{}])[0]
        if (info.get("width") or 0) < 800 or not info.get("thumburl"):
            continue
        meta = info.get("extmetadata") or {}
        artist = (meta.get("Artist", {}).get("value") or "Unknown")
        artist = __import__("re").sub(r"<[^>]+>", "", artist)[:60]
        out.append({"thumb": info["thumburl"].replace("1400px", "400px"), "full": info["thumburl"], "w": info.get("thumbwidth"),
                    "h": info.get("thumbheight"), "credit": f"{artist} / {meta.get('LicenseShortName', {}).get('value', 'CC')}",
                    "source": "commons"})
    return out


_VIDEO_STOP = {"a", "an", "the", "of", "at", "in", "on", "with", "and", "for", "to", "while", "their", "his", "her", "from", "into", "over", "near", "out", "your", "our", "this", "that"}
_VIDEO_GENERIC = {
    "old", "new", "rusted", "rusty", "premium", "best", "good", "great", "quiet", "smooth", "steady",
    "urban", "tired", "frustrated", "everyday", "daily", "real", "true", "clean", "modern",
    "lifestyle", "routine", "moment", "story", "video", "clip", "scene", "happy", "person", "people",
    "smiling", "smile", "man", "woman", "morning", "night", "city", "day", "life", "sunset", "sunny",
    "fresh", "simple", "easy", "getting", "ready", "shot", "background",
}
_OFF_TOPIC_VIDEO_WORDS = {
    "pride", "lgbt", "rainbow", "wedding", "bride", "groom", "bowtie", "bow", "funeral", "cemetery",
    "grave", "campfire", "bonfire", "tent", "wilderness", "halloween", "pumpkin", "costume",
    "christmas", "santa", "reindeer", "easter", "valentine", "bikini", "lingerie", "casino",
    "gambling", "poker", "cigarette", "smoking", "vape", "gun", "rifle", "weapon", "surgery",
    "hospital", "syringe", "pregnant", "ultrasound", "tombstone",
}
_SYNONYM_GROUPS = [
    {"bike", "bicycle", "cycle", "cycling", "cyclist", "biking"},
    {"chai", "tea", "teacup", "teapot"},
    {"coffee", "espresso", "latte", "cappuccino", "barista"},
    {"noodle", "noodles", "ramen", "pasta"},
    {"laptop", "computer", "keyboard", "typing"},
    {"code", "coding", "developer", "programmer", "programming"},
    {"skincare", "serum", "lotion", "moisturizer", "cosmetic"},
    {"smartwatch", "watch", "timepiece"},
    {"sneaker", "sneakers", "shoe", "shoes", "footwear"},
    {"smartphone", "phone", "mobile"},
    {"earbud", "earbuds", "headphone", "headphones"},
    {"commute", "commuter", "transit", "subway", "train"},
    {"bottle", "flask", "tumbler", "hydration"},
]


def _stem(w: str) -> str:
    """Normalize inflected English words for resilient stock title matching."""
    w = w.lower().strip()
    if len(w) <= 3:
        return w
    if w.endswith("ies") and len(w) > 4:
        return w[:-3] + "y"
    if w.endswith("ing") and len(w) > 5:
        base = w[:-3]
        if len(base) >= 3 and base[-1] == base[-2]:
            base = base[:-1]
        return base
    if w.endswith(("ches", "shes", "xes", "zes", "ses")) and len(w) > 5:
        return w[:-2]
    if w.endswith("s") and not w.endswith(("ss", "us", "is")) and len(w) > 3:
        return w[:-1]
    if w.endswith("ed") and len(w) > 5:
        base = w[:-2]
        if len(base) >= 3 and base[-1] == base[-2]:
            base = base[:-1]
        return base
    return w


_SYNONYM_TAGS: dict[str, str] = {}
for _g_idx, _grp in enumerate(_SYNONYM_GROUPS):
    _tag = f"_syn_{_g_idx}"
    for _tok in _grp:
        _SYNONYM_TAGS[_tok] = _tag
        _SYNONYM_TAGS[_stem(_tok)] = _tag


def video_tokens(text: str, include_generic: bool = False) -> set[str]:
    """Extract normalized matching tokens (plus domain synonym tags) from text."""
    out: set[str] = set()
    for raw in re.findall(r"[a-z0-9]{3,}", (text or "").lower()):
        if raw in _VIDEO_STOP:
            continue
        if not include_generic and raw in _VIDEO_GENERIC:
            continue
        st = _stem(raw)
        if not include_generic and st in _VIDEO_GENERIC:
            continue
        out.add(raw)
        out.add(st)
        tag = _SYNONYM_TAGS.get(raw) or _SYNONYM_TAGS.get(st)
        if tag:
            out.add(tag)
    return out


def score_video_clip(
    item: dict,
    want_tokens: set[str],
    prod_tokens: set[str] | None = None,
    allowed_words: set[str] | None = None,
) -> int | None:
    """Return relevance score for a candidate stock clip, or None if unrelated/off-topic."""
    title = str(item.get("title") or "").strip()
    if title.lower().startswith("clip "):
        title = ""
    raw_credit = str(item.get("credit") or "").strip()
    credit_text = re.sub(r"\s*/\s*(mixkit|pexels)\b.*$", "", raw_credit, flags=re.I).strip()
    if credit_text.lower() in ("mixkit", "pexels"):
        credit_text = ""
    desc = title or credit_text
    if not desc:
        return 3 if want_tokens else None

    desc_words = set(re.findall(r"[a-z0-9]{3,}", desc.lower()))
    allowed = allowed_words or set()
    for w in desc_words:
        if (w in _OFF_TOPIC_VIDEO_WORDS or _stem(w) in _OFF_TOPIC_VIDEO_WORDS) and w not in allowed and _stem(w) not in allowed:
            return None

    desc_tokens = video_tokens(desc, include_generic=True)
    prod_set = prod_tokens or set()
    sc = len(want_tokens & desc_tokens) * 3 + len(prod_set & desc_tokens) * 4
    return sc if sc >= 3 else None


def _shorter(q: str, strict_video: bool = False) -> list[str]:
    """Long searches find nothing on the free libraries: try the phrase, key bigrams, then concrete nouns."""
    words = [w for w in re.findall(r"[a-z0-9]+", q.lower()) if w not in _VIDEO_STOP]
    out = [q]
    concrete = [w for w in words if len(w) >= 3 and w not in _VIDEO_GENERIC]
    if strict_video:
        if len(concrete) > 2:
            out += [" ".join(concrete[-2:]), " ".join(concrete[:2])]
        elif len(concrete) == 2:
            phrase = " ".join(concrete)
            if phrase not in [x.lower() for x in out]:
                out.append(phrase)
        for w in reversed(concrete):
            if w not in [x.lower() for x in out]:
                out.append(w)
        return out
    if len(words) > 2:
        out += [" ".join(words[-2:]), " ".join(words[:2])]
    for w in reversed(concrete) or [w for w in reversed(words) if len(w) >= 3]:
        if w not in [x.lower() for x in out]:
            out.append(w)
    return out


async def _mixkit(q: str) -> list[dict]:
    """Discovery only. Each clip's license must be checked before automatic use."""
    slug = re.sub(r"[^a-z0-9]+", "+", q.lower()).strip("+")
    if not slug:
        return []
    url = f"https://mixkit.co/free-stock-video/discover/{slug}/"
    async with httpx.AsyncClient(timeout=12, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}) as c:
        r = await c.get(url)
    if r.status_code != 200:
        return []
    ids = list(dict.fromkeys(re.findall(r'assets\.mixkit\.co/videos/(\d+)/\1-\d+\.mp4', r.text)))
    if not ids:
        return []
    q_raw_words = set(re.findall(r"[a-z0-9]{3,}", q.lower()))
    q_concrete = video_tokens(q, include_generic=False)
    q_tokens = q_concrete or video_tokens(q, include_generic=True)
    if not q_tokens:
        return []
    human_hints = {"person", "people", "man", "woman", "girl", "boy", "rider", "cyclist", "barista", "runner", "smiling", "walking", "pouring", "working", "drinking"}
    out = []
    for idx, vid in enumerate(ids[:20]):
        m = re.search(rf'/free-stock-video/([a-z0-9-]+)-{vid}/', r.text)
        if not m:
            continue
        title = m.group(1).replace("-", " ").capitalize()
        t_raw = set(re.findall(r"[a-z0-9]{3,}", title.lower()))
        if any((w in _OFF_TOPIC_VIDEO_WORDS or _stem(w) in _OFF_TOPIC_VIDEO_WORDS) and w not in q_raw_words for w in t_raw):
            continue
        t_tokens = video_tokens(title, include_generic=True)
        overlap = len(q_tokens & t_tokens)
        if overlap == 0:
            continue
        score = overlap * 4 + len(human_hints & t_raw) * 2 - idx * 0.1
        out.append({
            "_score": score,
            "thumb": f"https://assets.mixkit.co/videos/{vid}/{vid}-thumb-720-0.jpg",
            "full": f"https://assets.mixkit.co/videos/{vid}/{vid}-720.mp4",
            "video": True,
            "duration": 8,
            "title": title,
            "credit": f"{title[:40]} / Mixkit",
            "source": "mixkit",
            "source_url": f"https://mixkit.co/free-stock-video/{m.group(1)}-{vid}/",
        })
    out.sort(key=lambda x: -x.pop("_score", 0))
    return out[:14]


async def search(q: str, video: bool = False, orientation: str = "portrait") -> dict:
    q = q.strip()[:80]
    if not q:
        return {"results": [], "source": None}
    if video:
        if config.PEXELS_API_KEY:
            res = await _pexels(q, True, orientation)
            if res:
                return {"results": _public(res), "available": True, "source": "pexels"}
        for attempt in _shorter(q, strict_video=True):
            try:
                res = await _mixkit(attempt)
            except Exception:
                res = []
            if res:
                return {"results": _public(res), "available": True, "query": attempt, "source": "mixkit"}
        return {"results": [], "available": True}
    sources = [lambda s: _pexels(s, False, orientation)] if config.PEXELS_API_KEY else [_openverse, _commons]
    for fn in sources:
        for attempt in _shorter(q):
            try:
                res = await fn(attempt)
            except Exception:
                res = []
            if res:
                return {"results": _public(res), "query": attempt}
    return {"results": []}


_offered: dict[str, dict] = {}  # what was found lately, by id: the site only ever sees the id


def _public(rows: list[dict]) -> list[dict]:
    if len(_offered) > 2000:
        _offered.clear()
    out = []
    for r in rows:
        i = _hid(r["full"])
        _offered[i] = r
        out.append({**{k: v for k, v in r.items() if k not in ("source", "full", "thumb")}, "full": i, "thumb": f"/api/library/thumb/{i}"})
    return out


def offered(i: str) -> str:
    return (_offered.get(i) or {}).get("full", "")


async def thumb(i: str) -> tuple[bytes, str]:
    async with httpx.AsyncClient(timeout=15, follow_redirects=True, headers=UA) as c:
        r = await c.get(_offered[i]["thumb"])
    r.raise_for_status()
    kind = r.headers.get("content-type", "")
    if not kind.startswith("image/") or len(r.content) > 4_000_000:
        raise ValueError("not a small picture")
    return r.content, kind


async def fetch(url: str, credit: str = "", kind: str = "stock", video: bool = False) -> dict:
    """Downloads a chosen photo or clip into the library."""
    if not url.startswith("https://"):
        raise ValueError("bad url")
    name = f"{'clip' if video else kind}-{_hid(url)}"
    target = LIB / f"{name}{'.mp4' if video else '.jpg'}"
    if target.exists():
        return asset("video" if video else kind, target, credit)
    async with httpx.AsyncClient(timeout=httpx.Timeout(60, connect=10), follow_redirects=True, headers=UA) as c:
        r = await c.get(url)
    r.raise_for_status()
    if video:
        if len(r.content) > 80 * 1024 * 1024:
            raise ValueError("clip too large")
        target.write_bytes(r.content)
        return asset("video", target, credit)
    img = Image.open(io.BytesIO(r.content))
    img.load()
    return asset(kind, _save_image(img, name), credit)


async def site_images(url: str, limit: int = 6) -> list[dict]:
    """The brand's own pictures from its website (og:image and large <img> tags)."""
    import re
    if not url:
        return []
    if not re.match(r"https?://", url):
        url = "https://" + url
    try:
        async with httpx.AsyncClient(timeout=12, follow_redirects=True,
                                     headers={"User-Agent": "Mozilla/5.0 (compatible; BrandMythusBot/0.4)"}) as c:
            r = await c.get(url)
            html = r.text[:800_000]
            base = str(r.url)
            found = re.findall(r'<meta[^>]+(?:property|name)=["\']og:image["\'][^>]+content=["\']([^"\']+)', html)
            found += re.findall(r'<img[^>]+(?:src|data-src)=["\']([^"\']+\.(?:jpe?g|png|webp)[^"\']*)', html, flags=re.I)
            out, seen = [], set()
            for src in found:
                full = urllib.parse.urljoin(base, src.strip())
                if full in seen or "logo" in full.lower() or "icon" in full.lower() or "sprite" in full.lower():
                    continue
                seen.add(full)
                try:
                    im_r = await c.get(full)
                    img = Image.open(io.BytesIO(im_r.content))
                    img.load()
                except Exception:
                    continue
                if min(img.size) < 400:
                    continue
                out.append(asset("site", _save_image(img, f"site-{_hid(full)}"), "Your website"))
                if len(out) >= limit:
                    break
            return out
    except Exception:
        return []


# ------------------------------------------------------------------ AI images & videos
async def ai_image(prompt: str, aspect: str = "4:5", seed: int | None = None) -> dict:
    w, h = {"1:1": (1080, 1080), "9:16": (864, 1536), "16:9": (1536, 864)}.get(aspect, (1024, 1280))
    seed = seed if seed is not None else int(time.time()) % 100000
    name = f"ai-{_hid(prompt + str(seed) + aspect)}"
    path = LIB / f"{name}.jpg"
    if path.exists():
        return asset("ai", path, "AI image")
    full = (f"{frames.unblur(prompt)}. Premium commercial photograph, tack-sharp focus, crisp detail, true-to-life colour, "
            "natural light, Indian context where people appear, no text, no logos, no watermark")[:900]
    kind = await frames.generate(full, path, seed, w, h)
    if kind != "ai":
        path.unlink(missing_ok=True)
        return {"error": "busy", "wait": round(frames.limited_wait()) or 45}
    return asset("ai", path, "AI image")


async def ai_video(prompt: str, aspect: str = "9:16", seed: int | None = None) -> dict:
    """Generates a live-action vertical video clip using fal.ai and saves it to the local library."""
    if not config.FAL_KEY:
        return {"error": "missing_key", "message": "Add FAL_KEY in .env to generate AI video clips."}
    seed = seed if seed is not None else int(time.time()) % 100000
    name = f"clip-ai-{_hid(prompt + str(seed) + aspect)}"
    path = LIB / f"{name}.mp4"
    if path.exists():
        return asset("video", path, "AI video (fal.ai)")
    full = (f"{frames.unblur(prompt)}. Cinematic vertical handheld commercial video footage, natural candid human "
            "movement, realistic warm natural light, shallow depth of field, high frame consistency, no text, no logos, no watermark")[:900]
    ok, err = await frames.generate_video(full, path, aspect=aspect, seed=seed)
    if not ok:
        path.unlink(missing_ok=True)
        return {"error": "fal_error", "message": err or "Could not generate AI video."}
    return asset("video", path, "AI video (fal.ai)")


def sharpness(src: Path) -> float:
    """How crisp the sharpest part of a photo is (90th-percentile tile of the Laplacian). Below ~60 reads as smeared."""
    g = np.asarray(Image.open(src).convert("L").resize((512, 640))).astype(np.float32)
    lap = g[1:-1, 1:-1] * 4 - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]
    t = 64
    tiles = [lap[y:y + t, x:x + t].var() for y in range(0, lap.shape[0] - t, t) for x in range(0, lap.shape[1] - t, t)]
    return float(np.percentile(tiles, 90))


SHARP_ENOUGH = 60


# ------------------------------------------------------------------ cut-out & colours
def _grow(region: np.ndarray, allowed: np.ndarray) -> np.ndarray:
    """Flood fill by repeated dilation inside `allowed` (no scipy needed)."""
    for i in range(4000):
        g = region.copy()
        g[1:] |= region[:-1]
        g[:-1] |= region[1:]
        g[:, 1:] |= region[:, :-1]
        g[:, :-1] |= region[:, 1:]
        g &= allowed
        if i % 8 == 0 and np.array_equal(g, region):
            return g
        region = g
    return region


def cutout(src: Path) -> dict:
    """Removes a plain studio background from a product photo. Returns an asset, or {"error"} for busy backgrounds."""
    name = f"cutout-{_hid(str(src))}"
    if (LIB / f"{name}.png").exists():
        return asset("cutout", LIB / f"{name}.png", "Cut-out")
    img = Image.open(src).convert("RGBA")
    a = np.asarray(img)
    if (a[..., 3] < 200).mean() > 0.04:  # already transparent
        mask = Image.fromarray(a[..., 3])
    else:
        small = img.convert("RGB").copy()
        small.thumbnail((520, 520))
        s = np.asarray(small).astype(np.int16)
        border = np.concatenate([s[0], s[-1], s[:, 0], s[:, -1]])
        bg = np.median(border, axis=0)
        spread = np.abs(border - bg).sum(1)
        if np.percentile(spread, 70) > 70:
            return {"error": "busy", "message": "The background is too busy to cut out automatically. Try a photo on a plain background."}
        dist = np.abs(s - bg).sum(2)
        allowed = dist < 54
        seed = np.zeros_like(allowed)
        seed[0], seed[-1], seed[:, 0], seed[:, -1] = allowed[0], allowed[-1], allowed[:, 0], allowed[:, -1]
        bgmask = _grow(seed, allowed)
        if bgmask.mean() < 0.08 or bgmask.mean() > 0.97:
            return {"error": "busy", "message": "Couldn't find a clean edge around the product. Try a photo on a plain background."}
        bgmask |= dist < 22  # pockets of background trapped inside the product (handles, gaps)
        # soft edge: pixels close to the background colour fade out gradually
        soft = np.clip((dist - 20) / 50, 0, 1)
        alpha = np.where(bgmask, 0.0, 1.0)
        edge = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))) > 0
        alpha = np.where(edge & bgmask, soft * 0.6, alpha)
        mask = Image.fromarray((alpha * 255).astype(np.uint8)).resize(img.size, Image.BILINEAR).filter(ImageFilter.GaussianBlur(1.2))
    out = img.copy()
    out.putalpha(mask)
    box = mask.point(lambda v: 255 if v > 24 else 0).getbbox()
    if box:
        pad = int(max(out.size) * 0.02)
        out = out.crop((max(0, box[0] - pad), max(0, box[1] - pad), min(out.width, box[2] + pad), min(out.height, box[3] + pad)))
    return asset("cutout", _save_image(out, name, alpha=True), "Cut-out")


def logo_colors(src: Path) -> list[str]:
    img = Image.open(src).convert("RGBA")
    img.thumbnail((160, 160))
    px = [p[:3] for p in img.getdata() if p[3] > 200]
    if not px:
        return []
    arr = np.array(px)
    sat = arr.max(1) - arr.min(1)
    lum = arr.mean(1)
    keep = arr[(sat > 40) | ((lum > 30) & (lum < 225))]
    if len(keep) < 20:
        keep = arr
    q = Image.fromarray(keep.reshape(-1, 1, 3).astype(np.uint8)).quantize(colors=5)
    pal = q.getpalette()[:15]
    counts = sorted(q.getcolors(), reverse=True)
    return ["#{:02X}{:02X}{:02X}".format(*pal[i * 3:i * 3 + 3]) for _, i in counts][:4]


async def cutout_async(src: Path) -> dict:
    return await asyncio.to_thread(cutout, src)
