"""Meta integrations (Instagram + Facebook Page + Meta Ads), all through Meta's official Graph / Marketing APIs.

  publish   Instagram image, carousel (2-10 slides) and reel; Facebook Page photo and video
  results   Instagram Insights for a published post
  promote   a Meta ad campaign -> ad set -> creative -> ad, ALWAYS created PAUSED: a person reviews it in Ads Manager
            and switches it on. Nothing here ever spends money by itself.

Meta fetches media from a public URL, so PUBLIC_BASE_URL must point at this server from the internet."""
import asyncio

import httpx

from .. import config

GRAPH = "https://graph.facebook.com/v21.0"


def token() -> str:
    return config.META_ACCESS_TOKEN or config.IG_ACCESS_TOKEN


def status() -> dict:
    """Which channels are ready, and exactly what is missing for the rest."""
    need = lambda *pairs: [k for k, v in pairs if not v]
    ig = need(("IG_USER_ID", config.IG_USER_ID), ("META_ACCESS_TOKEN", token()), ("PUBLIC_BASE_URL", config.PUBLIC_BASE_URL))
    fb = need(("FB_PAGE_ID", config.FB_PAGE_ID), ("META_ACCESS_TOKEN", token()), ("PUBLIC_BASE_URL", config.PUBLIC_BASE_URL))
    ads = need(("META_AD_ACCOUNT_ID", config.META_AD_ACCOUNT_ID), ("FB_PAGE_ID", config.FB_PAGE_ID), ("META_ACCESS_TOKEN", token()),
               ("PUBLIC_BASE_URL", config.PUBLIC_BASE_URL))
    return {"instagram": {"ready": not ig}, "facebook": {"ready": not fb}, "meta_ads": {"ready": not ads}}


def public(path: str) -> str:
    return path if path.startswith("http") else config.PUBLIC_BASE_URL + path


async def _post(c: httpx.AsyncClient, url: str, data: dict) -> dict:
    r = await c.post(url, data={**data, "access_token": token()})
    body = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    if r.status_code >= 400 or "error" in body:
        raise RuntimeError((body.get("error") or {}).get("message") or f"HTTP {r.status_code}")
    return body


async def _wait_ready(c: httpx.AsyncClient, cid: str, tries: int = 40) -> None:
    for _ in range(tries):
        s = (await c.get(f"{GRAPH}/{cid}", params={"fields": "status_code", "access_token": token()})).json()
        if s.get("status_code") == "FINISHED":
            return
        if s.get("status_code") == "ERROR":
            raise RuntimeError("Instagram could not process the media")
        await asyncio.sleep(4)
    raise RuntimeError("Instagram took too long to process the media")


async def instagram(kind: str, media: list[str], caption: str) -> dict:
    """kind: image | carousel | reel. media: our URLs (made public with PUBLIC_BASE_URL)."""
    ig = config.IG_USER_ID
    async with httpx.AsyncClient(timeout=90) as c:
        if kind == "carousel":
            kids = []
            for m in media[:10]:
                kids.append((await _post(c, f"{GRAPH}/{ig}/media", {"image_url": public(m), "is_carousel_item": "true"}))["id"])
            for k in kids:
                await _wait_ready(c, k, 15)
            cid = (await _post(c, f"{GRAPH}/{ig}/media", {"media_type": "CAROUSEL", "children": ",".join(kids), "caption": caption[:2200]}))["id"]
        elif kind == "reel":
            cid = (await _post(c, f"{GRAPH}/{ig}/media", {"media_type": "REELS", "video_url": public(media[0]), "caption": caption[:2200]}))["id"]
        else:
            cid = (await _post(c, f"{GRAPH}/{ig}/media", {"image_url": public(media[0]), "caption": caption[:2200]}))["id"]
        await _wait_ready(c, cid)
        mid = (await _post(c, f"{GRAPH}/{ig}/media_publish", {"creation_id": cid}))["id"]
        link = (await c.get(f"{GRAPH}/{mid}", params={"fields": "permalink", "access_token": token()})).json().get("permalink", "")
    return {"platform": "instagram", "media_id": mid, "url": link}


async def facebook(kind: str, media: list[str], caption: str) -> dict:
    """Facebook Page: a photo, a multi-photo post (carousel) or a video (reel)."""
    page = config.FB_PAGE_ID
    async with httpx.AsyncClient(timeout=120) as c:
        if kind == "reel":
            r = await _post(c, f"{GRAPH}/{page}/videos", {"file_url": public(media[0]), "description": caption[:5000]})
            pid = r.get("id")
        elif kind == "carousel" and len(media) > 1:
            ids = [(await _post(c, f"{GRAPH}/{page}/photos", {"url": public(m), "published": "false"}))["id"] for m in media[:10]]
            data = {"message": caption[:5000]}
            for i, x in enumerate(ids):
                data[f"attached_media[{i}]"] = f'{{"media_fbid":"{x}"}}'
            pid = (await _post(c, f"{GRAPH}/{page}/feed", data))["id"]
        else:
            r = await _post(c, f"{GRAPH}/{page}/photos", {"url": public(media[0]), "caption": caption[:5000]})
            pid = r.get("post_id") or r.get("id")
    return {"platform": "facebook", "media_id": pid, "url": f"https://www.facebook.com/{pid}"}


async def insights(media_id: str) -> dict | None:
    """Latest Instagram results for a published post."""
    try:
        async with httpx.AsyncClient(timeout=30) as c:
            r = await c.get(f"{GRAPH}/{media_id}/insights", params={"metric": "views,reach,likes,comments,shares,saved", "access_token": token()})
            data = r.json().get("data", [])
        vals = {d["name"]: (d.get("values") or [{}])[0].get("value", 0) for d in data}
        if not vals:
            return None
        return {"views": vals.get("views") or vals.get("reach", 0), "reach": vals.get("reach", 0), "likes": vals.get("likes", 0),
                "comments": vals.get("comments", 0), "shares": vals.get("shares", 0), "saves": vals.get("saved", 0), "source": "instagram"}
    except Exception:
        return None


OBJECTIVES = {"awareness": "OUTCOME_AWARENESS", "traffic": "OUTCOME_TRAFFIC", "engagement": "OUTCOME_ENGAGEMENT", "sales": "OUTCOME_SALES"}


async def promote(name: str, image: str, caption: str, link: str, objective: str = "awareness", daily_budget_inr: int = 500,
                  countries: list[str] | None = None, age_min: int = 18, age_max: int = 45) -> dict:
    """Creates campaign -> ad set -> creative -> ad, every one PAUSED. Returns the Ads Manager link to review it."""
    act = config.META_AD_ACCOUNT_ID if config.META_AD_ACCOUNT_ID.startswith("act_") else f"act_{config.META_AD_ACCOUNT_ID}"
    obj = OBJECTIVES.get(objective, "OUTCOME_AWARENESS")
    import json as _j
    async with httpx.AsyncClient(timeout=60) as c:
        camp = (await _post(c, f"{GRAPH}/{act}/campaigns", {"name": f"BrandMythus · {name}", "objective": obj, "status": "PAUSED",
                                                             "special_ad_categories": "[]"}))["id"]
        adset = (await _post(c, f"{GRAPH}/{act}/adsets", {
            "name": f"{name} · India {age_min}-{age_max}", "campaign_id": camp, "status": "PAUSED",
            "daily_budget": str(max(100, daily_budget_inr) * 100),  # Meta takes the smallest currency unit (paise)
            "billing_event": "IMPRESSIONS", "optimization_goal": "REACH" if obj == "OUTCOME_AWARENESS" else "LINK_CLICKS",
            "bid_strategy": "LOWEST_COST_WITHOUT_CAP",
            "targeting": _j.dumps({"geo_locations": {"countries": countries or ["IN"]}, "age_min": age_min, "age_max": age_max})}))["id"]
        creative = (await _post(c, f"{GRAPH}/{act}/adcreatives", {"name": f"{name} creative", "object_story_spec": _j.dumps({
            "page_id": config.FB_PAGE_ID, "link_data": {"picture": public(image), "link": link or config.PUBLIC_BASE_URL, "message": caption[:1000]}})}))["id"]
        ad = (await _post(c, f"{GRAPH}/{act}/ads", {"name": f"{name} ad", "adset_id": adset, "creative": _j.dumps({"creative_id": creative}),
                                                     "status": "PAUSED"}))["id"]
    return {"campaign_id": camp, "adset_id": adset, "ad_id": ad, "status": "PAUSED", "daily_budget_inr": daily_budget_inr, "objective": objective,
            "review_url": f"https://adsmanager.facebook.com/adsmanager/manage/campaigns?act={act.replace('act_', '')}&selected_campaign_ids={camp}"}
