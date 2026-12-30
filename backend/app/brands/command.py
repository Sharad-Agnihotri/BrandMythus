"""Commands for a brand: POST (the 8-step autonomous campaign), REFRESH (re-learn the brand & market), REPORT.

POST
 1. analyse the brand's latest growth data          5. generate the assets (reel, posts, copy)
 2. identify the best current opportunity            6. validate brand consistency & quality (auto-fix once)
 3. select the campaign theme                        7. prepare for publishing (or publish via integration)
 4. develop concept, story & messaging               8. set up tracking so results feed the next POST
"""
import asyncio
import time
import uuid

from .. import store
from ..agents import art, kit as creative, llm, pipeline
from ..intel import intake
from ..production import kit_desk
from . import intel, publish, repo, sync

Emit = callable


async def _noop(kind, data):
    pass


def _ensure_assets(b: dict) -> dict:
    brief = {k: b.get(k) for k in ("brand", "product", "truth", "audience", "tone", "language", "market", "website", "logo_id", "product_id",
                                   "price", "proof", "offer", "content_types", "styles", "photo_mode", "color", "humour", "premium",
                                   "always", "never", "inspiration", "look", "product_ids", "understood", "identity")}
    brief["tone"] = brief.get("tone") or ["relatable"]
    brief["market"] = brief.get("market") or "IN"
    for key, field in (("_logo", "logo_id"), ("_product", "product_id")):
        p = intake.upload_path(b.get(field, ""))
        brief[key] = str(p) if p else ""
    return brief


async def refresh(bid: str, emit=_noop, full: bool = True) -> dict:
    b = repo.get_brand(bid)
    if full or not (b.get("brain") or {}).get("positioning"):
        await emit("step", {"n": 0, "label": "Understanding the brand", "state": "run"})
        b["brain"] = await intel.brain(b)
        if not b["brain"].get("positioning"):  # the AI gave no answer: keep what we knew, say so plainly
            await emit("error", {"msg": "We couldn't study the brand just now - our team is very busy. Please try again in a little while."})
            return repo.get_brand(bid)
        b["brain"]["sig"] = sync.signature(b)
        await emit("brain", b["brain"])
        await emit("step", {"n": 0, "label": "Understanding the brand", "state": "done", "note": b["brain"].get("positioning", "")})
        await emit("step", {"n": 0, "label": "Studying the culture", "state": "run"})
        b["culture"] = await intel.culture(b)
        await emit("culture", b["culture"])
        await emit("step", {"n": 0, "label": "Studying the culture", "state": "done", "note": b["culture"].get("identity", "")})
    await emit("step", {"n": 0, "label": "Watching the market", "state": "run"})
    b["intel"] = await intel.watch(b, repo.list_posts(bid))
    await emit("intel", b["intel"])
    await emit("step", {"n": 0, "label": "Watching the market", "state": "done",
                        "note": f"{len(b['intel']['trends'])} trends · {len(b['intel']['moments'])} moments · {len(b['intel']['competitor_news'])} competitor stories"})
    repo.save_brand(b)
    if full:
        repo.log_history(
            bid,
            "brand_studied",
            f"Brand study updated ({b.get('brand', '')})",
            b.get("brain", {}).get("positioning", ""),
            {"trends": len((b.get("intel") or {}).get("trends") or []), "moments": len((b.get("intel") or {}).get("moments") or [])},
        )
    else:
        repo.log_history(
            bid,
            "market_refreshed",
            f"Market radar refreshed ({b.get('brand', '')})",
            f"{len((b.get('intel') or {}).get('trends') or [])} trends · {len((b.get('intel') or {}).get('moments') or [])} dates",
        )
    await emit("done", {"brand_id": bid})
    return b


async def post(bid: str, instruction: str = "", emit=_noop, auto: bool = False) -> dict:
    b = repo.get_brand(bid)
    t0 = time.time()
    if not (b.get("brain") or {}).get("positioning"):
        b = await refresh(bid, _quiet(emit))
        if not (b.get("brain") or {}).get("positioning"):
            await emit("error", {"msg": "We couldn't study the brand just now - our team is very busy. Please try again in a little while."})
            return {}
    posts = repo.list_posts(bid)
    b["_recent"] = [p.get("title") for p in posts[:6]]

    # 1. growth data
    await emit("step", {"n": 1, "label": "Analysing growth data", "state": "run"})
    if time.time() - (b.get("intel") or {}).get("updated", 0) > 6 * 3600:
        b["intel"] = await intel.watch(b, posts)
    perf = b["intel"].get("performance") or intel.learnings(posts)
    note = (f"{perf['measured']} measured posts · avg score {perf['avg']}" + (f" · works: {perf['works'][0]['value']}" if perf.get("works") else "")) \
        if perf.get("measured") else "No results yet - this post will start the learning loop."
    await emit("step", {"n": 1, "label": "Analysing growth data", "state": "done", "note": note})

    # 2-3. opportunity + theme
    await emit("step", {"n": 2, "label": "Finding the best opportunity", "state": "run"})
    plan = await intel.opportunities(b, instruction)
    if not plan["opportunities"]:
        await emit("error", {"msg": "We couldn't find a clear idea just now - our team is very busy. Please try again in a little while."})
        return {}
    op = plan["opportunities"][plan["pick"]]
    await emit("opportunities", plan)
    await emit("step", {"n": 2, "label": "Finding the best opportunity", "state": "done", "note": op["title"]})
    await emit("step", {"n": 3, "label": "Choosing the campaign theme", "state": "done",
                        "note": f"{op.get('theme', '')} · {op.get('emotion', '')} · {op.get('format', '')}"})

    # 4. concept, story, messaging (the creative team, steered by strategy + learnings)
    await emit("step", {"n": 4, "label": "Developing the concept", "state": "run"})
    run_id = uuid.uuid4().hex[:10]
    from . import identity
    b["identity"] = await identity.for_brand(b)
    b["logo_id"] = b.get("logo_id") or b["identity"].get("logo_id") or ""
    brief = _ensure_assets(b)
    works = ", ".join(f"{w['attribute']}={w['value']}" for w in (perf.get("works") or [])[:3]) or "no data yet"
    avoid = ", ".join(f"{w['attribute']}={w['value']}" for w in (perf.get("doesnt") or [])[:3]) or "none yet"
    brief["direction"] = (f"Opportunity: {op['title']} ({op.get('why_now', '')}). Theme: {op.get('theme', '')}. Emotion: {op.get('emotion', '')}. "
                          f"Format: {op.get('format', '')}. Cultural hook: {op.get('cultural_ref', '')}. "
                          f"Audience language: {(b.get('culture', {}).get('language') or {}).get('style', '')}. "
                          f"Proven for this brand: {works}. Underperformed: {avoid}. "
                          f"Never feel artificially localised: {b.get('culture', {}).get('native_test', '')}")
    photo_task = art_task = None

    async def on_draft(draft):
        nonlocal photo_task, art_task
        art_task = asyncio.create_task(art.direct(draft, brief))
        photo_task = asyncio.create_task(pipeline.directed_photo(run_id, draft, art_task, emit, brief))
        await emit("draft", {"name": draft["idea"]["name"], "line": draft["idea"]["line"]})

    if llm.pro():
        trend_terms = [t["term"] for t in b["intel"].get("trends", [])]
        kit, used_ai = await creative.create_pro(brief, trend_terms, {"ok": False}, _relay(emit), on_draft)
        if not used_ai:  # never ship the plain template from full-studio mode: let the token budget refill and retry
            await emit("step", {"n": 4, "label": "Developing the concept", "state": "run", "note": "Our writers are busy - retrying in a moment…"})
            await asyncio.sleep(25)
            kit, used_ai = await creative.create_pro(brief, trend_terms, {"ok": False}, _relay(emit), on_draft)
    else:
        kit, used_ai = await creative.create(brief, [t["term"] for t in b["intel"].get("trends", [])], on_draft)
    await emit("step", {"n": 4, "label": "Developing the concept", "state": "done", "note": f"{kit['idea']['name']} — “{kit['idea']['line']}”"})

    # 6 (before rendering, so fixes are cheap). quality gate with one automatic fix
    await emit("step", {"n": 6, "label": "Validating brand & quality", "state": "run"})
    qa = await intel.validate(b, kit)
    if qa["score"] < 80 and qa.get("fix"):
        fixed, _ = await creative.revise(kit, brief, f"Quality review notes: {qa['fix']}. Issues: {'; '.join(qa.get('issues', [])[:3])}")
        if fixed:
            qa2 = await intel.validate(b, fixed)
            if qa2["score"] > qa["score"]:  # only keep the fix if the quality gate agrees it is better
                kit, qa = fixed, {**qa2, "fixed_from": qa["score"]}
    kit = await pipeline.dressed(kit, brief, art_task, emit)
    await emit("qa", qa)
    await emit("kit", {**kit, "ai": used_ai})
    await emit("step", {"n": 6, "label": "Validating brand & quality", "state": "done",
                        "note": f"score {qa['score']}/100" + (f" (auto-fixed from {qa['fixed_from']})" if qa.get("fixed_from") else "")})

    # 5. assets
    await emit("step", {"n": 5, "label": "Creating the assets", "state": "run"})
    run = {"run_id": run_id, "brief": brief, "kit": kit, "ai": used_ai, "production": {}, "created": time.time(), "brand_id": bid}
    store.save_run(run_id, b["brand"], run, [])
    prod = await kit_desk.produce(run_id, kit, brief, emit, photo_task)
    if prod.get("doc"):
        run["editor"] = prod.pop("doc")
    run["production"] = prod
    store.save_run(run_id, b["brand"], run, [])
    await emit("step", {"n": 5, "label": "Creating the assets", "state": "done", "note": f"{prod.get('duration', '?')}s ad · {len(prod.get('posts', []))} posts"})

    # 7. publishing
    await emit("step", {"n": 7, "label": "Preparing to publish", "state": "run"})
    pid = uuid.uuid4().hex[:10]
    p = {"id": pid, "brand_id": bid, "run_id": run_id, "created": time.time(), "title": kit["idea"]["name"],
         "line": kit["idea"]["line"], "opportunity": op, "plan": {k: plan.get(k) for k in ("growth_read", "why", "kpi", "post_time")},
         "qa": qa, "attributes": await intel.tag(kit, op), "status": "awaiting_approval" if auto else "ready",
         "assets": {"reel": prod.get("reel"), "poster": prod.get("poster"), "posts": prod.get("posts", []), "package": prod.get("package")},
         "caption": f"{(kit['posts'][0].get('caption') if kit.get('posts') else '')} {' '.join(kit.get('hashtags', []))}".strip(),
         "metrics": {}, "instruction": instruction}
    pub = await publish.maybe_publish(p) if not auto else {"published": False, "reason": "Autopilot drafts wait for your approval."}
    p["publish"] = pub
    if pub.get("published"):
        p["status"], p["url"] = "posted", pub.get("url", "")
    repo.save_post(p)
    repo.log_history(
        bid,
        "campaign_published" if pub.get("published") else "campaign_created",
        f"{'Published' if pub.get('published') else 'Created'} campaign: {kit['idea']['name']}",
        kit["idea"]["line"],
        {"run_id": run_id, "post_id": pid, "reel": prod.get("reel"), "poster": prod.get("poster"), "package": prod.get("package"), "auto": auto, "instruction": instruction},
        ts=p["created"],
    )
    await emit("step", {"n": 7, "label": "Preparing to publish", "state": "done",
                        "note": "Published to Instagram" if pub.get("published") else f"Ready · best time: {plan.get('post_time', 'evening')} · {pub.get('reason', '')}"})

    # 8. tracking
    await emit("step", {"n": 8, "label": "Tracking & learning", "state": "done",
                        "note": f"Goal: {plan.get('kpi', '')}. Results feed the next POST."})
    await emit("campaign", p)
    await emit("done", {"brand_id": bid, "post_id": pid, "run_id": run_id, "seconds": round(time.time() - t0, 1)})
    return p


async def report(bid: str, emit=_noop) -> dict:
    b = repo.get_brand(bid)
    posts = repo.list_posts(bid)
    perf = intel.learnings(posts)
    data, _ = await llm.complete_json(
        "You are the growth analyst. Write a short, honest growth report a founder can act on. Strict JSON only.",
        f"BRAND: {b['brand']} · goal: {b.get('objective')}\nLEARNINGS: {perf}\nPOSTS: {[{'title': p.get('title'), 'metrics': p.get('metrics'), 'attributes': p.get('attributes')} for p in posts[:12]]}\n"
        'Return {"headline": "one sentence", "working": ["..."], "not_working": ["..."], "next_moves": ["3 concrete moves"]}', providers=llm.available(), tier="analysis")
    out = {**(data or {}), "learnings": perf}
    await emit("report", out)
    await emit("done", {"brand_id": bid})
    return out


def _relay(emit):
    """Pass the creative team's own events through, renamed so the HQ can show them inside step 4."""
    async def r(kind, data):
        if kind in ("routes", "chosen", "research"):
            await emit(f"creative_{kind}", data)
    return r


def _quiet(emit):
    async def q(kind, data):
        if kind in ("step", "brain", "culture", "intel"):
            await emit(kind, data)
    return q
