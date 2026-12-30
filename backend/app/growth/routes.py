"""API for the growth features: team & logins, brand kits, client approvals, the content calendar and publishing,
results, the predicted-strength score, ads (Meta promote + Google asset pack) and the AI product photoshoot."""
import hmac
import json
import time

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse, RedirectResponse, Response
from pydantic import BaseModel, Field

from .. import config, store
from ..team import accounts
from . import adpack, meta, schedule, score as scorer

router = APIRouter()
COOKIE = "nk_session"


# ------------------------------------------------------------------ who is asking
def me(request: Request) -> dict | None:
    return accounts.user_for(request.cookies.get(COOKIE))


def need(request: Request, *roles: str) -> dict:
    """Open mode (no accounts yet) acts as the owner; otherwise the session must have one of the roles."""
    if accounts.setup_needed():
        return {"id": "", "role": "owner", "name": "You", "brands": []}
    u = me(request)
    if not u:
        raise HTTPException(401, "Please log in")
    if roles and u["role"] not in roles:
        raise HTTPException(403, "Your account can't do that")
    return u


PUBLIC_PREFIXES = ("/api/health", "/api/site", "/api/auth/", "/assets/", "/media/", "/library/", "/uploads/", "/scheduled/", "/fonts/", "/vendor/", "/css/", "/js/")
PUBLIC_PAGES = ("/login.html", "/approve.html", "/privacy.html", "/terms.html")


def install(app) -> None:
    """Once an owner exists: pages need a login (clients see only their portal), APIs answer 401 without one.
    Approval links (/approve.html + /api/approvals/<token>) stay open so a client can review without an account."""
    @app.middleware("http")
    async def guard(request: Request, call_next):
        path = request.url.path
        if accounts.setup_needed() or path.startswith(PUBLIC_PREFIXES) or path in PUBLIC_PAGES or \
                (path.startswith("/api/approvals/") and path.count("/") == 3 and request.method in ("GET", "POST")):
            return await call_next(request)
        u = me(request)
        is_page = path == "/" or path.endswith(".html")
        if not u:
            if is_page:
                return RedirectResponse(f"/login.html?next={path}", 302)
            if path.startswith("/api/"):
                return JSONResponse({"detail": "Please log in"}, 401)
            return await call_next(request)
        if u["role"] == "client" and is_page and path not in ("/portal.html",):
            return RedirectResponse("/portal.html", 302)
        if u["role"] == "client" and path.startswith("/api/") and not path.startswith(("/api/portal", "/api/approvals", "/api/runs/", "/api/auth/")):
            return JSONResponse({"detail": "Your account can't do that"}, 403)
        return await call_next(request)


# ------------------------------------------------------------------ auth
class Creds(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=1, max_length=200)
    name: str = Field("", max_length=80)


def _session(resp: Response, token: str) -> Response:
    resp.set_cookie(COOKIE, token, httponly=True, samesite="lax", max_age=60 * 60 * 24 * 14)
    return resp


def _own_computer(request: Request) -> bool:
    """Opened on the computer the app runs on (not through a host, proxy or network)."""
    forwarded = any(h in request.headers for h in ("x-forwarded-for", "x-real-ip", "forwarded", "cf-connecting-ip"))
    return not forwarded and bool(request.client) and request.client.host in ("127.0.0.1", "::1", "testclient")


@router.get("/api/auth/me")
def auth_me(request: Request):
    need_code = accounts.setup_needed() and not _own_computer(request)
    return {"setup_needed": accounts.setup_needed(), "setup_code": need_code, "user": me(request)}


class Setup(Creds):
    code: str = Field("", max_length=200)


@router.post("/api/auth/setup")
def auth_setup(request: Request, c: Setup):
    """The first owner. On the app's own computer it just works; anywhere else it needs the setup code the host was given,
    so a stranger who opens the site first can't take it over."""
    if not accounts.setup_needed():
        raise HTTPException(409, "An owner already exists - log in instead")
    if not _own_computer(request) and not (config.SETUP_CODE and hmac.compare_digest(c.code.strip().encode(), config.SETUP_CODE.encode())):
        raise HTTPException(403, "That setup code isn't right" if config.SETUP_CODE else "The owner account can only be made on the computer that runs BrandMythus")
    try:
        accounts.create_user(c.email, c.name, c.password, "owner")
    except ValueError as e:
        raise HTTPException(400, str(e))
    return _session(JSONResponse({"ok": True}), accounts.login(c.email, c.password))


@router.post("/api/auth/login")
def auth_login(c: Creds):
    token = accounts.login(c.email, c.password)
    if not token:
        raise HTTPException(401, "Wrong email or password")
    u = accounts.user_for(token)
    return _session(JSONResponse({"ok": True, "role": u["role"], "home": "/portal.html" if u["role"] == "client" else "/hq.html"}), token)


class Forgot(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)


@router.post("/api/auth/forgot")
def auth_forgot(f: Forgot):
    accounts.ask_reset(f.email)
    return {"ok": True}


class NewPassword(BaseModel):
    token: str = Field(..., min_length=20, max_length=200)
    password: str = Field(..., min_length=1, max_length=200)


@router.post("/api/auth/reset")
def auth_reset(n: NewPassword):
    try:
        u = accounts.use_reset(n.token, n.password)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return _session(JSONResponse({"ok": True, "home": "/portal.html" if u["role"] == "client" else "/hq.html"}), accounts.login(u["email"], n.password))


@router.post("/api/team/users/{uid}/reset")
def team_reset(request: Request, uid: str):
    need(request, "owner")
    if uid not in {u["id"] for u in accounts.users()}:
        raise HTTPException(404, "unknown person")
    return {"token": accounts.make_reset(uid)}


@router.post("/api/auth/logout")
def auth_logout(request: Request):
    accounts.logout(request.cookies.get(COOKIE, ""))
    r = JSONResponse({"ok": True})
    r.delete_cookie(COOKIE)
    return r


# ------------------------------------------------------------------ team
class NewUser(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)
    name: str = Field("", max_length=80)
    password: str = Field(..., min_length=8, max_length=200)
    role: str = "editor"
    brands: list[str] = []


@router.get("/api/team/users")
def team_users(request: Request):
    need(request, "owner")
    return accounts.users()


@router.post("/api/team/users")
def team_add(request: Request, u: NewUser):
    need(request, "owner")
    try:
        return accounts.create_user(u.email, u.name, u.password, u.role, u.brands)
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.delete("/api/team/users/{uid}")
def team_remove(request: Request, uid: str):
    who = need(request, "owner")
    if uid == who.get("id"):
        raise HTTPException(400, "You can't remove yourself")
    accounts.delete_user(uid)
    return {"ok": True}


# ------------------------------------------------------------------ brand kits
@router.get("/api/kits")
def kits_list(request: Request):
    need(request, "owner", "editor")
    return accounts.kits()


@router.post("/api/kits")
async def kits_save(request: Request):
    need(request, "owner", "editor")
    body = await request.json()
    keep = ("id", "name", "brand", "product", "truth", "audience", "website", "logo_id", "logo_url", "product_ids", "product_urls", "color",
            "styles", "language", "tone", "always", "never", "proof", "price", "created", "content_types", "photo_mode", "inspiration", "look", "offer")
    kit = {k: body.get(k) for k in keep if k in body}
    if not (kit.get("name") or kit.get("brand")):
        raise HTTPException(400, "Give the kit a name")
    return accounts.save_kit(kit)


@router.delete("/api/kits/{kid}")
def kits_delete(request: Request, kid: str):
    need(request, "owner", "editor")
    accounts.delete_kit(kid)
    return {"ok": True}


# ------------------------------------------------------------------ client approvals
class ApprovalIn(BaseModel):
    run_id: str = Field(..., min_length=4, max_length=40)
    title: str = Field("", max_length=120)
    set: str = Field("carousel", pattern="^(carousel|posts)$")


@router.post("/api/approvals")
def approval_create(request: Request, a: ApprovalIn):
    who = need(request, "owner", "editor")
    run = store.get_run(a.run_id)
    if not run:
        raise HTTPException(404, "unknown campaign")
    ap = accounts.create_approval(a.run_id, run["brief"]["brand"], a.title or run["kit"]["idea"]["name"], who.get("name", ""))
    ap = accounts.save_approval({**ap, "set": a.set})
    return {**ap, "link": f"/approve.html?t={ap['token']}"}


@router.get("/api/approvals")
def approval_list(request: Request):
    who = need(request, "owner", "editor", "client")
    return accounts.approvals(who["brands"] if who["role"] == "client" else None)


@router.get("/api/portal")
def portal(request: Request):
    who = need(request, "client", "owner", "editor")
    return {"user": who, "approvals": accounts.approvals(who["brands"] if who["role"] == "client" else None)}


@router.get("/api/approvals/{token}")
def approval_view(token: str):
    a = accounts.approval(token)
    if not a:
        raise HTTPException(404, "This link has expired or doesn't exist")
    from ..editor import doc as editor_doc
    run = store.get_run(a["run_id"]) or {}
    k, p = run.get("kit") or {}, run.get("production") or {}
    return {"approval": a, "brand": a["brand"], "idea": k.get("idea", {}), "insight": (k.get("brand") or {}).get("insight", ""),
            "reel": p.get("reel"), "poster": p.get("poster"), "doc": editor_doc.get(a["run_id"]), "run_id": a["run_id"]}


class Verdict(BaseModel):
    action: str = Field(..., pattern="^(approve|changes)$")
    comment: str = Field("", max_length=1000)
    name: str = Field("", max_length=80)


@router.post("/api/approvals/{token}")
def approval_decide(token: str, v: Verdict):
    a = accounts.approval(token)
    if not a:
        raise HTTPException(404, "This link has expired or doesn't exist")
    if v.action == "changes" and not v.comment.strip():
        raise HTTPException(400, "Tell us what to change")
    a["status"] = "approved" if v.action == "approve" else "changes_requested"
    a["comments"].append({"by": v.name or "Client", "text": v.comment.strip(), "action": v.action, "at": time.time()})
    return accounts.save_approval(a)


@router.post("/api/approvals/{token}/apply")
async def approval_apply(request: Request, token: str):
    """Sends the client's latest change request to the creative director as a revision."""
    need(request, "owner", "editor")
    from .. import jobs
    from ..agents import pipeline
    a = accounts.approval(token)
    req = next((c["text"] for c in reversed((a or {}).get("comments", [])) if c["action"] == "changes"), "")
    if not a or not req:
        raise HTTPException(400, "No change request to apply")
    job = jobs.start(lambda emit: pipeline.revise(a["run_id"], f"Client feedback: {req}", emit))
    a["status"] = "revising"
    accounts.save_approval(a)
    return {"job_id": job.id}


# ------------------------------------------------------------------ calendar, publishing, results
@router.get("/api/connections")
def connections(request: Request):
    need(request, "owner", "editor")
    return meta.status()


@router.get("/api/schedule")
def schedule_list(request: Request, start: float = 0, end: float = 1e12):
    need(request, "owner", "editor")
    return {"items": schedule.listing(start, end), "connections": meta.status(), "log": schedule._state["log"][:10]}


@router.post("/api/schedule")
async def schedule_add(request: Request, meta_json: str = Form(..., alias="meta"), files: list[UploadFile] = File(default=[])):
    need(request, "owner", "editor")
    try:
        m = json.loads(meta_json)
    except ValueError:
        raise HTTPException(400, "bad schedule data")
    ups = []
    for f in files[:10]:
        data = await f.read()
        if len(data) > 60 * 1024 * 1024:
            raise HTTPException(413, "file too large")
        ups.append((f.filename or "file.png", data))
    if not ups and not m.get("media_urls"):
        raise HTTPException(400, "Nothing to post")
    return schedule.create(m, ups)


class SchedPatch(BaseModel):
    when: float | None = None
    caption: str | None = Field(None, max_length=2200)
    platforms: list[str] | None = None
    status: str | None = Field(None, pattern="^(scheduled|cancelled)$")


@router.patch("/api/schedule/{sid}")
def schedule_edit(request: Request, sid: str, p: SchedPatch):
    need(request, "owner", "editor")
    item = schedule.get(sid)
    if not item:
        raise HTTPException(404, "unknown item")
    if item["status"] == "posted":
        raise HTTPException(400, "Already posted")
    for k, v in p.model_dump().items():
        if v is not None:
            item[k] = v
    return schedule.save(item)


@router.post("/api/schedule/{sid}/publish")
async def schedule_now(request: Request, sid: str):
    need(request, "owner", "editor")
    item = schedule.get(sid)
    if not item:
        raise HTTPException(404, "unknown item")
    return await schedule.publish(item)


@router.delete("/api/schedule/{sid}")
def schedule_delete(request: Request, sid: str):
    need(request, "owner", "editor")
    item = schedule.get(sid)
    if item:
        item["status"] = "cancelled"
        schedule.save(item)
    return {"ok": True}


class Promote(BaseModel):
    objective: str = "awareness"
    daily_budget_inr: int = Field(500, ge=100, le=200000)
    link: str = Field("", max_length=400)
    age_min: int = Field(18, ge=13, le=65)
    age_max: int = Field(45, ge=13, le=65)


@router.post("/api/schedule/{sid}/promote")
async def schedule_promote(request: Request, sid: str, p: Promote):
    need(request, "owner")
    item = schedule.get(sid)
    if not item:
        raise HTTPException(404, "unknown item")
    st = meta.status()["meta_ads"]
    if not st["ready"]:
        raise HTTPException(400, "Your ad account isn't connected yet")
    image = next((m for m in item["media"] if m.lower().endswith((".png", ".jpg"))), None)
    if not image:
        raise HTTPException(400, "Promote needs an image post or carousel")
    try:
        res = await meta.promote(item["title"] or "Campaign", image, item["caption"], p.link, p.objective, p.daily_budget_inr,
                                 None, p.age_min, p.age_max)
    except Exception as e:
        raise HTTPException(502, f"The ad account said: {str(e)[:200]}")
    item["ad"] = res
    schedule.save(item)
    return res


class Numbers(BaseModel):
    views: int = Field(0, ge=0)
    likes: int = Field(0, ge=0)
    comments: int = Field(0, ge=0)
    shares: int = Field(0, ge=0)
    saves: int = Field(0, ge=0)
    clicks: int = Field(0, ge=0)


@router.post("/api/schedule/{sid}/metrics")
def schedule_metrics(request: Request, sid: str, n: Numbers):
    need(request, "owner", "editor")
    item = schedule.get(sid)
    if not item:
        raise HTTPException(404, "unknown item")
    item["metrics"] = {**n.model_dump(), "reach": n.views, "source": "manual", "at": time.time()}
    if item["status"] != "posted":
        item["status"], item["published_at"] = "posted", item.get("published_at") or time.time()
    schedule.save(item)
    schedule._learn(item)
    return item


@router.post("/api/schedule/pull-results")
async def schedule_results(request: Request):
    need(request, "owner", "editor")
    return {"updated": await schedule.pull_results()}


# ------------------------------------------------------------------ predicted strength
class ScoreIn(BaseModel):
    run_id: str = ""
    item: dict


@router.post("/api/score")
async def score_post(request: Request, s: ScoreIn):
    need(request, "owner", "editor")
    run = store.get_run(s.run_id) if s.run_id else None
    brief = (run or {}).get("brief") or {"brand": s.item.get("brand", ""), "product": s.item.get("product", "")}
    learn = None
    try:  # the brand's measured winners and losers, if Brand HQ has results for it
        from ..brands import intel, repo
        hq = next((b for b in repo.list_brands() if b["brand"].lower() == brief.get("brand", "").lower()), None)
        if hq:
            learn = intel.learnings(repo.list_posts(hq["id"]))
        done = [i for i in schedule.listing() if i.get("brand", "").lower() == brief.get("brand", "").lower() and i.get("metrics")]
        if done and not learn:
            learn = {"measured": len(done)}
    except Exception:
        pass
    r = await scorer.score(s.item, brief, learn)
    if not r.get("ok"):
        raise HTTPException(503, "The scorer is busy - try again in a moment")
    return r


# ------------------------------------------------------------------ Google Ads pack
@router.post("/api/runs/{run_id}/adpack")
async def ads_pack(request: Request, run_id: str, files: list[UploadFile] = File(default=[]), url: str = Form("")):
    need(request, "owner", "editor")
    run = store.get_run(run_id)
    if not run:
        raise HTTPException(404, "unknown campaign")
    pack = await adpack.copy(run["brief"], run["kit"])
    from ..production.common import RUNS_DIR
    photo = RUNS_DIR / run_id / "kit" / "photo.jpg"
    land = adpack.landscape(photo, run["kit"]["brand"]["colors"], pack["long_headlines"][0], run["brief"]["brand"])
    imgs = [(f.filename or f"image{i}.png", await f.read()) for i, f in enumerate(files[:8])]
    data = adpack.build_zip(pack, imgs, land, url or run["brief"].get("website") or "")
    name = "".join(ch for ch in run["brief"]["brand"].lower() if ch.isalnum()) or "brand"
    return Response(data, media_type="application/zip", headers={"Content-Disposition": f'attachment; filename="{name}-google-ads-pack.zip"'})


# ------------------------------------------------------------------ viral test: 100 simulated viewers
class AudienceIn(BaseModel):
    piece: str = Field("post", pattern="^(post|carousel|reel)$")


@router.post("/api/runs/{run_id}/audience")
async def audience_test(request: Request, run_id: str, body: AudienceIn):
    need(request, "owner", "editor")
    run = store.get_run(run_id)
    if not run:
        raise HTTPException(404, "unknown campaign")
    from . import crowd
    from ..editor import doc as editor_doc
    ed = run.get("editor") or editor_doc.build(run)
    r = await crowd.test(ed, run["brief"], body.piece)
    if not r.get("ok"):
        raise HTTPException(503, r.get("error") or "The test audience is busy - try again in a minute")
    run = store.get_run(run_id) or run  # keep the latest result per piece with the campaign
    run.setdefault("audience", {})[body.piece] = r
    store.save_run(run_id, run["brief"]["brand"], run, [])
    return r


@router.get("/api/runs/{run_id}/audience")
def audience_results(request: Request, run_id: str):
    need(request, "owner", "editor", "viewer")
    run = store.get_run(run_id)
    if not run:
        raise HTTPException(404, "unknown campaign")
    return run.get("audience") or {}


# ------------------------------------------------------------------ AI product photoshoot
class Shoot(BaseModel):
    cutout_url: str = Field(..., max_length=300)
    scene: str = Field("studio", max_length=400)
    aspect: str = "4:5"


@router.post("/api/library/photoshoot")
async def photoshoot(request: Request, s: Shoot):
    need(request, "owner", "editor")
    from ..editor import media, photoshoot as ps
    src = media.local(s.cutout_url)
    if not src:
        raise HTTPException(400, "Pick a product cut-out first")
    r = await ps.shoot(src, s.scene, s.aspect)
    return r
