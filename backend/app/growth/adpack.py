"""Google Ads asset pack: everything a Performance Max / Demand Gen asset group needs, ready to upload.

Google's Ads API needs a developer token Google approves case by case, so instead of a half-working integration this
builds the exact assets Google asks for - headlines (30 chars), long headlines (90), descriptions (90), images in the
three required shapes - plus a CSV for Google Ads Editor. Upload once, and Google runs it."""
import csv
import io
import json
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from ..agents import llm
from ..agents.kit import FACTS_RULE, identity, profile
from ..production.common import FONTS_DIR

COPY = """You are a Google Ads specialist. Write asset copy for a Performance Max asset group. Hard limits: headlines
<= 30 characters, long headlines <= 90, descriptions <= 90, business name <= 25. Each headline a different angle.
Plain, natural English - no ad-speak (unleash, elevate, next level, like never before).
Strict JSON only."""


async def copy(brief: dict, kit: dict) -> dict:
    data, _ = await llm.complete_json(COPY, f"""{profile(brief)}
{FACTS_RULE}
CAMPAIGN: {kit['idea']['name']} - "{kit['idea']['line']}" - {kit['idea'].get('summary', '')}
Return {{"headlines": ["5 headlines"], "long_headlines": ["2"], "descriptions": ["4"], "business_name": "..."}}""", tier="analysis")
    d = data if isinstance(data, dict) else {}
    cut = lambda xs, n, k: [str(x).strip()[:n] for x in (xs or []) if str(x).strip()][:k]
    return {"headlines": cut(d.get("headlines"), 30, 5) or [kit["idea"]["line"][:30]],
            "long_headlines": cut(d.get("long_headlines"), 90, 2) or [kit["idea"].get("summary", "")[:90]],
            "descriptions": cut(d.get("descriptions"), 90, 4) or [kit["idea"].get("summary", "")[:90]],
            "business_name": str(d.get("business_name") or brief.get("brand", ""))[:25]}


def landscape(photo: Path | None, colors: list[str], headline: str, brand: str) -> bytes:
    """1200x628: the one shape our post designs don't cover - photo on one side, brand colour and headline on the other."""
    W, H = 1200, 628
    hexs = lambda h: tuple(int(h.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))
    P, D = hexs(colors[0]), hexs(colors[1] if len(colors) > 1 else "#141210")
    img = Image.new("RGB", (W, H), D)
    if photo and photo.exists():
        ph = Image.open(photo).convert("RGB")
        s = max(600 / ph.width, H / ph.height)
        ph = ph.resize((int(ph.width * s), int(ph.height * s)))
        img.paste(ph.crop(((ph.width - 600) // 2, (ph.height - H) // 2, (ph.width - 600) // 2 + 600, (ph.height - H) // 2 + H)), (600, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 600, H], fill=D)
    d.rectangle([60, 70, 140, 78], fill=P)
    try:
        big, small = ImageFont.truetype(str(FONTS_DIR / "ArchivoBlack-Regular.ttf"), 54), ImageFont.truetype(str(FONTS_DIR / "Poppins-SemiBold.ttf"), 26)
    except OSError:
        big = small = ImageFont.load_default()
    words, lines, cur = headline.split(), [], ""
    for w in words:
        if d.textlength((cur + " " + w).strip(), font=big) > 480:
            lines.append(cur); cur = w
        else:
            cur = (cur + " " + w).strip()
    lines.append(cur)
    y = 120
    for ln in lines[:4]:
        d.text((60, y), ln, font=big, fill=(247, 243, 236)); y += 66
    d.text((60, H - 80), brand, font=small, fill=P)
    out = io.BytesIO(); img.save(out, "JPEG", quality=92)
    return out.getvalue()


def build_zip(pack: dict, images: list[tuple[str, bytes]], landscape_jpg: bytes, url: str) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in images:
            z.writestr(f"images/{name}", data)
        z.writestr("images/landscape_1200x628.jpg", landscape_jpg)
        rows = io.StringIO()
        w = csv.writer(rows)
        cols = ["Campaign", "Asset group", "Final URL", "Business name"] + [f"Headline {i + 1}" for i in range(5)] + \
               [f"Long headline {i + 1}" for i in range(2)] + [f"Description {i + 1}" for i in range(4)]
        w.writerow(cols)
        pad = lambda xs, n: (xs + [""] * n)[:n]
        w.writerow([f"BrandMythus - {pack['business_name']}", "Asset group 1", url, pack["business_name"]] + pad(pack["headlines"], 5)
                   + pad(pack["long_headlines"], 2) + pad(pack["descriptions"], 4))
        z.writestr("google_ads_assets.csv", rows.getvalue())
        z.writestr("assets.json", json.dumps(pack, ensure_ascii=False, indent=2))
        z.writestr("README.txt", "Google Ads asset pack from BrandMythus\n\n"
                   "1. In Google Ads, create a Performance Max (or Demand Gen) campaign.\n"
                   "2. In the asset group, upload the images from /images (square, portrait and landscape are all included).\n"
                   "3. Paste the headlines, long headlines and descriptions from google_ads_assets.csv, or import the CSV in Google Ads Editor.\n"
                   "Character limits are already respected. Check every claim before you publish.\n")
    return buf.getvalue()
