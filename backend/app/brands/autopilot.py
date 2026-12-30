"""Autopilot: keeps every brand's intelligence fresh and the pipeline full, without being asked.

Every AUTOPILOT_INTERVAL_MIN minutes, for each brand with autopilot on:
  - market watch older than 12 h  -> refresh (trends, moments, competitor news, performance)
  - brand brain older than 7 days -> re-learn the brand and culture
  - fewer posts this week than the cadence -> draft the next campaign (status: awaiting approval)
  - published posts -> pull fresh results from Instagram so learning never stops
Nothing is published by autopilot without approval."""
import asyncio
import time
import traceback

from .. import config
from . import command, publish, repo

_running = {"task": None, "last": None, "log": []}


def _log(msg: str):
    _running["log"] = ([f"{time.strftime('%d %b %H:%M')} · {msg}"] + _running["log"])[:40]


async def tick() -> None:
    now = time.time()
    for b in repo.list_brands():
        if not b.get("autopilot"):
            continue
        try:
            posts = repo.list_posts(b["id"])
            for p in posts:
                if p.get("status") == "posted" and now - p.get("metrics_at", 0) > 6 * 3600:
                    m = await publish.fetch_metrics(p)
                    if m:
                        p["metrics"], p["metrics_at"] = m, now
                        repo.save_post(p)
                        _log(f"{b['brand']}: results updated for “{p.get('title')}”")
            if now - (b.get("brain") or {}).get("updated", 0) > 7 * 86400:
                await command.refresh(b["id"], full=True)
                _log(f"{b['brand']}: re-learned brand & culture")
            elif now - (b.get("intel") or {}).get("updated", 0) > 12 * 3600:
                await command.refresh(b["id"], full=False)
                _log(f"{b['brand']}: market watch refreshed")
            if (b.get("flow") or {}).get("items"):  # a planned month: the flow decides what gets made and when
                from ..growth import flow
                await flow.tick(repo.get_brand(b["id"]), _log)
                continue
            week = [p for p in posts if now - p.get("created", 0) < 7 * 86400]
            pending = [p for p in posts if p.get("status") == "awaiting_approval"]
            if len(week) < int(b.get("cadence", 3)) and len(pending) < 2:
                p = await command.post(b["id"], "", auto=True)
                if p:
                    _log(f"{b['brand']}: drafted “{p.get('title')}” for approval")
        except Exception as e:
            _log(f"{b.get('brand')}: {type(e).__name__} {str(e)[:80]}")
            traceback.print_exc()
    _running["last"] = now


async def loop() -> None:
    await asyncio.sleep(20)
    while True:
        await tick()
        await asyncio.sleep(max(5, config.AUTOPILOT_INTERVAL_MIN) * 60)


def start() -> None:
    if not _running["task"]:
        _running["task"] = asyncio.create_task(loop())


def status() -> dict:
    return {"running": bool(_running["task"]), "last": _running["last"], "log": _running["log"],
            "interval_min": config.AUTOPILOT_INTERVAL_MIN, "publishing": publish.connected()}
