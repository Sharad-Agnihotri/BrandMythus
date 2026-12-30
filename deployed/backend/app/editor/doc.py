"""The editable project behind every campaign: carousel slides, the reel timeline, the look and the media library.

The browser editor renders it live (canvas) and exports PNG / ZIP / MP4; the server only keeps it and supplies
media, voice and music."""
import asyncio
import hashlib
import json
import time
from pathlib import Path

from .. import config, store
from ..intel import intake
from ..production import music, voice
from ..production.common import RUNS_DIR, ffmpeg, media_url, run_dir
from . import copy, media

THEME_FOR_TONE = {"roast": "bold", "absurd": "tweet", "internet": "tweet", "relatable": "bold", "nostalgic": "editorial",
                  "wholesome": "editorial", "dramatic": "noir"}
MOOD = {"absurd": "playful", "internet": "playful", "relatable": "upbeat", "roast": "upbeat",
        "nostalgic": "warm", "wholesome": "warm", "dramatic": "dramatic"}


def _brief_paths(brief: dict) -> tuple[Path | None, Path | None]:
    logo = intake.upload_path(brief.get("logo_id", "")) or (Path(brief["_logo"]) if brief.get("_logo") and Path(brief["_logo"]).exists() else None)
    product = intake.upload_path(brief.get("product_id", "")) or (Path(brief["_product"]) if brief.get("_product") and Path(brief["_product"]).exists() else None)
    return logo, product


def build(run: dict) -> dict:
    """A first draft of the editable project, straight from the campaign kit (instant, no AI call)."""
    kit, brief = run["kit"], run["brief"]
    logo, product = _brief_paths(brief)
    lib = []
    brand = {"name": brief["brand"], "handle": "@" + "".join(ch for ch in brief["brand"].lower() if ch.isalnum()),
             "colors": kit["brand"]["colors"], "logo": None, "logo_colors": [], "product": None, "cutout": None}
    if logo:
        a = media.import_file(logo, "logo", "Your logo")
        brand["logo"] = a["url"]
        brand["logo_colors"] = media.logo_colors(logo)
    if product:
        a = media.import_file(product, "product", "Your product photo")
        lib.append(a)
        brand["product"] = a["url"]
        cut = media.cutout(product)
        if not cut.get("error"):
            lib.insert(0, cut)
            brand["cutout"] = cut["url"]
    extra = []  # more angles of the product, from the brief's extra uploads
    for uid in (brief.get("product_ids") or [])[1:4]:
        pth = intake.upload_path(uid)
        if pth:
            extra.append(media.import_file(pth, "product", "Your product photo"))
    lib += extra
    folder = "kit"
    photo = RUNS_DIR / run["run_id"] / folder / "photo.jpg"
    hero = None
    if photo.exists() and media.sharpness(photo) >= media.SHARP_ENOUGH:  # a smeared photo never goes in front of a client
        hero = media.import_file(photo, "ai", "AI photo")
        lib.append(hero)
    hero_id = (brand["cutout"] and lib[0]["id"]) or (hero and hero["id"]) or None
    photo_id = (hero and hero["id"]) or (lib[0]["id"] if lib else None)

    posts = singles(kit, brief, brand, lib, hero)
    fb = copy.fallback(brief, kit)
    slides = []
    for i, s in enumerate(fb["slides"]):
        slide = _with_image(s, i, photo_id, hero_id)
        if not slide["img"] and s.get("image") in ("photo", "product"):
            slide["wants"] = "photo"
        slides.append(slide)
    tone = next((t for t in brief.get("tone") or [] if t in THEME_FOR_TONE), "relatable")
    scenes = []
    for i, b in enumerate(kit.get("reel", [])):
        vis = {"type": "color"}
        if b.get("show") == "photo":
            vis = {"type": "product", "asset": brand["cutout"] and lib[0]["id"]} if brand["cutout"] and not any(
                s["visual"]["type"] == "product" for s in scenes) else ({"type": "image", "asset": photo_id} if photo_id else {"type": "color"})
        scenes.append({"id": f"sc{i}", "text": b.get("text") or b.get("vo", ""), "vo": b.get("vo") or b.get("text", ""),
                       "dur": None, "visual": vis, "anim": ["pop", "slide", "pop", "zoom", "type"][i % 5],
                       "transition": ["cut", "slide", "zoom", "wipe", "fade", "slide"][i % 6]})
        if b.get("show") == "photo" and vis["type"] == "color":
            scenes[-1]["wants"] = "photo"  # filled as soon as a sharp photo exists
    kit_posts = kit.get("posts", [])
    return {
        "v": 1, "run_id": run["run_id"], "brand": brand, "language": brief.get("language", "Hinglish"),
        "look": {"theme": ((brief.get("styles") or [None])[0] or THEME_FOR_TONE[tone]), "fonts": "auto", "palette": kit["brand"]["colors"], "aspect": "4:5"},
        "posts": posts, "carousel": slides, "caption": fb["caption"], "hashtags": kit.get("hashtags", []),
        "reel": {"aspect": "9:16", "voice": "auto", "mood": MOOD.get(tone, "upbeat"), "captions": True, "bars": True,
                 "scenes": scenes, "end": {"line": kit["idea"]["line"], "cta": (kit_posts[0].get("cta") if kit_posts else "") or "Link in bio"}},
        "library": lib, "queries": [brief.get("product", "")], "needs_copy": True, "scene_prompts": [kit.get("photo", "")] if not hero else [], "updated": time.time(),
    }


def singles(kit: dict, brief: dict, brand: dict, lib: list, hero: dict | None) -> list[dict]:
    """The campaign's single posts as editable designs: each in one of the client's chosen styles, with their real
    product wherever the post is about the product."""
    styles = [x for x in (brief.get("styles") or []) if x] or ["bold", "editorial", "tweet", "noir"]
    cuts = [a for a in lib if a["kind"] == "cutout"]
    products = cuts or [a for a in lib if a["kind"] == "product"]  # a clean cut-out always beats the raw photo
    mode = brief.get("photo_mode") or "product"
    out, used = [], 0
    for i, p in enumerate(kit.get("posts", [])[:4]):
        want = p.get("photo") or "scene"
        img = None
        if mode != "type" and want != "none":
            if (want == "product" or mode == "product") and products:
                img = products[used % len(products)]["id"]
                used += 1
            elif hero:
                img = hero["id"]
            elif products:
                img = products[0]["id"]
        body = p.get("sub", "")
        title = p.get("headline", "")
        theme = styles[i % len(styles)]
        if p.get("kind") == "chat" and theme != "cover" and ":" not in title:  # a meme reads as a chat: the audience, then the reply
            title = f"Friend: {title}"
            body = body if (not body or ":" in body[:20]) else f"{brand['name']}: {body}"
        out.append({"id": f"p{i}-{int(time.time() * 1000) % 100000}", "kind": p.get("kind") or "point", "type": p.get("type", ""),
                    "kicker": p.get("kicker", ""), "title": title, "body": body, "img": img, "theme": theme,
                    "focus": {"x": 0.5, "y": 0.45, "zoom": 1.0}, "logo": True, "single": True,
                    "cta": p.get("cta", ""), "caption": p.get("caption", "")})
    return out


def _with_image(s: dict, i: int, photo_id, hero_id) -> dict:
    pick = {"photo": photo_id, "product": hero_id or photo_id}.get(s.get("image"), None)
    return {"id": f"s{i}-{int(time.time() * 1000) % 100000}", "kind": s["kind"], "kicker": s["kicker"], "title": s["title"],
            "body": s["body"], "img": pick, "focus": {"x": 0.5, "y": 0.45, "zoom": 1.0}, "logo": True}


def get(run_id: str) -> dict | None:
    run = store.get_run(run_id)
    if not run or "kit" not in run:
        return None
    if run.get("editor"):
        ed = run["editor"]
        if "posts" not in ed:  # projects saved before single posts existed
            lib = ed.get("library", [])
            ed["posts"] = singles(run["kit"], run["brief"], ed["brand"], lib, next((a for a in lib if a["kind"] == "ai"), None))
            store.save_run(run_id, run["brief"]["brand"], run, [])
        return ed
    doc = build(run)
    run["editor"] = doc
    store.save_run(run_id, run["brief"]["brand"], run, [])
    return doc


def save(run_id: str, doc: dict) -> dict:
    run = store.get_run(run_id)
    doc["updated"] = time.time()
    run["editor"] = doc
    store.save_run(run_id, run["brief"]["brand"], run, [])
    return {"ok": True, "updated": doc["updated"]}


async def write_carousel(run_id: str, direction: str = "", n: int = 7) -> dict:
    """AI carousel + real photos to go with it. Returns {slides, caption, hashtags, library_add}."""
    run = store.get_run(run_id)
    doc = run.get("editor") or build(run)
    brief = dict(run["brief"])
    res = await copy.carousel(brief, run["kit"], direction, n)
    lib = doc.get("library", [])
    # only professional stock is placed automatically; free community photos are too hit-and-miss (search them by hand)
    found = await stock_for(res.get("image_queries") or [brief.get("product", "")], limit=5) if config.PEXELS_API_KEY else []
    have = {a["id"] for a in lib}
    new = [a for a in found if a["id"] not in have]
    lib = lib + new
    photos = [a["id"] for a in lib if a["kind"] in ("stock", "site", "ai", "photo")]
    product_id = next((a["id"] for a in lib if a["kind"] == "cutout"), None) or next((a["id"] for a in lib if a["kind"] == "product"), None)
    slides, k = [], 0
    for i, s in enumerate(res["slides"]):
        img = None
        if s["image"] == "product":
            img = product_id
        elif s["image"] == "photo" and k < len(photos):  # each photo once; the rest stay typographic until new photos arrive
            img = photos[k]
            k += 1
        slide = {**_with_image(s, i, None, None), "img": img}
        if not img and s["image"] != "none":
            slide["wants"] = s["image"]
        slides.append(slide)
    return {"ok": res["ok"], "slides": slides, "caption": res["caption"], "hashtags": res["hashtags"], "library_add": new,
            "queries": res.get("image_queries", []), "scenes": res.get("scenes", [])}


async def stock_for(queries: list[str], limit: int = 5) -> list[dict]:
    async def one(q):
        try:
            r = await media.search(q)
            return await asyncio.gather(*[media.fetch(i["full"], i["credit"], "stock") for i in r["results"][:2]], return_exceptions=True)
        except Exception:
            return []
    found = await asyncio.gather(*[one(q) for q in queries[:4]])
    return [a for group in found for a in group if isinstance(a, dict)][:limit]


# ------------------------------------------------------------------ voice + music for the reel editor
async def reel_audio(run_id: str, lines: list[str], voice_id: str, mood: str, durs: list, end_dur: float, use_voice: bool = True) -> dict:
    """One continuous voice take for the scenes + an original music bed cut to the timeline.
    durs[i] = seconds the editor wants for scene i, or None to follow the voice."""
    base = run_dir(run_id) / "edit"
    base.mkdir(parents=True, exist_ok=True)
    take = None
    if use_voice and any(l.strip() for l in lines):
        key = hashlib.sha1(json.dumps([lines, voice_id]).encode()).hexdigest()[:12]
        vpath = base / f"voice-{key}.mp3"
        meta = base / f"voice-{key}.json"
        if meta.exists() and vpath.exists():
            take = json.loads(meta.read_text())
        else:
            safe = [l if l.strip() else "." for l in lines]
            vo = await voice.take(safe, vpath, None if voice_id == "auto" else voice_id)
            if vo["duration"] and len(vo["starts"]) == len(safe):
                take = {"url": media_url(vpath), "duration": vo["duration"], "starts": vo["starts"],
                        "words": vo.get("line_words") or [[] for _ in safe]}
                meta.write_text(json.dumps(take))
    natural = []
    for i in range(len(lines)):
        if take:
            end = take["starts"][i + 1] if i + 1 < len(lines) else take["duration"]
            natural.append(round(max(1.0, end - take["starts"][i] + (0.35 if i == len(lines) - 1 else 0.05)), 2))
        else:
            natural.append(round(max(1.5, 0.38 * len(lines[i].split()) + 0.7), 2))
    final = [round(float(d), 2) if d else natural[i] for i, d in enumerate(durs + [None] * (len(lines) - len(durs)))][:len(lines)]
    starts = [round(sum(final[:i]), 3) for i in range(len(final))]
    total = sum(final) + end_dur
    mkey = hashlib.sha1(json.dumps([final, end_dur, mood]).encode()).hexdigest()[:12]
    mpath = base / f"music-{mkey}.wav"
    if mood != "none" and not mpath.exists():
        cuts = starts[1:] + [sum(final)]
        await asyncio.to_thread(music.score, total + 0.3, cuts, [s + 0.08 for s in starts] + [sum(final) + 0.1], sum(final), mood, mpath)
    return {"voice": take, "natural": natural, "durs": final, "starts": starts, "total": round(total, 2),
            "music": media_url(mpath) if mood != "none" else None, "voices": voice.VOICES}


async def export_video(run_id: str, data: bytes, name: str) -> dict:
    """The browser records the edit; ffmpeg turns it into an Instagram-ready H.264/AAC MP4."""
    base = run_dir(run_id) / "edit"
    base.mkdir(parents=True, exist_ok=True)
    stamp = int(time.time())
    src = base / f"take-{stamp}.webm"
    src.write_bytes(data)
    safe = "".join(ch for ch in name if ch.isalnum() or ch in "-_")[:40] or "reel"
    out = base / f"{safe}-{stamp}.mp4"
    await ffmpeg("-i", src.name, "-fps_mode", "cfr", "-r", "30", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
                 "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-af", "loudnorm=I=-14:TP=-1.5:LRA=9",
                 "-movflags", "+faststart", out.name, cwd=base)
    src.unlink(missing_ok=True)
    return {"url": media_url(out), "name": out.name}
