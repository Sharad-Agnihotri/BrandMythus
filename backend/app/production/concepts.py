"""A hero object for every post: the art director's concept, rendered by the free image model as one object on a plain studio
backdrop, then cut out so the designs can set type behind it, around it and across it.

Built to live on the free image tier: every object made is kept in a shared library, a new concept that matches one already
there reuses it, a campaign makes at most a few new ones, and the whole step has a time limit - a busy image service never
holds a campaign up (the post falls back to its type layout)."""
import asyncio
import hashlib
import json
import random
import re
import shutil
import threading
import time
from pathlib import Path

from .. import config
from . import frames
from .common import run_dir

RENDER = {  # how the objects are made, by the look the campaign asked for
    "3d": "glossy 3D render, soft studio lighting, subtle reflections, octane render",
    "clay": "playful claymation sculpture, matte clay texture, soft shadows",
    "paper": "handmade paper craft sculpture, layered cut paper, soft light",
    "chrome": "liquid chrome and glass 3D render, iridescent highlights",
    "photo": "hyperreal studio product photograph, macro detail, dramatic light",
    "toy": "vinyl toy figure style 3D render, bold colours, soft plastic",
    "inflated": "inflated balloon 3D render, puffy shiny surfaces",
}
NEW_PER_CAMPAIGN = 3  # fresh renders a campaign may ask the free tier for; the library covers the rest
TIME_LIMIT = 150  # seconds for the whole step
MATCH = 0.5  # how alike two concepts must be to share an object
ORDER = {"product": 0, "trend": 1, "meme": 2, "tips": 3, "story": 4, "offer": 5, "bts": 6, "festive": 7}
LIB = config.DATA_DIR / "objects"
INDEX = LIB / "index.json"
_lock = threading.Lock()
STOP = set("a an the of in on with and or into from its their that this one single for to by at as is are be made".split())


def prompt_for(concept: str, render: str) -> str:
    return (f"{concept}. {RENDER.get(render, RENDER['3d'])}. One single hero object, small in the centre of the frame, filling only the middle "
            "60%, the whole object visible with wide empty margins on every side, nothing touching the edges. Isolated on a flat, even, plain "
            "light grey studio background, no horizon, no floor line, no gradient, no shadows on the backdrop. No text, no letters, no logos, "
            "no people, no hands.")


def _words(s: str) -> set[str]:
    return {w.rstrip("s") for w in re.findall(r"[a-z]{3,}", s.lower()) if w not in STOP}


def _index() -> list[dict]:
    try:
        return json.loads(INDEX.read_text(encoding="utf-8"))
    except Exception:
        return []


def find(concept: str, render: str) -> Path | None:
    """An object already made for a concept like this one, in the same style."""
    want, best, hit = _words(concept), 0.0, None
    if not want:
        return None
    for e in _index():
        if e.get("render") != render:
            continue
        have = set(e.get("words") or [])
        score = len(want & have) / max(1, len(want | have))
        if score > best and (LIB / e["file"]).exists():
            best, hit = score, LIB / e["file"]
    return hit if best >= MATCH else None


def keep(concept: str, render: str, src: Path) -> None:
    """Adds a clean object to the shared library."""
    LIB.mkdir(parents=True, exist_ok=True)
    name = hashlib.sha1(f"{render}|{concept}".encode()).hexdigest()[:16] + ".jpg"
    with _lock:
        shutil.copy(src, LIB / name)
        rows = [e for e in _index() if e.get("file") != name]
        rows.append({"file": name, "render": render, "concept": concept[:240], "words": sorted(_words(concept)), "made": time.time()})
        INDEX.write_text(json.dumps(rows[-20000:], ensure_ascii=False), encoding="utf-8")


async def _scenes(run_id, kit, world, brief, emit):
    """Keep environments intact. Never substitute another client's cached cutout."""
    from ..agents.composition import scene_prompt

    base = run_dir(run_id) / "kit"
    base.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + TIME_LIMIT
    made = attempts = 0
    for i, post in enumerate(kit["posts"]):
        kind = post.get("type") or "product"
        board = world["boards"].get(kind)
        if not board or board["mode"] == "type":
            continue
        if kind == "product" and (brief.get("product_id") or brief.get("product_ids")):
            continue
        if attempts >= NEW_PER_CAMPAIGN or time.monotonic() >= deadline:
            break
        if emit:
            await emit("art", {"step": "concept", "i": i + 1, "n": len(kit["posts"])})
        path = base / f"scene-{i}.jpg"
        attempts += 1
        try:
            result = await asyncio.wait_for(
                frames.generate(scene_prompt(world, board), path, frames.seed_for(run_id, i + 10), 1024, 1280, **({"free_only": True} if "direction_reel" in brief else {})),
                max(.1, deadline - time.monotonic()))
        except asyncio.TimeoutError:
            break
        except Exception as exc:
            print("scene", i, type(exc).__name__)
            continue
        if result == "ai" and path.is_file():
            post["scene_file"] = path.name
            made += 1
    return made


async def make(run_id: str, kit: dict, emit=None, brief=None) -> int:
    """Gives each post its hero object (p["concept"], a file path): from the library when one fits, else a fresh render while the
    budget lasts. Returns how many posts got one."""
    from ..editor import media
    worlds = kit.get("worlds") or []
    if worlds and worlds[0].get("boards"):
        return await _scenes(run_id, kit, worlds[0], brief or {}, emit)
    art = (worlds[0].get("concepts") if worlds else None) or {}
    render = (worlds[0].get("render") if worlds else None) or "3d"
    if not art:
        return 0
    base = run_dir(run_id) / "kit"
    base.mkdir(parents=True, exist_ok=True)
    start, fresh, made = time.time(), 0, 0
    posts = sorted(enumerate(kit.get("posts", [])), key=lambda x: ORDER.get(x[1].get("type"), 9))  # the most important posts first
    for n, (i, p) in enumerate(posts):
        concept = str(art.get(p.get("type")) or "").strip()
        if not concept:
            continue
        path = base / f"concept-{i}.jpg"
        old = await asyncio.to_thread(find, concept, render)
        if old:  # made before for a concept like this: no request to the image service at all
            shutil.copy(old, path)
            if not (await asyncio.to_thread(media.cutout, Path(path))).get("error"):
                p["concept"] = str(path)
                made += 1
                continue
        if fresh >= NEW_PER_CAMPAIGN or time.time() - start > TIME_LIMIT:
            continue  # this post keeps its type layout
        if emit:
            await emit("art", {"step": "concept", "i": n + 1, "n": len(posts)})
        for seed in (random.randrange(99999),):  # one render per object, never a retry: a render that can't be cut out leaves the type layout
            if time.time() - start > TIME_LIMIT:
                break
            fresh += 1
            try:
                got = await asyncio.wait_for(frames.generate(prompt_for(concept, render), path, seed, 1024, 1024, free_only="direction_reel" in (brief or {})), max(5, TIME_LIMIT - (time.time() - start)))
            except asyncio.TimeoutError:
                got = "limited"
            if got != "ai":
                break  # the free image tier is resting: the post keeps its other picture
            cut = await asyncio.to_thread(media.cutout, Path(path))
            p["concept"] = str(path)  # cut out when it can be; otherwise the post shows it as a photo
            made += 1
            if not cut.get("error"):
                await asyncio.to_thread(keep, concept, render, Path(path))  # only clean cut-outs go in the shared library
            break
    return made
