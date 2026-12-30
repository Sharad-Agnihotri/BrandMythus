"""The viral test: 100 simulated people see a post, a carousel or a reel and say what they would do.

The people are built by code from the brand's audience (no AI call): age, place, what they care about, how they scroll,
their mood today - mostly the target audience, some passers-by, as a real feed would show it. They are shown the piece ten
at a time on the small model, so a whole test is about ten short calls. The reactions are counted in code (stop, like,
share, save, comment, skip) and one last call turns them into a verdict and fixes that use only the brand's own facts.

Honest about what it is: an early warning before posting, not a prediction of virality. Real results, where the brand has
them, are the truth; this is the rehearsal."""
import json
import random
import re
import time

from ..agents import llm
from ..agents.kit import identity
from ..lang import language

AGES = [(18, 24), (25, 34), (35, 44), (45, 54), (55, 64)]
PLACES = ["Mumbai", "Delhi", "Bengaluru", "Pune", "Kolkata", "Chennai", "Hyderabad", "Jaipur", "Lucknow", "Kochi", "Dubai",
          "London", "New York", "Toronto", "Singapore", "Sydney", "Berlin", "Lagos", "Sao Paulo", "Jakarta", "Manila", "Nairobi"]
HABITS = ["scrolls fast and stops only for something surprising", "reads captions fully", "saves useful posts for later",
          "shares funny things to friend groups", "comments a lot", "rarely engages but notices brands", "watches reels with sound on",
          "watches reels on mute", "follows many small brands", "skips anything that looks like an ad"]
MOODS = ["tired after work", "bored on the commute", "in a good mood", "busy and distracted", "curious", "a bit sceptical"]
INTERESTS = ["food", "fitness", "tech", "fashion", "travel", "money", "music", "gaming", "home", "beauty", "parenting", "career",
             "cricket", "films", "pets", "coffee", "startups", "art", "books", "health"]
ACTIONS = ("like", "share", "save", "comment", "skip")

CROWD = """You play ten different real people scrolling their feed. Each sees the same piece of content once, for a second or
two, the way a feed shows it. Stay in character: their age, place, interests, habits and mood decide what they do. Most
people scroll past most brand content - be honest, not kind. Nobody knows they are in a test. Strict JSON only."""
VERDICT = """You are a social media strategist reading the results of a test with 100 real-feeling viewers. Give a plain,
useful verdict for a small brand owner: what landed, what did not, and three concrete fixes to the WORDS (the pictures stay
as they are). Fixes may only use facts the brand gave: never invent an offer, price, number, review or claim. Strict JSON only."""


def people(brief: dict, n: int = 100) -> list[dict]:
    """A feed's worth of viewers: about 70 from the brand's audience, 30 passers-by. Same brand, same crowd (fair re-tests)."""
    r = random.Random(f"{brief.get('brand', '')}|{brief.get('audience', '')}")
    target = brief.get("audience") or "people who would love this product"
    words = set(re.findall(r"[a-z]+", f"{brief.get('product', '')} {target}".lower()))
    near = [i for i in INTERESTS if i in words or i.rstrip("s") in words] or r.sample(INTERESTS, 2)
    out = []
    for i in range(n):
        fit = i < n * 0.7
        lo, hi = r.choice(AGES[:3] if fit else AGES)
        likes = ([r.choice(near)] if fit else []) + r.sample(INTERESTS, 2)
        out.append({"id": i + 1, "age": r.randint(lo, hi), "place": r.choice(PLACES), "likes": list(dict.fromkeys(likes)),
                    "habit": r.choice(HABITS), "mood": r.choice(MOODS), "fits": fit, "who": target if fit else "a general scroller"})
    return out


def shown(doc: dict, piece: str) -> str:
    """What the viewers see, in words: the text on the design and what the picture shows."""
    lib = {a["id"]: a for a in doc.get("library", [])}
    def pic(img):
        a = lib.get(img or "")
        return {"concept": "a striking 3D object made for the post", "cutout": "the product, cut out", "product": "a photo of the product",
                "ai": "a campaign photo"}.get((a or {}).get("kind"), "no picture") if a else "no picture"
    clean = lambda s: re.sub(r"\*", "", str(s or "")).strip()
    if piece == "carousel":
        slides = doc.get("carousel") or []
        rows = [f"slide {i + 1}: {clean(s.get('kicker'))} | {clean(s.get('title'))} | {clean(s.get('body'))} | picture: {pic(s.get('img'))}" for i, s in enumerate(slides)]
        return f"A {len(slides)}-slide carousel (they swipe if slide 1 hooks them):\n" + "\n".join(rows) + f"\ncaption: {clean(doc.get('caption'))}"
    if piece == "reel":
        sc = (doc.get("reel") or {}).get("scenes") or []
        rows = [f"{i + 1}. on screen: {clean(s.get('text'))} | voice: {clean(s.get('vo'))}" for i, s in enumerate(sc)]
        end = (doc.get("reel") or {}).get("end") or {}
        return "A short vertical reel with a calm narrator:\n" + "\n".join(rows) + f"\nends on: {clean(end.get('line'))}"
    p = (doc.get("posts") or [{}])[0]
    return (f"A single image post. small line: {clean(p.get('kicker'))} | big text: {clean(p.get('title'))} | supporting line: "
            f"{clean(p.get('body'))} | button: {clean(p.get('cta'))} | picture: {pic(p.get('img'))}\ncaption: {clean(p.get('caption'))}")


async def _ten(brief: dict, group: list[dict], what: str) -> list[dict]:
    rows = "\n".join(f"{p['id']}. {p['age']}, {p['place']}, likes {', '.join(p['likes'])}; {p['habit']}; {p['mood']}" for p in group)
    data, _ = await llm.complete_json(CROWD, f"""BRAND: {brief.get('brand')} - {brief.get('product', '')}
THE CONTENT
{what}

THE TEN PEOPLE
{rows}

For each person: would they stop scrolling? What would they do? Why, in their own words (max 12 words)? If they comment,
write the comment as they would type it ({language(brief)}).
Return {{"people": [{{"id": n, "stop": true|false, "action": "like"|"share"|"save"|"comment"|"skip", "why": "...", "comment": ""}}]}}""", tier="crowd")
    got = (data or {}).get("people") if isinstance(data, dict) else data
    ids = {p["id"]: p for p in group}
    out = []
    for x in got if isinstance(got, list) else []:
        if not isinstance(x, dict):
            continue
        try:
            pid = int(x.get("id"))
        except (TypeError, ValueError):
            continue
        if pid not in ids:
            continue
        act = str(x.get("action") or "skip").lower()
        act = act if act in ACTIONS else "skip"
        stop = bool(x.get("stop")) and act != "skip"
        out.append({**ids[pid], "stop": stop, "action": act if stop else "skip", "why": str(x.get("why") or "")[:120],
                    "comment": str(x.get("comment") or "")[:160] if act == "comment" else ""})
    return out


async def test(doc: dict, brief: dict, piece: str = "post") -> dict:
    """Shows the piece to 100 people and counts what they do. Returns the score, the counts, voices and fixes."""
    crowd = people(brief)
    what = shown(doc, piece)
    seen: list[dict] = []
    for i in range(0, len(crowd), 10):  # one group at a time: the free tier counts tokens per minute
        try:
            seen += await _ten(brief, crowd[i:i + 10], what)
        except Exception as e:
            print("crowd", type(e).__name__, str(e)[:120])
    if len(seen) < 30:
        return {"ok": False, "error": "The test audience is busy right now - try again in a minute."}
    n = len(seen)
    count = {a: sum(1 for p in seen if p["action"] == a) for a in ACTIONS}
    stop = sum(1 for p in seen if p["stop"])
    pct = lambda k: round(100 * k / n)
    fit = [p for p in seen if p["fits"]]
    fit_stop = pct(sum(1 for p in fit if p["stop"])) if fit else 0
    # a feed rewards shares and saves most, then comments, then likes; stopping at all is the first gate
    score = round(min(100, 0.35 * pct(stop) + 1.6 * pct(count["share"]) + 1.2 * pct(count["save"]) + 0.9 * pct(count["comment"]) + 0.4 * pct(count["like"])))
    loved = [p["why"] for p in seen if p["stop"] and p["why"]][:12]
    doubts = [p["why"] for p in seen if not p["stop"] and p["why"]][:12]
    data, _ = await llm.complete_json(VERDICT, f"""{identity(brief)}
FACTS THE BRAND GAVE: {brief.get('truth', '')} · offer: {brief.get('offer') or 'none'} · price: {brief.get('price') or 'not given'}
THE CONTENT
{what}
RESULTS FROM {n} VIEWERS: stopped {pct(stop)}% (target audience {fit_stop}%), liked {pct(count['like'])}%, shared {pct(count['share'])}%,
saved {pct(count['save'])}%, commented {pct(count['comment'])}%, scrolled past {pct(count['skip'])}%
WHY PEOPLE STOPPED: {json.dumps(loved, ensure_ascii=False)}
WHY PEOPLE SCROLLED PAST: {json.dumps(doubts, ensure_ascii=False)}
Return {{"verdict": "one plain sentence", "landed": ["2-3 short points"], "missed": ["2-3 short points"], "fixes": ["3 concrete fixes to the words"]}}""", tier="crowd")
    v = data if isinstance(data, dict) else {}
    from ..agents.writer import unclaimed
    lst = lambda k, m: [str(x)[:160] for x in (v.get(k) or []) if str(x).strip() and not (k == "fixes" and unclaimed(str(x), brief))][:m]  # no invented claims in a fix
    voices = [{"who": f"{p['age']}, {p['place']}", "action": p["action"], "why": p["why"], "comment": p["comment"]}
              for p in sorted(seen, key=lambda p: (not p["stop"], p["action"] != "share", p["action"] != "comment"))[:8]]
    return {"ok": True, "piece": piece, "n": n, "score": score, "stopped": pct(stop), "target_stopped": fit_stop,
            "actions": {a: pct(c) for a, c in count.items()}, "verdict": str(v.get("verdict") or "")[:240],
            "landed": lst("landed", 3), "missed": lst("missed", 3), "fixes": lst("fixes", 3), "voices": voices, "at": time.time()}
