"""Growth intelligence for one brand.

  brain()        positioning, audience psychology, emotional appeal, competitors, objectives (refreshable)
  culture()      the target audience's region, language, urban/rural texture, moments, memes, creators
  watch()        trends + upcoming moments + competitor news + the brand's own performance
  learnings()    which emotions / themes / formats / cultural references actually performed
  opportunities() what the brand should do next, scored and chosen
  validate()     brand consistency + quality + cultural fit + safety before anything ships
"""
import asyncio
import json
import time
import urllib.parse

import httpx

from .. import config
from ..agents import llm
from ..intel import intake, playbook, pulse

ATTRS = ("emotion", "theme", "format", "cultural_ref", "type")


def _j(x) -> str:
    return json.dumps(x, ensure_ascii=False)


def _brief(b: dict) -> dict:
    return {k: b.get(k) for k in ("brand", "product", "truth", "audience", "region", "language", "objective", "tone", "website")}


async def _ask(system: str, user: str) -> dict:
    data, _ = await llm.complete_json(system, user, providers=llm.available(), tier="analysis")
    return data if isinstance(data, dict) else {}


# ------------------------------------------------------------------ brand brain
async def brain(b: dict) -> dict:
    site = await intake.read_site(b.get("website", "")) if b.get("website") else {"ok": False}
    web = f"WEBSITE TEXT:\n{site.get('title', '')}\n{site.get('description', '')}\n{site.get('text', '')[:5000]}" if site.get("ok") else "No website."
    out = await _ask("You are the strategy director of a top Indian brand agency. Build a sharp, factual brand understanding. "
                     "Use the website when given; otherwise reason from the brief and category knowledge. Strict JSON only.",
                     f"""BRAND: {_j(_brief(b))}
{web}
Return {{"positioning": "one sentence: for whom, what, why different",
"audience_psychology": {{"daily_reality": "...", "needs": ["..."], "fears": ["..."], "aspirations": ["..."], "triggers": ["what makes them act"]}},
"emotional_appeal": ["2-3 emotions the brand should own"],
"industry": "category and its dynamics, one sentence",
"competitors": [{{"name": "real competitor", "position": "how they position", "weakness": "the gap"}}] (3),
"objectives": {{"goal": "{b.get('objective', 'awareness')}", "kpis": ["2-3 measurable KPIs"], "north_star": "the one number that matters"}},
"voice": "how the brand should sound, 6 words", "pillars": ["3-4 content pillars"], "never": ["things this brand must never do"]}}""")
    out["website_read"] = bool(site.get("ok"))
    out["updated"] = time.time()
    return out


async def culture(b: dict) -> dict:
    moments = playbook.moments(b.get("market", "IN"), 75)
    out = await _ask("You are a cultural researcher for Indian audiences. Be specific to the stated region, language and "
                     "urban/rural reality - never generic 'India'. Describe living culture people actually participate in. "
                     "Avoid stereotypes; describe what the audience is proud of and how they really talk. Strict JSON only.",
                     f"""BRAND: {_j(_brief(b))}
UPCOMING DATES (next 75 days): {_j([m['name'] + ' (' + m['date'] + ')' for m in moments])}
Return {{"identity": "what this audience is proud of / identifies with, one sentence",
"language": {{"style": "how they really talk/text", "phrases": ["5 natural phrases they use"], "avoid": ["phrases that would sound fake"]}},
"urban_rural": "the texture of their everyday life (places, routines, objects)",
"moments": [{{"name": "...", "date": "YYYY-MM-DD", "angle": "how this brand could show up naturally"}}] (3 most relevant),
"memes": ["3 meme/content formats this audience shares right now"],
"creators": ["3 types of creators they follow"],
"behaviour": {{"platforms": ["..."], "best_times": "when they scroll", "content_they_save": "..."}},
"native_test": "the one thing that would make a campaign feel artificially localised to them"}}""")
    out["updated"] = time.time()
    return out


# ------------------------------------------------------------------ watching the market
async def _competitor_news(names: list[str]) -> list[dict]:
    """GDELT (free, keyless) news mentions of competitors in the last 7 days. Fails soft."""
    found = []
    async with httpx.AsyncClient(timeout=8, headers={"User-Agent": config.USER_AGENT}) as c:
        for n in names[:3]:
            try:
                q = urllib.parse.quote(f'"{n}" sourcecountry:IN')
                r = await c.get(f"https://api.gdeltproject.org/api/v2/doc/doc?query={q}&mode=artlist&format=json&maxrecords=4&timespan=7d&sort=datedesc")
                if r.status_code == 200 and r.text.strip().startswith("{"):
                    for a in r.json().get("articles", [])[:4]:
                        found.append({"competitor": n, "title": a.get("title", ""), "url": a.get("url", ""), "date": a.get("seendate", "")})
            except Exception:
                pass
            await asyncio.sleep(5.5)  # GDELT asks for 1 request / 5 s
    return found


async def watch(b: dict, posts: list[dict]) -> dict:
    market = b.get("market", "IN")
    words = [w for w in f"{b.get('product', '')} {b.get('truth', '')}".split() if len(w) > 3]
    try:
        tr = await asyncio.wait_for(pulse.trends(market, words, 15), 15)
        trends = [{"term": t["term"], "score": t["score"], "lifecycle": t["lifecycle"]} for t in tr["trends"] if not t["sensitive"]][:10]
    except Exception:
        trends = []
    comps = [c.get("name") for c in (b.get("brain", {}).get("competitors") or []) if isinstance(c, dict) and c.get("name")]
    news = await _competitor_news(comps) if comps else []
    return {"trends": trends, "moments": playbook.moments(market, 60)[:6], "competitor_news": news,
            "performance": learnings(posts), "updated": time.time()}


# ------------------------------------------------------------------ learning from results
def score(p: dict) -> float | None:
    """A post's performance score: weighted engagement per view (shares and saves count most)."""
    m = p.get("metrics") or {}
    views = float(m.get("views") or m.get("reach") or 0)
    if views <= 0:
        return None
    eng = float(m.get("likes", 0)) + 2 * float(m.get("comments", 0)) + 3 * float(m.get("shares", 0)) + 3 * float(m.get("saves", 0))
    biz = 10 * float(m.get("clicks", 0)) + 50 * float(m.get("sales", 0))
    return round(100 * (eng + biz) / views, 2)


def learnings(posts: list[dict]) -> dict:
    scored = [(p, score(p)) for p in posts]
    scored = [(p, s) for p, s in scored if s is not None]
    if not scored:
        return {"measured": 0, "posts": len(posts), "works": [], "doesnt": [], "avg": None}
    avg = sum(s for _, s in scored) / len(scored)
    stats: dict[tuple, list[float]] = {}
    for p, s in scored:
        for a in ATTRS:
            v = (p.get("attributes") or {}).get(a)
            if v:
                stats.setdefault((a, str(v).lower()), []).append(s)
    rows = []
    for (a, v), ss in stats.items():
        # shrink small samples toward the brand average so one lucky post doesn't rewrite the strategy
        lift = ((sum(ss) + avg * 2) / (len(ss) + 2)) / avg if avg else 1
        rows.append({"attribute": a, "value": v, "lift": round(lift, 2), "posts": len(ss)})
    rows.sort(key=lambda r: -r["lift"])
    best = max(scored, key=lambda x: x[1])
    return {"measured": len(scored), "posts": len(posts), "avg": round(avg, 2),
            "works": [r for r in rows if r["lift"] > 1.05][:6], "doesnt": [r for r in rows if r["lift"] < 0.95][-6:],
            "best_post": {"id": best[0]["id"], "title": best[0].get("title"), "score": best[1]}}


# ------------------------------------------------------------------ deciding what to do next
async def opportunities(b: dict, instruction: str = "") -> dict:
    out = await _ask("You are the growth strategist of an autonomous creative agency. Decide the single best marketing move "
                     "for this brand RIGHT NOW. Ground every opportunity in the evidence given (performance learnings, trends, "
                     "moments, competitor news, audience psychology). Ignore trends that this audience would not care about. "
                     "Prefer what has measurably worked; exploit it, but keep "
                     "one bold test. Strict JSON only.",
                     f"""BRAND: {_j(_brief(b))}
BRAND BRAIN: {_j({k: b.get('brain', {}).get(k) for k in ('positioning', 'audience_psychology', 'emotional_appeal', 'competitors', 'objectives', 'pillars')})}
CULTURE: {_j({k: b.get('culture', {}).get(k) for k in ('identity', 'moments', 'memes', 'language', 'native_test')})}
INTELLIGENCE: {_j({k: b.get('intel', {}).get(k) for k in ('trends', 'moments', 'competitor_news')})}
WHAT HAS WORKED FOR THIS BRAND: {_j(b.get('intel', {}).get('performance') or {})}
RECENT POSTS (avoid repeating): {_j(b.get('_recent', []))}
CLIENT INSTRUCTION: {instruction or 'none - decide yourself'}
Return {{"growth_read": "2 sentences on where the brand stands and what the data says",
"opportunities": [{{"title": "...", "type": "trend|moment|competitor_gap|audience_insight|whats_working|bold_test",
  "why_now": "...", "evidence": "the specific signal", "theme": "campaign theme", "emotion": "primary emotion",
  "format": "story|comedy-skit|pov|myth-buster|testimonial-style|challenge|product-demo|nostalgia", "cultural_ref": "the cultural hook or none",
  "impact": 1-10, "confidence": 1-10}}] (4),
"pick": <index>, "why": "two sentences on why this move, now", "kpi": "what success looks like for this post, measurable",
"post_time": "best day/time to publish for this audience"}}""")
    ops = [o for o in (out.get("opportunities") or []) if isinstance(o, dict) and o.get("title")]
    try:
        pick = max(0, min(len(ops) - 1, int(out.get("pick", 0))))
    except (TypeError, ValueError):
        pick = 0
    out["opportunities"], out["pick"] = ops, pick
    return out


async def validate(b: dict, kit: dict) -> dict:
    out = await _ask("You are the quality gate of a top agency: brand guardian, cultural editor and safety reviewer in one. "
                     "Be strict and specific. Strict JSON only.",
                     f"""BRAND BRAIN: {_j({k: b.get('brain', {}).get(k) for k in ('positioning', 'voice', 'never', 'emotional_appeal')})}
CULTURE NATIVE TEST: {b.get('culture', {}).get('native_test', '')}
LANGUAGE: {b.get('language')} (Hinglish must be Roman letters, natural words only)
CAMPAIGN: {_j({k: kit.get(k) for k in ('idea', 'reel', 'posts')})}
Return {{"score": 0-100, "brand_consistency": 0-10, "quality": 0-10, "cultural_fit": 0-10, "safety": 0-10,
"issues": ["specific problems, empty if none"], "fix": "one instruction to fix the biggest issue, or empty if score >= 80"}}""")
    try:
        out["score"] = int(out.get("score", 75))
    except (TypeError, ValueError):
        out["score"] = 75
    return out


async def tag(kit: dict, op: dict) -> dict:
    """Attributes the learning loop tracks for this post."""
    return {"emotion": str(op.get("emotion", "")).lower()[:30], "theme": str(op.get("theme", "")).lower()[:60],
            "format": str(op.get("format", "")).lower()[:30], "cultural_ref": str(op.get("cultural_ref", "")).lower()[:60],
            "hook": (kit["reel"][0]["text"] if kit.get("reel") else "")[:80], "type": op.get("type", "")}
