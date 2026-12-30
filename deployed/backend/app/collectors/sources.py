"""Free data sources. Each collector takes (client, ctx) and returns a SourceResult.

ctx keys:
  country     ISO-2 code ("IN", "US", ...)
  wiki        list of Wikipedia language projects to read ("hi", "ta", "en", ...)
  subreddits  list of subreddit names
  query       optional free-text focus (brand category etc.)
"""
import asyncio
import datetime as dt
import re
import time
import xml.etree.ElementTree as ET

import httpx

from .base import Signal, SourceResult, rank_weight
from .. import config

WIKI_SKIP = re.compile(
    r"^(Main_Page|Special:|Wikipedia:|File:|Portal:|Help:|Template:|Category:|Talk:|User:|"
    r"मुख्य_पृष्ठ|முதற்_பக்கம்|প্রধান_পাতা|ಮುಖ್ಯ_ಪುಟ|പ്രധാന_താൾ|मुखपृष्ठ|મુખપૃષ્ઠ|ਮੁੱਖ_ਸਫ਼ਾ|మొదటి_పేజీ|"
    r"विशेष:|சிறப்பு:|বিশেষ:|ವಿಶೇಷ:|പ്രത്യേകം:|વિશેષ:|ਖ਼ਾਸ:|ప్రత్యేక:|-$)",
    re.I,
)
# Most-read lists always carry adult pages; a brand network never wants them as "trends".
ADULT = re.compile(
    r"(\b(sex|porn|xxx|nude|naked|erotic|hentai|xhamster|xvideos|onlyfans|kamasutra|masturbat|orgasm)|"
    r"सेक्स|यौन|संभोग|काम_?सूत्र|যৌন|সেক্স|காம|உடலுறவு|செக்ஸ்|ലൈംഗിക|സെക്സ്|సెక్స్|శృంగార|"
    r"ಲೈಂಗಿಕ|ಸೆಕ್ಸ್|ਸੈਕਸ|ਸੰਭੋਗ|સેક્સ|સંભોગ|জননাঙ্গ|योनि|लिंग_\(|স্তন|स्तन)",
    re.I,
)


def _err(e: Exception) -> str:
    return f"{type(e).__name__}: {e}"[:200]


# --- Google Trends daily trending searches (public RSS, no key) -------------------------
async def google_trends(c: httpx.AsyncClient, ctx: dict) -> SourceResult:
    geo = ctx.get("country", "IN")
    try:
        r = await c.get("https://trends.google.com/trending/rss", params={"geo": geo})
        r.raise_for_status()
        root = ET.fromstring(r.content)
        ns = {"ht": "https://trends.google.com/trending/rss"}
        items = root.findall("./channel/item")
        out = []
        for i, it in enumerate(items):
            traffic = (it.findtext("ht:approx_traffic", default="", namespaces=ns) or "").replace(",", "")
            news = it.find("ht:news_item", ns)
            out.append(Signal(
                title=it.findtext("title", default="").strip(),
                source="google_trends", region=geo, weight=rank_weight(i, len(items)),
                url=(news.findtext("ht:news_item_url", default="", namespaces=ns) if news is not None else ""),
                meta={"traffic": traffic,
                      "headline": news.findtext("ht:news_item_title", default="", namespaces=ns) if news is not None else ""},
            ))
        return SourceResult("google_trends", True, out)
    except Exception as e:
        return SourceResult("google_trends", False, [], _err(e))


# --- Wikipedia most-read articles per language (Wikimedia REST, no key) ------------------
async def _wiki_one(c: httpx.AsyncClient, lang: str, country: str) -> list[Signal]:
    day = dt.date.today() - dt.timedelta(days=2)  # pageview data lands ~24-36h late
    url = (f"https://wikimedia.org/api/rest_v1/metrics/pageviews/top/{lang}.wikipedia/"
           f"all-access/{day:%Y/%m/%d}")
    r = await c.get(url)
    r.raise_for_status()
    arts = [a for a in r.json()["items"][0]["articles"]
            if not WIKI_SKIP.search(a["article"]) and not ADULT.search(a["article"])][:25]
    top = arts[0]["views"] if arts else 1
    return [Signal(
        title=a["article"].replace("_", " "), source="wikipedia", region=country,
        weight=round(a["views"] / top, 3), language=lang,
        url=f"https://{lang}.wikipedia.org/wiki/{a['article']}", meta={"views": a["views"]},
    ) for a in arts]


async def wikipedia(c: httpx.AsyncClient, ctx: dict) -> SourceResult:
    langs = ctx.get("wiki") or ["en"]
    res = await asyncio.gather(*[_wiki_one(c, l, ctx.get("country", "IN")) for l in langs],
                               return_exceptions=True)
    sigs, errs = [], []
    for lang, r in zip(langs, res):
        (errs.append(f"{lang}: {r}") if isinstance(r, Exception) else sigs.extend(r))
    return SourceResult("wikipedia", bool(sigs), sigs, "; ".join(errs)[:200])


# --- GDELT DOC 2.0: global news, 65 languages, with tone (no key) ------------------------
_gdelt_lock = asyncio.Lock()
_gdelt_last = [0.0]


async def gdelt(c: httpx.AsyncClient, ctx: dict) -> SourceResult:
    country = ctx.get("country", "IN")
    gdelt_cc = {"IN": "IN", "US": "US", "GB": "UK", "AE": "AE", "ID": "ID", "JP": "JA", "BR": "BR"}.get(country, country)
    q = ctx.get("query") or "(culture OR festival OR viral OR trend OR youth)"
    params = {"query": f"{q} sourcecountry:{gdelt_cc}", "mode": "artlist", "format": "json",
              "maxrecords": "40", "timespan": "3d", "sort": "hybridrel"}
    try:
        for attempt in range(2):
            async with _gdelt_lock:  # GDELT allows one request per 5 seconds
                wait = 5.5 - (time.monotonic() - _gdelt_last[0])
                if wait > 0:
                    await asyncio.sleep(wait)
                r = await c.get("https://api.gdeltproject.org/api/v2/doc/doc", params=params, timeout=30)
                _gdelt_last[0] = time.monotonic()
            if r.status_code == 200 and r.text.strip().startswith("{"):
                break
        else:
            return SourceResult("gdelt", False, [], f"HTTP {r.status_code}: {r.text[:120] or 'empty body'}")
        arts = r.json().get("articles", [])
        return SourceResult("gdelt", True, [Signal(
            title=a.get("title", ""), source="gdelt", region=country, weight=rank_weight(i, len(arts)),
            url=a.get("url", ""), language=a.get("language", ""),
            meta={"domain": a.get("domain"), "seen": a.get("seendate")},
        ) for i, a in enumerate(arts)])
    except Exception as e:
        return SourceResult("gdelt", False, [], _err(e))


# --- Reddit via free OAuth "script" app (anonymous JSON is blocked) ----------------------
async def reddit(c: httpx.AsyncClient, ctx: dict) -> SourceResult:
    if not (config.REDDIT_CLIENT_ID and config.REDDIT_CLIENT_SECRET):
        return SourceResult("reddit", False, [], "set REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET", needs_key=True)
    try:
        tok = await c.post("https://www.reddit.com/api/v1/access_token",
                           data={"grant_type": "client_credentials"},
                           auth=(config.REDDIT_CLIENT_ID, config.REDDIT_CLIENT_SECRET))
        tok.raise_for_status()
        auth = {"Authorization": f"Bearer {tok.json()['access_token']}"}
    except Exception as e:
        return SourceResult("reddit", False, [], f"oauth: {str(e)[:150]}")
    subs = ctx.get("subreddits") or ["india"]
    sigs, errs = [], []
    for sub in subs[:4]:
        try:
            r = await c.get(f"https://oauth.reddit.com/r/{sub}/hot", headers=auth,
                            params={"limit": 20, "raw_json": 1})
            r.raise_for_status()
            posts = [p["data"] for p in r.json()["data"]["children"] if not p["data"].get("stickied")]
            top = max((p["score"] for p in posts), default=1) or 1
            sigs += [Signal(
                title=p["title"], source="reddit", region=ctx.get("country", "IN"),
                weight=round(min(p["score"] / top, 1), 3), url="https://reddit.com" + p["permalink"],
                meta={"sub": sub, "score": p["score"], "comments": p["num_comments"]},
            ) for p in posts]
        except Exception as e:
            errs.append(f"r/{sub}: {str(e)[:80]}")
    return SourceResult("reddit", bool(sigs), sigs, "; ".join(errs)[:200])


# --- Hacker News (Firebase API, no key) -- global tech-culture pulse -----------------------
async def hackernews(c: httpx.AsyncClient, ctx: dict) -> SourceResult:
    try:
        ids = (await c.get("https://hacker-news.firebaseio.com/v0/topstories.json")).json()[:20]
        items = await asyncio.gather(*[c.get(f"https://hacker-news.firebaseio.com/v0/item/{i}.json") for i in ids])
        data = [x.json() for x in items if x.status_code == 200]
        return SourceResult("hackernews", True, [Signal(
            title=d.get("title", ""), source="hackernews", region="GLOBAL",
            weight=rank_weight(i, len(data)), url=d.get("url") or f"https://news.ycombinator.com/item?id={d['id']}",
            meta={"score": d.get("score")},
        ) for i, d in enumerate(data)])
    except Exception as e:
        return SourceResult("hackernews", False, [], _err(e))


# --- Mastodon trending hashtags (public, no key) ----------------------------------------
async def mastodon(c: httpx.AsyncClient, ctx: dict) -> SourceResult:
    try:
        r = await c.get("https://mastodon.social/api/v1/trends/tags", params={"limit": 20})
        r.raise_for_status()
        tags = r.json()
        return SourceResult("mastodon", True, [Signal(
            title="#" + t["name"], source="mastodon", region="GLOBAL", weight=rank_weight(i, len(tags)),
            url=t.get("url", ""),
            meta={"uses_today": int(t["history"][0]["uses"]) if t.get("history") else 0},
        ) for i, t in enumerate(tags)])
    except Exception as e:
        return SourceResult("mastodon", False, [], _err(e))


# --- Bluesky trending topics (public AppView, no key) ------------------------------------
async def bluesky(c: httpx.AsyncClient, ctx: dict) -> SourceResult:
    try:
        r = await c.get("https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrendingTopics", params={"limit": 20})
        r.raise_for_status()
        topics = r.json().get("topics", [])
        return SourceResult("bluesky", True, [Signal(
            title=t.get("displayName") or t.get("topic", ""), source="bluesky", region="GLOBAL",
            weight=rank_weight(i, len(topics)), url="https://bsky.app" + t.get("link", ""),
        ) for i, t in enumerate(topics)])
    except Exception as e:
        return SourceResult("bluesky", False, [], _err(e))


# --- YouTube most-popular chart by country (free key: 10k units/day) ----------------------
async def youtube(c: httpx.AsyncClient, ctx: dict) -> SourceResult:
    if not config.YOUTUBE_API_KEY:
        return SourceResult("youtube", False, [], "set YOUTUBE_API_KEY", needs_key=True)
    try:
        r = await c.get("https://www.googleapis.com/youtube/v3/videos", params={
            "part": "snippet,statistics", "chart": "mostPopular", "maxResults": 25,
            "regionCode": ctx.get("country", "IN"), "key": config.YOUTUBE_API_KEY})
        r.raise_for_status()
        vids = r.json().get("items", [])
        return SourceResult("youtube", True, [Signal(
            title=v["snippet"]["title"], source="youtube", region=ctx.get("country", "IN"),
            weight=rank_weight(i, len(vids)), url=f"https://youtu.be/{v['id']}",
            language=v["snippet"].get("defaultAudioLanguage", ""),
            meta={"channel": v["snippet"]["channelTitle"], "views": v["statistics"].get("viewCount"),
                  "tags": v["snippet"].get("tags", [])[:8]},
        ) for i, v in enumerate(vids)])
    except Exception as e:
        return SourceResult("youtube", False, [], _err(e))


# --- Open-Meteo: weather context per city (no key) ---------------------------------------
async def weather(c: httpx.AsyncClient, lat: float, lon: float) -> dict:
    try:
        r = await c.get("https://api.open-meteo.com/v1/forecast", params={
            "latitude": lat, "longitude": lon, "current": "temperature_2m,precipitation,weather_code",
            "daily": "temperature_2m_max,precipitation_sum", "forecast_days": 7, "timezone": "auto"})
        r.raise_for_status()
        return r.json()
    except Exception as e:
        return {"error": _err(e)}


# --- Nager.Date public holidays (no key; ~100 countries, India not covered) --------------
async def public_holidays(c: httpx.AsyncClient, country: str, year: int) -> list[dict]:
    try:
        r = await c.get(f"https://date.nager.at/api/v3/PublicHolidays/{year}/{country}")
        if r.status_code != 200 or not r.content:
            return []
        return [{"date": h["date"], "name": h["localName"] if h["localName"] == h["name"] else f"{h['name']}",
                 "source": "nager"} for h in r.json()]
    except Exception:
        return []


# --- Calendarific holidays incl. Indian regional festivals (free key: 500 req/mo) --------
async def calendarific(c: httpx.AsyncClient, country: str, year: int) -> list[dict]:
    if not config.CALENDARIFIC_API_KEY:
        return []
    try:
        r = await c.get("https://calendarific.com/api/v2/holidays", params={
            "api_key": config.CALENDARIFIC_API_KEY, "country": country, "year": year})
        r.raise_for_status()
        return [{"date": h["date"]["iso"][:10], "name": h["name"], "source": "calendarific",
                 "states": h.get("states") if isinstance(h.get("states"), str) else
                 [s.get("abbrev") for s in (h.get("states") or [])]}
                for h in r.json()["response"]["holidays"]]
    except Exception:
        return []


SIGNAL_SOURCES = {
    "google_trends": google_trends,
    "wikipedia": wikipedia,
    "gdelt": gdelt,
    "reddit": reddit,
    "hackernews": hackernews,
    "mastodon": mastodon,
    "bluesky": bluesky,
    "youtube": youtube,
}

# How much each source counts toward a trend score. Search + attention data is the most
# direct behavioural signal; global tech/fediverse feeds are context, not mass-market.
SOURCE_WEIGHTS = {
    "google_trends": 1.0, "youtube": 0.9, "wikipedia": 0.75, "reddit": 0.6,
    "gdelt": 0.55, "bluesky": 0.35, "mastodon": 0.25, "hackernews": 0.25,
}
