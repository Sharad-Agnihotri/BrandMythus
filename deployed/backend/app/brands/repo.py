"""Brand memory: brands, their posts, and the performance each post earned."""
import json
import time
import uuid

from ..store import _conn

with _conn() as c:
    c.execute("CREATE TABLE IF NOT EXISTS brands (id TEXT PRIMARY KEY, ts REAL, payload TEXT)")
    c.execute("CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, brand_id TEXT, ts REAL, payload TEXT)")
    c.execute("CREATE INDEX IF NOT EXISTS idx_posts_brand ON posts(brand_id, ts)")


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
        c.execute("DELETE FROM brands WHERE id=?", (bid,))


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
