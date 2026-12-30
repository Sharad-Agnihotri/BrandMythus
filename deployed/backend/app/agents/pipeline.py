"""The agency, end to end:  brief -> creative director (one AI call) -> production -> campaign kit."""
import asyncio
import re
import time
import uuid
from typing import Awaitable, Callable

from .. import store
from ..intel import intake, pulse
from ..production import kit_desk
from . import kit as creative, llm

Emit = Callable[[str, dict], Awaitable[None]]


async def _noop(kind: str, data: dict) -> None:
    pass


async def trend_terms(brief: dict) -> list[str]:
    keywords = re.findall(r"[a-zA-Z]{4,}", f"{brief['product']} {brief['truth']}")
    try:
        data = await asyncio.wait_for(pulse.trends(brief.get("market", "IN"), keywords, 10), 12)
        return [t["term"] for t in data["trends"] if not t["sensitive"]]
    except Exception:
        return []


async def run(brief: dict, emit: Emit = _noop, produce: bool = True) -> dict:
    t0 = time.time()
    # the brand's own assets travel with the brief to production
    for key, field in (("_logo", "logo_id"), ("_product", "product_id")):
        p = intake.upload_path(brief.get(field, ""))
        brief[key] = str(p) if p else ""
    run_id = uuid.uuid4().hex[:10]
    await emit("run", {"run_id": run_id, "engine": llm.label()})

    # 1. read the brief (+ what's trending, as optional topical fuel)
    await emit("stage", {"stage": "think"})
    if not brief.get("understood"):  # nobody confirmed a reading (e.g. an API call): Groq reads the brief first
        brief["understood"] = await creative.understand(brief, None, await trend_terms(brief))
        await emit("understood", brief["understood"])
    trends = (brief.get("understood") or {}).get("hooks") or []  # only trends the planner judged relevant
    if llm.available():
        await emit("thinking", {"queue": round(llm.wait_seconds())})
    photo_task = None

    async def on_draft(draft: dict):
        nonlocal photo_task
        # the photo shoot starts as soon as the idea exists, while the copy chief edits the words
        photo_task = asyncio.create_task(kit_desk.shoot_photo(run_id, draft, emit))
        await emit("draft", {"name": draft["idea"]["name"], "line": draft["idea"]["line"]})
        if llm.available():
            await emit("editing", {"queue": round(llm.wait_seconds())})

    if llm.pro():
        # the full agency process: read the brand's site, explore 3 routes, pick one, write, polish
        site = await intake.read_site(brief.get("website", "")) if brief.get("website") else {"ok": False}
        kit, used_ai = await creative.create_pro(brief, trends, site, emit, on_draft)
    else:
        kit, used_ai = await creative.create(brief, trends, on_draft)
    await emit("kit", {**kit, "ai": used_ai})

    result = {"run_id": run_id, "brief": brief, "kit": kit, "ai": used_ai, "production": {}, "created": time.time()}
    store.save_run(run_id, brief["brand"], result, [])

    # 2. make it
    if produce:
        await emit("stage", {"stage": "make"})
        result["production"] = await kit_desk.produce(run_id, kit, brief, emit, photo_task)
    result["seconds"] = round(time.time() - t0, 1)
    store.save_run(run_id, brief["brand"], result, [])
    await emit("done", {"run_id": run_id, "seconds": result["seconds"]})
    return result


async def revise(run_id: str, message: str, emit: Emit = _noop) -> dict:
    """Client feedback -> the creative director edits the kit -> a new version is rendered."""
    import shutil
    from ..production.common import run_dir

    r = store.get_run(run_id)
    await emit("stage", {"stage": "revise"})
    if llm.available():
        await emit("thinking", {"queue": round(llm.wait_seconds())})
    kit, reply = await creative.revise(r["kit"], r["brief"], message)
    if not kit:
        await emit("reply", {"text": "I couldn't make that change cleanly - could you say it another way?", "ok": False})
        await emit("done", {"run_id": run_id})
        return r
    await emit("reply", {"text": reply, "ok": True})
    await emit("kit", {**kit, "ai": True})
    versions = r.setdefault("versions", [])
    n = len(versions) + 2
    folder = f"kit_v{n}"
    base = run_dir(run_id) / folder
    base.mkdir(parents=True, exist_ok=True)
    src_photo = run_dir(run_id) / (versions[-1]["folder"] if versions else "kit") / "photo.jpg"
    shutil.copy(src_photo, base / "photo.jpg")

    async def same_photo():
        await emit("photo", {"url": f"/media/{run_id}/{folder}/photo.jpg", "ai": True})
        return base / "photo.jpg"

    await emit("stage", {"stage": "make"})
    prod = await kit_desk.produce(run_id, kit, r["brief"], emit, asyncio.create_task(same_photo()), folder)
    versions.append({"folder": folder, "message": message, "reply": reply, "created": time.time()})
    r["kit"], r["production"] = kit, prod
    if r.get("editor"):  # the styled posts follow the new copy; the client's carousel and reel edits stay
        from ..editor.doc import singles
        ed = r["editor"]
        ed["posts"] = singles(kit, r["brief"], ed["brand"], ed.get("library", []), next((a for a in ed.get("library", []) if a["kind"] == "ai"), None))
    store.save_run(run_id, r["brief"]["brand"], r, [])
    await emit("done", {"run_id": run_id, "version": n})
    return r
