"""Studio -> Brand HQ. Every brand a client briefs in the studio appears in Brand HQ by itself, with its campaigns.

One brand per name (any capitals); the newest brief's answers win. No AI is used here: studying a brand is the client's click.
A brand the client removed stays away until they brief it again."""
import hashlib
import time

from .. import store
from ..intel import intake
from ..lang import language
from . import repo

FIELDS = ("brand", "product", "truth", "audience", "tone", "language", "website", "logo_id", "product_id", "price", "proof", "offer",
          "content_types", "styles", "classic", "photo_mode", "color", "humour", "premium", "always", "never", "inspiration", "look", "product_ids")
SAMPLES = {"chillr", "paisa pal", "nani's achaar co.", "snoozy"}  # the homepage's sample campaigns

with store._conn() as c:
    c.execute("CREATE TABLE IF NOT EXISTS brands_removed (name TEXT PRIMARY KEY, ts REAL)")


def key(name: str) -> str:
    return " ".join(str(name or "").lower().split())


def signature(b: dict) -> str:
    """What the brand study was based on: when it changes, the study is out of date."""
    return hashlib.md5("|".join(str(x or "").strip().lower() for x in (b.get("product"), b.get("truth"), b.get("audience"), language(b))).encode()).hexdigest()[:10]


def find(name: str) -> dict | None:
    return next((b for b in repo.list_brands() if key(b["brand"]) == key(name)), None)


def removed(name: str) -> bool:
    with store._conn() as c:
        return bool(c.execute("SELECT 1 FROM brands_removed WHERE name=?", (key(name),)).fetchone())


def remove(b: dict) -> None:
    repo.delete_brand(b["id"])
    with store._conn() as c:
        c.execute("REPLACE INTO brands_removed VALUES (?,?)", (key(b["brand"]), time.time()))


def restore(name: str) -> None:
    with store._conn() as c:
        c.execute("DELETE FROM brands_removed WHERE name=?", (key(name),))


TRACKED_FIELDS = (
    ("product", "What you sell"),
    ("truth", "Why people choose it"),
    ("audience", "Audience"),
    ("tone", "Tone"),
    ("language", "Language"),
    ("website", "Website"),
    ("price", "Price"),
    ("offer", "Offer"),
    ("proof", "Proof"),
    ("objective", "Goal"),
)


def diff_fields(old: dict, new: dict) -> list[dict]:
    changes = []
    for f, label in TRACKED_FIELDS:
        if f not in new:
            continue
        ov, nv = old.get(f), new.get(f)
        if str(ov or "") != str(nv or "") and (ov or nv):
            changes.append({"field": f, "label": label, "before": ov or "", "after": nv or ""})
    return changes


def record_profile_changes(brand_id: str, old: dict, new: dict, source: str = "Studio") -> None:
    changes = diff_fields(old, new)
    if changes:
        summary = ", ".join(c["label"] for c in changes[:4]) + ("…" if len(changes) > 4 else "")
        repo.log_history(brand_id, "brand_updated", f"Updated brand details ({source})", summary, {"changes": changes})


def upsert(brief: dict, created: float | None = None) -> dict | None:
    """The brand's record, created or updated from a brief."""
    if not key(brief.get("brand")) or brief.get("sample"):
        return None
    new = {k: brief[k] for k in FIELDS if brief.get(k) not in (None, "", [])}
    new["language"] = language(brief)
    if brief.get("understood"):
        # the confirmed facts steer every campaign made in Brand HQ; the post plan belonged to that one campaign
        new["understood"] = {**brief["understood"], "post_plan": [], "hooks": []}
    restore(brief["brand"])
    b = find(brief["brand"])
    if b:
        old = dict(b)
        b.update(new)
        repo.save_brand(b)
        record_profile_changes(b["id"], old, new, "Brief")
        return b
    b = repo.create_brand({"region": "Pan-India, urban", "objective": "awareness", "cadence": 3, "market": brief.get("market") or "IN",
                           "source": "studio", **new})
    if created:
        b["created"] = created
        repo.save_brand(b)
    repo.log_history(
        b["id"],
        "brand_created",
        f"Brand profile created ({b['brand']})",
        " · ".join(x for x in (b.get("product"), b.get("audience")) if x),
        {"product": b.get("product", ""), "truth": b.get("truth", ""), "language": b.get("language", "")},
        ts=b.get("created"),
    )
    return b


def add_run(run: dict, brand: dict | None = None) -> dict | None:
    """A studio campaign in the brand's campaign list (made again after a revision: same entry, new assets)."""
    if run.get("brand_id") or not run.get("kit") or (run.get("brief") or {}).get("sample"):
        return None
    b = brand or find(run["brief"].get("brand", ""))
    if not b:
        return None
    k, prod = run["kit"], run.get("production") or {}
    pid = "s" + run["run_id"]
    prev = repo.get_post(pid)
    p = prev or {"id": pid, "brand_id": b["id"], "run_id": run["run_id"], "created": run.get("created") or time.time(),
                 "status": "ready", "source": "studio", "opportunity": {}, "plan": {}, "qa": None, "metrics": {}}
    tone = (run["brief"].get("tone") or [""])[0]
    p.update(title=k["idea"]["name"], line=k["idea"]["line"],
             attributes={"emotion": str(tone).lower()[:30], "theme": k["idea"]["name"].lower()[:60], "hook": (k["reel"][0].get("text", "") if k.get("reel") else "")[:80]},
             assets={"reel": prod.get("reel"), "poster": prod.get("poster"), "posts": prod.get("posts", []), "package": prod.get("package")},
             caption=f"{(k['posts'][0].get('caption') if k.get('posts') else '')} {' '.join(k.get('hashtags', []))}".strip())
    repo.save_post(p)

    versions = run.get("versions") or []
    assets_meta = {
        "run_id": run["run_id"],
        "post_id": pid,
        "reel": prod.get("reel"),
        "poster": prod.get("poster"),
        "package": prod.get("package"),
        "posts_count": len(prod.get("posts") or []),
    }
    if prev and versions:
        latest = versions[-1]
        repo.log_history(
            b["id"],
            "campaign_revised",
            f"Revised campaign: {k['idea']['name']} (v{len(versions) + 1})",
            latest.get("message") or k["idea"]["line"],
            {**assets_meta, "reply": latest.get("reply", "")},
            ts=latest.get("created") or time.time(),
            eid=f"h-rev-{run['run_id']}-{len(versions)}",
        )
    else:
        repo.log_history(
            b["id"],
            "campaign_created",
            f"Campaign created: {k['idea']['name']}",
            k["idea"]["line"],
            assets_meta,
            ts=p["created"],
            eid=f"h-camp-{run['run_id']}",
        )
    return p


def ensure_history(b: dict, posts: list[dict] | None = None) -> list[dict]:
    """Backfills baseline chronological history from existing brand records & runs if empty."""
    hist = repo.list_history(b["id"], limit=200)
    if hist:
        return hist
    if b.get("created"):
        repo.log_history(
            b["id"],
            "brand_created",
            f"Brand profile created ({b.get('brand', '')})",
            " · ".join(x for x in (b.get("product"), b.get("audience")) if x),
            ts=b["created"],
            eid=f"h-init-{b['id']}",
        )
    brain = b.get("brain") or {}
    if brain.get("updated"):
        repo.log_history(
            b["id"],
            "brand_studied",
            f"Brand study completed ({b.get('brand', '')})",
            brain.get("positioning", ""),
            ts=brain["updated"],
            eid=f"h-brain-{b['id']}",
        )
    for p in (posts if posts is not None else repo.list_posts(b["id"])):
        assets = p.get("assets") or {}
        meta = {
            "run_id": p.get("run_id"),
            "post_id": p.get("id"),
            "reel": assets.get("reel"),
            "poster": assets.get("poster"),
            "package": assets.get("package"),
        }
        repo.log_history(
            b["id"],
            "campaign_created",
            f"Campaign created: {p.get('title', 'Campaign')}",
            p.get("line", ""),
            meta,
            ts=p.get("created") or time.time(),
            eid=f"h-post-{p['id']}",
        )
        run = store.get_run(p.get("run_id", "")) if p.get("run_id") else None
        for idx, ver in enumerate(run.get("versions") or [] if run else []):
            repo.log_history(
                b["id"],
                "campaign_revised",
                f"Revised campaign: {p.get('title', 'Campaign')} (v{idx + 2})",
                ver.get("message", ""),
                {**meta, "reply": ver.get("reply", "")},
                ts=ver.get("created") or time.time(),
                eid=f"h-rev-{p['run_id']}-{idx + 1}",
            )
        if p.get("metrics_at") and (p.get("metrics") or {}).get("views"):
            m = p["metrics"]
            repo.log_history(
                b["id"],
                "metrics_logged",
                f"Results logged: {p.get('title', 'Campaign')}",
                f"{m.get('views', 0)} views · {m.get('likes', 0)} likes · {m.get('shares', 0)} shares",
                {"post_id": p["id"], "run_id": p.get("run_id"), "metrics": m},
                ts=p["metrics_at"],
                eid=f"h-met-{p['id']}",
            )
    return repo.list_history(b["id"], limit=200)


def safely(fn, *a):
    """Bookkeeping never breaks a campaign."""
    try:
        return fn(*a)
    except Exception:
        import traceback
        traceback.print_exc()


def kits_to_brands() -> int:
    """Once: brand kits saved in the studio before brands lived in one place."""
    if store.cache_get("hq_kits_1", 10 ** 10):
        return 0
    from ..team import accounts
    n = 0
    for k in accounts.kits():
        if key(k.get("brand")) and not find(k["brand"]) and not removed(k["brand"]) and k.get("product"):
            n += bool(upsert({f: k[f] for f in FIELDS if k.get(f) not in (None, "", [])}))
    store.cache_set("hq_kits_1", {"brands": n})
    return n


def backfill() -> int:
    """Once: bring in the brands already briefed before Brand HQ did this by itself."""
    if store.cache_get("hq_backfill_1", 10 ** 10):
        return 0
    have = {b["id"] for b in repo.list_brands()}
    runs = [r for r in (store.get_run(x["id"]) for x in store.list_runs(1000)) if r and r.get("brief") and r.get("kit")]
    gone = {key(r["brief"].get("brand")) for r in runs if r.get("brand_id") and r["brand_id"] not in have}  # removed from HQ earlier
    n = 0
    for r in sorted(runs, key=lambda r: r.get("created") or 0):
        name = key(r["brief"].get("brand"))
        if not name or r.get("brand_id") or name in SAMPLES or name in gone or removed(name):
            continue
        old = find(name)
        # a brand set up by hand in Brand HQ keeps its own details
        b = old if old and old.get("source") != "studio" else upsert(r["brief"], r.get("created"))
        n += bool(add_run(r, b))
    store.cache_set("hq_backfill_1", {"campaigns": n})
    return n


def card(b: dict) -> dict:
    """What the brand list shows."""
    posts = repo.list_posts(b["id"])
    count = lambda *s: sum(p.get("status") in s for p in posts)
    logo = intake.upload_path(b.get("logo_id", "") or (b.get("identity") or {}).get("logo_id", ""))
    return {"id": b["id"], "brand": b["brand"], "product": b.get("product", ""), "objective": b.get("objective"), "autopilot": bool(b.get("autopilot")),
            "created": b.get("created"), "active": max([b.get("created") or 0] + [p.get("created") or 0 for p in posts]),
            "campaigns": len(posts), "waiting": count("awaiting_approval"), "ready": count("ready"), "posted": count("posted"),
            "studied": bool((b.get("brain") or {}).get("positioning")), "logo": f"/uploads/{logo.name}" if logo else ""}
