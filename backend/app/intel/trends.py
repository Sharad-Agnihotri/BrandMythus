"""The trend engine: what India is sharing right now, each item proven before it is shown.

  collect   X India (two independent trackers: hours, position, post counts), YouTube India, songs (two charts), memes,
            searches across India and its big states, plus what the viral desks of Indian publishers are writing up.
  evidence  about 25 publisher feeds become one local index of the last two days. A trend is explained only by stories
            that really mention it, never by the first search result.
  prove     the same thing seen in several places is merged; unexplained, unsafe, stale, evergreen and organised items go.
  rank      heat = position, volume and how long it has lasted + independent proof + how fresh it is. Every check is
            logged, so an item can be called new, rising, steady or fading from its own history.

Every request obeys robots.txt. A source that breaks is skipped: its last good answer is used for up to three hours."""
import asyncio
import datetime as dt
import email.utils
import hashlib
import html
import json
import re
import time
import urllib.parse
import urllib.robotparser
import xml.etree.ElementTree as ET

import httpx

from .. import store
from . import web

UA = "BrandMythus/1.0 (+https://nukkad.embarko.app; trend reader; respects robots.txt)"
TTL = 1200
FRESH_HOURS = 48
HT = {"ht": "https://trends.google.com/trending/rss"}

# ------------------------------------------------------------------ what a brand must never touch
UNSAFE = re.compile(
    r"\b(election\w*|polls?|bjp|congress|aap|tmc|dmk|aiadmk|shiv ?sena|ncp|rss|intuc|cpi|modi|rahul gandhi|kejriwal|yogi|mamata|fadnavis|amit shah|"
    r"minister\w*|chief minister|parliament|lok sabha|rajya sabha|assembly|cabinet|governor|president|prime minister|mla|mlas|mp|mps|cm|pm|collector|"
    r"party worker|rally|protest\w*|bandh|strike|lathi|resign\w*|scheme|yojana|reservation|caste|dalit|brahmin|"
    r"temple|mosque|church|gurdwara|hindu\w*|muslim\w*|christian\w*|sikh|islam\w*|religio\w*|communal|god|goddess|deity|bhagwan|mandir|masjid|hanuman|"
    r"krishna|shiva|sivan|murugan|ayyappa|ram mandir|ramayan\w*|mahabharat\w*|mytholog\w*|allah|jesus|aarti|bhajan|chalisa|mantra|devotional|bhakti|kirtan|"
    r"satsang|sundarkand|sundara ?kanda|swami|guru ji|guruji|maharaj|sant|ekadashi|stotra\w*|namaz|quran|naat|"
    r"court|hc|sc|verdict|judge|bail|fir|cbi|ed raid|police|cop|cops|arrest\w*|jail|army|soldier\w*|pakistan|china border|border|bomb|missile|war|airstrike|"
    r"harass\w*|molest\w*|obscen\w*|nude|porn\w*|sex|sexual\w*|scam|fraud|extort\w*|kidnap\w*|abduct\w*|hostage|assault\w*|stab\w*|shoot(?:ing|s)?|shot dead|"
    r"horror|beat(?:en|s)? up|thrash\w*|slap(?:s|ped)?|lynch\w*|acid|dowry|stampede|collapse\w*|blast|landslide|cyclone|outbreak|virus|cancer|tumou?r|"
    r"heart attack|stroke|hospital\w*|icu|funeral|obituary|passes away|demise|rip|suicid\w*|drug bust|narcotic\w*|satta|matka|betting|casino|lottery|"
    r"fssai|recall(?:s|ed)?|contaminat\w*|adulterat\w*|substandard|lawsuit|sues?|sued|layoffs?|fined|penalty on|raid(?:s|ed)?|complaint\w*|"
    r"shame on|cheater|boycott\w*|exposed?|justice for|hang|traitor|abuse\w*|slur|casteis\w*|racis\w*|affair|divorce|cheating)\b", re.I)
UNSAFE_HI = re.compile("चुनाव|भाजपा|बीजेपी|कांग्रेस|मंत्री|विधायक|सांसद|सरकार|नेता|राजनीति|हत्या|मौत|हादसा|दुष्कर्म|बलात्कार|गिरफ्तार|पुलिस|आरती|भजन|"
                       "चालीसा|सुंदरकांड|मंदिर|मस्जिद|भगवान|हिंदू|मुस्लिम|धर्म|जाति|अदालत|कोर्ट|हमला|धमाका|निधन|आत्महत्या|जिला प्रमुख|पंचायत चुनाव|पाठ|मंत्र|पूजा|सैंपल|मिलावट|शिकायत|जुर्माना|छापा|बाहुबली|माफिया|गैंग|युवती|अगवा|बंधक|अपहरण|मारपीट|चाकू|गोली|शव|लाश|पीड़ित|आरोपी|रेप|अपराध|दुर्घटना")
# always searched, never a moment
EVERGREEN = re.compile(r"\b(horoscope|rashifal|panchang|zodiac|gold (rate|price)|silver (rate|price)|petrol price|share price|stock price|sensex|nifty|ipo gmp|"
                       r"weather|aqi|result\w*|admit card|answer key|recruitment|vacancy|syllabus|exam date|bank holiday|holiday today|lottery|live score|scorecard|"
                       r"today match|wordle|quordle|connections hint|sarkari|login|portal|download|pdf|epfo|aadhaar|pan card|kbc question|free fire|redeem code|forex|inflation|tariffs?|treasury|fed rate|dow jones|pce|cpi data|bond yields?|market cap|quarterly|earnings)\b", re.I)
ORGANISED = re.compile(r"^#?(hbd|happy ?birthday|we ?want|we ?stand|stand ?with|justice|shame|boycott|unites?|jai|vote|save)|"
                       r"(unites|zindabad|birthday|\d{2,}(th|st|nd|rd)?(days|years)|fc$|fans?$)", re.I)
VIRAL = re.compile(r"\b(goes? viral|went viral|viral|memes?|netizens?|internet (is|reacts?|says?|can't|loves?|divided|celebrates?|calls?)|the internet|reels?|"
                   r"on instagram|insta|social media users?|social media (reacts?|is|loves?)|trend (of|called)|new trend|silly trend|reddit\w*|hook step|"
                   r"wins? (hearts|the internet)|leaves? internet|sparks? (memes|debate online)|desi (girl|man|woman|mom|dad|couple))\b", re.I)
NOT_VIRAL = re.compile(r"\b(mandate|bags|appoints?|appointed|agency|marketing|ceo|ceos|ad campaign|psychology|study|how to|tips|explained by|horoscope|ipo|funding|"
                       r"launch(es|ed) campaign|chief|inappropriate|nvidia|earnings|quiz|optical illusion|brain teaser|iq test|personality test)\b", re.I)
GENERIC = set("""official trailer teaser video song songs full movie film new latest live lyrical lyric audio hindi tamil telugu punjabi bhojpuri haryanvi malayalam
kannada bengali marathi gujarati english part episode season first look promo motion poster music shorts short viral trending today india indian 2025 2026 2027 day
days year years best top watch final feat ft the and for with from that this you your our are was has have who why how what when where will can not but all out get
more one two into over after before amid says said say its his her they them their it on in of to a an is at by as be or vs""".split())


def safe(text: str) -> bool:
    return not (web.SENSITIVE.search(text) or UNSAFE.search(text) or UNSAFE_HI.search(text))


def readable(text: str) -> bool:
    """Scripts the safety filter can read; anything else might hide something it can't see."""
    letters = [ch for ch in text if ch.isalpha()]
    return bool(letters) and sum(ch < "\u0250" or "\u0900" <= ch <= "\u097f" for ch in letters) / len(letters) > 0.6


def words(text: str) -> list[str]:
    text = re.sub(r"([a-z])([A-Z])|([A-Za-z])(\d)", lambda m: f"{m[1] or m[3]} {m[2] or m[4]}", text.replace("#", " ").replace("_", " "))
    return [w for w in re.findall(r"[\wऀ-ॿ]+", text.lower().replace("'s ", " ").replace("’s ", " ")) if w not in GENERIC and len(w) > 1]


def key(text: str) -> str:
    return " ".join(sorted(set(words(text)))) or text.strip().lower()


# ------------------------------------------------------------------ polite fetching
_robots: dict[str, tuple[float, urllib.robotparser.RobotFileParser | None]] = {}


async def allowed(c: httpx.AsyncClient, url: str) -> bool:
    u = urllib.parse.urlsplit(url)
    base = f"{u.scheme}://{u.netloc}"
    at, p = _robots.get(base, (0, None))
    if time.time() - at > 86400:
        p = urllib.robotparser.RobotFileParser()
        try:
            r = await c.get(base + "/robots.txt")
            if r.status_code >= 500:
                p = None
            else:
                p.parse(r.text.splitlines() if r.status_code == 200 and "<html" not in r.text[:300].lower() else [])
        except Exception:
            p = None
        _robots[base] = (time.time() if p else time.time() - 85800, p)  # couldn't ask: try again in ten minutes
    return bool(p) and p.can_fetch("BrandMythus", url)


async def get(c: httpx.AsyncClient, url: str) -> httpx.Response:
    if not await allowed(c, url):
        raise PermissionError("the site asks readers to stay out")
    for attempt in range(2):
        try:
            r = await c.get(url)
            if r.status_code < 500 and r.status_code != 429:
                break
        except httpx.TransportError:
            if attempt:
                raise
        await asyncio.sleep(1.5)
    r.raise_for_status()
    return r


def _num(text: str) -> int:
    m = re.match(r"\s*([\d.,]+)\s*([KkMmLl]?)", str(text or ""))
    if not m or not m[1].strip(".,"):
        return 0
    return int(float(m[1].replace(",", "")) * {"k": 1e3, "m": 1e6, "l": 1e5}.get(m[2].lower(), 1))


def _short(n: int) -> str:
    return f"{n / 1e6:.1f}M".replace(".0M", "M") if n >= 1e6 else f"{n / 1e3:.0f}K" if n >= 1000 else str(n)


# ------------------------------------------------------------------ sources
async def src_x(c) -> list[dict]:
    """Hourly lists of the last day: position now, hours on the list, post counts."""
    t = (await get(c, "https://trends24.in/india/")).text
    hours, best, rows = {}, {}, []
    for h, block in enumerate(re.findall(r"<ol class=trend-card__list>(.*?)</ol>", t, re.S)):
        for pos, (name, count) in enumerate(re.findall(r"class=trend-link>([^<]+)</a>(?:<span class=tweet-count data-count=\"?(\d*)\"?)?", block)):
            name = html.unescape(name).strip()
            k = name.lower()
            hours[k] = hours.get(k, 0) + 1
            best[k] = max(best.get(k, 0), int(count or 0))
            if h == 0:
                rows.append((name, pos))
            elif h == 3:
                best.setdefault("pos:" + k, pos)
    return [{"term": n, "rank": p, "hours": hours[n.lower()], "posts": best[n.lower()], "was": best.get("pos:" + n.lower())} for n, p in rows]


async def src_x2(c) -> list[dict]:
    """The second, independent X tracker."""
    t = (await get(c, "https://getdaytrends.com/india/")).text
    out = []
    for m in re.finditer(r'class="pos">(\d+)</th><td class="main"><a[^>]*>([^<]+)</a>(?:<div class="desc"><span[^>]*>([^<]*)</span>)?', t):
        out.append({"term": html.unescape(m[2]).strip(), "rank": int(m[1]) - 1, "posts": _num(m[3])})
    return out


async def src_youtube(c) -> list[dict]:
    t = (await get(c, "https://kworb.net/youtube/trending/in.html")).text
    rows = re.findall(r'<td>(\d+)</td><td>([^<]*)</td><td class="text"><div><a href="https://youtu\.be/([\w-]{11})"[^>]*>([^<]+)</a>', t)
    return [{"term": html.unescape(title).strip(), "rank": int(p) - 1, "move": mv.strip(), "id": vid} for p, mv, vid, title in rows[:60]]


async def src_songs(c) -> list[dict]:
    t = (await get(c, "https://kworb.net/spotify/country/in_daily.html")).text
    out = []
    for row in re.findall(r"<tr><td class=\"np\">(\d+)</td>\s*<td class=\"np\">([^<]*)</td>\s*<td class=\"text mp\"><div>(.*?)</div></td>\s*<td>(\d+)</td>", re.sub(r"\n\s*", "", t), re.S)[:50]:
        artists = re.findall(r'artist/[^"]+">([^<]+)<', row[2])
        song = re.search(r'track/[^"]+">([^<]+)<', row[2])
        if song and artists:
            out.append({"song": html.unescape(re.sub(r"\s*[\[(].*", "", song[1])).strip(), "artist": html.unescape(artists[0]), "rank": int(row[0]) - 1, "move": row[1].strip(), "days": int(row[3])})
    return out


async def src_songs2(c) -> list[dict]:
    d = (await get(c, "https://itunes.apple.com/in/rss/topsongs/limit=50/json")).json()["feed"]["entry"]
    return [{"song": re.sub(r"\s*[\[(].*", "", e["im:name"]["label"]).strip(), "artist": e["im:artist"]["label"], "rank": i} for i, e in enumerate(d)]


async def src_memes(c) -> list[dict]:
    t = (await get(c, "https://knowyourmeme.com/memes/popular")).text
    part = t[t.find("Popular right now"):][:30000]
    out, seen = [], set()
    for path, inner in re.findall(r'<a[^>]+href="(/memes/[a-z0-9-]+)"[^>]*>(.*?)</a>', part, re.S):
        h3 = re.search(r'<h3 class="title">(.*?)</h3>', inner, re.S)
        name = " ".join(html.unescape(re.sub(r"<[^>]+>", " ", h3[1])).split()) if h3 else ""
        if name and path not in seen:
            seen.add(path)
            img = re.findall(r'(?:data-src|src)="(https://i\.kym-cdn\.com[^"]+)"', inner)
            out.append({"term": re.sub(r"\s*[^\w\s/'!?.,&-]+$", "", name).strip(), "rank": len(out), "picture": img[0] if img else "", "page": "https://knowyourmeme.com" + path})
    out = out[:12]

    async def about(m):  # what the meme actually is, in the encyclopedia's own words
        try:
            p = (await get(c, m["page"])).text
            d = re.search(r"<meta[^>]+name=['\"]description['\"][^>]+content=(['\"])(.*?)\1\s*/?>", p, re.S)
            m["about"] = html.unescape(d[2]).strip() if d else ""
        except Exception:
            m["about"] = ""
    await asyncio.gather(*[about(m) for m in out[:8]])
    r = await get(c, "https://knowyourmeme.com/newsfeed.rss")
    for it in ET.fromstring(r.content).iter("item"):
        title, ts = html.unescape(it.findtext("title") or ""), _ts(it.findtext("pubDate"))
        if not re.search(r"\bmemes?\b|memesphere|viral", title, re.I) or time.time() - ts > 72 * 3600:
            continue
        name = re.search(r"['‘\"“]([^'’\"”]{3,50})['’\"”]", title)
        desc = it.findtext("description") or ""
        img = re.search(r'src="(https://i\.kym-cdn\.com[^"]+)"', desc)
        out.append({"term": name[1] if name else title[:80], "rank": len(out), "picture": img[1] if img else "", "about": _plain(desc), "ts": ts})
    return out


GEOS = {"IN": "India", "IN-MH": "Maharashtra", "IN-DL": "Delhi", "IN-KA": "Karnataka", "IN-TN": "Tamil Nadu", "IN-WB": "West Bengal", "IN-TG": "Telangana",
        "IN-UP": "Uttar Pradesh", "IN-GJ": "Gujarat", "IN-KL": "Kerala"}


async def src_search(c) -> list[dict]:
    async def one(geo):
        root = ET.fromstring((await get(c, f"https://trends.google.com/trending/rss?geo={geo}")).content)
        out = []
        for i, it in enumerate(root.iter("item")):
            out.append({"term": (it.findtext("title") or "").strip(), "rank": i, "geo": geo, "volume": _num((it.findtext("ht:approx_traffic", namespaces=HT) or "").rstrip("+")),
                        "ts": _ts(it.findtext("pubDate")), "news": [{"title": html.unescape(n.findtext("ht:news_item_title", namespaces=HT) or ""),
                        "url": n.findtext("ht:news_item_url", namespaces=HT) or "", "source": n.findtext("ht:news_item_source", namespaces=HT) or ""}
                        for n in it.findall("ht:news_item", HT)][:3]})
        return out
    got = await asyncio.gather(*[one(g) for g in GEOS], return_exceptions=True)
    rows = [x for g in got if not isinstance(g, Exception) for x in g]
    merged: dict[str, dict] = {}
    for x in rows:
        m = merged.setdefault(key(x["term"]), {**x, "geos": [], "volume": 0})
        m["geos"].append(x["geo"])
        m["volume"] = max(m["volume"], x["volume"])
        m["news"] = m["news"] or x["news"]
        m["rank"] = min(m["rank"], x["rank"])
    if not merged:
        raise RuntimeError("no searches")
    return list(merged.values())


async def src_wiki(c) -> list[dict]:
    """What people in India read most yesterday: corroboration only."""
    for back in (1, 2):
        d = dt.date.today() - dt.timedelta(days=back)
        try:
            j = (await get(c, f"https://wikimedia.org/api/rest_v1/metrics/pageviews/top-per-country/IN/all-access/{d:%Y/%m/%d}")).json()
            return [{"term": a["article"].replace("_", " "), "rank": a["rank"]} for a in j["items"][0]["articles"] if ":" not in a["article"][:9] and a["article"] != "Main_Page"][:300]
        except httpx.HTTPStatusError:
            continue
    return []


# publisher feeds: (name, url, is it a viral / social desk)
FEEDS = [
    ("NDTV", "https://feeds.feedburner.com/ndtvnews-offbeat-news", 1), ("NDTV", "https://feeds.feedburner.com/ndtvmovies-latest", 0),
    ("NDTV Sports", "https://feeds.feedburner.com/ndtvsports-latest", 0), ("Indian Express", "https://indianexpress.com/section/trending/feed/", 1),
    ("Indian Express", "https://indianexpress.com/section/entertainment/feed/", 0), ("Indian Express", "https://indianexpress.com/section/sports/feed/", 0),
    ("Indian Express", "https://indianexpress.com/section/technology/feed/", 0), ("Indian Express", "https://indianexpress.com/section/india/feed/", 0),
    ("Hindustan Times", "https://www.hindustantimes.com/feeds/rss/trending/rssfeed.xml", 1), ("Hindustan Times", "https://www.hindustantimes.com/feeds/rss/entertainment/rssfeed.xml", 0),
    ("Hindustan Times", "https://www.hindustantimes.com/feeds/rss/cricket/rssfeed.xml", 0), ("Hindustan Times", "https://www.hindustantimes.com/feeds/rss/india-news/rssfeed.xml", 0),
    ("Times of India", "https://timesofindia.indiatimes.com/rssfeeds/2886704.cms", 1), ("Times of India", "https://timesofindia.indiatimes.com/rssfeeds/1081479906.cms", 0),
    ("Times of India", "https://timesofindia.indiatimes.com/rssfeeds/4719148.cms", 0), ("Times of India", "https://timesofindia.indiatimes.com/rssfeedstopstories.cms", 0),
    ("India Today", "https://www.indiatoday.in/rss/home", 0), ("The Hindu", "https://www.thehindu.com/entertainment/feeder/default.rss", 0),
    ("The Hindu", "https://www.thehindu.com/sport/feeder/default.rss", 0), ("The Hindu", "https://www.thehindu.com/news/national/feeder/default.rss", 0),
    ("Mint", "https://www.livemint.com/rss/news", 0), ("Aaj Tak", "https://www.aajtak.in/rssfeeds/?id=home", 0), ("Dainik Bhaskar", "https://www.bhaskar.com/rss-v1--category-1061.xml", 0),
    ("Amar Ujala", "https://www.amarujala.com/rss/breaking-news.xml", 0), ("Social Samosa", "https://www.socialsamosa.com/rss", 0), ("afaqs!", "https://www.afaqs.com/rss", 0),
    ("Gadgets 360", "https://feeds.feedburner.com/gadgets360-latest", 0), ("Bollywood Hungama", "https://www.bollywoodhungama.com/rss/news.xml", 0),
    ("123telugu", "https://www.123telugu.com/feed", 0), ("Oneindia", "https://www.oneindia.com/rss/feeds/oneindia-fb.xml", 0), ("Daily Dot", "https://www.dailydot.com/feed/", 0),
]


def _ts(text: str | None) -> float:
    text = (text or "").strip()
    for f in (email.utils.parsedate_to_datetime, dt.datetime.fromisoformat):
        try:
            d = f(text)
            return min((d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)).timestamp(), time.time())
        except (ValueError, TypeError, IndexError):
            continue
    return 0.0


def _plain(text: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", html.unescape(text or "")))).strip()


async def src_stories(c) -> list[dict]:
    async def one(name, url, viral):
        r = await get(c, url)
        out = []
        for it in ET.fromstring(r.content).iter("item"):
            ts, title = _ts(it.findtext("pubDate")), _plain(it.findtext("title"))
            if title and time.time() - ts < FRESH_HOURS * 3600:
                out.append({"title": title[:220], "desc": _plain(it.findtext("description"))[:320], "url": (it.findtext("link") or "").strip().split("#")[0], "source": name, "ts": ts, "viral": viral})
        return out
    got = await asyncio.gather(*[one(*f) for f in FEEDS], return_exceptions=True)
    out, seen = [], set()
    for g in got:
        for x in g if not isinstance(g, Exception) else []:
            k = x["title"].lower()
            if k not in seen:
                seen.add(k)
                out.append(x)
    if len(out) < 60:
        raise RuntimeError("too few stories")
    return out


SOURCES = {"x": (src_x, 10), "x2": (src_x2, 10), "youtube": (src_youtube, 10), "songs": (src_songs, 10), "songs2": (src_songs2, 10), "memes": (src_memes, 2),
           "search": (src_search, 5), "stories": (src_stories, 60), "wiki": (src_wiki, 0)}


async def _fetch(name: str, c: httpx.AsyncClient) -> list[dict]:
    fn, least = SOURCES[name]
    try:
        rows = await asyncio.wait_for(fn(c), 45)
        if len(rows) < least:
            raise RuntimeError(f"only {len(rows)} rows: the page may have changed")
        store.cache_set(f"tsrc:{name}", rows)
        health[name] = {"ok": True, "rows": len(rows), "at": time.time()}
        return rows
    except Exception as e:
        health[name] = {"ok": False, "error": f"{type(e).__name__}: {str(e)[:120]}", "at": time.time()}
        return store.cache_get(f"tsrc:{name}", 3 * 3600) or []


health: dict[str, dict] = {}  # for the log and tests, never sent to the site


# ------------------------------------------------------------------ evidence
class Index:
    """Every story of the last two days, searchable by the words it really contains."""

    def __init__(self, stories: list[dict]):
        self.rows = stories
        self.sets = [(set(words(s["title"])), set(words(s["title"] + " " + s["desc"]))) for s in stories]
        self.df: dict[str, int] = {}
        for _, full in self.sets:
            for w in full:
                self.df[w] = self.df.get(w, 0) + 1

    def rare(self, w: str) -> bool:
        return len(w) >= 4 and self.df.get(w, 0) <= max(6, len(self.rows) // 120)

    def find(self, term: str, limit: int = 4) -> list[dict]:
        ws = list(dict.fromkeys(words(term)))[:8]
        if not ws:
            return []
        hits = []
        for s, (title, full) in zip(self.rows, self.sets):
            got = [w for w in ws if w in full]
            in_title = sum(w in title for w in got)
            if len(ws) == 1:
                ok = in_title == 1 and (self.rare(ws[0]) or len(ws[0]) >= 7)
            elif len(ws) <= 3:
                ok = len(got) == len(ws) and in_title >= 1
            else:
                ok = len(got) >= max(3, round(len(ws) * 0.6)) and in_title >= 2 and any(self.rare(w) for w in got)
            if ok:
                hits.append((len(got) + in_title, s["ts"], s))
        hits.sort(key=lambda h: (-h[0], -h[1]))
        return [h[2] for h in hits[:limit]]


def _clean_title(t: str) -> str:
    """A video title without the hashtags, credits and shouting."""
    t = re.sub(r"#\w+", " ", t)
    part = next((p for p in re.split(r"\s*[|｜•]\s*| - Official| \(Official", t) if len(words(p)) >= 2 or any(len(w) >= 5 for w in words(p))), t)
    part = re.sub(r"\s+", " ", re.sub(r"[^\w\s:'’&!?.,ऀ-ॿ஀-௿ఀ-౿ঀ-৿()-]", " ", part)).strip(" -:")
    return re.sub(r"\s*-?\s*\b(8K|4K|HD|Lyrical|Full)?\s*(Video|Lyric|Audio)( Song)?\s*$", "", part, flags=re.I).strip(" -:")[:90]


def _same(a: str, b: str, ix: Index) -> bool:
    wa, wb = set(words(a)), set(words(b))
    both = wa & wb
    if not both:
        return False
    return len(both) >= 2 and len(both) / min(len(wa), len(wb)) >= 0.5 or (len(both) == 1 and min(len(wa), len(wb)) == 1 and ix.rare(next(iter(both))))


LABELS = {"reel": "Going viral on Instagram & Reels", "x": "Trending on X (Twitter) India", "youtube": "Viral on YouTube India", "meme": "Memes going around",
          "song": "Songs India has on repeat", "search": "What India is searching"}


def build(raw: dict) -> list[dict]:
    """Raw source rows -> proven, merged, ranked items (no AI)."""
    now = time.time()
    stories = raw.get("stories") or []
    ix = Index(stories + [{"title": n["title"], "desc": "", "url": n["url"], "source": n["source"], "ts": now, "viral": 0} for s in raw.get("search") or [] for n in s["news"] if n["title"]])
    items: list[dict] = []

    def add(kind, term, base, **more):
        item = {"kind": kind, "term": term.strip(), "base": base, "proof": more.pop("proof", 1), "stories": more.pop("stories", []), **more}
        for o in items:  # the same thing twice in one place makes one stronger item
            if o["kind"] == kind and (key(o["term"]) == key(term) or (kind in ("youtube", "reel") and _same(o["term"], term, ix))):
                o["copies"] = o.get("copies", 1) + 1
                o["stories"] = (o["stories"] + [s for s in item["stories"] if s["url"] not in {z["url"] for z in o["stories"]}])[:4]
                o["base"] = max(o["base"], base)
                return
        items.append(item)

    # X: on both trackers, or on one for at least three hours; explained by real stories
    x2 = {r["term"].lower(): r for r in raw.get("x2") or []}
    xs = list(raw.get("x") or [])
    xs += [{**r, "hours": 1} for k, r in x2.items() if k not in {a["term"].lower() for a in xs}]
    for r in xs[:60]:
        t, other = r["term"], x2.get(r["term"].lower())
        if not safe(t) or not readable(t) or EVERGREEN.search(t) or ORGANISED.search(t.replace(" ", "")) or t.count("_") >= 2:
            continue
        if not other and r.get("hours", 1) < 3:
            continue
        found = ix.find(t)
        if not found or any(not safe(s["title"] + " " + s["desc"]) for s in found[:3]):
            continue  # nobody can say what it is, or it's about something a brand must not touch
        posts = max(r.get("posts") or 0, (other or {}).get("posts") or 0)
        bits = [f"{_short(posts)} posts" if posts else "", f"{r['hours']}h on X" if r.get("hours", 0) > 1 else "new on X"]
        add("x", t, 55 - r["rank"] * 0.7 + min(r.get("hours", 1), 12) + (8 if posts > 20000 else 4 if posts else 0), proof=1 + bool(other), stories=found,
            traffic=" · ".join(b for b in bits if b), url="https://x.com/search?q=" + urllib.parse.quote(t), up=r.get("was") is not None and r["rank"] < r["was"] - 4)

    for r in raw.get("youtube") or []:
        t = _clean_title(r["term"])
        if not words(t) or not readable(t) or not safe(r["term"]) or EVERGREEN.search(t) or re.search(r"\blive\b.*#|\bnonstop\b|\bjukebox\b|\bfull movie\b", r["term"], re.I):
            continue
        found = ix.find(t)
        if found and sum(not safe(s["title"]) for s in found) > len(found) / 2:
            continue
        found = [s for s in found if safe(s["title"])]
        add("youtube", t, 52 - r["rank"] * 0.6, stories=found, title=r["term"], traffic=f"#{r['rank'] + 1} on YouTube", url=f"https://youtu.be/{r['id']}",
            picture=f"https://i.ytimg.com/vi/{r['id']}/mqdefault.jpg", up=r["move"].startswith("+") and _num(r["move"][1:]) >= 5)

    s2 = {key(r["song"]): r for r in raw.get("songs2") or []}
    for r in (raw.get("songs") or [])[:40]:
        both = s2.get(key(r["song"]))
        fresh = r["days"] <= 45 or (r["days"] <= 200 and r["move"].startswith("+") and _num(r["move"][1:]) >= 4)
        if not safe(r["song"]) or not (fresh or (both and r["rank"] < 6)):
            continue
        add("song", f"{r['song']} – {r['artist']}", 50 - r["rank"] * 0.7 + (6 if r["days"] <= 14 else 0), proof=1 + bool(both), stories=ix.find(f"{r['song']} {r['artist']}"),
            about=f"A song by {r['artist']}, number {r['rank'] + 1} on India's daily streaming chart.", traffic=f"#{r['rank'] + 1} song · day {r['days']}",
            url="https://www.youtube.com/results?search_query=" + urllib.parse.quote(f"{r['song']} {r['artist']}"), up=r["move"].startswith("+"))

    for r in raw.get("memes") or []:
        if not safe(r["term"] + " " + r.get("about", "")[:200]):
            continue
        add("meme", r["term"], 48 - r["rank"] * 1.5, stories=ix.find(r["term"]), about=r.get("about", ""), traffic="meme format", picture=r.get("picture", ""),
            url="https://x.com/search?q=" + urllib.parse.quote(r["term"] + " meme"))

    for r in raw.get("search") or []:
        text = r["term"] + " " + " ".join(n["title"] for n in r["news"])
        if not safe(text) or not readable(text) or EVERGREEN.search(text) or (r["volume"] < 1000 and len(r["geos"]) < 3) or (r["ts"] and now - r["ts"] > 30 * 3600):
            continue
        where = [GEOS[g] for g in r["geos"] if g != "IN"]
        found = [{"title": n["title"], "desc": "", "url": n["url"], "source": n["source"], "ts": now} for n in r["news"] if n["title"]]
        add("search", r["term"], 40 - r["rank"] + min(r["volume"] / 2000, 18) + 2 * len(where), proof=1 + (len(r["geos"]) > 2), stories=(found + ix.find(r["term"], 2))[:4],
            traffic=f"{_short(r['volume'])}+ searches" + (f" · {', '.join(where[:2])}" if where and "IN" not in r["geos"] else ""),
            url="https://www.google.com/search?q=" + urllib.parse.quote(r["term"]))

    # what the viral desks are writing up (Instagram itself can't be read): the story says it went viral
    for s in stories:
        if not s["viral"] or now - s["ts"] > 36 * 3600 or NOT_VIRAL.search(s["title"]) or not VIRAL.search(s["title"] + " " + s["desc"][:200]) or not safe(s["title"] + " " + s["desc"]) or EVERGREEN.search(s["title"]):
            continue
        add("reel", re.sub(r"\s*[|–]\s*(Watch|Video|Trending|Viral).*$", "", s["title"], flags=re.I).strip(), 44 - (now - s["ts"]) / 3600 * 0.5, stories=[s], about=s["desc"],
            traffic=s["source"], url=s["url"])

    # proof: other places and publishers that have the same thing
    wiki = {key(w["term"]): w["rank"] for w in raw.get("wiki") or []}
    log = store.trend_history()
    for it in items:
        it["seen_on"] = sorted({o["kind"] for o in items if o is not it and o["kind"] != it["kind"] and _same(o["term"], it["term"], ix)})
        pubs = {s["source"] for s in it["stories"]}
        it["publishers"] = len(pubs)
        it["proof"] += len(it["seen_on"]) + min(2, max(0, len(pubs) - (1 if it["kind"] in ("reel", "search") else 0))) + (key(it["term"]) in wiki) + min(1, it.get("copies", 1) - 1)
        newest = max((s["ts"] for s in it["stories"]), default=now)
        it["heat"] = round(max(5, min(99, it["base"] + 7 * min(it["proof"] - 1, 5) + (4 if it.pop("up", False) else 0) - max(0, (now - newest) / 3600 - 24) * 0.5)))
        it["confirmed"] = it["proof"] >= 2
        k = f"{it['kind']}:{key(it['term'])}"
        it["id"] = hashlib.sha1(k.encode()).hexdigest()[:12]
        first, before = log.get(it["id"], (None, None))
        old = first and now - first > 5400
        it["status"] = ("rising" if it["heat"] >= before + 4 else "fading" if it["heat"] <= before - 6 else "steady") if old and before is not None else "new"
        it["label"], it["group"] = LABELS[it["kind"]], it["kind"]
        for f in ("base", "copies"):
            it.pop(f, None)
    items.sort(key=lambda i: -i["heat"])
    out, per = [], {}
    for it in items:
        per[it["kind"]] = per.get(it["kind"], 0) + 1
        if per[it["kind"]] <= 20:
            out.append(it)
    if not log:
        for it in out:
            it["status"] = ""  # the very first check has no history to compare with
    return out


_lock = asyncio.Lock()


async def board(force: bool = False) -> dict:
    """The proven board, at most 20 minutes old: {"items": [...], "updated": ts, "checked": number of raw rows and stories read}."""
    if not force and (hit := store.cache_get("trends:board", TTL)):
        return hit
    async with _lock:  # one collection at a time, whoever asks
        if not force and (hit := store.cache_get("trends:board", TTL)):
            return hit
        async with httpx.AsyncClient(timeout=httpx.Timeout(20, connect=8), follow_redirects=True, headers={"User-Agent": UA}, limits=httpx.Limits(max_connections=24)) as c:
            names = list(SOURCES)
            raw = dict(zip(names, await asyncio.gather(*[_fetch(n, c) for n in names])))
        items = await asyncio.to_thread(build, raw)
        out = {"items": items, "updated": time.time(), "checked": sum(len(v) for v in raw.values()), "stories": len(raw.get("stories") or [])}
        if items:
            store.trend_log({i["id"]: i["heat"] for i in items})
            store.cache_set("trends:board", out)
            store.cache_set("trends:pics", {**(store.cache_get("trends:pics", 2 * 86400) or {}), **{i["id"]: i["picture"] for i in items if "kym-cdn" in i.get("picture", "")}})
            return out
        return store.cache_get("trends:board", 12 * 3600) or out


async def read_story(url: str) -> str:
    """The article behind a trend: a plain read first, the browser-like reader when a page needs it. Empty if the site says no."""
    if not url.startswith("http"):
        return ""
    if hit := store.cache_get("story:" + url, 86400):
        return hit["t"]
    text = ""
    try:
        async with httpx.AsyncClient(timeout=12, follow_redirects=True, headers={"User-Agent": UA}) as c:
            if not await allowed(c, url):
                return ""
            r = await c.get(url)
            if r.status_code == 200:
                body = re.sub(r"<(script|style|noscript|aside|footer|nav|figure)\b.*?</\1>", " ", r.text, flags=re.S | re.I)
                text = " ".join(p for p in (_plain(p) for p in re.findall(r"<p\b[^>]*>(.*?)</p>", body, re.S | re.I)) if len(p) > 60)[:1600]
    except Exception:
        text = ""
    if len(text) < 200 and web.available():
        raw, _ = await web._obscura(url, "text", seconds=12)
        text = max(text, " ".join([l for l in web._clean_text(raw).splitlines() if len(l) > 60][:14])[:1600], key=len)
    store.cache_set("story:" + url, {"t": text})
    return text


_task = None


def start() -> None:
    """Keeps the board fresh while the app runs (no AI, so it costs nothing): the history is what makes "rising" honest."""
    global _task

    async def loop():
        while True:
            try:
                await board(force=True)
            except Exception as e:
                print("trends:", type(e).__name__, str(e)[:120])
            await asyncio.sleep(1500)
    if _task is None:
        _task = asyncio.create_task(loop())
