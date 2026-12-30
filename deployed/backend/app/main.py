"""Nukkad - AI creative agency. API + site. Run:  python run.py"""
import json
from typing import Literal

from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import config, jobs, store
from .agents import kit as creative_kit, llm, pipeline
from .intel import intake, playbook, pulse
from .brands import autopilot, command, intel as brand_intel, repo as brands
from .editor import copy as editor_copy, doc as editor_doc, media as editor_media
from .production import common as production_common
from .production.common import RUNS_DIR
from .production.voice import VOICES

app = FastAPI(title="Nukkad - AI Creative Agency", version="0.3.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def _fresh_site(request, call_next):
    """The site's own pages, styles and scripts are always revalidated, so a design change shows up on the next load."""
    response = await call_next(request)
    if request.url.path == "/" or request.url.path.endswith((".html", ".css", ".js")):
        response.headers["Cache-Control"] = "no-cache"
    return response


@app.get("/api/health")
def health():
    return {"ok": True, "engine": llm.label(), "pro": llm.pro(), "ai_wait": round(llm.wait_seconds()),
            "image_key": bool(config.POLLINATIONS_TOKEN), "lean_video": production_common.LEAN,
            "memory_mb": production_common._memory_limit() // (1024 * 1024), **production_common.memory_now()}


class Brief(BaseModel):
    brand: str = Field(..., min_length=1, max_length=60)
    product: str = Field(..., min_length=2, max_length=200)
    truth: str = Field(..., min_length=3, max_length=160)
    audience: str = Field("young Indians", max_length=120)
    tone: list[Literal["absurd", "relatable", "nostalgic", "roast", "dramatic", "internet", "wholesome"]] = ["absurd"]
    language: str = Field("Hinglish", max_length=30)
    market: str = "IN"
    direction: str = Field("", max_length=600, description="A chosen alternative idea to build the kit on")
    website: str = Field("", max_length=300)
    logo_id: str = Field("", max_length=40)
    product_id: str = Field("", max_length=40)
    # the client profile: real facts and taste, so the work is theirs, not generic
    price: str = Field("", max_length=120)
    proof: str = Field("", max_length=400)
    offer: str = Field("", max_length=200)
    content_types: list[Literal["product", "meme", "tips", "story", "offer", "bts", "festive"]] = []
    styles: list[Literal["bold", "editorial", "noir", "cover", "tweet", "chat", "swiss", "mesh"]] = []
    photo_mode: Literal["product", "lifestyle", "type"] = "product"
    color: str = Field("", pattern=r"^(#[0-9A-Fa-f]{6})?$")
    humour: int = Field(50, ge=0, le=100)
    premium: int = Field(50, ge=0, le=100)
    always: str = Field("", max_length=200)
    never: str = Field("", max_length=200)
    inspiration: str = Field("", max_length=200)
    product_ids: list[str] = Field([], max_length=4)
    understood: dict | None = None  # the reading the client confirmed on the "here's what we understood" screen
    clarify: str = Field("", max_length=600)


def _clean(brief: Brief) -> dict:
    b = brief.model_dump()
    b["truth"] = b["truth"].strip().rstrip(".")
    return b


@app.post("/api/upload/{kind}")
async def upload(kind: str, file: UploadFile = File(...)):
    if kind not in ("logo", "product"):
        raise HTTPException(400, "kind must be logo or product")
    data = await file.read()
    if len(data) > 12 * 1024 * 1024:
        raise HTTPException(413, "image too large (max 12 MB)")
    try:
        return intake.save_upload(data, kind)
    except Exception:
        raise HTTPException(400, "that file is not an image we can read")


@app.post("/api/understand")
async def understand(brief: Brief):
    """Groq reads the brief and plays it back, so the client can correct it before anything is made."""
    b = _clean(brief)
    site = await intake.read_site(b["website"]) if b.get("website") else {"ok": False}
    trends = await pipeline.trend_terms(b)
    u = await creative_kit.understand(b, site, trends)
    if not u:  # no AI planner (no key, or it is overloaded): never block the client - play back their own answers
        u = creative_kit.understand_from_answers(b)
    return {"understood": u, "site": bool(site.get("ok"))}


@app.post("/api/jobs")
async def start_job(brief: Brief):
    b = _clean(brief)
    job = jobs.start(lambda emit: pipeline.run(b, emit))
    return {"job_id": job.id}


@app.get("/api/jobs/{job_id}/events")
async def job_events(job_id: str, start: int = Query(0, alias="from")):
    job = jobs.JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    return StreamingResponse(job.stream(start), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


class Revision(BaseModel):
    message: str = Field(..., min_length=2, max_length=500)


@app.post("/api/runs/{run_id}/revise")
async def revise(run_id: str, body: Revision):
    if not store.get_run(run_id):
        raise HTTPException(404, "unknown run")
    job = jobs.start(lambda emit: pipeline.revise(run_id, body.message, emit))
    return {"job_id": job.id}


@app.get("/api/runs/{run_id}")
def run(run_id: str):
    r = store.get_run(run_id)
    if not r:
        raise HTTPException(404, "unknown run")
    return r


@app.get("/api/showcase")
def showcase():
    """Finished campaign kits for the homepage (see backend/make_showcase.py)."""
    path = config.DATA_DIR / "showcase.json"
    ids = json.loads(path.read_text()) if path.exists() else [r["id"] for r in store.list_runs(12)]
    out = []
    for rid in ids:
        r = store.get_run(rid)
        if not r or "kit" not in r or not (r.get("production") or {}).get("reel"):
            continue
        k, p = r["kit"], r["production"]
        out.append({"run_id": rid, "brand": r["brief"]["brand"], "product": r["brief"]["product"], "language": r["brief"]["language"],
                    "truth": r["brief"]["truth"], "audience": r["brief"]["audience"],
                    "idea": k["idea"], "insight": k["brand"]["insight"], "colors": k["brand"]["colors"],
                    "reel": p["reel"], "poster": p.get("poster"), "photo": p.get("photo"),
                    "posts": p.get("posts", []), "caption": (k["posts"][0].get("caption") if k.get("posts") else "")})
    return out


@app.get("/api/pulse")
async def get_pulse(market: str = "IN", limit: int = Query(12, le=40)):
    try:
        playbook.market(market)
    except KeyError:
        raise HTTPException(404, "unknown market")
    return await pulse.trends(market, None, limit)



# ====================================================================== Brand HQ (growth engine)
class BrandIn(BaseModel):
    brand: str = Field(..., min_length=1, max_length=60)
    product: str = Field(..., min_length=2, max_length=200)
    truth: str = Field(..., min_length=3, max_length=200)
    audience: str = Field("young Indians", max_length=160)
    region: str = Field("Pan-India, urban", max_length=120)
    language: str = Field("Hinglish", max_length=30)
    objective: Literal["awareness", "engagement", "followers", "sales", "launch"] = "awareness"
    tone: list[Literal["absurd", "relatable", "nostalgic", "roast", "dramatic", "internet", "wholesome"]] = ["relatable"]
    website: str = Field("", max_length=300)
    logo_id: str = Field("", max_length=40)
    product_id: str = Field("", max_length=40)
    # the client profile: real facts and taste, so the work is theirs, not generic
    price: str = Field("", max_length=120)
    proof: str = Field("", max_length=400)
    offer: str = Field("", max_length=200)
    content_types: list[Literal["product", "meme", "tips", "story", "offer", "bts", "festive"]] = []
    styles: list[Literal["bold", "editorial", "noir", "cover", "tweet", "chat", "swiss", "mesh"]] = []
    photo_mode: Literal["product", "lifestyle", "type"] = "product"
    color: str = Field("", pattern=r"^(#[0-9A-Fa-f]{6})?$")
    humour: int = Field(50, ge=0, le=100)
    premium: int = Field(50, ge=0, le=100)
    always: str = Field("", max_length=200)
    never: str = Field("", max_length=200)
    inspiration: str = Field("", max_length=200)
    product_ids: list[str] = Field([], max_length=4)
    cadence: int = Field(3, ge=1, le=14)
    autopilot: bool = False


@app.on_event("startup")
async def _start_autopilot():
    autopilot.start()


@app.post("/api/brands")
async def create_brand(b: BrandIn):
    brand = brands.create_brand({**b.model_dump(), "market": "IN"})
    job = jobs.start(lambda emit: command.refresh(brand["id"], emit))
    return {"brand": brand, "job_id": job.id}


@app.get("/api/brands")
def list_brands():
    return [{k: b.get(k) for k in ("id", "brand", "product", "objective", "autopilot", "created")} for b in brands.list_brands()]


def _brand_or_404(bid: str) -> dict:
    b = brands.get_brand(bid)
    if not b:
        raise HTTPException(404, "unknown brand")
    return b


@app.get("/api/brands/{bid}")
def get_brand(bid: str):
    b = _brand_or_404(bid)
    posts = brands.list_posts(bid)
    for p in posts:
        p["score"] = brand_intel.score(p)
    return {"brand": b, "posts": posts, "learnings": brand_intel.learnings(posts), "autopilot": autopilot.status()}


@app.delete("/api/brands/{bid}")
def delete_brand(bid: str):
    _brand_or_404(bid)
    brands.delete_brand(bid)
    return {"ok": True}


@app.get("/api/briefs/recent")
def recent_briefs():
    """Brands the client already briefed in the studio, so Brand HQ can start from them."""
    have = {b["brand"].lower() for b in brands.list_brands()}
    out, seen = [], set()
    for r in store.list_runs(40):
        run = store.get_run(r["id"])
        b = (run or {}).get("brief") or {}
        name = (b.get("brand") or "").strip()
        if not name or name.lower() in seen or name.lower() in have or name in ("Chillr", "Paisa Pal", "Nani's Achaar Co.", "Snoozy"):
            continue
        seen.add(name.lower())
        out.append({k: b.get(k, "") for k in ("brand", "product", "truth", "audience", "language", "tone", "website", "logo_id", "product_id")})
    return out[:6]


class BrandPatch(BaseModel):
    autopilot: bool | None = None
    cadence: int | None = Field(None, ge=1, le=14)
    objective: Literal["awareness", "engagement", "followers", "sales", "launch"] | None = None


@app.patch("/api/brands/{bid}")
def patch_brand(bid: str, body: BrandPatch):
    b = _brand_or_404(bid)
    b.update({k: v for k, v in body.model_dump().items() if v is not None})
    brands.save_brand(b)
    return b


class Command(BaseModel):
    text: str = Field(..., min_length=2, max_length=400)


@app.post("/api/brands/{bid}/command")
async def brand_command(bid: str, body: Command):
    _brand_or_404(bid)
    word, _, rest = body.text.strip().partition(" ")
    word = word.upper()
    if word == "POST":
        job = jobs.start(lambda emit: command.post(bid, rest.strip(), emit))
    elif word == "REFRESH":
        job = jobs.start(lambda emit: command.refresh(bid, emit))
    elif word == "REPORT":
        job = jobs.start(lambda emit: command.report(bid, emit))
    else:  # anything else is a POST with an instruction ("POST" is implied)
        job = jobs.start(lambda emit: command.post(bid, body.text.strip(), emit))
    return {"job_id": job.id, "command": word if word in ("POST", "REFRESH", "REPORT") else "POST"}


class Metrics(BaseModel):
    views: int = Field(0, ge=0)
    likes: int = Field(0, ge=0)
    comments: int = Field(0, ge=0)
    shares: int = Field(0, ge=0)
    saves: int = Field(0, ge=0)
    clicks: int = Field(0, ge=0)
    sales: int = Field(0, ge=0)


@app.post("/api/brands/{bid}/posts/{pid}/metrics")
def post_metrics(bid: str, pid: str, m: Metrics):
    p = brands.get_post(pid)
    if not p or p["brand_id"] != bid:
        raise HTTPException(404, "unknown post")
    p["metrics"] = {**m.model_dump(), "source": "manual"}
    p["metrics_at"] = __import__("time").time()
    if p.get("status") in ("ready", "awaiting_approval"):
        p["status"] = "posted"
    brands.save_post(p)
    posts = brands.list_posts(bid)
    b = brands.get_brand(bid)
    b.setdefault("intel", {})["performance"] = brand_intel.learnings(posts)  # learning updates immediately
    brands.save_brand(b)
    return {"post": p, "score": brand_intel.score(p), "learnings": b["intel"]["performance"]}


class Status(BaseModel):
    status: Literal["ready", "posted", "rejected"]
    url: str = Field("", max_length=400)


@app.post("/api/brands/{bid}/posts/{pid}/status")
def post_status(bid: str, pid: str, s: Status):
    p = brands.get_post(pid)
    if not p or p["brand_id"] != bid:
        raise HTTPException(404, "unknown post")
    p["status"] = s.status
    if s.url:
        p["url"] = s.url
    brands.save_post(p)
    return p

RUNS_DIR.mkdir(parents=True, exist_ok=True)
# ====================================================================== Editor (carousel + reel studio)
@app.get("/api/runs/{run_id}/editor")
def editor_get(run_id: str):
    d = editor_doc.get(run_id)
    if not d:
        raise HTTPException(404, "unknown campaign")
    return {"doc": d, "voices": VOICES, "stock_video": bool(config.PEXELS_API_KEY), "pro": llm.pro()}


@app.put("/api/runs/{run_id}/editor")
async def editor_put(run_id: str, request: Request):
    if not store.get_run(run_id):
        raise HTTPException(404, "unknown campaign")
    body = await request.body()
    if len(body) > 2_000_000:
        raise HTTPException(413, "project too large")
    return editor_doc.save(run_id, json.loads(body))


class CarouselAsk(BaseModel):
    direction: str = Field("", max_length=300)
    slides: int = Field(7, ge=3, le=10)


@app.post("/api/runs/{run_id}/editor/carousel")
async def editor_carousel(run_id: str, body: CarouselAsk):
    if not store.get_run(run_id):
        raise HTTPException(404, "unknown campaign")
    return await editor_doc.write_carousel(run_id, body.direction, body.slides)


class RewriteAsk(BaseModel):
    piece: dict[str, str]
    instruction: str = Field(..., min_length=2, max_length=200)


@app.post("/api/runs/{run_id}/editor/rewrite")
async def editor_rewrite(run_id: str, body: RewriteAsk):
    run = store.get_run(run_id)
    if not run:
        raise HTTPException(404, "unknown campaign")
    piece = {k: v[:300] for k, v in list(body.piece.items())[:4]}
    out = await editor_copy.rewrite(run["brief"], run["kit"], piece, body.instruction)
    if not out:
        raise HTTPException(503, "Our writers are busy for a moment - try again in a few seconds.")
    return out


@app.get("/api/library/search")
async def library_search(q: str = Query(..., min_length=2, max_length=80), video: bool = False, orientation: str = "portrait"):
    return await editor_media.search(q, video, orientation if orientation in ("portrait", "landscape", "square") else "portrait")


class LibraryAdd(BaseModel):
    url: str = Field(..., max_length=1200)
    credit: str = Field("", max_length=200)
    video: bool = False


@app.post("/api/library/add")
async def library_add(body: LibraryAdd):
    try:
        return await editor_media.fetch(body.url, body.credit, "stock", body.video)
    except Exception:
        raise HTTPException(400, "Couldn't download that one - pick another.")


@app.post("/api/library/upload")
async def library_upload(file: UploadFile = File(...)):
    data = await file.read()
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(413, "image too large (max 15 MB)")
    try:
        return editor_media.save_bytes(data, "photo")
    except Exception:
        raise HTTPException(400, "that file is not an image we can read")


class AiImageAsk(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=600)
    aspect: str = "4:5"


@app.post("/api/library/ai")
async def library_ai(body: AiImageAsk):
    return await editor_media.ai_image(body.prompt, body.aspect)


class CutoutAsk(BaseModel):
    url: str = Field(..., max_length=400)


@app.post("/api/library/cutout")
async def library_cutout(body: CutoutAsk):
    src = editor_media.local(body.url)
    if not src:
        raise HTTPException(404, "unknown image")
    return await editor_media.cutout_async(src)


class ReelAudioAsk(BaseModel):
    lines: list[str] = Field(..., max_length=20)
    voice: str = "auto"
    mood: str = "upbeat"
    durs: list[float | None] = []
    end_dur: float = Field(3.2, ge=1.5, le=8)
    use_voice: bool = True


@app.post("/api/runs/{run_id}/editor/audio")
async def editor_audio(run_id: str, body: ReelAudioAsk):
    if not store.get_run(run_id):
        raise HTTPException(404, "unknown campaign")
    mood = body.mood if body.mood in ("upbeat", "playful", "warm", "dramatic", "none") else "upbeat"
    return await editor_doc.reel_audio(run_id, [l[:200] for l in body.lines], body.voice, mood,
                                       [d if d is None else max(0.8, min(12.0, d)) for d in body.durs], body.end_dur, body.use_voice)


@app.post("/api/runs/{run_id}/editor/export")
async def editor_export(run_id: str, file: UploadFile = File(...)):
    run = store.get_run(run_id)
    if not run:
        raise HTTPException(404, "unknown campaign")
    data = await file.read()
    if len(data) > 300 * 1024 * 1024:
        raise HTTPException(413, "video too large")
    try:
        return await editor_doc.export_video(run_id, data, f"{run['brief']['brand']}-reel")
    except Exception as e:
        raise HTTPException(500, f"Couldn't finish the video: {str(e)[:200]}")


app.mount("/library", StaticFiles(directory=editor_media.LIB), name="library")
app.mount("/fonts", StaticFiles(directory=config.ROOT / "backend" / "assets" / "fonts"), name="fonts")
app.mount("/media", StaticFiles(directory=RUNS_DIR), name="media")
app.mount("/uploads", StaticFiles(directory=intake.UPLOADS), name="uploads")
app.mount("/", StaticFiles(directory=config.FRONTEND_DIR, html=True), name="site")
