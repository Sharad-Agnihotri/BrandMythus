"""BrandMythus - AI creative agency. API + site. Run:  python run.py"""
import asyncio
import json
from typing import Literal

from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import config, jobs, store
from .agents import kit as creative_kit, llm, pipeline
from .intel import intake, playbook, pulse, radar as trend_radar, trends as trend_engine, web as web_research
from .brands import autopilot, command, intel as brand_intel, repo as brands, connectivity as brand_connectivity
from .brands import sync as brand_sync
from .lang import language
from .editor import copy as editor_copy, doc as editor_doc, media as editor_media
from .production import common as production_common
from .production.common import RUNS_DIR
from .production import voice, direction as reel_direction

app = FastAPI(title="BrandMythus", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def _fresh_site(request, call_next):
    """The site's own pages, styles and scripts are always revalidated, so a design change shows up on the next load."""
    response = await call_next(request)
    if request.url.path == "/" or request.url.path.endswith((".html", ".css", ".js", ".svg")):
        response.headers["Cache-Control"] = "no-cache"
    return response


@app.get("/api/health")
def health():
    return {"ok": True, "team": llm.status(), "pro": llm.pro(), "ai_wait": round(llm.wait_seconds())}


@app.get("/api/site")
def site():
    return {"contact": config.CONTACT_EMAIL}


class Brief(BaseModel):
    direction_reel: reel_direction.Direction = Field(default_factory=reel_direction.Direction)
    brand: str = Field(..., min_length=1, max_length=60)
    product: str = Field(..., min_length=2, max_length=200)
    truth: str = Field(..., min_length=3, max_length=160)
    audience: str = Field("people who would love this product", max_length=120)
    tone: list[Literal["absurd", "relatable", "nostalgic", "roast", "dramatic", "internet", "wholesome"]] = ["absurd"]
    language: str = Field("English", max_length=30)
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
    classic: bool = False  # the client asked for the classic styles instead of the art director
    photo_mode: Literal["product", "lifestyle", "type"] = "product"
    color: str = Field("", pattern=r"^(#[0-9A-Fa-f]{6})?$")
    humour: int = Field(50, ge=0, le=100)
    premium: int = Field(50, ge=0, le=100)
    always: str = Field("", max_length=200)
    never: str = Field("", max_length=200)
    inspiration: str = Field("", max_length=200)
    look: str = Field("", max_length=300)  # how the client wants the posts to look, in their own words
    product_ids: list[str] = Field([], max_length=4)
    understood: dict | None = None  # the reading the client confirmed on the "here's what we understood" screen
    trend: dict | None = None  # a trend the client chose to ride, from the trend radar
    clarify: str = Field("", max_length=600)


def _clean(brief: Brief) -> dict:
    b = brief.model_dump()
    b["truth"] = b["truth"].strip().rstrip(".")
    b["language"] = language(b)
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


@app.get("/api/trends/social")
async def trends_social():
    """What India is sharing right now: proven, explained, unsafe topics removed."""
    return await trend_radar.social()


_pics: dict[str, tuple[bytes, str]] = {}


@app.get("/api/trends/pic/{tid}")
async def trend_pic(tid: str):
    """A trend's small picture, served from here."""
    import httpx
    url = (store.cache_get("trends:pics", 2 * 86400) or {}).get(tid, "")
    if not url.startswith("https://i.kym-cdn.com/"):
        raise HTTPException(404, "no picture")
    if tid not in _pics:
        try:
            async with httpx.AsyncClient(timeout=10, follow_redirects=False, headers={"User-Agent": trend_engine.UA}) as c:
                r = await c.get(url)
            kind = r.headers.get("content-type", "")
            if r.status_code != 200 or not kind.startswith("image/") or len(r.content) > 2_000_000:
                raise ValueError
        except Exception:
            raise HTTPException(404, "no picture")
        if len(_pics) > 80:
            _pics.clear()
        _pics[tid] = (r.content, kind)
    return Response(_pics[tid][0], media_type=_pics[tid][1], headers={"Cache-Control": "public, max-age=86400"})


@app.get("/api/trends/now")
async def trends_now():
    """Today's searches, from the same board."""
    return await trend_radar.now()


class TrendFor(BaseModel):
    brand: str = Field(..., min_length=1, max_length=60)
    product: str = Field(..., min_length=2, max_length=200)
    truth: str = Field("", max_length=200)
    audience: str = Field("", max_length=160)
    language: str = Field("English", max_length=30)


@app.post("/api/trends/for")
async def trends_for(b: TrendFor):
    """Trends this brand can ride right now: fit, what it's about, the angle and a sample line."""
    return await trend_radar.for_brand(b.model_dump())


@app.post("/api/findings")
async def findings(brief: Brief):
    """Everything we found for this brand before writing: its website, news about it, the category, live trends it
    can ride, competitors and the gap to own, and the moments coming up."""
    import asyncio as _a
    b = _clean(brief)
    found, moments, everything = await _a.gather(web_research.research(b), pulse.calendar(b.get("market") or "IN", 60), trend_radar.relate(b))
    facts = await creative_kit.research(b, found["site"])
    site = found["site"]
    return {
        "website": {"ok": bool(site.get("ok")), "url": site.get("url", ""), "title": site.get("title", ""), "description": site.get("description", ""),
                    "pages": site.get("pages") or [], "blocked": site.get("blocked") or []},
        "what_they_sell": facts.get("what_they_sell", ""), "products": facts.get("products") or [], "proof": facts.get("proof") or [],
        "competitors": facts.get("competitors") or [], "cliches": facts.get("category_cliches") or [], "opportunity": facts.get("opportunity", ""),
        "brand_news": found.get("brand_news") or [], "category_news": found.get("category_news") or [],
        "moments": moments[:6], "viral": everything,
    }


@app.post("/api/understand")
async def understand(brief: Brief):
    """Reads the brief and plays it back, so the client can correct it before anything is made."""
    b = _clean(brief)
    brand_sync.safely(brand_sync.upsert, b)
    import asyncio as _a
    try:  # the brand's site (rendered) + brand and category news; a slow site never holds up the check screen
        found = await _a.wait_for(web_research.research(b), 35)
    except _a.TimeoutError:
        found = {"site": {"ok": False}, "brand_news": [], "category_news": [], "summary": {}}
    site = found["site"]
    trends = await pipeline.trend_terms(b)
    u = await creative_kit.understand(b, site, trends, web_research.findings_text(found))
    if not u:  # no AI planner (no key, or it is overloaded): never block the client - play back their own answers
        u = creative_kit.understand_from_answers(b)
    return {"understood": u, "site": bool(site.get("ok")), "web": found["summary"]}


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


@app.get("/api/jobs/{job_id}")
def job_state(job_id: str):
    job = jobs.JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    return {"done": job.done}


@app.post("/api/jobs/{job_id}/cancel")
def job_cancel(job_id: str):
    return {"cancelled": jobs.cancel(job_id)}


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
    p = r.get("production") or {}
    if p.get("reel"):
        p["reel_web"] = _web_video(p["reel"])
    return r


def _web_video(url: str) -> str:
    """The small copy of a reel made for the web, when there is one (tools: backend/make_web_videos.py)."""
    small = url.replace("reel.mp4", "reel_web.mp4")
    return small if url.startswith("/media/") and (RUNS_DIR / small.removeprefix("/media/")).exists() else url


@app.get("/api/showcase")
def showcase():
    """Finished campaign kits for the homepage (see backend/make_showcase.py)."""
    path = config.DATA_DIR / "showcase.json"
    ids = json.loads(path.read_text()) if path.exists() else [r["id"] for r in store.list_runs(12)]
    out = []
    for rid in ids:
        r = store.get_run(rid)
        if r and (r.get("brief") or {}).get("language") == "Hinglish":
            continue
        if not r or "kit" not in r or not (r.get("production") or {}).get("reel"):
            continue
        k, p = r["kit"], r["production"]
        out.append({"run_id": rid, "brand": r["brief"]["brand"], "product": r["brief"]["product"], "language": language(r["brief"]),
                    "truth": r["brief"]["truth"], "audience": r["brief"]["audience"],
                    "idea": k["idea"], "insight": k["brand"]["insight"], "colors": k["brand"]["colors"],
                    "reel": _web_video(p["reel"]), "poster": p.get("poster"), "photo": p.get("photo"), "sample": bool(r["brief"].get("sample")),
                    "posts": p.get("posts", []), "caption": (k["posts"][0].get("caption") if k.get("posts") else "")})
    return out


# ====================================================================== Brand HQ (growth engine)
class BrandIn(BaseModel):
    brand: str = Field(..., min_length=1, max_length=60)
    product: str = Field(..., min_length=2, max_length=200)
    truth: str = Field(..., min_length=3, max_length=200)
    audience: str = Field("people who would love this product", max_length=160)
    region: str = Field("Pan-India, urban", max_length=120)
    language: str = Field("English", max_length=30)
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
    classic: bool = False  # the client asked for the classic styles instead of the art director
    photo_mode: Literal["product", "lifestyle", "type"] = "product"
    color: str = Field("", pattern=r"^(#[0-9A-Fa-f]{6})?$")
    humour: int = Field(50, ge=0, le=100)
    premium: int = Field(50, ge=0, le=100)
    always: str = Field("", max_length=200)
    never: str = Field("", max_length=200)
    inspiration: str = Field("", max_length=200)
    look: str = Field("", max_length=300)
    product_ids: list[str] = Field([], max_length=4)
    cadence: int = Field(3, ge=1, le=14)
    autopilot: bool = False


@app.on_event("startup")
async def _start_autopilot():
    autopilot.start()
    trend_engine.start()


@app.on_event("startup")
def _brands_from_studio():
    brand_sync.safely(brand_sync.backfill)
    brand_sync.safely(brand_sync.kits_to_brands)


@app.post("/api/brands")
async def create_brand(b: BrandIn):
    data = {**b.model_dump(), "language": language(b.model_dump())}
    brand = brand_sync.find(b.brand)  # the same name again: update it, never a second copy
    if brand:
        old = dict(brand)
        brand.update(data)
        brands.save_brand(brand)
        brand_sync.record_profile_changes(brand["id"], old, data, "Brand HQ")
    else:
        brand_sync.restore(b.brand)
        brand = brands.create_brand({**data, "market": "IN"})
        brands.log_history(
            brand["id"],
            "brand_created",
            f"Brand profile created ({brand['brand']})",
            " · ".join(x for x in (brand.get("product"), brand.get("audience")) if x),
            {"product": brand.get("product", ""), "truth": brand.get("truth", ""), "language": brand.get("language", "")},
            ts=brand.get("created"),
        )
    job = jobs.start(lambda emit: command.refresh(brand["id"], emit))
    return {"brand": brand, "job_id": job.id}


@app.post("/api/brands/save")
def save_brand(b: BrandIn):
    """Saves a brand from the studio's answers (no study, no AI)."""
    sent = b.model_dump(exclude_unset=True)
    return brand_sync.card(brand_sync.upsert(sent))


@app.get("/api/brands/{bid}/brief")
def brand_brief(bid: str):
    """The brand as a studio brief: its answers, logo and product photos."""
    b = _brand_or_404(bid)
    url = lambda i: f"/uploads/{p.name}" if (p := intake.upload_path(i or "")) else ""
    ids = [i for i in (b.get("product_ids") or [b.get("product_id")]) if i and url(i)]
    return {**{k: b.get(k) for k in brand_sync.FIELDS if b.get(k) not in (None, "")}, "id": bid, "language": language(b), "logo_url": url(b.get("logo_id")), "product_ids": ids, "product_urls": [url(i) for i in ids]}


@app.get("/api/brands")
def list_brands():
    return sorted((brand_sync.card(b) for b in brands.list_brands()), key=lambda c: -c["active"])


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
    b["language"] = language(b)
    sig = (b.get("brain") or {}).get("sig")
    if b.get("flow"):
        from .growth import flow
        flow.sync(b)
    history = brand_sync.ensure_history(b, posts)
    return {"brand": b, "card": brand_sync.card(b), "stale": bool(sig and sig != brand_sync.signature(b)), "posts": posts, "history": history, "learnings": brand_intel.learnings(posts), "autopilot": autopilot.status()}


@app.get("/api/brands/{bid}/history")
def get_brand_history(bid: str, kind: str | None = None, limit: int = 200):
    b = _brand_or_404(bid)
    history = brand_sync.ensure_history(b)
    if kind:
        history = [h for h in history if h.get("kind") == kind]
    return {"brand_id": bid, "brand": b.get("brand", ""), "history": history[:max(1, min(500, limit))]}


@app.delete("/api/brands/{bid}")
def delete_brand(bid: str):
    brand_sync.remove(_brand_or_404(bid))  # its campaigns stay in the studio; it won't come back unless it is briefed again
    return {"ok": True}


class BrandPatch(BaseModel):
    autopilot: bool | None = None
    cadence: int | None = Field(None, ge=1, le=14)
    objective: Literal["awareness", "engagement", "followers", "sales", "launch"] | None = None
    details: BrandIn | None = None  # the whole form, when the client edits the brand


@app.patch("/api/brands/{bid}")
def patch_brand(bid: str, body: BrandPatch):
    b = _brand_or_404(bid)
    old = dict(b)
    updates = {k: v for k, v in body.model_dump(exclude={"details"}).items() if v is not None}
    b.update(updates)
    if body.details:
        new = {**body.details.model_dump(), "language": language(body.details.model_dump())}
        if any(str(new.get(k) or "") != str(b.get(k) or "") for k in ("product", "truth", "price", "proof", "offer")):
            b.pop("understood", None)  # the confirmed facts came from the old answers
        b.update(new)
        brand_sync.record_profile_changes(bid, old, new, "Brand HQ")
    elif updates:
        notes = []
        if "autopilot" in updates and updates["autopilot"] != old.get("autopilot"):
            notes.append(f"Autopilot {'turned on' if updates['autopilot'] else 'turned off'}")
        if "cadence" in updates and updates["cadence"] != old.get("cadence"):
            notes.append(f"Weekly drafts set to {updates['cadence']}")
        if "objective" in updates and updates["objective"] != old.get("objective"):
            notes.append(f"Goal changed to {updates['objective']}")
        if notes:
            brands.log_history(bid, "brand_updated", "Updated Brand HQ settings", " · ".join(notes), {"updates": updates})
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
    elif word == "WATCH":  # market only, no AI once the brand is studied
        job = jobs.start(lambda emit: command.refresh(bid, emit, full=False))
    elif word == "REPORT":
        job = jobs.start(lambda emit: command.report(bid, emit))
    elif word in ("GROW", "PLAN", "MAKE"):  # the growth flow: start it, plan again, or make one planned post now
        from .growth import flow
        if word == "GROW":
            job = jobs.start(lambda emit: flow.start(bid, emit))
        elif word == "PLAN":
            async def replan(emit):
                await flow.plan(brands.get_brand(bid), emit)
                await emit("done", {"brand_id": bid})
            job = jobs.start(replan)
        else:
            async def one(emit):
                await flow.make(bid, rest.strip(), emit)
                await emit("done", {"brand_id": bid})
            job = jobs.start(one)
        return {"job_id": job.id, "command": word}
    else:  # anything else is a POST with an instruction ("POST" is implied)
        job = jobs.start(lambda emit: command.post(bid, body.text.strip(), emit))
    return {"job_id": job.id, "command": word if word in ("POST", "REFRESH", "WATCH", "REPORT") else "POST"}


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
    sc = brand_intel.score(p)
    brands.log_history(
        bid,
        "metrics_logged",
        f"Results logged: {p.get('title', 'Campaign')}",
        f"{m.views} views · {m.likes} likes · {m.shares} shares · {m.saves} saves" + (f" (score {sc})" if sc is not None else ""),
        {"post_id": pid, "run_id": p.get("run_id"), "metrics": p["metrics"], "score": sc},
    )
    return {"post": p, "score": sc, "learnings": b["intel"]["performance"]}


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
    labels = {"ready": "Approved campaign", "posted": "Marked campaign as posted", "rejected": "Rejected campaign"}
    brands.log_history(
        bid,
        "status_changed",
        f"{labels.get(s.status, 'Updated status')}: {p.get('title', 'Campaign')}",
        s.url or p.get("line", ""),
        {"post_id": pid, "run_id": p.get("run_id"), "status": s.status, "url": s.url},
    )
    return p


# ====================================================================== Brand Connectivity & Social Accounts
class PlatformConnectIn(BaseModel):
    handle: str = ""
    name: str = ""
    avatar: str = ""
    account_id: str = ""
    access_token: str = ""
    refresh_token: str = ""
    auto_post: bool = True
    is_sandbox: bool = False


@app.get("/api/brands/{bid}/connectivity")
def get_brand_connectivity(bid: str):
    b = _brand_or_404(bid)
    return brand_connectivity.get_connectivity(b)


@app.post("/api/brands/{bid}/connectivity/{platform}")
def save_brand_connectivity(bid: str, platform: str, body: PlatformConnectIn):
    b = _brand_or_404(bid)
    try:
        updated = brand_connectivity.save_platform_connection(
            b,
            platform,
            {**body.model_dump(), "connected": True, "status": "active", "status_msg": "Connected & verified"},
        )
        return {"ok": True, "platform": platform, "channel": updated}
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/brands/{bid}/connectivity/{platform}/test")
async def test_brand_connectivity(bid: str, platform: str, body: PlatformConnectIn):
    b = _brand_or_404(bid)
    res = await brand_connectivity.test_connection(platform, body.model_dump(), b)
    if res.get("ok"):
        brand_connectivity.save_platform_connection(
            b,
            platform,
            {
                **body.model_dump(),
                "connected": True,
                "status": "active",
                "handle": res.get("handle") or body.handle,
                "name": res.get("name") or body.name,
                "avatar": res.get("avatar") or body.avatar,
                "account_id": res.get("account_id") or body.account_id,
                "status_msg": res.get("msg", "Live verified"),
                "is_sandbox": res.get("is_sandbox", False),
            },
        )
    return res


@app.delete("/api/brands/{bid}/connectivity/{platform}")
def delete_brand_connectivity(bid: str, platform: str):
    b = _brand_or_404(bid)
    try:
        return brand_connectivity.disconnect_platform(b, platform)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/api/auth/{platform}/authorize")
def oauth_authorize(platform: str, brand_id: str, request: Request):
    b = _brand_or_404(brand_id)
    redirect_uri = str(request.url_for("oauth_callback", platform=platform))
    if platform in ("instagram", "facebook"):
        auth_url = brand_connectivity.get_meta_oauth_url(brand_id, redirect_uri)
        return {"auth_url": auth_url, "platform": platform}
    raise HTTPException(400, f"OAuth authorization not configured for {platform}")


@app.get("/api/auth/{platform}/callback", name="oauth_callback")
async def oauth_callback(platform: str, code: str = Query(...), state: str = Query(...)):
    bid = state
    b = brands.get_brand(bid)
    if not b:
        raise HTTPException(404, "Brand not found")
    from fastapi.responses import RedirectResponse
    redirect_url = f"/hq.html?brand={b.get('brand')}&tab=connectivity&connected={platform}"
    return RedirectResponse(redirect_url)

RUNS_DIR.mkdir(parents=True, exist_ok=True)
# ====================================================================== Editor (carousel + reel studio)
@app.get("/api/runs/{run_id}/editor")
async def editor_get(run_id: str):
    d = editor_doc.get(run_id)
    if not d:
        raise HTTPException(404, "unknown campaign")
    if (d.get("reel") or {}).get("voice"):
        d["reel"]["voice"] = voice.public_id(d["reel"]["voice"])
    return {"doc": d, "voices": await voice.menu(), "stock_video": True, "ai_video": bool(config.FAL_KEY), "pro": llm.pro()}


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
    slides: int = Field(4, ge=4, le=4)  # every carousel is four slides


@app.post("/api/runs/{run_id}/editor/carousel")
async def editor_carousel(run_id: str, body: CarouselAsk):
    if not store.get_run(run_id):
        raise HTTPException(404, "unknown campaign")
    return await editor_doc.write_carousel(run_id, body.direction, body.slides)


@app.post("/api/runs/{run_id}/editor/worlds")
async def editor_worlds(run_id: str):
    """Three fresh art directions for this campaign (works for campaigns made before the art director existed)."""
    r = store.get_run(run_id)
    if not r or not r.get("kit"):
        raise HTTPException(404, "unknown campaign")
    from .agents import art
    worlds = await art.direct(r["kit"], r["brief"])
    kit = await art.dress(json.loads(json.dumps(r["kit"])), r["brief"], worlds)
    return {"worlds": kit["worlds"], "props": [p.get("props") or {} for p in kit["posts"]]}


class SfxAsk(BaseModel):
    events: list[dict] = Field(default=[], max_length=200)
    total: float = Field(..., gt=0, le=180)


@app.post("/api/runs/{run_id}/editor/sfx")
async def editor_sfx(run_id: str, body: SfxAsk):
    """The sounds of this edit, for the preview and the browser export."""
    if not store.get_run(run_id):
        raise HTTPException(404, "unknown campaign")
    import hashlib
    from .production import music
    base = RUNS_DIR / run_id / "edit"
    base.mkdir(parents=True, exist_ok=True)
    ev = [{"t": max(0.0, float(e.get("t") or 0)), "kind": str(e.get("kind"))} for e in body.events if isinstance(e.get("t"), (int, float))]
    f = base / f"sfx-{hashlib.sha1(json.dumps([ev, body.total]).encode()).hexdigest()[:12]}.wav"
    if not f.exists():
        await asyncio.to_thread(music.sfx, ev, body.total, f)
    return {"url": production_common.media_url(f)}


@app.post("/api/runs/{run_id}/editor/motion/{i}")
async def editor_motion(run_id: str, i: int):
    """One post as a short clip."""
    from .production import camera
    d = store.get_run(run_id) and editor_doc.get(run_id)
    if not d or not 0 <= i < len(d.get("posts", [])):
        raise HTTPException(404, "unknown post")
    if not camera.available() or not d.get("worlds") or (d["posts"][i].get("theme") or d["look"]["theme"]) != "world":
        raise HTTPException(409, "Pick one of the three directions first. Classic styles don't move.")
    base = RUNS_DIR / run_id / "edit" / f"m{int(__import__('time').time())}"
    base.mkdir(parents=True, exist_ok=True)
    try:
        f = (await camera.motion(d, base, [i]))[0]
    except Exception as e:
        print("motion", type(e).__name__, str(e)[:200])
        raise HTTPException(503, "We couldn't make the moving version just now. Please try again.")
    return {"url": production_common.media_url(f), "name": f.name}


@app.post("/api/runs/{run_id}/editor/reel")
async def editor_reel(run_id: str):
    """Renders the reel as it is in the Edit Room now."""
    from .production import camera
    r = store.get_run(run_id)
    d = r and editor_doc.get(run_id)
    if not d:
        raise HTTPException(404, "unknown campaign")
    if not camera.available():
        raise HTTPException(503, "Open the Edit Room and choose Download, Reel video.")

    async def work(emit):
        await emit("stage", {"stage": "make"})
        sc = d["reel"]["scenes"]
        audio = await editor_doc.reel_audio(
            run_id, [s["vo"] for s in sc], d["reel"].get("voice") or "auto", d["reel"].get("mood") or "upbeat",
            [s.get("dur") for s in sc], 3.2, d["reel"].get("voice") != "none",
            target=d["reel"].get("target", 0), pace=d["reel"].get("pace", "") if d["reel"].get("style") else "",
            roles=[s.get("role") or "" for s in sc], emotions=[s.get("emotion") or "" for s in sc],
        )
        base = RUNS_DIR / run_id / "kit"
        out = await camera.reel(d, audio, base, f"reel-w{d['look'].get('world', 0)}-{int(__import__('time').time()) % 100000}")
        url, poster = production_common.media_url(out["path"]), production_common.media_url(out["poster"])
        run = store.get_run(run_id)
        run.setdefault("production", {}).update(reel=url, poster=poster, duration=out["duration"])
        store.save_run(run_id, run["brief"]["brand"], run, [])
        brand_sync.safely(brand_sync.add_run, run)
        b = brand_sync.find((run.get("brief") or {}).get("brand", ""))
        if b:
            brands.log_history(b["id"], "reel_rendered", f"Rendered Reel: {(run.get('kit') or {}).get('idea', {}).get('name', run_id)}",
                               f"{out['duration']}s MP4 rendered in Edit Room", {"run_id": run_id, "reel": url, "poster": poster})
        await emit("reel", {"url": url, "poster": poster, "duration": out["duration"]})
        await emit("done", {"run_id": run_id})
    return {"job_id": jobs.start(work).id}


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


class LinePick(BaseModel):
    slot: str = Field("", max_length=20)
    chosen: str = Field(..., min_length=2, max_length=300)
    passed: str = Field(..., min_length=2, max_length=300)


@app.post("/api/runs/{run_id}/editor/pick")
def editor_pick(run_id: str, body: LinePick):
    """The client swapped a headline or wrote their own: the writers learn this brand's taste from it."""
    run = store.get_run(run_id)
    if not run:
        raise HTTPException(404, "unknown campaign")
    if body.chosen.strip() != body.passed.strip():
        store.add_line_pick(run["brief"]["brand"], run_id, body.slot, body.chosen.strip(), body.passed.strip())
    return {"ok": True}


@app.get("/api/library/search")
async def library_search(q: str = Query(..., min_length=2, max_length=80), video: bool = False, orientation: str = "portrait"):
    return await editor_media.search(q, video, orientation if orientation in ("portrait", "landscape", "square") else "portrait")


@app.get("/api/library/thumb/{tid}")
async def library_thumb(tid: str):
    try:
        data, kind = await editor_media.thumb(tid)
    except Exception:
        raise HTTPException(404, "no picture")
    return Response(data, media_type=kind, headers={"Cache-Control": "public, max-age=3600"})


class LibraryAdd(BaseModel):
    url: str = Field(..., max_length=1200)
    credit: str = Field("", max_length=200)
    video: bool = False


@app.post("/api/library/add")
async def library_add(body: LibraryAdd):
    try:
        return await editor_media.fetch(editor_media.offered(body.url), body.credit, "stock", body.video)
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


@app.post("/api/library/ai_video")
async def library_ai_video(body: AiImageAsk):
    return await editor_media.ai_video(body.prompt, body.aspect)


class StockEditAsk(BaseModel):
    durs: list[float] = Field(default_factory=list, max_length=50)


@app.post("/api/runs/{run_id}/editor/reel/ai_videos")
async def editor_reel_ai_videos(run_id: str, body: StockEditAsk = StockEditAsk()):
    """Fill eligible scenes using free stock footage."""
    from .production import kit_desk
    r = store.get_run(run_id)
    d = r and editor_doc.get(run_id)
    if not d:
        raise HTTPException(404, "unknown campaign")
    before = {s.get("id"): (s.get("visual") or {}).get("asset") for s in (d.get("reel") or {}).get("scenes") or []}
    durations = body.durs if len(body.durs) == len(before) and all(0 < t <= 60 for t in body.durs) else None
    await kit_desk._populate_reel_videos(d, r.get("brief") or {}, r.get("kit") or {}, durations)
    added_ids = {
        (s.get("visual") or {}).get("asset")
        for s in (d.get("reel") or {}).get("scenes") or []
        if (s.get("visual") or {}).get("type") == "video" and (s.get("visual") or {}).get("asset") != before.get(s.get("id"))
    }
    added = [a for a in (d.get("library") or []) if a.get("id") in added_ids]
    editor_doc.save(run_id, d)
    b = brand_sync.find((r.get("brief") or {}).get("brand", ""))
    if b and added:
        brands.log_history(b["id"], "ai_videos_generated", f"Added {len(added)} moving video clip(s)",
                           f"Populated Reel video clips for {(r.get('kit') or {}).get('idea', {}).get('name', run_id)}",
                           {"run_id": run_id, "count": len(added)})
    return {"ok": True, "added": added, "doc": d}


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
    roles: list[str] = []
    emotions: list[str] = []
    target: int = Field(0, ge=0, le=60)
    pace: str = ""


@app.post("/api/runs/{run_id}/editor/audio")
async def editor_audio(run_id: str, body: ReelAudioAsk):
    if not store.get_run(run_id):
        raise HTTPException(404, "unknown campaign")
    mood = body.mood if body.mood in ("upbeat", "playful", "warm", "dramatic", "none") else "upbeat"
    return await editor_doc.reel_audio(
        run_id, [l[:200] for l in body.lines], body.voice, mood,
        [d if d is None else max(0.8, min(12.0, d)) for d in body.durs], body.end_dur, body.use_voice,
        target=body.target, pace=body.pace,
        roles=[r[:32] for r in body.roles], emotions=[e[:32] for e in body.emotions],
    )


@app.post("/api/runs/{run_id}/editor/export")
async def editor_export(run_id: str, file: UploadFile = File(...)):
    run = store.get_run(run_id)
    if not run:
        raise HTTPException(404, "unknown campaign")
    data = await file.read()
    if len(data) > 300 * 1024 * 1024:
        raise HTTPException(413, "video too large")
    try:
        out = await editor_doc.export_video(run_id, data, f"{run['brief']['brand']}-reel")
        b = brand_sync.find((run.get("brief") or {}).get("brand", ""))
        if b:
            brands.log_history(b["id"], "reel_rendered", f"Exported MP4 Reel: {(run.get('kit') or {}).get('idea', {}).get('name', run_id)}",
                               out.get("name", ""), {"run_id": run_id, "reel": out.get("url")})
        return out
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        print("export", e)
        raise HTTPException(500, "Couldn't finish the video. Please try again.")


app.mount("/library", StaticFiles(directory=editor_media.LIB), name="library")
app.mount("/fonts", StaticFiles(directory=config.ROOT / "backend" / "assets" / "fonts"), name="fonts")
# growth features: team, kits, approvals, calendar & publishing, score, ads, photoshoot
from .growth import routes as growth_routes, schedule as growth_schedule
growth_routes.install(app)
app.include_router(growth_routes.router)
app.mount("/scheduled", StaticFiles(directory=growth_schedule.FILES), name="scheduled")


@app.on_event("startup")
async def _start_publisher():
    growth_schedule.start()


app.mount("/media", StaticFiles(directory=RUNS_DIR), name="media")
app.mount("/uploads", StaticFiles(directory=intake.UPLOADS), name="uploads")
app.mount("/", StaticFiles(directory=config.FRONTEND_DIR, html=True), name="site")


@app.exception_handler(404)
async def _missing(request: Request, exc):
    """People get a page they can leave; the API keeps its JSON."""
    path = request.url.path
    if request.method == "GET" and not path.startswith(("/api/", "/media/", "/library/", "/uploads/", "/scheduled/", "/fonts/", "/assets/", "/css/", "/js/", "/vendor/")) and (path.endswith(".html") or "." not in path.rsplit("/", 1)[-1]):
        return FileResponse(config.FRONTEND_DIR / "404.html", status_code=404, headers={"Cache-Control": "no-cache"})
    return JSONResponse({"detail": getattr(exc, "detail", "Not Found")}, 404)
