"""Produces a campaign kit: one hero photo -> 4 post creatives + a kinetic reel -> a ZIP to download."""
import asyncio
import json
import re
import zipfile
from typing import Awaitable, Callable

from . import frames, kit_render, motion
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
    prompt = f"{frames.unblur(kit['photo'])}. {PHOTO_STYLE}"[:900]
    kind = await frames.generate(prompt, photo, frames.seed_for(run_id, 0), 1024, 1280)
    if kind == "ai" and frames.sharpness(photo) < frames.SHARP_ENOUGH:
        kind = "blurry"  # never ship a smeared photo: shoot it again
    if kind != "ai":
        wait = frames.limited_wait()
        if wait:
            await emit("kit_wait", {"what": "photo", "seconds": round(wait)})
            await asyncio.sleep(wait + 1)
        kind = await frames.generate(prompt, photo, frames.seed_for(run_id, 1), 1024, 1280)
        if kind == "ai" and frames.sharpness(photo) < frames.SHARP_ENOUGH:
            kind = "blurry"
    if kind != "ai":
        frames.fallback(photo, frames.seed_for(run_id, 2))
    await emit("photo", {"url": media_url(photo), "ai": kind == "ai"})
    return photo


async def produce(run_id: str, kit: dict, brief: dict, emit: Emit, photo_task=None, folder: str = "kit") -> dict:
    base = run_dir(run_id) / folder
    (base / "posts").mkdir(parents=True, exist_ok=True)
    out = {"photo": None, "posts": [], "reel": None, "poster": None, "duration": None, "package": None}
    await emit("kit_stage", {"stage": "photo"})
    photo = await photo_task if photo_task else await shoot_photo(run_id, kit, emit)
    out["photo"] = media_url(photo)

    # posts
    await emit("kit_stage", {"stage": "posts"})
    for i, p in enumerate(kit["posts"]):
        path = base / "posts" / f"{i + 1}-{p['layout']}.png"
        try:
            await kit_render.post(p["layout"], p, kit, brief, photo, path)
            item = {"url": media_url(path), "layout": p["layout"], "caption": p.get("caption", ""), "headline": p.get("headline", "")}
            out["posts"].append(item)
            await emit("post", item)
        except Exception as e:
            await emit("warn", {"msg": f"post {i + 1}: {str(e)[:200]}"})

    # the reel: one voice take, original music, motion design
    await emit("kit_stage", {"stage": "reel"})
    try:
        r = await motion.reel(kit, brief, photo, base)
        out.update(reel=media_url(r["path"]), poster=media_url(r["poster"]), duration=r["duration"])
        await emit("reel", {"url": out["reel"], "poster": out["poster"], "duration": r["duration"]})
    except Exception as e:
        await emit("warn", {"msg": f"reel: {str(e)[:300]}"})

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
