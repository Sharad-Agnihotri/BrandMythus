"""Free footage selection. All searches, license checks and cuts are scoped to one edit."""
import asyncio
import hashlib
import re
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from ..editor import media
from . import direction


# Translate visual language into searchable subjects. These are query expansions,
# never clip IDs, brand names or fixed timelines.
SUBJECTS = [
    (r"mist|fog", "mist forest"), (r"rain|dew|droplets?|raindrops?", "rain leaves"),
    (r"ripples?|raindrops?", "water drops"), (r"foliage|leaves|leaf", "wet leaves"),
    (r"bouquet|flowers?|petals?", "flowers"), (r"silk|satin", "silk"),
    (r"stopwatch|timer", "stopwatch running"), (r"runners?|running|jogging", "running"),
    (r"sprints?", "running track"),
    (r"laces|shoelaces|sneakers", "running shoes"), (r"track|athletes?", "athletes track"),
    (r"can opening|opening a can|can opens|can snap|pull tab", "opening soda can"),
    (r"ice|ice cubes?", "ice cubes"), (r"bubbles?|fizz|carbonation", "bubbles"),
    (r"pour|pouring", "pouring"), (r"roast|beans", "coffee beans"),
    (r"espresso|barista", "espresso"), (r"steaming|steam", "steam"),
    (r"sunrise|dawn", "sunrise"), (r"waves?|ocean", "ocean waves"),
    (r"typing|keyboards?", "typing keyboard"), (r"sketching|drawing", "drawing"),
]


def cues(note):
    opening = re.search(r"\b(?:begin|start|open)\s+(?:with|tight|on|in|at|by)\b", note, re.I)
    if opening:
        note = note[opening.start():]
    matches = []
    for pattern, query in SUBJECTS:
        for m in re.finditer(r"\b(?:" + pattern + r")\b", note, re.I):
            if not re.search(r"\b(no|without|avoid|exclude)\s+(?:any\s+)?$", note[:m.start()], re.I):
                matches.append((m.start(), query))
    # Preserve unfamiliar subjects in explicit shot instructions too.
    for shot in re.finditer(r"\b(?:open on|start with|begin with|cut to|follow with|show|finish on|end with)\s+([^,.;\n]+)", note, re.I):
        if any(shot.start() <= pos < shot.end() for pos, _ in matches):
            continue
        words = re.findall(r"[a-z]{3,}", shot[1].lower())
        if set(words) & {"avoid", "without", "exclude", "logo", "poster", "tagline", "text", "title"}:
            continue
        words = [w for w in words if w not in {"the", "our", "then", "close", "slow", "motion", "shot", "wide", "macro", "and"}]
        if words:
            matches.append((shot.start(), " ".join(words[:4])))
    return list(dict.fromkeys(q for _, q in sorted(matches)))


def relevant(title, query, product, allowed):
    """Action words, colours and business categories cannot establish relevance alone."""
    words = media.video_tokens(title, True)
    if not words:
        return False
    if (words - allowed) & {"wine", "beer", "whiskey", "cocktail", "alcohol", "nightclub", "vodka", "champagne"}:
        return False
    if "night club" in title.lower() and "night club" not in query.lower():
        return False
    generic = {"club", "brand", "company", "service", "business", "shop", "store", "group",
               "open", "opening", "pour", "pouring", "close", "red", "black", "white", "green", "blue", "wet"}
    subject = media.video_tokens(query) - generic
    if not ((subject or product - generic) & words):
        return False
    for anchor in ("can", "stopwatch", "ice", "bubble", "ripple"):
        if anchor in subject and anchor not in words:
            return False
    return True


def shot_plan(doc, brief):
    reel = doc["reel"]
    product = brief.get("product", "")
    note = reel.get("direction") or (brief.get("direction_reel") or {}).get("note") or brief.get("look") or ""
    orders = cues(note)
    product_words = [w for w in re.findall(r"[a-z]{3,}", product.lower())
                     if w not in {"club", "brand", "company", "service", "business", "shop", "store", "group"}]
    head = product_words[-1] if product_words else ""
    shots = []
    for i, s in enumerate(reel.get("scenes", [])):
        v = s.get("visual") or {}
        if s.get("stock_auto") is False:
            continue
        if v.get("type") in ("video", "product", "piece") or s.get("wants") == "photo" and not s.get("stock_auto"):
            continue
        if s.get("wants") != "video" and not s.get("stock_auto") and v.get("type") != "color":
            continue
        shots.append((i, s))
    result = []
    for n, (i, s) in enumerate(shots):
        broll = str(s.get("broll") or "").strip()
        action = str(s.get("action") or "")
        cue = orders[n] if n < len(orders) else ""
        # Concrete writer-provided shots already carry the storyboard order.
        if broll and media.video_tokens(broll) - media.video_tokens(product):
            primary = broll
            cue = next((q for q in orders if media.video_tokens(q) & media.video_tokens(broll)), "")
        else:
            primary = cue or broll or product
        if primary in ("pouring", "bubbles") and head:
            primary = cue = primary + " " + head
        if not cue and n >= len(orders) and orders and s.get("role") in ("payoff", "tagline"):
            primary = product
        terms = media.video_tokens(primary) | media.video_tokens(cue)
        choices = [primary, cue, head]
        if not terms:
            choices.extend(cues(action)[:1])
        if product:
            choices.append(product)
        queries = list(dict.fromkeys(q.lower()[:80] for q in choices if q.strip() and media.video_tokens(q)))
        result.append((i, s, queries, terms or media.video_tokens(action)))
    return result


def mixkit_free(page):
    text = " ".join(re.sub(r"<[^>]+>", " ", page.lower()).split())
    return "commercial or personal use" in text and "personal use only" not in text and "restricted license" not in text


async def permitted(client, url, page):
    host = urlsplit(url).hostname or ""
    if host == "videos.pexels.com" and page.startswith("https://www.pexels.com/video/"):
        return True
    match = re.fullmatch(r"https://assets\.mixkit\.co/videos/(\d+)/\1-\d+\.mp4", url)
    if not match or not re.fullmatch(r"https://mixkit\.co/free-stock-video/[a-z0-9-]+-" + match[1] + "/", page):
        return False
    try:
        response = await client.get(page)
        return response.status_code == 200 and mixkit_free(response.text)
    except httpx.HTTPError:
        return False


async def select(doc, brief, durations=None):
    plan = shot_plan(doc, brief)
    if not plan:
        return
    reel = doc["reel"]
    deadline = asyncio.get_running_loop().time() + 98
    pool = asyncio.Semaphore(4)
    catalog = {}
    used = {a["id"] for a in doc.get("library", []) if a.get("video")}
    product = media.video_tokens(brief.get("product", ""))
    note = reel.get("direction") or (brief.get("direction_reel") or {}).get("note") or brief.get("look") or ""
    allowed = media.video_tokens(" ".join(str(brief.get(k) or "") for k in ("brand","product","truth","audience")) + " " + note, True)
    blocked = set()
    for match in re.finditer(r"\b(?:no|avoid|without|exclude)\s+(?:any\s+)?([\w-]+)", note, re.I):
        blocked.update(media.video_tokens(match[1], True))
    if "people" in blocked or re.search(r"\b(?:no people|product.only)\b", note, re.I):
        blocked.update("woman man girl boy women men person people couple crowd friends".split())

    async def search(q):
        async with pool:
            try:
                response = await asyncio.wait_for(media.search(q, video=True, orientation="portrait"), 16)
                catalog[q] = [(media.offered(x["full"]), x) for x in response.get("results", [])]
            except (KeyError, TypeError, ValueError, httpx.HTTPError, OSError):
                catalog[q] = []

    queries = list(dict.fromkeys(q for _, _, choices, _ in plan for q in choices))
    await asyncio.gather(*(search(q) for q in queries[:16]))
    ranked = {}
    for i, scene, choices, terms in plan:
        scores = {}
        shot_allowed = allowed | media.video_tokens(f"{scene.get('action','')} {scene.get('broll','')}", True)
        for pos, q in enumerate(choices):
            for url, item in catalog.get(q, []):
                if not url or not item.get("source_url"):
                    continue
                title = item.get("title") or ""
                desc = media.video_tokens(title, True)
                if not relevant(title, choices[0], product, shot_allowed):
                    continue
                if desc & blocked:
                    continue
                relevance = media.score_video_clip(item, terms | product, product, shot_allowed)
                if relevance is None:
                    continue
                direct = len(terms & desc) / max(1, len(terms))
                if terms - product and not (terms - product) & desc and desc:
                    continue
                score = 12*direct + min(6, relevance) - pos + min(3, len(desc & media.video_tokens(note)))
                if "pour" in terms and "pour" in desc:
                    score += 4
                if i == 0 and "stopwatch" in terms and "stopwatch" in desc:
                    score += 2
                if (item.get("h") or 0) > (item.get("w") or 0):
                    score += 1
                if url not in scores or scores[url][0] < score:
                    scores[url] = (score, item)
        ranked[i] = sorted(scores.items(), key=lambda pair: -pair[1][0])[:8]

    # When several beats share a search, inspect different alternatives.
    seen = {}
    for i, _, _, _ in plan:
        urls = tuple(url for url, _ in ranked[i])
        if urls:
            n = seen.get(urls, 0)
            seen[urls] = n + 1
            shift = min(n, len(urls)-1)
            ranked[i] = ranked[i][shift:] + ranked[i][:shift]

    checks, downloads = {}, {}
    async with httpx.AsyncClient(timeout=8, headers=media.UA) as client:
        async def verify(url, item):
            async with pool:
                return await permitted(client, url, item["source_url"])

        async def fetch(url, item):
            async with pool:
                try:
                    return await asyncio.wait_for(media.fetch(url, item.get("credit", "Stock"), "stock", video=True), 22)
                except (OSError, ValueError, httpx.HTTPError, TimeoutError):
                    return None

        async def candidates(i, scene, result):
            length = durations[i] if durations and i < len(durations) else scene.get("dur") or scene.get("auto_seconds") or 2.4
            for url, (score, item) in ranked[i]:
                if url not in checks:
                    checks[url] = asyncio.create_task(verify(url, item))
                if not await checks[url]:
                    continue
                if url not in downloads:
                    downloads[url] = asyncio.create_task(fetch(url, item))
                asset = await downloads[url]
                if not asset or not asset.get("video") or asset["id"] in used:
                    continue
                try:
                    async with pool:
                        info = await asyncio.to_thread(direction.inspect_clip, media.LIB / Path(asset["url"]).name,
                                                       length, reel.get("pace", "cinematic"))
                except (OSError, ValueError, TimeoutError):
                    continue
                if not info:
                    continue
                # A small stable tie break keeps equally relevant alternatives brand-specific.
                tie = hashlib.sha1((str(brief.get("brand")) + url).encode()).digest()[0] / 512
                result.append((score + info.get("quality", 0) + tie, {**asset, "source_url": item["source_url"],
                               "title": item.get("title", "")}, info))
                if len(result) >= 3:
                    break

        batches = [[] for _ in plan]

        async def collect(index, i, scene):
            try:
                await candidates(i, scene, batches[index])
            except (KeyError, TypeError, ValueError, OSError, httpx.HTTPError):
                # A malformed result must not discard the other selected shots.
                return

        tasks = [asyncio.create_task(collect(n, i, scene)) for n, (i, scene, _, _) in enumerate(plan)]
        try:
            _, pending = await asyncio.wait(tasks, timeout=max(1, deadline - asyncio.get_running_loop().time()))
            if pending:
                reel["stock_notice"] = "Footage search timed out. Unmatched shots kept their visuals."
        finally:
            for task in tasks:
                if not task.done():
                    task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

    # Assign scarce matches first, then choose a compatible palette among the alternatives.
    palette = []
    for (i, scene, queries, _), options in sorted(zip(plan, batches), key=lambda row: len(row[1])):
        def grade(option):
            color = option[2].get("tone")
            if not palette or color is None or reel.get("grade") == "mono":
                return option[0]
            return option[0] - min(2, abs(color - sum(palette)/len(palette)) / 30)
        for _, asset, info in sorted(options, key=grade, reverse=True):
            if asset["id"] in used:
                continue
            used.add(asset["id"])
            if "tone" in info:
                palette.append(info["tone"])
            doc.setdefault("library", []).append(asset)
            scene["visual"] = {"type": "video", "asset": asset["id"]}
            if "offset" in info:
                scene["visual"].update(offset=info["offset"], available=info["available"])
            scene["focus"] = {"x": info.get("x", .5), "y": info["y"]}
            scene["stock_query"] = queries[0] if queries else ""
            scene.pop("wants", None)
            break
