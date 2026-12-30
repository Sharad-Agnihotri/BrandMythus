"""Pulse: what a market is talking about right now - fuel for topical jokes.
Fans out to every free source for a country and caches the result."""
import asyncio
import datetime as dt

from .. import config, store
from ..collectors import sources
from ..collectors.base import SourceResult, client
from . import playbook, scoring


SOURCE_TIMEOUT = 8.0
_refreshing: set[str] = set()


async def _timed(name, fn, c, ctx):
    try:
        return await asyncio.wait_for(fn(c, ctx), SOURCE_TIMEOUT)
    except asyncio.TimeoutError:
        return SourceResult(name, False, [], f"timed out after {SOURCE_TIMEOUT:.0f}s")


async def gather(code: str, force: bool = False) -> dict:
    key = f"signals:{code}"
    if not force:
        if hit := store.cache_get(key, config.CACHE_TTL_SECONDS):
            return hit
        # stale-while-revalidate: a day-old pulse is still good joke fuel; refresh behind the scenes
        if stale := store.cache_get(key, 86400):
            if code not in _refreshing:
                _refreshing.add(code)
                asyncio.create_task(_refresh(code))
            return stale
    return await _fetch(code)


async def _refresh(code: str) -> None:
    try:
        await _fetch(code)
    finally:
        _refreshing.discard(code)


async def _fetch(code: str) -> dict:
    key = f"signals:{code}"
    m = playbook.market(code)
    ctx = {"country": m["country"], "wiki": m["wiki"], "subreddits": m["subreddits"], "query": ""}
    async with client() as c:
        results = await asyncio.gather(*[_timed(name, fn, c, ctx) for name, fn in sources.SIGNAL_SOURCES.items()])
    payload = {
        "market": code,
        "fetched_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "sources": [{"source": x.source, "ok": x.ok, "count": len(x.signals),
                     "error": x.error, "needs_key": x.needs_key} for x in results],
        "signals": [s.to_dict() for x in results for s in x.signals],
    }
    store.cache_set(key, payload)
    return payload


async def trends(code: str, keywords: list[str] | None = None, limit: int = 20, force: bool = False) -> dict:
    sig = await gather(code, force)
    return {"market": code, "fetched_at": sig["fetched_at"], "sources": sig["sources"],
            "trends": scoring.rank(sig["signals"], code, keywords, limit)}


async def calendar(code: str, days: int = 90) -> list[dict]:
    key = f"calendar:{code}:{days}"
    if hit := store.cache_get(key, 6 * 3600):
        return hit
    m = playbook.market(code)
    year = dt.date.today().year
    async with client() as c:
        fetched = await asyncio.gather(
            sources.public_holidays(c, m["country"], year), sources.public_holidays(c, m["country"], year + 1),
            sources.calendarific(c, m["country"], year), sources.calendarific(c, m["country"], year + 1))
    out = playbook.moments(code, days, [h for batch in fetched for h in batch])
    store.cache_set(key, out)
    return out
