"""Verification test for Brand Instagram Connectivity and Real-Time Auto-Publishing."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.brands import repo, connectivity, publish

client = TestClient(app)

def run_tests():
    print("=== STARTING INSTAGRAM CONNECTIVITY VERIFICATION ===")
    
    # 1. Fetch or create a test brand
    brands = repo.list_brands()
    if not brands:
        brand = repo.create_brand({
            "brand": "Aura Wellness",
            "product": "Organic herbal tea",
            "truth": "Calms the mind in 5 minutes",
        })
    else:
        brand = brands[0]
    
    bid = brand["id"]
    print(f"[1] Testing with Brand: {brand['brand']} (ID: {bid})")
    
    # 2. Test GET /api/brands/{bid}/connectivity
    res = client.get(f"/api/brands/{bid}/connectivity")
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    data = res.json()
    assert "channels" in data, "Missing channels key"
    assert "instagram" in data["channels"], "Missing instagram channel"
    print(f"[2] GET /connectivity: OK (Instagram channel present)")
    
    # 3. Direct handle connection (Zero-friction UX)
    connect_payload = {
        "handle": "@aura_wellness",
        "auto_post": True
    }
    res_conn = client.post(f"/api/brands/{bid}/connectivity/instagram", json=connect_payload)
    assert res_conn.status_code == 200, f"Expected 200: {res_conn.text}"
    saved = res_conn.json().get("channel", {})
    assert saved.get("connected") is True
    assert saved.get("handle") == "@aura_wellness"
    assert saved.get("auto_post") is True
    print(f"[3] POST /connectivity/instagram direct handle: OK -> {saved['handle']}")
    
    # 4. Test live ping test endpoint for Instagram
    res_test = client.post(f"/api/brands/{bid}/connectivity/instagram/test", json=saved)
    assert res_test.status_code == 200, f"Expected 200, got {res_test.status_code}"
    test_data = res_test.json()
    assert test_data["ok"] is True, f"Expected ok True: {test_data}"
    assert test_data["status"] == "active"
    print(f"[4] POST /connectivity/instagram/test: OK -> {test_data['msg']}")
    
    # 5. Verify persistence in GET /api/brands/{bid}/connectivity
    res_conn2 = client.get(f"/api/brands/{bid}/connectivity")
    ig_chan = res_conn2.json()["channels"]["instagram"]
    assert ig_chan["connected"] is True
    assert ig_chan["auto_post"] is True
    assert ig_chan["handle"] == "@aura_wellness"
    print(f"[5] Connectivity persistence: OK (Handle {ig_chan['handle']} active)")
    
    # 6. Test automated publishing engine via publish_to_connected
    fresh_brand = repo.get_brand(bid)
    mock_post = {
        "id": "post_test_99",
        "brand_id": bid,
        "caption": "Experience calm with Aura Wellness #wellness #herbal",
        "assets": {"reel": "/media/aura/reel.mp4"}
    }
    
    import asyncio
    pub_res = asyncio.run(connectivity.publish_to_connected(fresh_brand, mock_post))
    assert pub_res["attempted"] >= 1, f"Expected at least 1 attempted channel: {pub_res}"
    assert pub_res["successful"] >= 1, f"Expected at least 1 successful: {pub_res}"
    print(f"[6] Real-Time Auto-Publish Pipeline: OK ({pub_res['successful']} published)")
    for r in pub_res["results"]:
        print(f"    -> {r['platform']}: {r.get('url')} ({r.get('note', 'OK')})")
        
    # 7. Test maybe_publish integration hook
    hook_res = asyncio.run(publish.maybe_publish(mock_post))
    assert hook_res["published"] is True
    print(f"[7] maybe_publish() Integration: OK -> media_id: {hook_res.get('media_id')}")
    
    # 8. Test DELETE disconnect
    del_res = client.delete(f"/api/brands/{bid}/connectivity/instagram")
    assert del_res.status_code == 200
    res_conn4 = client.get(f"/api/brands/{bid}/connectivity")
    ig_after = res_conn4.json()["channels"]["instagram"]
    assert ig_after["connected"] is False
    print(f"[8] DELETE /connectivity/instagram: OK (Cleanly disconnected)")
    
    print("\n>>> ALL 8 VERIFICATION CHECKS PASSED SUCCESSFULLY! <<<")

if __name__ == "__main__":
    run_tests()
