"""The agency, end to end:  brief -> creative director (one AI call) -> production -> campaign kit."""
import asyncio
import re
import time
import uuid
from typing import Awaitable, Callable

from .. import store
from ..brands import sync as hq
from ..intel import intake, trends, web
from ..production import kit_desk
from . import art, kit as creative, llm

Emit = Callable[[str, dict], Awaitable[None]]


async def _noop(kind: str, data: dict) -> None:
    pass


async def trend_terms(brief: dict) -> list[str]:
    try:
        board = await asyncio.wait_for(trends.board(), 20)
        return [f"{t['term']} ({t['label']})" for t in board["items"] if t["confirmed"]][:12]
    except Exception:
        return []


async def directed_photo(run_id: str, draft: dict, art_task, emit: Emit, brief=None):
    """The campaign photo, shot the way the art director wants it (or plainly, if the director is slow)."""
    draft = {**draft, "art_note": (brief or {}).get("look", "")}
    try:
        worlds = await asyncio.wait_for(asyncio.shield(art_task), 45)
        draft = {**draft, "photo_style": worlds[0].get("photo_style", "")}
    except Exception:
        pass
    return await kit_desk.shoot_photo(run_id, draft, emit)


async def dressed(kit: dict, brief: dict, art_task, emit: Emit) -> dict:
    """The kit with its visual worlds. Never stops a campaign."""
    if brief.get("classic"):
        return kit
    try:
        await emit("art", {"step": "design"})
        worlds = await (art_task or art.direct(kit, brief))
        kit = await art.dress(kit, brief, worlds)
        await emit("art", {"step": "done", "names": [w["name"] for w in worlds]})
    except Exception as e:
        print("art", type(e).__name__, str(e)[:200])
    return kit


async def run(brief: dict, emit: Emit = _noop, produce: bool = True) -> dict:
    t0 = time.time()
    # the brand's own assets travel with the brief to production
    for key, field in (("_logo", "logo_id"), ("_product", "product_id")):
        p = intake.upload_path(brief.get(field, ""))
        brief[key] = str(p) if p else ""
    run_id = uuid.uuid4().hex[:10]
    await emit("run", {"run_id": run_id})
    hq.safely(hq.upsert, brief)  # the brand appears in Brand HQ by itself
    from ..brands import identity
    ident_task = asyncio.create_task(identity.for_brief(brief))  # its own colours, type and logo, read while the idea is found

    # 1. read the brief (+ what's trending, as optional topical fuel)
    await emit("stage", {"stage": "think"})
    if not brief.get("understood"):  # nobody confirmed a reading (e.g. an API call): Groq reads the brief first
        brief["understood"] = await creative.understand(brief, None, await trend_terms(brief))
        await emit("understood", brief["understood"])
    hooks = (brief.get("understood") or {}).get("hooks") or []  # only trends the planner judged relevant
    if llm.available():
        await emit("thinking", {"queue": round(llm.wait_seconds())})
    photo_task = art_task = None

    async def on_draft(draft: dict):
        nonlocal photo_task, art_task
        # the art director starts as soon as the idea exists; the photo is shot in that world, while the words are written
        async def directed():
            brief["identity"] = await ident_task
            if brief["identity"].get("found"):
                await emit("art", {"step": "identity", "found": brief["identity"]["found"]})
            return await art.direct(draft, brief)
        art_task = asyncio.create_task(directed())
        photo_task = asyncio.create_task(directed_photo(run_id, draft, art_task, emit, brief))
        await emit("draft", {"name": draft["idea"]["name"], "line": draft["idea"]["line"]})
        if llm.available():
            await emit("editing", {"queue": round(llm.wait_seconds())})

    if llm.pro():
        # the full agency process: read the brand's site, explore 3 routes, pick one, write, polish
        found = await web.research(brief, emit)  # cached from the check screen when the client came through it
        site = found["site"]
        brief["_web_notes"] = web.findings_text(found)
        kit, used_ai = await creative.create_pro(brief, hooks, site, emit, on_draft)
    else:
        kit, used_ai = await creative.create(brief, hooks, on_draft)
    if not used_ai:  # the free AI is at its limit: a placeholder campaign would look like our work, so stop and say so
        for t in (art_task, photo_task):
            if t:
                t.cancel()
        from ..jobs import Busy
        raise Busy("Today's free AI allowance is used up, so we stopped instead of making weak ads. It refills gradually over the "
                   "next few hours (fully within a day). Your answers are saved - try again later.")
    kit = await dressed(kit, brief, art_task, emit)
    try:  # a hero object for every post, cut out so the type can go behind and around it
        from ..production import concepts
        await concepts.make(run_id, kit, emit, brief)
    except Exception as e:
        print("concepts", type(e).__name__, str(e)[:200])
    await emit("kit", {**kit, "ai": used_ai})

    result = {"run_id": run_id, "brief": brief, "kit": kit, "ai": used_ai, "production": {}, "created": time.time()}
    store.save_run(run_id, brief["brand"], result, [])

    # 2. make it
    if produce:
        await emit("stage", {"stage": "make"})
        result["production"] = await kit_desk.produce(run_id, kit, brief, emit, photo_task)
        if result["production"].get("doc"):
            result["editor"] = result["production"].pop("doc")
    result["seconds"] = round(time.time() - t0, 1)
    store.save_run(run_id, brief["brand"], result, [])
    hq.safely(hq.add_run, result)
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
    if r["kit"].get("worlds") and not r["brief"].get("classic"):  # the same worlds, new words on the things
        old = r["kit"]["worlds"]
        scenes = {p.get("type"): p["scene_file"] for p in r["kit"]["posts"] if p.get("scene_file")}
        for post in kit["posts"]:
            if post.get("type") in scenes:
                post["scene_file"] = scenes[post["type"]]
        kit = await art.dress(kit, r["brief"], old)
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
    made = prod.pop("doc", None)
    versions.append({"folder": folder, "message": message, "reply": reply, "created": time.time()})
    r["kit"], r["production"] = kit, prod
    if r.get("editor"):  # the styled posts follow the new copy; the client's carousel and reel edits stay
        from ..editor.doc import singles
        ed = r["editor"]
        ed["posts"] = singles(kit, r["brief"], ed["brand"], ed.get("library", []), next((a for a in ed.get("library", []) if a["kind"] == "ai"), None))
    store.save_run(run_id, r["brief"]["brand"], r, [])
    hq.safely(hq.add_run, r)
    await emit("done", {"run_id": run_id, "version": n})
    return r
