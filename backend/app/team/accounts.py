"""Team: logins (owner / editor / client), sessions, brand kits and client approval links.

Until the first owner account is created the app stays open (one person on their own computer). After that every page
and API needs a login, and clients only ever see the campaigns shared with their brands.
Passwords are salted PBKDF2-SHA256 hashes; nothing readable is stored."""
import hashlib
import hmac
import json
import secrets
import time
import uuid

from .. import config
from ..store import _conn

ROLES = ("owner", "editor", "client")

with _conn() as c:
    c.execute("CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE, payload TEXT)")
    c.execute("CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT, expires REAL)")
    c.execute("CREATE TABLE IF NOT EXISTS resets (token TEXT PRIMARY KEY, user_id TEXT, expires REAL)")
    c.execute("CREATE TABLE IF NOT EXISTS kits (id TEXT PRIMARY KEY, created REAL, payload TEXT)")
    c.execute("CREATE TABLE IF NOT EXISTS approvals (token TEXT PRIMARY KEY, created REAL, payload TEXT)")


# ------------------------------------------------------------------ users & sessions
def _hash(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 240_000).hex()


def setup_needed() -> bool:
    with _conn() as c:
        return c.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0


def public_user(u: dict) -> dict:
    return {k: u[k] for k in ("id", "email", "name", "role", "brands", "created", "reset_asked") if k in u}


def create_user(email: str, name: str, password: str, role: str = "editor", brands: list[str] | None = None) -> dict:
    email = email.strip().lower()
    if role not in ROLES:
        raise ValueError("unknown role")
    if len(password) < 8:
        raise ValueError("password must be at least 8 characters")
    salt = secrets.token_hex(16)
    u = {"id": uuid.uuid4().hex[:10], "email": email, "name": name.strip() or email.split("@")[0], "role": role,
         "brands": [b.strip() for b in (brands or []) if b.strip()], "salt": salt, "hash": _hash(password, salt), "created": time.time()}
    with _conn() as c:
        if c.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
            raise ValueError("that email already has an account")
        c.execute("INSERT INTO users (id, email, payload) VALUES (?,?,?)", (u["id"], email, json.dumps(u)))
    return public_user(u)


def users() -> list[dict]:
    with _conn() as c:
        return [public_user(json.loads(r[0])) for r in c.execute("SELECT payload FROM users").fetchall()]


def delete_user(uid: str) -> None:
    with _conn() as c:
        c.execute("DELETE FROM users WHERE id=?", (uid,))
        c.execute("DELETE FROM sessions WHERE user_id=?", (uid,))


def login(email: str, password: str) -> str | None:
    with _conn() as c:
        row = c.execute("SELECT payload FROM users WHERE email=?", (email.strip().lower(),)).fetchone()
    if not row:
        _hash(password, "x" * 32)  # same work either way, so timing doesn't reveal which emails exist
        return None
    u = json.loads(row[0])
    if not hmac.compare_digest(_hash(password, u["salt"]), u["hash"]):
        return None
    token = secrets.token_urlsafe(32)
    with _conn() as c:
        c.execute("INSERT INTO sessions VALUES (?,?,?)", (token, u["id"], time.time() + config.SESSION_DAYS * 86400))
    return token


def user_for(token: str | None) -> dict | None:
    if not token:
        return None
    with _conn() as c:
        row = c.execute("SELECT user_id, expires FROM sessions WHERE token=?", (token,)).fetchone()
        if not row or row[1] < time.time():
            return None
        u = c.execute("SELECT payload FROM users WHERE id=?", (row[0],)).fetchone()
    return public_user(json.loads(u[0])) if u else None


def _save_user(u: dict) -> None:
    with _conn() as c:
        c.execute("UPDATE users SET payload=? WHERE id=?", (json.dumps(u), u["id"]))


def _by(field: str, value: str) -> dict | None:
    with _conn() as c:
        row = c.execute(f"SELECT payload FROM users WHERE {'email' if field == 'email' else 'id'}=?", (value,)).fetchone()
    return json.loads(row[0]) if row else None


def ask_reset(email: str) -> None:
    """Someone can't log in: the owner sees it on the Team page. Says nothing about whether the email exists."""
    u = _by("email", email.strip().lower())
    if u:
        u["reset_asked"] = time.time()
        _save_user(u)


def make_reset(uid: str) -> str:
    """A one-time link token, good for 24 hours. Only its hash is stored."""
    token = secrets.token_urlsafe(32)
    with _conn() as c:
        c.execute("DELETE FROM resets WHERE user_id=? OR expires<?", (uid, time.time()))
        c.execute("INSERT INTO resets VALUES (?,?,?)", (hashlib.sha256(token.encode()).hexdigest(), uid, time.time() + 86400))
    return token


def use_reset(token: str, password: str) -> dict:
    if len(password) < 8:
        raise ValueError("password must be at least 8 characters")
    h = hashlib.sha256(token.encode()).hexdigest()
    with _conn() as c:
        row = c.execute("SELECT user_id, expires FROM resets WHERE token=?", (h,)).fetchone()
        u = _by("id", row[0]) if row and row[1] > time.time() else None
        if not u:
            raise ValueError("this link has expired or was already used - ask for a new one")
        c.execute("DELETE FROM resets WHERE token=?", (h,))
        c.execute("DELETE FROM sessions WHERE user_id=?", (u["id"],))  # every old login ends
    u.update(salt=secrets.token_hex(16))
    u["hash"] = _hash(password, u["salt"])
    u.pop("reset_asked", None)
    _save_user(u)
    return public_user(u)


def logout(token: str) -> None:
    with _conn() as c:
        c.execute("DELETE FROM sessions WHERE token=?", (token,))


# ------------------------------------------------------------------ brand kits
def save_kit(kit: dict) -> dict:
    kit = {**kit, "id": kit.get("id") or uuid.uuid4().hex[:10], "updated": time.time()}
    with _conn() as c:
        c.execute("REPLACE INTO kits (id, created, payload) VALUES (?,?,?)", (kit["id"], kit.get("created") or time.time(), json.dumps(kit, ensure_ascii=False)))
    return kit


def kits() -> list[dict]:
    with _conn() as c:
        return [json.loads(r[0]) for r in c.execute("SELECT payload FROM kits ORDER BY created DESC").fetchall()]


def delete_kit(kid: str) -> None:
    with _conn() as c:
        c.execute("DELETE FROM kits WHERE id=?", (kid,))


# ------------------------------------------------------------------ client approvals
def create_approval(run_id: str, brand: str, title: str, by: str = "") -> dict:
    a = {"token": secrets.token_urlsafe(18), "run_id": run_id, "brand": brand, "title": title, "status": "waiting",
         "comments": [], "created": time.time(), "by": by}
    with _conn() as c:
        c.execute("INSERT INTO approvals VALUES (?,?,?)", (a["token"], a["created"], json.dumps(a, ensure_ascii=False)))
    return a


def approval(token: str) -> dict | None:
    with _conn() as c:
        row = c.execute("SELECT payload FROM approvals WHERE token=?", (token,)).fetchone()
    return json.loads(row[0]) if row else None


def save_approval(a: dict) -> dict:
    with _conn() as c:
        c.execute("REPLACE INTO approvals VALUES (?,?,?)", (a["token"], a["created"], json.dumps(a, ensure_ascii=False)))
    return a


def approvals(brands: list[str] | None = None) -> list[dict]:
    with _conn() as c:
        items = [json.loads(r[0]) for r in c.execute("SELECT payload FROM approvals ORDER BY created DESC").fetchall()]
    if brands is not None:
        wanted = {b.lower() for b in brands}
        items = [a for a in items if a["brand"].lower() in wanted]
    return items
