"""Web research after the brief: the brand's own site (rendered with Obscura, a JS-capable headless browser) plus recent
news about the brand and its category.

Polite by design: Obscura runs its default (non-stealth) build with --obey-robots, so sites that ask bots to stay out
are skipped, and every page has a time limit. Without the Obscura binary everything falls back to the plain reader."""
import asyncio
import html
import json
import os
import re
import tempfile
import urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path

import httpx

from .. import config
from . import intake

OBSCURA = Path(os.getenv("OBSCURA_PATH") or config.ROOT / "tools" / "obscura" / ("obscura.exe" if os.name == "nt" else "obscura"))
PAGE_SECONDS = 12
# headlines about tragedy never reach comedy writers, whatever the search returns
SENSITIVE = re.compile(r"\b(kill|killed|dead|death|dies|died|drown|capsiz|accident|crash|murder|suicide|rape|attack|terror|blast|"
                       r"flood|earthquake|tragedy|riot|war|missing|arrest|funeral|injur|fire breaks)", re.I)
# one render gives both the page text and its links
PAGE_JS = "JSON.stringify({t: document.body ? document.body.innerText : '', l: [...document.links].map(a => a.href)})"
MORE_PAGES = re.compile(r"about|story|our-?story|who-we-are|products?|shop|collections?|menu|features|pricing", re.I)


def available() -> bool:
    return OBSCURA.exists()


async def _obscura(url: str, dump: str = "", js: str = "", seconds: int = PAGE_SECONDS) -> tuple[str, str]:
    """Renders one page; returns (output, error). Robots.txt is obeyed; logs are kept quiet."""
    if not available():
        return "", "obscura not installed"
    fd, out = tempfile.mkstemp(suffix=".txt")
    os.close(fd)
    try:
        proc = await asyncio.create_subprocess_exec(
            str(OBSCURA), "fetch", url, *(["--eval", js] if js else ["--dump", dump]), "--obey-robots", "--timeout", str(seconds), "--output", out,
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE, env={**os.environ, "RUST_LOG": "error"})
        try:
            _, err = await asyncio.wait_for(proc.communicate(), seconds + 8)
        except asyncio.TimeoutError:
            proc.kill()
            return "", "timed out"
        text = Path(out).read_text(encoding="utf-8", errors="ignore") if Path(out).exists() else ""
        msg = err.decode(errors="ignore")
        reason = "blocked by robots.txt" if "robots.txt" in msg else ("timed out" if "deadline" in msg else "")
        return text, reason
    finally:
        Path(out).unlink(missing_ok=True)


def _clean_text(text: str) -> str:
    lines, seen = [], set()
    for line in re.split(r"\s{3,}|\n", text):
        line = re.sub(r"\s+", " ", line).strip()
        if 3 <= len(line) <= 300 and line.lower() not in seen:
            seen.add(line.lower())
            lines.append(line)
    return "\n".join(lines)


async def read_brand_site(url: str) -> dict:
    """Same shape as intake.read_site(), but JS-rendered and up to 3 pages deep. Keeps whichever reader got more."""
    if not url:
        return {"ok": False}
    if not re.match(r"https?://", url):
        url = "https://" + url.strip()
    plain_task = asyncio.create_task(intake.read_site(url))
    raw, why = await _obscura(url, js=PAGE_JS, seconds=20)  # the homepage matters most: give it longer
    text, links = "", []
    try:
        import json
        d = json.loads(raw.strip().splitlines()[-1]) if raw.strip() else {}
        if isinstance(d, str):
            d = json.loads(d)
        text, links = d.get("t", ""), d.get("l", [])
    except (ValueError, IndexError, AttributeError):
        text = raw
    pages, blocked = [], []
    if text.strip():
        pages.append(url)
        host = urllib.parse.urlparse(url).netloc.replace("www.", "")
        more = []
        for link in links:
            link = str(link).split("#")[0]
            u = urllib.parse.urlparse(link)
            if host in u.netloc and MORE_PAGES.search(u.path) and link not in more and link.rstrip("/") != url.rstrip("/"):
                more.append(link)
        got = await asyncio.gather(*[_obscura(x, "text") for x in more[:2]])
        for extra, (t, w) in zip(more[:2], got):
            if t.strip():
                text += "\n" + t
                pages.append(extra)
            elif w == "blocked by robots.txt":
                blocked.append(extra)
    elif why == "blocked by robots.txt":
        blocked.append(url)
    plain = await plain_task
    rendered = _clean_text(text)[:7000]
    if len(rendered.split()) > len((plain.get("text") or "").split()):
        return {**plain, "ok": True, "url": url, "text": rendered, "pages": pages, "blocked": blocked, "reader": "obscura"}
    return {**plain, "pages": pages or ([url] if plain.get("ok") else []), "blocked": blocked, "reader": "plain"}


async def news(query: str, limit: int = 6, must: list[str] | None = None, also: list[str] | None = None) -> list[dict]:
    """Recent headlines from Google News' public RSS feed (India edition).
    `must`: the headline needs one of these; `also`: and one of these (so "Swift" + scooter, never "Swift" + car)."""
    if not query.strip():
        return []
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": query, "hl": "en-IN", "gl": "IN", "ceid": "IN:en"})
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=True, headers={"User-Agent": config.USER_AGENT}) as c:
            r = await c.get(url)
        root = ET.fromstring(r.content)
    except Exception:
        return []
    out = []
    for item in root.iter("item"):
        title = html.unescape(item.findtext("title") or "")
        head = title.rsplit(" - ", 1)[0]  # judge the headline, not the publisher's name
        low = head.lower()
        has = lambda w: re.search(r"(?<![a-z])" + re.escape(w.lower()) + r"(?![a-z])", low)  # whole words: "Mango" is not "Mangoes"
        if SENSITIVE.search(head) or (must and not any(has(m) for m in must)) or (also and not any(a.lower() in low for a in also)):
            continue
        src = item.find("source")
        out.append({"title": title.rsplit(" - ", 1)[0], "source": (src.text if src is not None else ""), "date": (item.findtext("pubDate") or "")[:16]})
        if len(out) >= limit:
            break
    return out


async def research(brief: dict, emit=None) -> dict:
    """Everything the web can tell the writers about this brand, gathered in parallel (cached for an hour)."""
    from .. import store
    key = "web:" + "|".join(str(brief.get(k, "")).strip().lower() for k in ("brand", "product", "website"))
    cached = store.cache_get(key, 3600)
    if cached:
        if emit:
            await emit("web", cached["summary"])
        return cached
    found = await _research(brief)
    store.cache_set(key, found)
    if emit:
        await emit("web", found["summary"])
    return found


async def _research(brief: dict) -> dict:
    words = re.findall(r"[A-Za-z]{4,}", brief.get("product", ""))
    category = " ".join(words[-3:]) or brief.get("product", "")
    site_t = asyncio.create_task(read_brand_site(brief.get("website", ""))) if brief.get("website") else None
    brand = brief.get("brand", "").strip()
    # product words only (lower-case in the brief, so "Pune" or a brand name never counts as the category);
    # "pouches" matches "pouch", "rentals" matches "rental"
    stems = [w[:-1] if w.endswith("s") else w for w in words if w.islower() and len(w) > 3]
    brand_news, cat_news = await asyncio.gather(
        news(f'"{brand}" {" OR ".join(words[-2:]) or ""}'.strip(), must=[brand], also=stems or None) if brand else asyncio.sleep(0, []),
        news(f"{category} India", must=words[-3:] or None))
    site = await site_t if site_t else {"ok": False, "pages": [], "blocked": []}
    brand_news = await _only_this_brand(brief, brand_news)
    found = {"site": site, "brand_news": brand_news, "category_news": cat_news,
             "summary": {"pages": len(site.get("pages") or []), "reader": site.get("reader", ""), "blocked": len(site.get("blocked") or []),
                         "brand_news": len(brand_news), "category_news": len(cat_news)}}
    return found


async def _only_this_brand(brief: dict, items: list[dict]) -> list[dict]:
    """Groq keeps only headlines truly about THIS company (Mango the baby-food brand, not the fruit; Swift the scooter
    rental, not Taylor Swift). If the check can't run, no brand news is used - none is better than wrong."""
    if not items:
        return []
    from ..agents import llm
    from ..agents.kit import identity
    data, _ = await llm.complete_json(
        "You check whether news headlines are about one specific company. Be strict. Strict JSON only.",
        f"""{identity(brief)}
HEADLINES: {json.dumps([{"i": i, "title": n["title"], "source": n["source"]} for i, n in enumerate(items)], ensure_ascii=False)}
Return {{"about_this_brand": [numbers "i" of headlines clearly about THIS company and its products, else empty]}}""", tier="analysis")
    keep = {int(i) for i in ((data or {}).get("about_this_brand") or []) if str(i).isdigit()}
    return [n for i, n in enumerate(items) if i in keep]


def findings_text(found: dict) -> str:
    """The news part, for the planner and writers (the site text travels in the usual WEBSITE block)."""
    rows = []
    if found.get("brand_news"):
        rows.append("RECENT NEWS ABOUT THE BRAND: " + " | ".join(f"{n['title']} ({n['source']})" for n in found["brand_news"]))
    if found.get("category_news"):
        rows.append("RECENT NEWS IN THE CATEGORY (context only, never a claim about the brand): "
                    + " | ".join(f"{n['title']} ({n['source']})" for n in found["category_news"]))
    return "\n".join(rows)
