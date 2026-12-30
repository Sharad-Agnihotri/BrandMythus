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
from ..lang import language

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
    for p in kit.get("posts", []):  # each post's hero object, cut out
        scene_path = photo.parent / Path(str(p.get("scene_file") or "")).name
        if scene_path.name.startswith("scene-") and scene_path.is_file():
            scene = media.import_file(scene_path, "ai", "Made for this post")
            lib.append(scene)
            p["_concept_id"] = scene["id"]
        elif p.get("concept") and Path(p["concept"]).exists():
            cut = media.cutout(Path(p["concept"]))
            if cut.get("error"):  # a busy background: the whole picture, shown as a photo
                cut = media.import_file(Path(p["concept"]), "ai", "Made for this post")
            else:
                cut = {**cut, "kind": "concept", "credit": "Made for this post"}
            lib.append(cut)
            p["_concept_id"] = cut["id"]
    hero_id = (brand["cutout"] and lib[0]["id"]) or (hero and hero["id"]) or None
    photo_id = (hero and hero["id"]) or (lib[0]["id"] if lib else None)

    world = uses_world(kit, brief)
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
    broll_queries = []
    visual_assets = [a["id"] for a in lib if a.get("kind") in ("photo", "ai", "concept", "stock", "site", "product")]
    if photo_id and photo_id not in visual_assets:
        visual_assets.insert(0, photo_id)
    if not visual_assets and lib:
        visual_assets = [lib[0]["id"]]

    emo_for = {"hook": "curious", "conflict": "tense", "escalation": "tense", "twist_hero": "hopeful", "payoff": "relieved", "tagline": "warm"}
    tr_for = {"hook": "cut", "conflict": "whip", "escalation": "whip", "twist_hero": "flash", "payoff": "zoom", "tagline": "fade"}
    for i, b in enumerate(kit.get("reel", [])):
        show = b.get("show", "video")
        role = b.get("role", "")
        emotion = b.get("emotion") or emo_for.get(role, "warm")
        broll = b.get("broll", "")
        if broll:
            broll_queries.append(broll)

        vis = {"type": "color"}
        if show == "product" or role in ("twist_hero", "tagline"):
            if brand.get("cutout") and lib and lib[0].get("id") and not any(s["visual"]["type"] == "product" for s in scenes):
                vis = {"type": "product", "asset": lib[0]["id"]}
            elif visual_assets:
                vis = {"type": "image", "asset": visual_assets[i % len(visual_assets)]}
        elif visual_assets:
            vis = {"type": "image", "asset": visual_assets[i % len(visual_assets)]}

        tr = "cut" if i == 0 else (tr_for.get(role) or ["whip", "zoom", "fade", "cut"][i % 4]) if show == "video" else ((["cut"] + kit["worlds"][0]["motion"])[i % 3 if i else 0] if world else tr_for.get(role, "fade"))
        scenes.append({
            "id": f"sc{i}",
            "text": b.get("text") or b.get("vo", ""),
            "vo": b.get("vo") or b.get("text", ""),
            "role": role,
            "emotion": emotion,
            "action": b.get("action", ""),
            "broll": broll,
            "camera": b.get("camera", "close_up"),
            "dur": None,
            "visual": vis,
            "wants": "video" if show == "video" else "photo",
            "anim": "slide",
            "transition": tr
        })

    from ..production import direction
    kit_posts = kit.get("posts", [])
    # Never hijack reel scenes with static post cards unless explicitly requested
    if world and brief.get("carousel_in_reel"):
        pieces(scenes, posts)
    return {
        "v": 1, "run_id": run["run_id"], "brand": brand, "language": language(brief),
        **({"worlds": kit["worlds"]} if world else {}),
        "look": {"theme": "world" if world else ((brief.get("styles") or [None])[0] or THEME_FOR_TONE[tone]), "world": 0, "fonts": "auto", "palette": kit["brand"]["colors"], "aspect": "4:5"},
        "posts": posts, "carousel": slides, "caption": fb["caption"], "hashtags": kit.get("hashtags", []),
        "reel": direction.apply({"aspect": "9:16", "voice": "auto", "mood": MOOD.get(tone, "warm"), "grade": "filmic", "pace": "cinematic",
                 "captions": True, "bars": False,
                 "storyline": kit.get("storyline", ""),
                 "scenes": scenes, "end": {"line": kit["idea"]["line"], "cta": (kit_posts[0].get("cta") if kit_posts else "") or "Link in bio"}}, brief,
                 [a["id"] for a in lib if a.get("kind") in ("cutout", "product")]),
        "library": lib, "queries": [brief.get("product", "")] + broll_queries[:4], "needs_copy": True, "scene_prompts": [kit.get("photo", "")] if not hero else [], "updated": time.time(),
    }


def pieces(scenes: list, posts: list) -> None:
    """Up to three plain scenes become things from the campaign: the problem early (notifications, a bill), the how-to past the middle, the product last."""
    plain = [i for i, s in enumerate(scenes) if s["visual"]["type"] == "color"]
    order = sorted(range(len(posts)), key=lambda j: {"meme": 0, "story": 1, "tips": 2, "bts": 2}.get(posts[j].get("type"), 3))[:3]
    if len(plain) < 3 or not order:
        return
    spots = [plain[1] if len(plain) > 3 else plain[0], plain[max(2, round(len(plain) * 0.6)) if len(plain) > 4 else len(plain) // 2], plain[-1]]
    used = set()
    for j, at in zip(order, spots[-len(order):] if len(order) < 3 else spots):
        if at not in used:
            used.add(at)
            scenes[at]["visual"] = {"type": "piece", "post": j}


def uses_world(kit: dict, brief: dict) -> bool:
    return bool(kit.get("worlds")) and not brief.get("classic")


def singles(kit: dict, brief: dict, brand: dict, lib: list, hero: dict | None) -> list[dict]:
    """The campaign's single posts as editable designs: each in one of the client's chosen styles, with their real
    product wherever the post is about the product."""
    styles = [x for x in (brief.get("styles") or []) if x] or ["bold", "editorial", "tweet", "noir"]
    cuts = [a for a in lib if a["kind"] == "cutout"]
    products = cuts or [a for a in lib if a["kind"] == "product"]  # a clean cut-out always beats the raw photo
    mode = brief.get("photo_mode") or "product"
    out, used = [], 0
    world = uses_world(kit, brief)
    for i, p in enumerate(kit.get("posts", [])[:4]):
        want = p.get("photo") or "scene"
        img = None
        if mode != "type" and want != "none":
            if (want == "product" or mode == "product") and products:
                img = products[used % len(products)]["id"]
                used += 1
            elif hero and not (world and any(x["img"] == hero["id"] for x in out)):  # one post carries the photo; the others are drawn
                img = hero["id"]
            elif products:
                img = products[0]["id"]
        if p.get("_concept_id") and (img is None or p.get("type") != "product" or not products):
            img = p["_concept_id"]  # the post's own hero object, unless it is the product post and the real product is there
        if world:
            board = kit["worlds"][0].get("boards", {}).get(p.get("type") or "product")
            if board and board["mode"] == "type":
                img = None
            elif board and p.get("type") == "product" and products:
                img = products[0]["id"]
                if board["mode"] == "bleed":
                    img = next((a["id"] for a in lib if a["kind"] == "product"), img)
            elif board and not img and hero and not any(x["img"] == hero["id"] for x in out):
                img = hero["id"]
        body = p.get("sub", "")
        title = p.get("headline", "")
        theme = "world" if world else styles[i % len(styles)]
        if p.get("kind") == "chat" and not world and theme != "cover" and ":" not in title:  # a meme reads as a chat: the audience, then the reply
            title = f"Friend: {title}"
            body = body if (not body or ":" in body[:20]) else f"{brand['name']}: {body}"
        out.append({"id": f"p{i}-{int(time.time() * 1000) % 100000}", "kind": p.get("kind") or "point", "type": p.get("type", ""),
                    "kicker": p.get("kicker", ""), "title": title, "body": body, "img": img, "theme": theme,
                    "focus": {"x": 0.5, "y": 0.45, "zoom": 1.0}, "logo": True, "single": True,
                    "cta": p.get("cta", ""), "caption": p.get("caption", ""), "options": p.get("options") or [], **({"props": p.get("props") or {}} if world else {}),
                    **({"trend": p["trend"]} if p.get("trend") else {})})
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


async def write_carousel(run_id: str, direction: str = "", n: int = 4) -> dict:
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
    photos = [a["id"] for a in lib if a["kind"] in ("concept", "ai", "stock", "site", "photo")]  # the campaign's own pictures first
    product_id = next((a["id"] for a in lib if a["kind"] == "cutout"), None) or next((a["id"] for a in lib if a["kind"] == "product"), None)
    slides, k = [], 0
    for i, s in enumerate(res["slides"]):
        img = None
        if s["image"] == "product":
            img = product_id
        elif s["image"] == "photo" and photos:  # the campaign's own pictures, reused: no new picture is ever made for a slide
            img = photos[k % len(photos)]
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
            return await asyncio.gather(*[media.fetch(media.offered(i["full"]), i["credit"], "stock") for i in r["results"][:2]], return_exceptions=True)
        except Exception:
            return []
    found = await asyncio.gather(*[one(q) for q in queries[:4]])
    return [a for group in found for a in group if isinstance(a, dict)][:limit]


# ------------------------------------------------------------------ voice + music for the reel editor
async def reel_audio(run_id: str, lines: list[str], voice_id: str, mood: str, durs: list, end_dur: float, use_voice: bool = True,
                     roles: list[str] | None = None, emotions: list[str] | None = None, target: int = 0, pace: str = "") -> dict:
    """One continuous expressive voice take for the scenes + a beat-synced music bed cut to the timeline.
    durs[i] = seconds the editor wants for scene i, or None to follow the voice."""
    base = run_dir(run_id) / "edit"
    base.mkdir(parents=True, exist_ok=True)
    take = None
    role_list = list(roles or []) + [""] * len(lines)
    emo_list = list(emotions or []) + [""] * len(lines)
    if use_voice and any(l.strip() for l in lines):
        key = hashlib.sha1(json.dumps(["v2", lines, voice_id, role_list[:len(lines)], emo_list[:len(lines)], mood]).encode()).hexdigest()[:12]
        vpath = base / f"voice-{key}.mp3"
        meta = base / f"voice-{key}.json"
        if meta.exists() and vpath.exists():
            take = json.loads(meta.read_text())
        else:
            safe = [l if l.strip() else "." for l in lines]
            vo = await voice.take(
                safe, vpath, None if voice_id == "auto" else voice_id,
                roles=role_list[:len(safe)], emotions=emo_list[:len(safe)], mood=mood,
            )
            if vo["duration"] and len(vo["starts"]) == len(safe):
                take = {"url": media_url(vpath), "duration": vo["duration"], "starts": vo["starts"],
                        "words": vo.get("line_words") or [[] for _ in safe]}
                meta.write_text(json.dumps(take))
    natural = []
    lead = 0.12
    for i in range(len(lines)):
        if take:
            end = take["starts"][i + 1] if i + 1 < len(lines) else take["duration"]
            span = max(1.0, end - take["starts"][i])
            if i == 0:
                span += lead
            if i == len(lines) - 1:
                span += 0.45
            natural.append(round(span, 3))
        else:
            natural.append(round(max(1.8, 0.44 * len(lines[i].split()) + 0.8), 2))
    final = [round(float(d), 2) if d else natural[i] for i, d in enumerate(durs + [None] * (len(lines) - len(durs)))][:len(lines)]
    if pace:
        from ..production.direction import timing
        bpm = music.PROGRESSIONS.get(mood, music.PROGRESSIONS["upbeat"])[1]
        manual = (durs + [None]*len(lines))[:len(lines)]
        final = timing(natural, manual, target, end_dur, bpm, role_list, bool(take), pace)
    starts = [round(sum(final[:i]), 3) for i in range(len(final))]
    total = sum(final) + end_dur
    bpm = music.PROGRESSIONS.get(mood, music.PROGRESSIONS["upbeat"])[1]
    hero_idx = next((idx for idx, r in enumerate(role_list[:len(final)]) if r == "twist_hero"), None)
    hero_at = starts[hero_idx] if hero_idx is not None else None
    mkey = hashlib.sha1(json.dumps(["v3", final, end_dur, mood, hero_at, pace]).encode()).hexdigest()[:12]
    mpath = base / f"music-{mkey}.wav"
    if mood != "none" and not mpath.exists():
        cuts = starts[1:] + [sum(final)]
        await asyncio.to_thread(music.score, total + 0.3, [] if pace else cuts, [] if pace else [s + 0.08 for s in starts] + [sum(final) + 0.1], sum(final), mood, mpath, hero_at=hero_at)
    return {"voice": take, "natural": natural, "durs": final, "starts": starts, "total": round(total, 2), "bpm": bpm,
            "music": media_url(mpath) if mood != "none" else None, "voices": {k: n for k, (_, n) in voice.PUBLIC.items()}}


async def export_video(run_id: str, data: bytes, name: str) -> dict:
    """The browser records the edit; ffmpeg turns it into an Instagram-ready H.264/AAC MP4."""
    import asyncio as _aio
    from ..production.common import FFMPEG
    if not data or len(data) < 512:
        raise ValueError("Recorded video was empty.")
    base = run_dir(run_id) / "edit"
    base.mkdir(parents=True, exist_ok=True)
    stamp = int(time.time())
    ext = ".mp4" if b"ftyp" in data[:32] else ".webm"
    src = base / f"take-{stamp}{ext}"
    src.write_bytes(data)
    safe = "".join(ch for ch in name if ch.isalnum() or ch in "-_")[:40] or "reel"
    out = base / f"{safe}-{stamp}.mp4"
    try:
        proc = await _aio.create_subprocess_exec(
            FFMPEG, "-hide_banner", "-i", str(src),
            stdout=_aio.subprocess.PIPE, stderr=_aio.subprocess.PIPE,
        )
        _, probe_err = await proc.communicate()
        has_audio = b"Audio:" in probe_err
        if has_audio:
            await ffmpeg(
                "-i", src.name, "-fps_mode", "cfr", "-r", "30",
                "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-maxrate", "6000k", "-bufsize", "12000k",
                "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
                "-af", "loudnorm=I=-14:TP=-1.5:LRA=9",
                "-movflags", "+faststart", out.name, cwd=base,
            )
        else:
            await ffmpeg(
                "-i", src.name, "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
                "-shortest", "-fps_mode", "cfr", "-r", "30",
                "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-maxrate", "6000k", "-bufsize", "12000k",
                "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ar", "48000",
                "-movflags", "+faststart", out.name, cwd=base,
            )
    finally:
        src.unlink(missing_ok=True)
    return {"url": media_url(out), "name": out.name}
