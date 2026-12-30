"""The growth flow: one line from knowing a brand to learning from its results, each step feeding the next.

  identity -> strategy -> a month's plan -> each planned post made -> your OK -> posted on its day -> results -> the next plan
Autopilot moves it along: it makes the posts due in the next week (one at a time, so the free AI budget lasts), posts the
approved ones on their day where Instagram is connected, pulls results, and plans the next month from what worked."""
import datetime as dt
import json
import re
import time
import uuid

from ..agents import llm
from ..brands import command, identity, intel, publish, repo
from ..intel import playbook

TYPES = ("product", "meme", "tips", "story", "offer", "festive")
STATUS = {"awaiting_approval": "awaiting", "ready": "approved", "posted": "posted", "rejected": "rejected"}


async def _noop(kind, data):
    return None


def _day(d: dt.date) -> str:
    return d.isoformat()


async def plan(b: dict, emit=_noop) -> dict:
    """A month of posts: the brand's pillars, the dates coming up, what has worked so far. Each one says why it is there."""
    start = dt.date.today() + dt.timedelta(days=1)
    n = max(4, min(20, int(b.get("cadence") or 3) * 4))
    br, cu = b.get("brain") or {}, b.get("culture") or {}
    moments = [m for m in playbook.moments(b.get("market", "IN"), 32)][:8]
    learned = intel.learnings(repo.list_posts(b["id"]))
    works = ", ".join(f"{w['attribute']}={w['value']}" for w in (learned.get("works") or [])[:4]) or "nothing measured yet"
    weak = ", ".join(f"{w['attribute']}={w['value']}" for w in (learned.get("doesnt") or [])[:3]) or "none yet"
    data, _ = await llm.complete_json("You are the social media lead of a top Indian creative agency. You plan a brand's month so every post earns its place. Strict JSON only.",
                                      f"""BRAND: {b.get('brand')} - {b.get('product')}. Why people buy: {b.get('truth', '')}. Audience: {b.get('audience', '')}.
Goal: {b.get('objective', 'awareness')}. Positioning: {br.get('positioning', '')}. Pillars: {br.get('pillars') or ['product', 'everyday truth', 'how-to']}.
Offer: {b.get('offer', '') or 'none'}. Never: {b.get('never', '') or br.get('never', '')}.
DATES COMING UP (only use ones that truly fit the brand): {json.dumps([{'name': m['name'], 'date': m['date']} for m in moments], ensure_ascii=False)}
WHAT WORKED FOR THIS BRAND: {works}. WHAT DIDN'T: {weak}.
Plan {n} posts from {start} over 30 days, spread out (not two on one day), the best days for this audience.
Mix: mostly the brand's everyday truth and product, some how-to, a few topical; an offer only if there is one. Lean into what worked.
Each idea is one specific sentence a writer can make tomorrow, about this product, true to the facts above, nothing invented: no discounts, codes, prices, numbers, awards or features that are not written above, and no comparisons with other brands.
Return {{"items": [{{"date": "YYYY-MM-DD", "type": "one of {list(TYPES)}", "pillar": "one of the pillars", "idea": "...", "why": "why this post on this day, in under ten words"}}]}}""", tier="analysis")
    raw = [x for x in ((data or {}).get("items") or []) if isinstance(x, dict) and x.get("idea")] if isinstance(data, dict) else []
    items, used = [], set()
    from ..agents.kit import invented_numbers
    brief = {k: b.get(k) for k in ("product", "truth", "proof", "price", "offer", "understood")}
    for x in raw[:n]:
        idea = str(x.get("idea") or "")
        if invented_numbers(idea, brief) or re.search(r"(code|coupon|% ?off|discount|sale|cashback|beats?|better than|vs\.?|rivals?|competitors?|#1|number one|award)", idea, re.I) and not b.get("offer"):
            continue  # a made-up offer or a fight with competitors never goes in the plan
        if x.get("type") == "offer" and not b.get("offer"):
            x["type"] = "product"
        try:
            d = dt.date.fromisoformat(str(x.get("date"))[:10])
        except ValueError:
            continue
        if not start <= d <= start + dt.timedelta(days=34) or d in used:
            continue
        used.add(d)
        items.append({"id": uuid.uuid4().hex[:8], "date": _day(d), "type": x.get("type") if x.get("type") in TYPES else "product", "pillar": str(x.get("pillar") or "")[:40],
                      "idea": str(x["idea"])[:220], "why": re.sub(r",?\s*\(?\d+ words\)?\.?$", "", str(x.get("why") or ""))[:120], "status": "planned"})
    if len(items) < n // 2:  # no AI answer: a plain plan from the pillars and the dates, still spread across the month
        pillars = br.get("pillars") or ["What we make", "Everyday truth", "How to use it"]
        mix = ["product", "meme", "tips", "story", "product", "meme"]
        items, gap = [], 30 / n
        for i in range(n):
            d = start + dt.timedelta(days=round(i * gap))
            m = next((m for m in moments if abs((dt.date.fromisoformat(m["date"]) - d).days) <= 1), None)
            t = "festive" if m else mix[i % len(mix)]
            idea = f"A post for {m['name']}" if m else {"product": f"Show {b.get('product')} clearly: {b.get('truth', '')}", "meme": f"A relatable moment from {b.get('audience') or 'our buyers'}'s day that {b.get('brand')} fixes",
                                                         "tips": f"How to get the most out of {b.get('product')}", "story": f"A small real moment with {b.get('product')}"}[t if t != "festive" else "product"]
            items.append({"id": uuid.uuid4().hex[:8], "date": _day(d), "type": t, "pillar": pillars[i % len(pillars)], "idea": idea[:220], "why": f"For {m['name']}" if m else "Keeps the month balanced", "status": "planned"})
    items.sort(key=lambda x: x["date"])
    b["flow"] = {"items": items, "planned": time.time(), "from": _day(start), "learned_from": works, "on": True}
    repo.save_brand(b)
    await emit("plan", b["flow"])
    return b["flow"]


def sync(b: dict) -> dict:
    """Each planned post's state, read from the campaign it became."""
    f = b.get("flow") or {}
    posts = {p["id"]: p for p in repo.list_posts(b["id"])}
    for it in f.get("items", []):
        p = posts.get(it.get("post_id"))
        if p:
            it["status"] = STATUS.get(p.get("status"), it["status"])
            it["title"], it["run_id"], it["thumb"] = p.get("title"), p.get("run_id"), ((p.get("assets") or {}).get("posts") or [{}])[0].get("url")
            sc = intel.score(p)
            if sc is not None:
                it["score"] = sc
    return f


async def make(bid: str, item_id: str, emit=_noop, auto: bool = True) -> dict:
    """One planned post, made the full way: idea, words, design, photo, ad. It then waits for your OK."""
    b = repo.get_brand(bid)
    it = next((x for x in (b.get("flow") or {}).get("items", []) if x["id"] == item_id), None)
    if not it:
        return {}
    it["status"] = "making"
    repo.save_brand(b)
    await emit("item", it)
    p = await command.post(bid, f"{it['type']} post for {it['date']}: {it['idea']} (pillar: {it['pillar']})", emit, auto=auto)
    b = repo.get_brand(bid)
    it = next(x for x in b["flow"]["items"] if x["id"] == item_id)
    if p:
        it.update(post_id=p["id"], status=STATUS.get(p.get("status"), "awaiting"), title=p.get("title"), run_id=p.get("run_id"))
    else:
        it["status"] = "planned"  # couldn't be made now: it stays in the plan and is tried again
    repo.save_brand(b)
    await emit("item", it)
    return it


async def start(bid: str, emit=_noop) -> dict:
    """From nothing to a running month: read the brand, understand it, plan the month, make the first post."""
    b = repo.get_brand(bid)
    await emit("step", {"n": 0, "label": "Reading your brand identity", "state": "run"})
    ident = await identity.for_brand(b, force=True)
    await emit("identity", ident)
    await emit("step", {"n": 0, "label": "Reading your brand identity", "state": "done", "note": " · ".join(ident.get("found", [])[:3])})
    b = repo.get_brand(bid)
    if not (b.get("brain") or {}).get("positioning"):
        async def on(kind, data):  # the understanding is one step of the flow: its own "done" is not the end
            if kind != "done":
                await emit(kind, data)
        b = await command.refresh(bid, on)
    await emit("step", {"n": 0, "label": "Planning the month", "state": "run"})
    b = repo.get_brand(bid)
    f = await plan(b, emit)
    await emit("step", {"n": 0, "label": "Planning the month", "state": "done", "note": f"{len(f['items'])} posts from {f['items'][0]['date'] if f['items'] else ''}"})
    b = repo.get_brand(bid)
    b["autopilot"] = True
    repo.save_brand(b)
    if f["items"]:
        await make(bid, f["items"][0]["id"], emit)
    await emit("done", {"brand_id": bid})
    return repo.get_brand(bid).get("flow") or {}


async def tick(b: dict, log) -> None:
    """Called by autopilot: keeps the line moving without being asked."""
    f = sync(b)
    if not f.get("items"):
        return
    today = dt.date.today()
    repo.save_brand(b)
    # approved posts go out on their day where Instagram is connected
    for it in f["items"]:
        if it["status"] == "approved" and it.get("post_id") and dt.date.fromisoformat(it["date"]) <= today:
            p = repo.get_post(it["post_id"])
            pub = await publish.maybe_publish(p)
            if pub.get("published"):
                p["status"], p["url"] = "posted", pub.get("url", "")
                repo.save_post(p)
                log(f"{b['brand']}: posted “{p.get('title')}” on its day")
    # the next post due within a week gets made (one per tick; at most two waiting for your OK)
    waiting = sum(it["status"] == "awaiting" for it in f["items"])
    due = next((it for it in f["items"] if it["status"] == "planned" and dt.date.fromisoformat(it["date"]) <= today + dt.timedelta(days=7)), None)
    if due and waiting < 2:
        it = await make(b["id"], due["id"])
        if it.get("post_id"):
            log(f"{b['brand']}: made the {it['date']} post, waiting for your OK")
    # the month is nearly over: the next one is planned from what worked
    if all(dt.date.fromisoformat(it["date"]) < today + dt.timedelta(days=3) for it in f["items"]):
        old = [it for it in f["items"]]
        nf = await plan(repo.get_brand(b["id"]))
        b2 = repo.get_brand(b["id"])
        b2["flow"]["past"] = (f.get("past") or [])[-40:] + old
        repo.save_brand(b2)
        log(f"{b['brand']}: planned next month ({len(nf['items'])} posts), learning from {nf.get('learned_from')}")
