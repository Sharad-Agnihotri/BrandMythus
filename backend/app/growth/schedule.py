"""The content calendar: scheduled posts, carousels and reels, a publisher that posts them when due, and a results
puller that brings Instagram numbers back so the learning loop runs on real data."""
import asyncio
import json
import time
import uuid
from pathlib import Path

from .. import config
from ..store import _conn
from . import meta

FILES = config.DATA_DIR / "scheduled"
FILES.mkdir(parents=True, exist_ok=True)
CHANNELS = {"instagram": meta.instagram, "facebook": meta.facebook}

with _conn() as c:
    c.execute("CREATE TABLE IF NOT EXISTS schedule (id TEXT PRIMARY KEY, due REAL, status TEXT, payload TEXT)")
    c.execute("CREATE INDEX IF NOT EXISTS idx_schedule_due ON schedule(status, due)")


def save(item: dict) -> dict:
    with _conn() as c:
        c.execute("REPLACE INTO schedule (id, due, status, payload) VALUES (?,?,?,?)",
                  (item["id"], item["when"], item["status"], json.dumps(item, ensure_ascii=False)))
    return item


def get(sid: str) -> dict | None:
    with _conn() as c:
        row = c.execute("SELECT payload FROM schedule WHERE id=?", (sid,)).fetchone()
    return json.loads(row[0]) if row else None


def listing(start: float = 0, end: float = 1e12, workspace: str = "") -> list[dict]:
    with _conn() as c:
        rows = c.execute("SELECT payload FROM schedule WHERE due BETWEEN ? AND ? ORDER BY due", (start, end)).fetchall()
    items = [json.loads(r[0]) for r in rows]
    return [i for i in items if not workspace or i.get("workspace", "") in ("", workspace)]


def create(meta_in: dict, uploads: list[tuple[str, bytes]]) -> dict:
    sid = uuid.uuid4().hex[:10]
    folder = FILES / sid
    folder.mkdir(parents=True, exist_ok=True)
    media = []
    for i, (name, data) in enumerate(uploads):
        ext = ".png" if name.lower().endswith(".png") else ".jpg" if name.lower().endswith((".jpg", ".jpeg")) else ".mp4"
        path = folder / f"{i + 1:02d}{ext}"
        path.write_bytes(data)
        media.append(f"/scheduled/{sid}/{path.name}")
    media += [m for m in (meta_in.get("media_urls") or []) if isinstance(m, str) and m.startswith("/media/")]  # e.g. the campaign reel
    item = {"id": sid, "created": time.time(), "when": float(meta_in.get("when") or time.time() + 3600), "status": "scheduled",
            "kind": meta_in.get("kind") if meta_in.get("kind") in ("image", "carousel", "reel") else "image",
            "platforms": [p for p in (meta_in.get("platforms") or ["instagram"]) if p in CHANNELS] or ["instagram"],
            "caption": str(meta_in.get("caption") or "")[:2200], "title": str(meta_in.get("title") or "")[:120],
            "run_id": meta_in.get("run_id", ""), "brand": meta_in.get("brand", ""), "workspace": meta_in.get("workspace", ""),
            "score": meta_in.get("score"), "media": media, "results": [], "metrics": {}, "note": ""}
    return save(item)


async def publish(item: dict) -> dict:
    """Posts one item to each chosen channel that is connected. Unconnected channels are reported, never faked."""
    st = meta.status()
    item["status"], item["results"], notes = "publishing", [], []
    save(item)
    for p in item["platforms"]:
        if not st.get(p, {}).get("ready"):
            notes.append(f"{p.title()} isn't connected yet")
            continue
        try:
            item["results"].append(await CHANNELS[p](item["kind"], item["media"], item["caption"]))
        except Exception as e:
            notes.append(f"{p.title()}: {str(e)[:160]}")
    item["note"] = " · ".join(notes)
    item["status"] = "posted" if item["results"] else ("needs_connection" if all("connected" in n for n in notes) else "failed")
    item["published_at"] = time.time() if item["results"] else None
    return save(item)


async def pull_results() -> int:
    """Brings Instagram numbers back for everything posted in the last 30 days."""
    n = 0
    for item in listing(time.time() - 30 * 86400, time.time()):
        if item["status"] != "posted":
            continue
        for r in item["results"]:
            if r.get("platform") == "instagram" and r.get("media_id"):
                m = await meta.insights(r["media_id"])
                if m:
                    item["metrics"] = {**m, "at": time.time()}
                    save(item)
                    _learn(item)
                    n += 1
    return n


def _learn(item: dict) -> None:
    """Real numbers go into the brand's memory in Brand HQ, so its learnings (and the strength score) use them."""
    from ..brands import intel, repo
    b = next((x for x in repo.list_brands() if x.get("brand", "").lower() == item.get("brand", "").lower()), None)
    if not b:
        return
    pid = f"sch-{item['id']}"
    p = repo.get_post(pid) or {"id": pid, "brand_id": b["id"], "created": item.get("published_at") or time.time(), "title": item["title"],
                               "caption": item["caption"], "status": "posted", "attributes": {"format": item["kind"]}, "source": "calendar"}
    p["metrics"], p["metrics_at"] = item["metrics"], time.time()
    repo.save_post(p)
    b.setdefault("intel", {})["performance"] = intel.learnings(repo.list_posts(b["id"]))
    repo.save_brand(b)


_state = {"last_publish": 0.0, "last_results": 0.0, "log": []}


async def loop() -> None:
    while True:
        try:
            now = time.time()
            with _conn() as c:
                due = [json.loads(r[0]) for r in c.execute("SELECT payload FROM schedule WHERE status='scheduled' AND due<=?", (now,)).fetchall()]
            for item in due:
                done = await publish(item)
                _state["log"] = ([f"{time.strftime('%d %b %H:%M')} · {done['title'] or done['kind']}: {done['status']}"] + _state["log"])[:30]
            _state["last_publish"] = now
            if now - _state["last_results"] > 3600:
                await pull_results()
                _state["last_results"] = now
        except Exception as e:  # the publisher must never die
            _state["log"] = ([f"publisher error: {str(e)[:120]}"] + _state["log"])[:30]
        await asyncio.sleep(30)


def start() -> None:
    asyncio.get_event_loop().create_task(loop())
