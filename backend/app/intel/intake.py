"""Brand intake: read the client's website and keep their logo / product photo.

The website gives the AI real facts (products, claims, tone, prices) instead of guesses; the uploads
put the brand's own assets into every creative."""
import io
import re
import uuid
from html.parser import HTMLParser
from pathlib import Path

import httpx
from PIL import Image

from .. import config

UPLOADS = config.DATA_DIR / "uploads"
UPLOADS.mkdir(parents=True, exist_ok=True)


class _Page(HTMLParser):
    KEEP = {"title", "h1", "h2", "h3", "p", "li", "a", "button", "span", "strong"}

    def __init__(self):
        super().__init__()
        self.stack, self.meta, self.chunks, self.skip = [], {}, [], 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("script", "style", "noscript", "svg"):
            self.skip += 1
        if tag == "meta":
            key = (a.get("name") or a.get("property") or "").lower()
            if key in ("description", "og:description", "og:title", "og:image", "theme-color", "keywords", "og:site_name"):
                self.meta[key] = a.get("content", "")
        self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript", "svg"):
            self.skip = max(0, self.skip - 1)
        if self.stack:
            self.stack.pop()

    def handle_data(self, data):
        if self.skip or not self.stack or self.stack[-1] not in self.KEEP:
            return
        t = re.sub(r"\s+", " ", data).strip()
        if 3 <= len(t) <= 300:
            self.chunks.append((self.stack[-1], t))


async def read_site(url: str) -> dict:
    """Returns {"ok", "url", "title", "description", "theme_color", "image", "text"}."""
    if not url:
        return {"ok": False}
    if not re.match(r"https?://", url):
        url = "https://" + url.strip()
    try:
        async with httpx.AsyncClient(timeout=12, follow_redirects=True,
                                     headers={"User-Agent": "Mozilla/5.0 (compatible; BrandMythusBot/0.3; brand research)"}) as c:
            r = await c.get(url)
        r.raise_for_status()
        p = _Page()
        p.feed(r.text[:600_000])
    except Exception as e:
        return {"ok": False, "url": url, "error": str(e)[:160]}
    seen, lines = set(), []
    for tag, t in p.chunks:
        if t.lower() in seen:
            continue
        seen.add(t.lower())
        lines.append(("# " if tag in ("h1", "h2", "title") else "") + t)
    title = next((t for tag, t in p.chunks if tag == "title"), "") or p.meta.get("og:title", "")
    return {"ok": True, "url": str(r.url), "title": title, "description": p.meta.get("description") or p.meta.get("og:description", ""),
            "theme_color": p.meta.get("theme-color", ""), "image": p.meta.get("og:image", ""), "text": "\n".join(lines)[:6000]}


def save_upload(data: bytes, kind: str) -> dict:
    """Validates an image upload and stores it as PNG. kind: logo | product."""
    img = Image.open(io.BytesIO(data))
    img.load()
    img = img.convert("RGBA")
    img.thumbnail((1800, 1800))
    uid = f"{kind}-{uuid.uuid4().hex[:12]}"
    path = UPLOADS / f"{uid}.png"
    img.save(path)
    return {"id": uid, "url": f"/uploads/{uid}.png", "w": img.width, "h": img.height}


def upload_path(uid: str) -> Path | None:
    if not uid or not re.fullmatch(r"(logo|product)-[0-9a-f]{12}", uid):
        return None
    p = UPLOADS / f"{uid}.png"
    return p if p.exists() else None
