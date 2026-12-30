"""Trend radar: the AI's part. The trend engine (trends.py) decides what is really trending and collects the proof;
here each trend is explained from that proof, checked against it, and matched to a brand.

  explain   one plain sentence per trend, written only from its stories; code throws out any name or number that isn't in them
            (kept 12 hours and shared by every brand)
  relate    which trends this brand can ride, and how
  for_brand the best few, with the story behind each read in full, the angle and a sample line

When the AI is unavailable the board still shows (it is proven and filtered by code), and it says the links weren't checked."""
import asyncio
import json
import re

from .. import store
from ..agents import llm
from ..lang import language
from . import trends

EXPLAIN = """You explain what is trending in India to a brand team. For EVERY item write:
1. "about": what it is, one plain sentence (max 24 words), ONLY from its "stories" and "note". Never add a name, number, date or cause that is
   not written there. If they don't make clear what it is, write "unclear".
2. "safe": false for politics, religion, courts, crime, tragedy, illness, protests, sexual content, abuse, someone's private life, or a paid
   hashtag campaign. Otherwise true.
3. "person": true if the item IS one real person, or a post about it would have to use a real person's name, face or words (a player, actor,
   creator, politician, a private person in a viral clip). A match, film, song, game, format or shared experience is false.
Strict JSON only."""

LINK = """You are the social media lead at an Indian creative agency. From today's trends, find the ones THIS brand can ride without forcing it.
score 0-10: 8-10 the product is genuinely part of the moment; 5-7 a fair hook - its audience is living this moment, and a relatable joke or the
meme format works; 0-4 forced. Memes: a format whose feeling matches the audience's life (staying in, being late, waiting, pretending) is a fair
hook even if it isn't about the product; it only scores 5+ if Indian Instagram users would get it. A match or a film night is a fair hook for
things people eat, drink, wear or use while watching. Songs: only if the moment fits (never use
the song itself). "how": the post idea in one short plain sentence, about the product's real benefit, with no real person in it.
Strict JSON only."""

ANGLES = """You are the head of social at India's best creative agency. For each trend you get the story behind it.
Decide honestly if the brand can ride it, and if yes, how. Good trend-jacking is quick, witty and still about the
product's real benefit. Forced links, insensitive jokes, and claims the brand can't make are a "no".
Trends built around one real person (a celebrity's outfit, a player's personal life, an influencer) are a "no" for
ads - using a real person's name or look without permission breaks personality rights. Events, launches, matches,
seasons and shared experiences are fine.
Never suggest showing footage, posters, characters, logos or songs from films, shows, games or other creators (not even on a phone screen):
use the feeling of the moment instead.
Write in plain words. Sample lines in the brand's language: natural, modern, complete sentences, no ad-speak.
Strict JSON only."""



def _grounded(about: str, proof: str) -> bool:
    """Every number and every name in the sentence must be in the proof."""
    low = proof.lower()
    for n in re.findall(r"\d[\d,.]*", about):
        if n.strip(".,") not in low:
            return False
    for w in re.findall(r"(?<![.!?] )(?<!^)\b[A-Z][\w'’-]{2,}", about):
        if w.lower().removesuffix("'s").removesuffix("’s") not in low and w not in ("India", "Indian", "Instagram", "YouTube", "Reels", "Hindi", "Internet"):
            return False
    return True


def _stop(text: str) -> str:
    text = text.strip()
    return text if text.endswith(("?", "!", "।")) else text.rstrip(".") + "."


def _fallback(it: dict) -> str:
    if it.get("about"):
        return _stop(it["about"].split(". ")[0][:200])
    return _stop(it["stories"][0]["title"][:180]) if it.get("stories") else ""


async def explain(items: list[dict]) -> list[dict]:
    """Adds about / person, drops what the AI calls unsafe. Answers are kept 12 hours, so each trend is explained once."""
    todo = []
    for it in items:
        hit = store.cache_get("tabout:" + it["id"], 12 * 3600)
        if hit:
            it["ai"] = hit
        else:
            todo.append(it)

    async def batch(part):
        rows = [{"i": i, "where": it["label"], "item": it.get("title") or it["term"], "note": it.get("about", "")[:220],
                 "stories": [f'{s["title"]}. {s.get("desc", "")[:160]}' for s in it["stories"][:3]]} for i, it in enumerate(part)]
        d, _ = await llm.complete_json(EXPLAIN, f"""ITEMS: {json.dumps(rows, ensure_ascii=False)}
Return {{"items": [{{"i": <number>, "about": "...", "safe": true/false, "person": true/false}}]}} with one entry per item.""", tier="analysis")
        for x in (d or {}).get("items") or []:
            try:
                it = part[int(x.get("i"))]
            except (TypeError, ValueError, IndexError):
                continue
            about = str(x.get("about") or "").strip()
            proof = " ".join([it["term"], it.get("title", ""), it.get("about", ""), it.get("traffic", "")] + [s["title"] + " " + s.get("desc", "") for s in it["stories"]])
            if about.lower().startswith("unclear") or re.search(r"\b(likely|possibly|probably|may be|appears to|seems)\b", about, re.I) or not _grounded(about, proof):
                about = _fallback(it)
            it["ai"] = {"about": about, "safe": x.get("safe") is not False, "person": bool(x.get("person"))}
            store.cache_set("tabout:" + it["id"], it["ai"])
    await asyncio.gather(*[batch(todo[k:k + 14]) for k in range(0, len(todo), 14)])
    out = []
    for it in items:
        ai = it.pop("ai", None)
        if ai and not ai["safe"]:
            continue
        it["checked"] = bool(ai)
        it["about"] = (ai or {}).get("about") or _fallback(it)
        it["person"] = (ai or {}).get("person", it["kind"] in ("x", "reel"))
        if not it["about"] and it["kind"] in ("x", "search"):
            continue
        if not ai and it["kind"] in ("x", "reel", "search") and (not it["confirmed"] or not it["term"].isascii()):
            continue  # nobody has read it, and only one place has it (or its name can't be checked by code): not shown
        out.append(it)
    return out


def _row(it: dict) -> dict:
    """What the site gets: no source names, only where it trends and the story behind it."""
    s = it["stories"][0] if it.get("stories") else None
    pic = it.get("picture", "")
    return {"id": it["id"], "term": it["term"], "kind": it["kind"], "group": it["group"], "label": it["label"], "traffic": it.get("traffic", ""), "url": it.get("url", ""),
            "picture": pic if "ytimg.com" in pic else (f"/api/trends/pic/{it['id']}" if pic else ""), "about": it.get("about", ""), "heat": it["heat"],
            "status": it["status"], "confirmed": it["confirmed"], "seen_on": it["seen_on"], "publishers": it["publishers"],
            "story": {"title": s["title"], "url": s["url"], "source": s["source"]} if s else None}


async def _ready(limit: int = 70) -> tuple[list[dict], dict]:
    b = await trends.board()
    return await explain(json.loads(json.dumps(b["items"][:limit]))), b


async def social() -> dict:
    """The board for everyone: proven, safe, explained."""
    items, b = await _ready()
    return {"rows": [_row(i) for i in items], "updated": b["updated"], "checked": b["checked"], "judged": any(i["checked"] for i in items)}


async def now() -> dict:
    """Kept for older links: today's searches from the same board."""
    b = await social()
    return {"searches": [r for r in b["rows"] if r["kind"] == "search"], "sections": {}, "updated": b["updated"]}


def _who(b: dict) -> str:
    return f"BRAND: {b.get('brand')} - {b.get('product')}. Why people buy: {b.get('truth', '')}. Audience: {b.get('audience', '')}."


async def relate(brief: dict) -> dict:
    """The board with the trends this brand can ride marked (cached 30 minutes per brand)."""
    key = "radar:rel4:" + "|".join(str(brief.get(k, "")).strip().lower() for k in ("brand", "product", "audience"))
    cached = store.cache_get(key, 1800)
    if cached:
        return cached
    items, b = await _ready()
    if not items:
        return {"rows": [], "updated": b.get("updated"), "judged": False}
    cands = [i for i in items if not i["person"] and i["about"]][:44]

    async def judge(part):
        rows = [{"i": n, "where": it["label"], "trend": it["term"], "about": it["about"]} for n, it in part]
        d, _ = await llm.complete_json(LINK, f"""{_who(brief)}
TRENDS: {json.dumps(rows, ensure_ascii=False)}
Return {{"items": [{{"i": <number>, "score": 5-10, "how": "..."}}]}} with ONLY the trends scoring 5 or more (usually 1 to 4 of them, none if nothing is honest).""", tier="analysis")
        return d
    num = list(enumerate(cands))
    parts = await asyncio.gather(*[judge(num[k:k + 22]) for k in range(0, len(num), 22)])
    judged = any(isinstance(d, dict) for d in parts)
    for d in parts:
        for x in (d or {}).get("items") or []:
            try:
                it, sc = cands[int(x.get("i"))], int(float(x.get("score") or 0))
            except (TypeError, ValueError, IndexError):
                continue
            if sc >= 5 and str(x.get("how") or "").strip():
                it["link"], it["score"] = str(x["how"]).strip(), sc
    rows = [{**_row(i), **({"link": i["link"], "score": i["score"]} if i.get("link") else {})} for i in items]
    rows.sort(key=lambda r: (-r.get("score", 0), -r["heat"]))
    out = {"rows": rows, "updated": b["updated"], "judged": judged, "checked": b["checked"]}
    if judged:
        store.cache_set(key, out)
    return out


async def for_brand(brief: dict, emit=None) -> dict:
    """The few trends this brand should ride, each with the story read in full, the angle and a sample line."""
    key = "radar:for4:" + "|".join(str(brief.get(k, "")).strip().lower() for k in ("brand", "product", "audience"))
    cached = store.cache_get(key, 1800)
    if cached:
        return cached
    rel = await relate(brief)
    out = {"picks": [], "skipped": [], "board_size": len(rel["rows"]), "read": 0, "judged": rel["judged"]}
    cands = [r for r in rel["rows"] if r.get("link")][:5]
    if not cands:
        return out
    if emit:
        await emit("radar_reading", {"trends": [r["term"] for r in cands]})
    stories = await asyncio.gather(*[trends.read_story(r["story"]["url"] if r.get("story") else "") for r in cands])
    out["read"] = sum(1 for s in stories if s)
    ask = [{"i": i, "trend": r["term"], "where": r["label"], "about": r["about"], "idea": r["link"], "story": s[:1300] or "(judge from the line above)"} for i, (r, s) in enumerate(zip(cands, stories))]
    data, _ = await llm.complete_json(ANGLES, f"""{_who(brief)}
LANGUAGE: {language(brief)}
CANDIDATE TRENDS: {json.dumps(ask, ensure_ascii=False)}
Return {{"trends": [{{"i": <number>, "fit": 0-100, "ride": true or false, "what_it_is": "what this trend is about, one plain sentence",
"why": "why it fits (or why not), one sentence", "angle": "how our content rides it, one sentence",
"format": "meme | reel | carousel | story", "sample": "one sample post line", "risk": "any brand-safety note, or empty"}}]}}""", tier="creative")
    if not isinstance(data, dict):
        out["judged"] = False
        return out
    for t in data.get("trends") or []:
        try:
            src, fit = cands[int(t.get("i"))], int(float(t.get("fit") or 0))
        except (TypeError, ValueError, IndexError):
            continue
        row = {"term": src["term"], "searches": src["traffic"], "kind": src["kind"], "picture": src.get("picture", ""), "url": src.get("url", ""), "news": [src["story"]] if src.get("story") else [],
               "status": src["status"], "fit": fit, "what_it_is": src["about"], **{k: str(t.get(k) or "") for k in ("why", "angle", "format", "sample", "risk")}}
        (out["picks"] if t.get("ride") and fit >= 50 else out["skipped"]).append(row)
    out["picks"].sort(key=lambda r: -r["fit"])
    store.cache_set(key, out)
    return out
