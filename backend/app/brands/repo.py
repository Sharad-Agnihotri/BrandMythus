"""Brand memory: brands, their posts, and the performance each post earned."""
import json
import time
import uuid

from ..store import _conn

with _conn() as c:
    c.execute("CREATE TABLE IF NOT EXISTS brands (id TEXT PRIMARY KEY, ts REAL, payload TEXT)")
    c.execute("CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, brand_id TEXT, ts REAL, payload TEXT)")
    c.execute("CREATE INDEX IF NOT EXISTS idx_posts_brand ON posts(brand_id, ts)")
    c.execute("CREATE TABLE IF NOT EXISTS brand_history (id TEXT PRIMARY KEY, brand_id TEXT, ts REAL, kind TEXT, payload TEXT)")
    c.execute("CREATE INDEX IF NOT EXISTS idx_history_brand ON brand_history(brand_id, ts)")


def create_brand(data: dict) -> dict:
    b = {**data, "id": uuid.uuid4().hex[:10], "created": time.time(), "brain": {}, "culture": {}, "intel": {},
         "learnings": {}, "autopilot": data.get("autopilot", False)}
    save_brand(b)
    return b


def save_brand(b: dict) -> None:
    with _conn() as c:
        c.execute("REPLACE INTO brands (id, ts, payload) VALUES (?,?,?)", (b["id"], time.time(), json.dumps(b, ensure_ascii=False)))


def get_brand(bid: str) -> dict | None:
    with _conn() as c:
        row = c.execute("SELECT payload FROM brands WHERE id=?", (bid,)).fetchone()
    return json.loads(row[0]) if row else None


def list_brands() -> list[dict]:
    with _conn() as c:
        rows = c.execute("SELECT payload FROM brands ORDER BY ts DESC").fetchall()
    return [json.loads(r[0]) for r in rows]


def delete_brand(bid: str) -> None:
    with _conn() as c:
        c.execute("DELETE FROM posts WHERE brand_id=?", (bid,))
        c.execute("DELETE FROM brand_history WHERE brand_id=?", (bid,))
        c.execute("DELETE FROM brands WHERE id=?", (bid,))


def log_history(brand_id: str, kind: str, title: str, detail: str = "", meta: dict | None = None, ts: float | None = None, eid: str | None = None) -> dict:
    """Append an immutable entry to a brand's chronological history."""
    now = float(ts if ts is not None else time.time())
    entry = {
        "id": eid or f"h-{uuid.uuid4().hex[:12]}",
        "brand_id": brand_id,
        "ts": now,
        "kind": kind,
        "title": title,
        "detail": detail,
        "meta": meta or {},
    }
    with _conn() as c:
        c.execute(
            "REPLACE INTO brand_history (id, brand_id, ts, kind, payload) VALUES (?,?,?,?,?)",
            (entry["id"], brand_id, now, kind, json.dumps(entry, ensure_ascii=False)),
        )
    return entry


def list_history(brand_id: str, limit: int = 200, kind: str | None = None) -> list[dict]:
    """Return a brand's chronological history, newest first."""
    with _conn() as c:
        if kind:
            rows = c.execute(
                "SELECT payload FROM brand_history WHERE brand_id=? AND kind=? ORDER BY ts DESC LIMIT ?",
                (brand_id, kind, limit),
            ).fetchall()
        else:
            rows = c.execute(
                "SELECT payload FROM brand_history WHERE brand_id=? ORDER BY ts DESC LIMIT ?",
                (brand_id, limit),
            ).fetchall()
    return [json.loads(r[0]) for r in rows]


def save_post(p: dict) -> None:
    with _conn() as c:
        c.execute("REPLACE INTO posts (id, brand_id, ts, payload) VALUES (?,?,?,?)",
                  (p["id"], p["brand_id"], p.get("created", time.time()), json.dumps(p, ensure_ascii=False)))


def get_post(pid: str) -> dict | None:
    with _conn() as c:
        row = c.execute("SELECT payload FROM posts WHERE id=?", (pid,)).fetchone()
    return json.loads(row[0]) if row else None


def list_posts(bid: str, limit: int = 100) -> list[dict]:
    with _conn() as c:
        rows = c.execute("SELECT payload FROM posts WHERE brand_id=? ORDER BY ts DESC LIMIT ?", (bid, limit)).fetchall()
    return [json.loads(r[0]) for r in rows]
