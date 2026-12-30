"""Publishing + results through authorised integrations.

Instagram Graph API (free) for a Business/Creator account:
  publish a Reel:  POST /{ig-user-id}/media (media_type=REELS, video_url, caption) -> poll status -> /media_publish
  read results:    GET /{media-id}/insights?metric=views,reach,likes,comments,shares,saved
Needs IG_USER_ID, IG_ACCESS_TOKEN and PUBLIC_BASE_URL (Instagram fetches the video from a public URL).
Without them, posts are prepared and results can be logged by hand - the learning loop works either way."""
import asyncio

import httpx

from .. import config

GRAPH = "https://graph.facebook.com/v21.0"


def connected() -> dict:
    missing = [k for k, v in (("IG_USER_ID", config.IG_USER_ID), ("IG_ACCESS_TOKEN", config.IG_ACCESS_TOKEN),
                              ("PUBLIC_BASE_URL", config.PUBLIC_BASE_URL)) if not v]
    return {"instagram": not missing, "missing": missing}


async def maybe_publish(p: dict) -> dict:
    # 1. Check if the post belongs to a brand with multi-channel connectivity configured
    bid = p.get("brand_id")
    if bid:
        from . import repo, connectivity
        brand = repo.get_brand(bid)
        if brand and brand.get("connectivity"):
            conn_pub = await connectivity.publish_to_connected(brand, p)
            if conn_pub["attempted"] > 0:
                first_ok = next((r for r in conn_pub["results"] if r.get("published")), None)
                if first_ok:
                    return {
                        "published": True,
                        "media_id": first_ok.get("media_id", ""),
                        "url": first_ok.get("url", ""),
                        "channels": conn_pub["results"],
                    }
                else:
                    reasons = " · ".join(r.get("reason", "") for r in conn_pub["results"] if r.get("reason"))
                    return {"published": False, "reason": reasons or "Connected channels failed to publish."}

    # 2. Fall back to environment-level Instagram configuration
    if not connected()["instagram"]:
        return {"published": False, "reason": "Instagram not connected yet - download and post, then log results."}
    if not p["assets"].get("reel"):
        return {"published": False, "reason": "No video to publish."}
    video_url = config.PUBLIC_BASE_URL + p["assets"]["reel"]
    try:
        async with httpx.AsyncClient(timeout=60) as c:
            r = await c.post(f"{GRAPH}/{config.IG_USER_ID}/media", data={
                "media_type": "REELS", "video_url": video_url, "caption": p["caption"][:2200], "access_token": config.IG_ACCESS_TOKEN})
            r.raise_for_status()
            cid = r.json()["id"]
            for _ in range(30):  # Instagram processes the video before it can be published
                s = await c.get(f"{GRAPH}/{cid}", params={"fields": "status_code", "access_token": config.IG_ACCESS_TOKEN})
                code = s.json().get("status_code")
                if code == "FINISHED":
                    break
                if code == "ERROR":
                    return {"published": False, "reason": "Instagram could not process the video."}
                await asyncio.sleep(5)
            pub = await c.post(f"{GRAPH}/{config.IG_USER_ID}/media_publish", data={"creation_id": cid, "access_token": config.IG_ACCESS_TOKEN})
            pub.raise_for_status()
            mid = pub.json()["id"]
            link = await c.get(f"{GRAPH}/{mid}", params={"fields": "permalink", "access_token": config.IG_ACCESS_TOKEN})
            return {"published": True, "media_id": mid, "url": link.json().get("permalink", "")}
    except Exception as e:
        return {"published": False, "reason": f"Instagram error: {str(e)[:160]}"}


async def fetch_metrics(p: dict) -> dict | None:
    """Pull the latest results for a published post (used by autopilot)."""
    mid = (p.get("publish") or {}).get("media_id")
    if not mid or not connected()["instagram"]:
        return None
    try:
        async with httpx.AsyncClient(timeout=30) as c:
            r = await c.get(f"{GRAPH}/{mid}/insights", params={"metric": "views,reach,likes,comments,shares,saved",
                                                              "access_token": config.IG_ACCESS_TOKEN})
            r.raise_for_status()
            vals = {d["name"]: (d.get("values") or [{}])[0].get("value", 0) for d in r.json().get("data", [])}
            return {"views": vals.get("views") or vals.get("reach", 0), "likes": vals.get("likes", 0), "comments": vals.get("comments", 0),
                    "shares": vals.get("shares", 0), "saves": vals.get("saved", 0), "source": "instagram"}
    except Exception:
        return None
