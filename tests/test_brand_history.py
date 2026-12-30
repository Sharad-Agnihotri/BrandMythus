import sys
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app import main
from backend.app.brands import repo as brands, sync as brand_sync


def test_brand_history_lifecycle():
    name = f"HistoryTest-{uuid.uuid4().hex[:8]}"
    bid = None
    try:
        # 1. Create brand via studio upsert
        b = brand_sync.upsert({
            "brand": name,
            "product": "Artisanal coffee",
            "truth": "Roasted fresh every morning",
            "audience": "Remote creatives",
            "tone": ["relatable"],
        })
        assert b is not None
        bid = b["id"]

        hist = brands.list_history(bid)
        assert len(hist) == 1
        assert hist[0]["kind"] == "brand_created"

        # 2. Update profile fields via upsert -> logs field diffs
        brand_sync.upsert({
            "brand": name,
            "product": "Cold brew concentrate",
            "truth": "Smooth 18-hour steep",
            "audience": "Remote creatives",
            "tone": ["relatable"],
        })
        hist = brands.list_history(bid)
        assert hist[0]["kind"] == "brand_updated"
        changed_fields = {c["field"] for c in hist[0]["meta"]["changes"]}
        assert "product" in changed_fields and "truth" in changed_fields

        # 3. Record campaign creation + revision via sync.add_run
        run_id = f"run-{uuid.uuid4().hex[:8]}"
        fake_run = {
            "run_id": run_id,
            "created": b["created"] + 5,
            "brief": {"brand": name, "tone": ["relatable"]},
            "kit": {
                "idea": {"name": "Morning Ritual", "line": "Skip the bitter rush."},
                "reel": [{"text": "6 AM wakeup"}],
                "posts": [{"caption": "Fresh roast daily"}],
                "hashtags": ["#ColdBrew"],
            },
            "production": {"reel": f"/media/{run_id}/kit/reel.mp4", "poster": f"/media/{run_id}/kit/poster.jpg", "posts": []},
        }
        p = brand_sync.add_run(fake_run, b)
        assert p is not None

        fake_run["versions"] = [{"folder": "kit_v2", "message": "Make hook punchier", "reply": "Tightened opening", "created": b["created"] + 15}]
        fake_run["kit"]["idea"]["name"] = "Morning Ritual v2"
        brand_sync.add_run(fake_run, b)

        # 4. Log status & metrics via main endpoints
        main.post_status(bid, p["id"], main.Status(status="posted", url="https://instagram.com/p/test"))
        res = main.post_metrics(bid, p["id"], main.Metrics(views=1200, likes=95, comments=12, shares=18, saves=25))
        assert res["score"] is not None

        # 5. Fetch via API endpoints
        full = main.get_brand(bid)
        assert "history" in full and len(full["history"]) >= 6
        kinds = [h["kind"] for h in full["history"]]
        assert "metrics_logged" in kinds
        assert "status_changed" in kinds
        assert "campaign_revised" in kinds
        assert "campaign_created" in kinds
        assert "brand_updated" in kinds
        assert "brand_created" in kinds

        filtered = main.get_brand_history(bid, kind="campaign_revised")
        assert len(filtered["history"]) == 1
        assert "v2" in filtered["history"][0]["title"]
    finally:
        if bid:
            brand_sync.remove({"id": bid, "brand": name})
            brand_sync.restore(name)
    print("test_brand_history_lifecycle passed!")


def test_backfill_history_for_legacy_brand():
    name = f"LegacyHist-{uuid.uuid4().hex[:8]}"
    b = brands.create_brand({"brand": name, "product": "Tea", "truth": "Pure Assam", "audience": "Families"})
    bid = b["id"]
    try:
        brands.save_post({
            "id": f"s{uuid.uuid4().hex[:6]}",
            "brand_id": bid,
            "run_id": "",
            "created": b["created"] + 10,
            "title": "Monsoon Chai",
            "line": "Rain meets kettle",
            "status": "posted",
            "metrics": {"views": 500, "likes": 40, "shares": 5},
            "metrics_at": b["created"] + 20,
            "assets": {"reel": "/media/demo/reel.mp4"},
        })
        assert brands.list_history(bid) == []
        hist = brand_sync.ensure_history(b)
        kinds = {h["kind"] for h in hist}
        assert {"brand_created", "campaign_created", "metrics_logged"}.issubset(kinds)
    finally:
        brands.delete_brand(bid)
    print("test_backfill_history_for_legacy_brand passed!")


if __name__ == "__main__":
    test_brand_history_lifecycle()
    test_backfill_history_for_legacy_brand()
    print("ALL BRAND HISTORY TESTS PASSED!")
