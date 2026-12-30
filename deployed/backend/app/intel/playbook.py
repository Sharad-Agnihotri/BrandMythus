"""Creative knowledge base access: formats, writers, truths, rubric, safety, markets."""
import datetime as dt
import json
from functools import lru_cache

from ..config import ROOT

PATH = ROOT / "backend" / "data" / "playbook.json"  # ships with the code, not with the saved data


@lru_cache(maxsize=1)
def book() -> dict:
    return json.loads(PATH.read_text(encoding="utf-8"))


def formats() -> dict:
    return book()["formats"]


def writers() -> dict:
    return book()["writers"]


def market(code: str) -> dict:
    m = book()["markets"].get(code)
    if not m:
        raise KeyError(code)
    return {**m, "code": code}


def markets() -> list[dict]:
    return [{"code": k, "name": v["name"]} for k, v in book()["markets"].items()]


def safety_terms() -> list[str]:
    return book()["safety"]["terms"]


def moments(code: str, days: int = 90, extra: list[dict] | None = None) -> list[dict]:
    today = dt.date.today()
    horizon = today + dt.timedelta(days=days)
    seen, out = set(), []
    for m in market(code)["moments"] + (extra or []):
        try:
            d = dt.date.fromisoformat(m["date"])
        except ValueError:
            continue
        key = (m["date"], m["name"].lower()[:16])
        if today <= d <= horizon and key not in seen:
            seen.add(key)
            out.append({"date": m["date"], "name": m["name"], "days_away": (d - today).days})
    return sorted(out, key=lambda m: m["days_away"])
