"""Produces a campaign kit: one hero photo -> 4 post creatives + a kinetic reel -> a ZIP to download."""
import json
import re
import zipfile
from pathlib import Path
from typing import Awaitable, Callable

from . import camera, frames, kit_render, motion
from .common import media_url, run_dir

Emit = Callable[[str, dict], Awaitable[None]]
PHOTO_STYLE = ("premium commercial photography for an Indian brand campaign, editorial, natural light, rich colour, "
               "tack-sharp focus on the subject, crisp detail, no motion blur, people look natural and happy, fully clothed, "
               "no text, no labels, no logos, no watermark")


async def shoot_photo(run_id: str, kit: dict, emit: Emit):
    """One hero photo for the whole campaign (consistency is what makes it look like a campaign)."""
    base = run_dir(run_id) / "kit"
    (base / "posts").mkdir(parents=True, exist_ok=True)
    photo = base / "photo.jpg"
    prompt = f"{frames.unblur(kit['photo'])}. {kit.get('photo_style') or ''} {PHOTO_STYLE}"[:900]
    if kit.get("art_note"):
        prompt = (f"Art direction: {kit['art_note']}. No typography, labels or watermarks. "
                  f"{kit.get('photo_style', '')}. Subject: {kit['photo']}")[:900]
    kind = await frames.generate(prompt, photo, frames.seed_for(run_id, 0), 1024, 1280, free_only=True)
    if kind == "ai" and frames.sharpness(photo) < frames.SHARP_ENOUGH:
        kind = "blurry"  # never ship a smeared photo - and never pay for a second one: the backdrop below stands in
    if kind != "ai":
        frames.fallback(photo, frames.seed_for(run_id, 2))
    await emit("photo", {"url": media_url(photo), "ai": kind == "ai"})
    return photo


class _Done(Exception):
    pass


async def _populate_reel_videos(doc: dict, brief: dict, kit: dict, durations=None) -> None:
    """Leave campaign art intact when suitable free footage isn't available."""
    import asyncio
    from . import stock
    if brief.get("no_motion"):
        return
    try:
        await asyncio.wait_for(stock.select(doc, brief, durations), 105)
    except TimeoutError:
        doc["reel"]["stock_notice"] = "Footage search timed out. The existing visuals were kept."


async def _shoot(run_id: str, kit: dict, brief: dict, emit: Emit, base, out: dict) -> bool:
    from ..editor import doc as editor_doc
    doc = editor_doc.build({"run_id": run_id, "kit": kit, "brief": {"direction_reel": {}, **brief}})
    await emit("kit_stage", {"stage": "footage"})
    sc = doc["reel"]["scenes"]
    audio = await editor_doc.reel_audio(
        run_id, [s["vo"] for s in sc], doc["reel"].get("voice") or "auto", doc["reel"]["mood"],
        [s.get("dur") for s in sc], 3.2, doc["reel"]["voice"] != "none",
        target=doc["reel"]["target"], pace=doc["reel"]["pace"], roles=[s.get("role") or "" for s in sc], emotions=[s.get("emotion") or "" for s in sc],
    )
    for scene, duration in zip(sc, audio["durs"]):
        scene["auto_seconds"] = duration
    await _populate_reel_videos(doc, brief, kit, audio["durs"])
    out["doc"] = doc
    if kit.get("worlds") and not brief.get("classic"):
        await emit("kit_stage", {"stage": "posts"})
        for f, p in zip(await camera.posts(doc, base / "posts"), kit["posts"]):
            item = {"url": media_url(f), "layout": p.get("type") or "post", "caption": p.get("caption", ""), "headline": p.get("headline", "")}
            out["posts"].append(item)
            await emit("post", item)
        if not brief.get("no_motion"):
            try:
                out["motion"] = [media_url(f) for f in await camera.motion(doc, base / "posts")]
            except Exception as e:
                print("motion", type(e).__name__, str(e)[:200])
    await emit("kit_stage", {"stage": "reel"})
    r = await camera.reel(doc, audio, base)
    out.update(reel=media_url(r["path"]), poster=media_url(r["poster"]), duration=r["duration"])
    await emit("reel", {"url": out["reel"], "poster": out["poster"], "duration": r["duration"]})
    return True


async def produce(run_id: str, kit: dict, brief: dict, emit: Emit, photo_task=None, folder: str = "kit") -> dict:
    base = run_dir(run_id) / folder
    (base / "posts").mkdir(parents=True, exist_ok=True)
    out = {"photo": None, "posts": [], "reel": None, "poster": None, "duration": None, "package": None}
    await emit("kit_stage", {"stage": "photo"})
    photo = await photo_task if photo_task else await shoot_photo(run_id, kit, emit)
    out["photo"] = media_url(photo)

    # the art director's world: posts and reel rendered with the same engine the client edits in
    shot = False
    if (brief.get("direction_reel") or (kit.get("worlds") and not brief.get("classic"))) and camera.available():
        try:
            shot = await _shoot(run_id, kit, brief, emit, base, out)
        except Exception as e:
            print("camera", type(e).__name__, str(e)[:300])

    # posts
    await emit("kit_stage", {"stage": "posts"})
    for i, p in enumerate(kit["posts"] if not out["posts"] else []):
        path = base / "posts" / f"{i + 1}-{p['layout']}.png"
        try:
            scene = run_dir(run_id) / "kit" / Path(str(p.get("scene_file") or "")).name
            source = scene if scene.name.startswith("scene-") and scene.is_file() else photo
            await kit_render.post(p["layout"], p, kit, brief, source, path)
            item = {"url": media_url(path), "layout": p["layout"], "caption": p.get("caption", ""), "headline": p.get("headline", "")}
            out["posts"].append(item)
            await emit("post", item)
        except Exception as e:
            print("post", i + 1, e)
            await emit("warn", {"msg": f"Post {i + 1} could not be drawn."})

    # the reel: one voice take, original music, motion design
    await emit("kit_stage", {"stage": "reel"})
    try:
        if shot:
            raise _Done
        r = await motion.reel(kit, brief, photo, base)
        out.update(reel=media_url(r["path"]), poster=media_url(r["poster"]), duration=r["duration"])
        await emit("reel", {"url": out["reel"], "poster": out["poster"], "duration": r["duration"]})
    except _Done:
        pass
    except Exception as e:
        print("reel", e)
        await emit("warn", {"msg": "The ad could not be finished this time."})

    # the package
    await emit("kit_stage", {"stage": "package"})
    _docs(base, kit, brief)
    slug = re.sub(r"[^a-z0-9]+", "-", brief["brand"].lower()).strip("-") or "brand"
    pkg = base / f"{slug}-campaign-kit.zip"
    keep = {".mp4", ".png", ".jpg", ".txt", ".srt", ".json"}
    with zipfile.ZipFile(pkg, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(base.rglob("*")):
            if f.is_file() and f.suffix in keep and f.name not in ("music.wav",):
                z.write(f, f.relative_to(base).as_posix())
    out["package"] = media_url(pkg)
    await emit("package", {"url": out["package"]})
    return out


def _docs(base, kit: dict, brief: dict) -> None:
    k = kit
    (base / "campaign.txt").write_text("\n".join([
        f"{brief['brand']} - {k['idea']['name']}", "", f"TAGLINE: {k['idea']['line']}", "",
        f"THE IDEA: {k['idea']['summary']}", f"WHY IT WORKS: {k['idea']['why']}", f"INSIGHT: {k['brand']['insight']}",
        f"BRAND VOICE: {k['brand']['voice']}", f"COLOURS: {', '.join(k['brand']['colors'])}", "",
        "REEL SCRIPT"] + [f"  {i + 1}. ON SCREEN: {b['text']}  |  VOICE: {b['vo']}" for i, b in enumerate(k["reel"])] + [
        "", "POSTS"] + [f"  {i + 1}. [{p['layout']}] {p['headline']} - {p.get('sub', '')}\n     Caption: {p.get('caption', '')}"
                        for i, p in enumerate(k["posts"])] + ["", "HASHTAGS: " + " ".join(k.get("hashtags", [])),
        "", "Paid posts carry #ad (ASCI). AI-assisted visuals are labelled."]), encoding="utf-8")
    (base / "captions.txt").write_text("\n\n".join(f"Post {i + 1}:\n{p.get('caption', '')} {' '.join(k.get('hashtags', []))}"
                                                   for i, p in enumerate(k["posts"])), encoding="utf-8")
    (base / "campaign.json").write_text(json.dumps({"brief": brief, "kit": k}, ensure_ascii=False, indent=2), encoding="utf-8")
