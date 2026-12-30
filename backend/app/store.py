"""SQLite cache + history. History lets the scorer compute velocity between fetches."""
import json
import sqlite3
import time
from contextlib import contextmanager

from .config import DB_PATH, DATA_DIR

DATA_DIR.mkdir(parents=True, exist_ok=True)


@contextmanager
def _conn():
    con = sqlite3.connect(DB_PATH)
    try:
        yield con
        con.commit()
    finally:
        con.close()


with _conn() as c:
    c.execute("CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, ts REAL, payload TEXT)")
    c.execute(
        "CREATE TABLE IF NOT EXISTS history (term TEXT, region TEXT, ts REAL, score REAL)"
    )
    c.execute("CREATE INDEX IF NOT EXISTS idx_hist ON history(term, region, ts)")
    c.execute("CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, ts REAL, brand TEXT, payload TEXT)")
    c.execute("""CREATE TABLE IF NOT EXISTS feedback
                 (run_id TEXT, idea_id TEXT, format TEXT, writer TEXT, verdict TEXT, ts REAL)""")
    c.execute("CREATE TABLE IF NOT EXISTS format_use (format TEXT, ts REAL)")
    c.execute("CREATE TABLE IF NOT EXISTS trend_seen (id TEXT, ts REAL, heat REAL)")
    c.execute("CREATE INDEX IF NOT EXISTS idx_trend_seen ON trend_seen(id, ts)")
    c.execute("CREATE TABLE IF NOT EXISTS line_picks (brand TEXT, run_id TEXT, slot TEXT, chosen TEXT, passed TEXT, ts REAL)")


def cache_get(key: str, ttl: int):
    with _conn() as c:
        row = c.execute("SELECT ts, payload FROM cache WHERE key=?", (key,)).fetchone()
    if row and time.time() - row[0] < ttl:
        return json.loads(row[1])
    return None


def cache_set(key: str, payload) -> None:
    with _conn() as c:
        c.execute(
            "REPLACE INTO cache (key, ts, payload) VALUES (?,?,?)",
            (key, time.time(), json.dumps(payload, ensure_ascii=False)),
        )


def record_scores(region: str, scores: dict[str, float]) -> None:
    now = time.time()
    with _conn() as c:
        c.executemany(
            "INSERT INTO history (term, region, ts, score) VALUES (?,?,?,?)",
            [(t, region, now, s) for t, s in scores.items()],
        )
        c.execute("DELETE FROM history WHERE ts < ?", (now - 14 * 86400,))


def previous_scores(region: str, older_than: float = 900) -> dict[str, float]:
    """Latest score per term from a snapshot at least `older_than` seconds old."""
    cutoff = time.time() - older_than
    with _conn() as c:
        rows = c.execute(
            """SELECT term, score FROM history h
               WHERE region=? AND ts = (SELECT MAX(ts) FROM history WHERE region=? AND ts < ?)""",
            (region, region, cutoff),
        ).fetchall()
    return dict(rows)


def trend_log(heats: dict[str, float]) -> None:
    now = time.time()
    with _conn() as c:
        c.executemany("INSERT INTO trend_seen VALUES (?,?,?)", [(k, now, h) for k, h in heats.items()])
        c.execute("DELETE FROM trend_seen WHERE ts < ?", (now - 7 * 86400,))


def trend_history(older_than: float = 3000) -> dict[str, tuple]:
    """{id: (first seen, heat at the last check at least `older_than` seconds ago)}"""
    cut = time.time() - older_than
    with _conn() as c:
        first = dict(c.execute("SELECT id, MIN(ts) FROM trend_seen GROUP BY id").fetchall())
        before = {r[0]: r[1] for r in c.execute("SELECT id, heat, MAX(ts) FROM trend_seen WHERE ts < ? GROUP BY id", (cut,)).fetchall()}
    return {k: (t, before.get(k)) for k, t in first.items()}


# ---------------------------------------------------------------- creative memory
def save_run(run_id: str, brand: str, payload: dict, winner_formats: list[str]) -> None:
    now = time.time()
    with _conn() as c:
        c.execute("REPLACE INTO runs (id, ts, brand, payload) VALUES (?,?,?,?)",
                  (run_id, now, brand, json.dumps(payload, ensure_ascii=False)))
        c.executemany("INSERT INTO format_use (format, ts) VALUES (?,?)", [(f, now) for f in winner_formats])


def get_run(run_id: str):
    with _conn() as c:
        row = c.execute("SELECT payload FROM runs WHERE id=?", (run_id,)).fetchone()
    return json.loads(row[0]) if row else None


def list_runs(limit: int = 20) -> list[dict]:
    with _conn() as c:
        rows = c.execute("SELECT id, ts, brand FROM runs ORDER BY ts DESC LIMIT ?", (limit,)).fetchall()
    return [{"id": r[0], "ts": r[1], "brand": r[2]} for r in rows]


def add_feedback(run_id: str, idea_id: str, fmt: str, writer: str, verdict: str) -> None:
    with _conn() as c:
        c.execute("INSERT INTO feedback VALUES (?,?,?,?,?,?)", (run_id, idea_id, fmt, writer, verdict, time.time()))


def add_line_pick(brand: str, run_id: str, slot: str, chosen: str, passed: str) -> None:
    """The client preferred one line over another (a swap or their own rewrite): the writers learn from it."""
    with _conn() as c:
        c.execute("INSERT INTO line_picks VALUES (?,?,?,?,?,?)", (brand, run_id, slot, chosen, passed, time.time()))


def line_picks(brand: str, limit: int = 6) -> list[dict]:
    with _conn() as c:
        rows = c.execute("SELECT chosen, passed FROM line_picks WHERE lower(brand)=lower(?) ORDER BY ts DESC LIMIT ?", (brand, limit)).fetchall()
    return [{"chosen": r[0], "passed": r[1]} for r in rows]


def format_stats(days: int = 30) -> dict[str, dict]:
    """Per format: how often it won recently (fatigue) and how humans judged it (taste)."""
    since = time.time() - days * 86400
    with _conn() as c:
        used = dict(c.execute("SELECT format, COUNT(*) FROM format_use WHERE ts>? GROUP BY format", (since,)).fetchall())
        fb = c.execute("SELECT format, verdict, COUNT(*) FROM feedback GROUP BY format, verdict").fetchall()
    out: dict[str, dict] = {}
    for f, n in used.items():
        out.setdefault(f, {"used": 0, "pick": 0, "kill": 0})["used"] = n
    for f, v, n in fb:
        out.setdefault(f, {"used": 0, "pick": 0, "kill": 0})[v] = n
    return out
