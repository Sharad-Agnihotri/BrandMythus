"""The brand's own identity, read before anything is designed: its real colours, typefaces, corner shapes, logo and
character, from its website, its logo file and its brief. Every post is then built inside this system, the way an
agency designer starts from the brand book, not from a template."""
import asyncio
import colorsys
import re
import statistics
import time
import urllib.parse
import urllib.robotparser
from collections import Counter
from pathlib import Path

import httpx

from .. import config
from ..agents import llm
from ..intel import intake

# typefaces we can draw with (all OFL, served from our own folder), and their weights
HEADS = {"Anton": 400, "Archivo Black": 400, "Bebas Neue": 400, "Alfa Slab One": 400, "Abril Fatface": 400, "DM Serif Display": 400, "Fraunces": 800,
         "Gloock": 400, "Yeseva One": 400, "Rozha One": 400, "Shrikhand": 400, "Titan One": 400, "Unbounded": 800, "Syne": 800, "Poppins": 700,
         "Outfit": 700, "Work Sans": 700, "DM Sans": 700, "Josefin Sans": 700, "Saira": 700, "Barlow Condensed": 700, "Big Shoulders Display": 900,
         "Fredoka": 700, "Righteous": 400, "Staatliches": 400, "Space Mono": 700, "IBM Plex Mono": 700, "Cormorant Garamond": 600, "Newsreader": 700,
         "Mukta": 700, "Bungee": 400}
BODIES = {"DM Sans", "Work Sans", "Outfit", "Poppins", "Mukta", "Josefin Sans", "Saira", "Newsreader", "Fraunces", "IBM Plex Mono", "Space Mono"}
# what a brand's font is like, when we don't have that exact one: (head, body, caps)
LIKE = [
    (r"montserrat|gotham|futura|avenir|gilroy|proxima|circular|product sans|google sans|sofia|lexend|manrope|urbanist|plus jakarta|figtree|sora|brandon|gt walsheim|museo|nexa|gordita|tt norms|eina|hk grotesk|apercu|graphik|campton|metropolis|axiforma|okomito|gantari|satoshi|general sans|switzer|mona sans|hanken", ("Outfit", "Outfit", False)),
    (r"inter\b|helvetica|arial|roboto|open sans|segoe|sf pro|system-ui|-apple-system|source sans|noto sans|ibm plex sans|public sans|lato|pt sans|karla|rubik|archivo\b|geist", ("Work Sans", "Work Sans", False)),
    (r"nunito|quicksand|varela|comfortaa|baloo|m plus rounded|fredoka|mulish", ("Fredoka", "DM Sans", False)),
    (r"playfair|bodoni|didot|vogue|canela|ogg|editorial new|gt super|tiempos|recoleta|cooper", ("DM Serif Display", "Newsreader", False)),
    (r"georgia|times|lora|merriweather|garamond|cormorant|libre baskerville|crimson|caslon|source serif|pt serif|noto serif|spectral|literata", ("Fraunces", "Newsreader", False)),
    (r"oswald|bebas|league gothic|anton|teko|fjalla|big shoulders|druk|knockout|impact|barlow condensed|antonio", ("Bebas Neue", "Barlow Condensed", True)),
    (r"roboto slab|arvo|zilla|rockwell|slab|bitter|josefin slab|aleo", ("Alfa Slab One", "Work Sans", False)),
    (r"mono|courier|consolas|menlo|jetbrains|fira code", ("Space Mono", "IBM Plex Mono", False)),
    (r"syne|clash|cabinet|space grotesk|bricolage|unbounded|monument|neue machina|druk wide|archivo black", ("Syne", "DM Sans", False)),
    (r"poppins", ("Poppins", "Poppins", False)),
]
ICON_FONTS = re.compile(r"awesome|icon|material|glyph|swiper|slick|dashicons|eicons|feather|lucide|remix|bootstrap-icons", re.I)
GENERIC = {"sans-serif", "serif", "monospace", "cursive", "fantasy", "inherit", "initial", "unset", "system-ui", "ui-sans-serif", "ui-serif", "emoji", "math"}


def _rgb(h: str) -> tuple:
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def _hls(h: str) -> tuple:
    return colorsys.rgb_to_hls(*(v / 255 for v in _rgb(h)))


def _hex(c: str) -> str | None:
    c = c.strip().lower()
    if re.fullmatch(r"#[0-9a-f]{3}", c):
        c = "#" + "".join(x * 2 for x in c[1:])
    if re.fullmatch(r"#[0-9a-f]{6}([0-9a-f]{2})?", c):
        return c[:7].upper()
    m = re.fullmatch(r"rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)", c)
    if m and (not m.group(4) or float(m.group(4).rstrip("%")) > (50 if "%" in m.group(4) else 0.5)):
        return "#{:02X}{:02X}{:02X}".format(*(min(255, int(x)) for x in m.groups()[:3]))
    return None


# the stock colours of web frameworks and themes: on a site they say nothing about the brand
STOCK = {"#007BFF", "#0D6EFD", "#6610F2", "#6F42C1", "#E83E8C", "#D63384", "#DC3545", "#FD7E14", "#FFC107", "#28A745", "#198754", "#20C997", "#17A2B8", "#0DCAF0", "#6C757D",
         "#3B82F6", "#2563EB", "#EF4444", "#10B981", "#F59E0B", "#8B5CF6", "#EC4899", "#06B6D4", "#22C55E", "#1E90FF", "#4285F4", "#34A853", "#FBBC05", "#EA4335", "#1877F2",
         "#25D366", "#0A66C2", "#1DA1F2", "#FF0000", "#00FF00", "#0000FF", "#FFFF00", "#00FFFF", "#FF00FF", "#2196F3", "#4CAF50", "#F44336", "#FF9800", "#9C27B0", "#E91E63", "#03A9F4", "#00BCD4", "#8BC34A", "#FFEB3B", "#FF5722", "#3F51B5", "#673AB7", "#009688", "#CDDC39", "#FFC0CB", "#5CB85C", "#337AB7", "#D9534F", "#F0AD4E", "#5BC0DE",
         "#0069D9", "#0062CC", "#0056B3", "#218838", "#1E7E34", "#C82333", "#BD2130", "#138496", "#117A8B", "#E0A800", "#D39E00", "#5A6268", "#545B62", "#23272B", "#0B5ED7", "#157347", "#BB2D3B", "#31D2F2"}


def _colourful(h: str) -> bool:
    _, l, s = _hls(h)
    return s > 0.22 and 0.12 < l < 0.86 and h.upper() not in STOCK


async def _fetch(c: httpx.AsyncClient, url: str, limit: int = 600_000) -> str:
    try:
        r = await c.get(url, timeout=12)
        if r.status_code == 200 and len(r.content) < 3_000_000:
            return r.text[:limit]
    except Exception:
        pass
    return ""


async def _allowed(c: httpx.AsyncClient, url: str) -> bool:
    u = urllib.parse.urlparse(url)
    rp = urllib.robotparser.RobotFileParser()
    txt = await _fetch(c, f"{u.scheme}://{u.netloc}/robots.txt", 200_000)
    rp.parse(txt.splitlines())
    return rp.can_fetch(config.USER_AGENT, url) if txt else True


async def _site(url: str) -> dict:
    """The homepage and its own stylesheets: colours, fonts, corners, logo."""
    if not url:
        return {}
    if not re.match(r"https?://", url):
        url = "https://" + url.strip()
    async with httpx.AsyncClient(headers={"User-Agent": config.USER_AGENT}, follow_redirects=True) as c:
        if not await _allowed(c, url):
            return {"blocked": True}
        html = await _fetch(c, url)
        if not html:
            return {}
        host = urllib.parse.urlparse(url).netloc
        sheets = []
        for href in re.findall(r"<link[^>]+rel=[\"']?stylesheet[^>]*>", html, re.I):
            m = re.search(r"href=[\"']([^\"']+)", href)
            if m:
                full = urllib.parse.urljoin(url, m.group(1).replace("&amp;", "&"))
                if urllib.parse.urlparse(full).netloc in (host, "fonts.googleapis.com") or host.split(".")[-2] in full:
                    sheets.append(full)
        css = "\n".join(re.findall(r"<style[^>]*>(.*?)</style>", html, re.S | re.I))
        css += "\n" + "\n".join(await asyncio.gather(*[_fetch(c, s, 400_000) for s in sheets[:4]]))
        css += "\n" + " ".join(re.findall(r"style=[\"']([^\"']+)", html))
    logo = ""
    for tag in re.findall(r"<img[^>]+>", html, re.I):
        if re.search(r"logo", tag, re.I):
            m = re.search(r"(?:src|data-src)=[\"']([^\"']+)", tag)
            if m and not m.group(1).startswith("data:"):
                logo = urllib.parse.urljoin(url, m.group(1))
                break
    if not logo:
        m = re.search(r"<link[^>]+rel=[\"'][^\"']*apple-touch-icon[^\"']*[\"'][^>]*href=[\"']([^\"']+)", html, re.I)
        logo = urllib.parse.urljoin(url, m.group(1)) if m else ""
    theme = re.search(r"<meta[^>]+name=[\"']theme-color[\"'][^>]+content=[\"']([^\"']+)", html, re.I)
    return {"url": url, "html": html[:200_000], "css": css, "logo": logo, "theme": _hex(theme.group(1)) if theme else None}


def _colours(site: dict) -> list[str]:
    """Brand colours, most brand-like first: named brand variables, buttons, the theme colour, then what is used most."""
    css, score = site.get("css", ""), Counter()
    for name, val in re.findall(r"--([\w-]*(?:primary|brand|accent|main|secondary|highlight|theme|cta)[\w-]*)\s*:\s*([^;}{]+)", css, re.I):
        h = _hex(val)
        if h:
            score[h] += 30 if re.search(r"primary|brand|main", name, re.I) else 18
    for block in re.findall(r"(?:btn|button|cta)[^{]{0,80}\{([^}]*)\}", css, re.I):
        for val in re.findall(r"background(?:-color)?\s*:\s*([^;]+)", block):
            h = _hex(val.split()[0]) if val.split() else None
            if h:
                score[h] += 12
    if site.get("theme"):
        score[site["theme"]] += 25
    for val in re.findall(r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]+\)", css):
        h = _hex(val)
        if h:
            score[h] += 1
    out = []
    for h, _ in score.most_common(60):
        if _colourful(h) and all(sum((a - b) ** 2 for a, b in zip(_rgb(h), _rgb(x))) ** 0.5 > 60 for x in out):
            out.append(h)
    return out[:4]


def _neutrals(site: dict) -> tuple[str | None, str | None]:
    css, light, dark = site.get("css", ""), Counter(), Counter()
    for prop, val in re.findall(r"(background(?:-color)?|color)\s*:\s*(#[0-9a-fA-F]{3,6}\b|rgba?\([^)]+\))", css):
        h = _hex(val)
        if not h:
            continue
        _, l, s = _hls(h)
        if l > 0.9 and h != "#FFFFFF" and prop.startswith("background"):
            light[h] += 1
        if l < 0.2 and prop == "color":
            dark[h] += 1
    return (light.most_common(1)[0][0] if light else None), (dark.most_common(1)[0][0] if dark else None)


def _fonts(site: dict) -> list[str]:
    css, html, names = site.get("css", ""), site.get("html", ""), Counter()
    for fam in re.findall(r"fonts\.googleapis\.com/css2?\?([^\"'\s)]+)", html + css):
        for f in re.findall(r"family=([^&:;]+)", urllib.parse.unquote(fam)):
            names[f.replace("+", " ").strip()] += 20
    for fam in re.findall(r"@font-face\s*\{[^}]*font-family\s*:\s*[\"']?([^;\"'}]+)", css, re.I):
        names[fam.strip()] += 4
    for decl in re.findall(r"font-family\s*:\s*([^;}]+)", css, re.I):
        first = decl.split(",")[0].strip().strip("\"'")
        if first and not first.startswith("var(") and first.lower() not in GENERIC:
            names[first] += 1
    return [n for n, _ in names.most_common(8) if not ICON_FONTS.search(n)][:3]


def match_type(names: list[str], style: str = "") -> dict:
    """Our closest typeface to the brand's own: the same one when we have it, otherwise one of the same kind."""
    for n in names:
        for ours in HEADS:
            if n.lower().replace("-", " ") == ours.lower() or (len(n) > 4 and ours.lower().startswith(n.lower().replace("-", " "))):
                body = ours if ours in BODIES else next((b for p, (h, b, c) in LIKE if re.search(p, n, re.I)), "DM Sans")
                return {"head": ours, "hw": HEADS[ours], "body": body, "caps": ours in ("Bebas Neue", "Anton", "Staatliches", "Barlow Condensed", "Big Shoulders Display"), "matched": "same", "from": n}
    for n in names:
        for pat, (h, b, caps) in LIKE:
            if re.search(pat, n, re.I):
                return {"head": h, "hw": HEADS[h], "body": b, "caps": caps, "matched": "similar", "from": n}
    h, b = {"serif": ("Fraunces", "Newsreader"), "luxury": ("DM Serif Display", "Newsreader"), "rounded": ("Fredoka", "DM Sans"), "condensed": ("Bebas Neue", "Barlow Condensed"),
            "slab": ("Alfa Slab One", "Work Sans"), "mono": ("Space Mono", "IBM Plex Mono"), "grotesk": ("Syne", "DM Sans"), "display": ("Archivo Black", "Work Sans")}.get(style, ("Outfit", "DM Sans"))
    return {"head": h, "hw": HEADS[h], "body": b, "caps": h in ("Bebas Neue",), "matched": "style", "from": style or "brand character"}


def _radius(css: str) -> int:
    vals = []
    for block in re.findall(r"(?:btn|button|card|cta)[^{]{0,60}\{([^}]*)\}", css, re.I):
        m = re.search(r"border-radius\s*:\s*([\d.]+)(px|rem|em|%)", block)
        if m:
            v = float(m.group(1)) * (16 if m.group(2) in ("rem", "em") else 1)
            vals.append(999 if m.group(2) == "%" or v > 60 else v)
    return int(statistics.median(vals)) if vals else -1


BROWSE = """() => { const cs = (e) => getComputedStyle(e), all = (q) => [...document.querySelectorAll(q)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 12 && r.top < 2600; }).slice(0, 60);
  const out = { btn: [], head: [], text: [], fonts: {}, rad: [] };
  all('button, a[class*="btn"], a[class*="button"], [class*="cta"], [role="button"], input[type="submit"]').forEach((e) => { const s = cs(e); out.btn.push(s.backgroundColor, s.borderTopColor); out.rad.push(s.borderTopLeftRadius); });
  all('header, nav, [class*="header"], [class*="navbar"], [class*="announcement"], [class*="banner"], footer').forEach((e) => out.head.push(cs(e).backgroundColor));
  all('a, h1, h2, h3, [class*="price"], [class*="badge"], [class*="tag"]').forEach((e) => out.text.push(cs(e).color));
  const f = (e) => e && cs(e).fontFamily; out.fonts = { h: f(document.querySelector('h1')) || f(document.querySelector('h2')) || '', b: f(document.body) || '' };
  out.page = cs(document.body).backgroundColor; out.ink = cs(document.body).color; out.theme = (document.querySelector('meta[name="theme-color"]') || {}).content || '';
  const logo = [...document.images].find((i) => /logo/i.test(i.currentSrc + i.alt + i.className + (i.parentElement ? i.parentElement.className + (i.parentElement.getAttribute('aria-label') || '') : '')) && i.naturalWidth > 30 && i.getBoundingClientRect().top < 400);
  if (logo) logo.setAttribute('data-bm-logo', '1'); out.logo = logo ? logo.currentSrc || logo.src : ''; return out; }"""


async def _browse(url: str) -> dict:
    """The page as a person sees it, in a real browser: what colour the buttons and header actually are, which typeface the headline is set in."""
    from ..production import camera
    if not camera.available():
        return {}
    if not re.match(r"https?://", url):
        url = "https://" + url.strip()
    async with httpx.AsyncClient(headers={"User-Agent": config.USER_AGENT}, follow_redirects=True) as c:
        if not await _allowed(c, url):
            return {"blocked": True}

    async def go():
        from playwright.async_api import async_playwright
        async with async_playwright() as pw:
            try:
                br = await pw.chromium.launch(args=["--disable-http2", "--disable-gpu"])
            except Exception:
                br = await camera._open(pw)
            pg = await br.new_page(viewport={"width": 1280, "height": 900}, device_scale_factor=3, user_agent=config.USER_AGENT)
            await pg.route("**/*", lambda r: r.abort() if r.request.resource_type in ("media", "font", "websocket") else r.continue_())
            try:
                await pg.goto(url, wait_until="domcontentloaded", timeout=25000)
                await pg.wait_for_timeout(2500)
                d = await pg.evaluate(BROWSE)
                if d.get("logo"):  # the logo as drawn on the page, whatever file it is (svg included), on a clear background
                    try:
                        d["logo_png"] = await pg.locator("[data-bm-logo]").first.screenshot(omit_background=True, timeout=5000)
                    except Exception:
                        pass
                return d
            finally:
                await br.close()
    try:
        return await asyncio.wait_for(asyncio.to_thread(lambda: asyncio.run(go())), 40)
    except Exception as e:
        print("browse", type(e).__name__, str(e)[:120])
        return {}


def _from_browser(d: dict) -> tuple[list[str], str | None, str | None, list[str], int]:
    score = Counter()
    for vals, w in ((d.get("btn", []), 5), (d.get("head", []), 3), (d.get("text", []), 1)):
        for v in vals:
            h = _hex(v or "")
            if h:
                score[h] += w
    th = _hex(d.get("theme") or "")
    if th:
        score[th] += 6
    out = []
    for h, _ in score.most_common(40):
        if _colourful(h) and all(sum((a - b) ** 2 for a, b in zip(_rgb(h), _rgb(x))) ** 0.5 > 60 for x in out):
            out.append(h)
    page, ink = _hex(d.get("page") or ""), _hex(d.get("ink") or "")
    light = page if page and _hls(page)[1] > 0.9 and page != "#FFFFFF" else None
    dark = ink if ink and _hls(ink)[1] < 0.25 else None
    fonts = [x.strip().strip("\"'") for f in ((d.get("fonts") or {}).get("h", ""), (d.get("fonts") or {}).get("b", "")) for x in f.split(",")[:1]]
    fonts = [f for f in dict.fromkeys(fonts) if f and f.lower() not in GENERIC and not ICON_FONTS.search(f)]
    rad = [float(re.match(r"[\d.]+", r).group()) for r in d.get("rad", []) if r and re.match(r"[\d.]+", r)]
    radius = int(statistics.median(rad)) if rad else -1
    return out[:4], light, dark, fonts, (999 if radius > 60 else radius)


def _scaled(png: bytes) -> bytes:
    """A logo captured small, drawn again large enough to print on a post."""
    from io import BytesIO
    from PIL import Image
    im = Image.open(BytesIO(png)).convert("RGBA")
    if im.height < 240:
        im = im.resize((round(im.width * 240 / im.height), 240), Image.LANCZOS)
    buf = BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


async def _logo(b: dict, url: str) -> str:
    """The website's logo, kept as the brand's logo when none was uploaded."""
    if not url or b.get("logo_id"):
        return ""
    try:
        async with httpx.AsyncClient(headers={"User-Agent": config.USER_AGENT}, follow_redirects=True, timeout=12) as c:
            r = await c.get(url)
        if r.status_code != 200 or len(r.content) > 4_000_000 or "svg" in r.headers.get("content-type", ""):
            return ""
        from io import BytesIO
        from PIL import Image
        im = Image.open(BytesIO(r.content)).convert("RGBA")
        if min(im.size) < 24:
            return ""
        buf = BytesIO()
        im.save(buf, "PNG")
        return intake.save_upload(buf.getvalue(), "logo").get("id", "")
    except Exception:
        return ""


async def read(b: dict) -> dict:
    """The identity, from the website, the logo and the brief. Every guess says where it came from."""
    found, site = [], {}
    try:
        site = await asyncio.wait_for(_site(b.get("website", "")), 30)
    except Exception:
        site = {}
    web = _colours(site) if site.get("css") else []
    light, dark = _neutrals(site) if site.get("css") else (None, None)
    seen = await _browse(site.get("url") or b.get("website", "")) if b.get("website") and not site.get("blocked") else {}
    b_cols, b_light, b_dark, b_fonts, b_rad = _from_browser(seen) if seen.get("btn") is not None else ([], None, None, [], -1)
    web = list(dict.fromkeys(b_cols + web))[:4]
    light, dark = b_light or light, b_dark or dark
    site_logo = seen.get("logo") or site.get("logo", "")
    if not b.get("logo_id") and seen.get("logo_png"):
        try:
            lid = intake.save_upload(_scaled(seen["logo_png"]), "logo").get("id", "")
        except Exception:
            lid = ""
        if lid:
            b["logo_id"], site_logo = lid, ""
            found_logo = True
    if not b.get("logo_id") and site_logo:
        lid = await _logo(b, site_logo)
        if lid:
            b["logo_id"] = lid
            found_logo = True
    found_logo = locals().get("found_logo", False)
    logo_path = intake.upload_path(b.get("logo_id", ""))
    from ..editor import media
    from_logo = [c for c in (media.logo_colors(logo_path) if logo_path else []) if _colourful(c)]
    client = b.get("color") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(b.get("color") or "")) else None
    colours = list(dict.fromkeys(([client.upper()] if client else []) + from_logo[:2] + web))
    if client:
        found.append("Your brand colour")
    if from_logo:
        found.append(f"{len(from_logo[:2])} colour{'s' if len(from_logo[:2]) > 1 else ''} from your logo")
    if web:
        found.append(f"{len(web)} colours from your website")
    names = list(dict.fromkeys(b_fonts + (_fonts(site) if site.get("css") else [])))[:4]
    if found_logo:
        found.append("Your logo, from your website")
    character = await _character(b, names, colours)
    t = match_type(names, character.get("type_style", ""))
    if names:
        found.append(f"Your website's typeface: {names[0]}" + ("" if t["matched"] == "same" else f" (we use {t['head']}, the closest we have)"))
    radius = b_rad if b_rad >= 0 else _radius(site.get("css", "")) if site.get("css") else -1
    if radius >= 0:
        found.append("Your button shape" if radius < 999 else "Your round buttons")
    if not colours and (dark or site.get("css") or logo_path):  # a black-and-white brand stays black and white, with one accent to point with
        colours = [dark or "#151515"] + (character.get("colours") or ["#E4572E"])[:1]
        found.append("Your brand is black and white, so we keep it that way and add one colour to point with")
    if not colours:  # nothing to read: colours that fit the character
        colours = character.get("colours") or ["#1F4E79", "#F2B632"]
        found.append("Colours chosen to fit the brand (add your logo or brand colour to use your own)")
    out = {"colors": colours[:4], "light": light, "dark": dark, "type": t, "radius": radius if radius >= 0 else character.get("radius", 14),
           "logo_id": b.get("logo_id", ""), "has_logo": bool(logo_path), "personality": character.get("personality", []),
           "layout": character.get("layout", "balanced"), "photo": character.get("photo", ""), "device": character.get("device", "logo"),
           "found": found, "colors_real": bool(client or from_logo or web or dark), "website_read": bool(site.get("css") or seen.get("btn") is not None), "blocked": bool(site.get("blocked")), "updated": time.time()}
    return out


async def _character(b: dict, fonts: list[str], colours: list[str]) -> dict:
    """What kind of designer this brand would hire."""
    data, _ = await llm.complete_json("You are the design director of a top Indian brand agency. Strict JSON only.", f"""BRAND: {b.get('brand')} - {b.get('product')}. Why people buy: {b.get('truth', '')}.
Audience: {b.get('audience', '')}. Tone: {b.get('tone')}. Premium (0-100): {b.get('premium', 50)}. Funny (0-100): {b.get('humour', 50)}.
Their website fonts: {fonts or 'unknown'}. Their colours: {colours or 'unknown'}.
Describe how this brand's social posts should look if its own in-house designer made them.
Return {{"personality": ["3 words"], "type_style": "one of sans, grotesk, rounded, serif, luxury, condensed, slab, mono, display",
"layout": "airy (lots of space, small type) | balanced | bold (big type, colour blocks)", "radius": 0-40 corner roundness in px,
"photo": "how its product photos should look, 12 words", "colours": ["2 hex colours that would suit it, only used if it has none"]}}""", tier="analysis")
    d = data if isinstance(data, dict) else {}
    prem, fun = int(b.get("premium") or 50), int(b.get("humour") or 50)
    return {"personality": [str(x) for x in (d.get("personality") or [])][:3] or (["refined", "calm", "confident"] if prem > 65 else ["warm", "bright", "honest"]),
            "type_style": str(d.get("type_style") or ("luxury" if prem > 70 else "rounded" if fun > 70 else "sans")).lower(),
            "layout": str(d.get("layout") or ("airy" if prem > 65 else "bold" if fun > 65 else "balanced")).split()[0].lower(),
            "radius": int(d.get("radius")) if str(d.get("radius", "")).isdigit() else (4 if prem > 65 else 18),
            "photo": str(d.get("photo") or "")[:140], "colours": [c.upper() for c in (d.get("colours") or []) if re.fullmatch(r"#[0-9a-fA-F]{6}", str(c))]}


def system(ident: dict) -> dict:
    """The identity as the design engine draws it: a palette that reads, the typeface, the corners."""
    from ..agents.art import _con, _lum, _mix
    cols = [c for c in ident.get("colors", []) if re.fullmatch(r"#[0-9A-F]{6}", c)] or ["#1F4E79"]
    main = cols[0]
    acc = next((c for c in cols[1:] if sum((a - b) ** 2 for a, b in zip(_rgb(c), _rgb(main))) ** 0.5 > 90), None) or _mix(main, "#FFFFFF", 0.62)
    paper = ident.get("light") or _mix("#FFFFFF", main, 0.05)
    ink = ident.get("dark") or _mix("#111111", main, 0.12)
    while _lum(paper) < 0.8:
        paper = _mix(paper, "#FFFFFF", 0.4)
    while _con(paper, ink) < 10:
        ink = _mix(ink, "#000000", 0.4)
    second = cols[2] if len(cols) > 2 else _mix(main, paper, 0.82)
    t = ident.get("type") or match_type([])
    r = int(ident.get("radius", 14))
    return {"pal": {"paper": paper, "ink": ink, "main": main, "accent": acc, "second": second},
            "fonts": {"head": t["head"], "hw": t["hw"], "body": t["body"], "caps": bool(t.get("caps"))},
            "radius": min(r, 60) if r < 999 else 999, "layout": ident.get("layout", "balanced"), "logo": ident.get("logo", "")}


def _sig(b: dict) -> str:
    return "|".join(str(b.get(k) or "") for k in ("website", "logo_id", "color", "premium", "humour"))


async def for_brand(b: dict, force: bool = False) -> dict:
    """The stored identity, or a fresh reading when the website, logo or colour changed."""
    from . import repo
    old = b.get("identity") or {}
    if not force and old.get("sig") == _sig(b) and time.time() - old.get("updated", 0) < 30 * 86400:
        return old
    ident = await read(b)
    ident["sig"] = _sig(b)
    if b.get("id"):
        fresh = repo.get_brand(b["id"]) or b
        fresh["identity"] = ident
        if b.get("logo_id") and not fresh.get("logo_id"):  # the logo found on the website becomes the brand's logo
            fresh["logo_id"] = b["logo_id"]
        repo.save_brand(fresh)
    b["identity"] = ident
    return ident


async def for_brief(brief: dict) -> dict:
    """Create's brief: the brand's stored identity if Brand HQ knows it, otherwise read now."""
    from . import repo
    name = str(brief.get("brand", "")).strip().lower()
    b = next((x for x in repo.list_brands() if str(x.get("brand", "")).strip().lower() == name), None)
    try:
        return await asyncio.wait_for(for_brand({**brief, **({"id": b["id"], "identity": b.get("identity")} if b else {})}), 45)
    except Exception as e:
        print("identity", type(e).__name__, str(e)[:120])
        return {}
