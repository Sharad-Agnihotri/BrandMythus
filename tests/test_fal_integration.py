import asyncio
import sys
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app import config, main, store
from backend.app.editor import doc, media
from backend.app.production import frames, kit_desk


def test_fal_config_loaded():
    assert config.FAL_KEY.startswith("fal_sk_"), "FAL_KEY should be loaded from .env"
    assert config.FAL_MODEL == "fal-ai/flux/dev"
    assert config.FAL_VIDEO_MODEL == "fal-ai/wan/v2.2-a14b/text-to-video"
    print("test_fal_config_loaded passed!")


def test_generate_video_fast_fail_on_403():
    async def _run():
        resp = MagicMock(status_code=403, text='{"detail":"Exhausted balance"}')
        resp.json.return_value = {"detail": "User is locked. Reason: Exhausted balance."}

        client = AsyncMock()
        client.post.return_value = resp
        client.__aenter__.return_value = client
        client.__aexit__.return_value = False

        with patch("httpx.AsyncClient", return_value=client):
            ok, err = await frames.generate_video("person walking with iced coffee", Path("unused.mp4"), aspect="9:16")
            assert not ok
            assert "Exhausted balance" in err
            assert client.post.call_count == 1
            assert client.get.call_count == 0

    asyncio.run(_run())
    print("test_generate_video_fast_fail_on_403 passed!")


def test_ai_video_success_saves_mp4_asset():
    async def _fake_gen(prompt: str, path: Path, aspect: str = "9:16", seed=None):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"\x00\x00\x00\x18ftypmp42")
        return True, ""

    async def _run():
        with patch.object(frames, "generate_video", side_effect=_fake_gen):
            res = await media.ai_video("creator unboxing iced coffee in cafe", aspect="9:16", seed=42)
            assert res.get("video") is True
            assert res.get("kind") == "video"
            assert res["url"].startswith("/library/clip-ai-")
            local_file = media.LIB / Path(res["url"]).name
            assert local_file.exists()
            local_file.unlink(missing_ok=True)

    asyncio.run(_run())
    print("test_ai_video_success_saves_mp4_asset passed!")


def test_populate_reel_videos_skips_paid_generation():
    async def _run():
        d = {
            "run_id": "test-fal-short",
            "library": [],
            "reel": {
                "scenes": [
                    {"id": "sc0", "text": "Hook", "action": "Runner sprinting", "wants": "video", "visual": {"type": "color"}},
                    {"id": "sc1", "text": "Conflict", "action": "Checking smartwatch", "wants": "video", "visual": {"type": "color"}},
                ]
            },
        }
        mock_vid = AsyncMock(return_value={"error": "fal_error", "message": "Exhausted balance"})
        mock_search = AsyncMock(return_value={"results": []})
        with patch.object(media, "ai_video", mock_vid), patch.object(media, "search", mock_search):
            await kit_desk._populate_reel_videos(d, {"brand": "X", "product": "Watch"}, {})
            mock_vid.assert_not_awaited()
            assert d["reel"]["scenes"][0]["visual"]["type"] == "color"

    asyncio.run(_run())
    print("test_populate_reel_videos_skips_paid_generation passed!")


def test_populate_reel_videos_falls_back_to_stock():
    async def _run():
        d = {
            "run_id": "test-stock-fallback",
            "library": [],
            "reel": {
                "scenes": [
                    {"id": "sc0", "role": "hook", "text": "Hook", "broll": "cycling", "wants": "video", "visual": {"type": "color"}},
                ]
            },
        }
        mock_vid = AsyncMock(return_value={"error": "fal_error", "message": "Exhausted balance"})
        mock_search = AsyncMock(return_value={"results": [{"full": "fid1", "credit": "Mixkit", "title": "Cycling on a road", "source_url": "https://mixkit.co/free-stock-video/cycling-40867/", "video": True}]})
        mock_fetch = AsyncMock(return_value={"id": "clip-demo1", "kind": "stock", "url": "/library/clip-demo1.mp4", "video": True})
        with patch.object(media, "ai_video", mock_vid), \
             patch.object(media, "search", mock_search), \
             patch.object(media, "offered", return_value="https://assets.mixkit.co/videos/40867/40867-720.mp4"), \
             patch.object(media, "fetch", mock_fetch), patch("backend.app.production.stock.permitted", AsyncMock(return_value=True)), patch("backend.app.production.direction.inspect_clip", return_value={"y": .4}):
            await kit_desk._populate_reel_videos(d, {"brand": "X", "product": "Cycles"}, {})
            assert d["reel"]["scenes"][0]["visual"] == {"type": "video", "asset": "clip-demo1"}

    asyncio.run(_run())
    print("test_populate_reel_videos_falls_back_to_stock passed!")


def test_editor_get_reports_ai_video_enabled():
    async def _run():
        fake_run = {
            "run_id": "fal-check",
            "brief": {"brand": "TestBrand", "product": "Coffee"},
            "kit": {
                "brand": {"colors": ["#111111", "#FFFFFF"], "cutout": None},
                "posts": [{"headline": "H1", "type": "meme", "sub": "S1"}],
                "idea": {"name": "Wake Up", "line": "Fresh brew"},
                "reel": [{"role": "hook", "text": "Morning rush", "vo": "Morning rush", "action": "Pouring coffee", "show": "video"}],
            },
        }
        built = doc.build(fake_run)
        with patch.object(main.editor_doc, "get", return_value=built):
            out = await main.editor_get("fal-check")
            assert out["ai_video"] is True

    asyncio.run(_run())
    print("test_editor_get_reports_ai_video_enabled passed!")


if __name__ == "__main__":
    test_fal_config_loaded()
    test_generate_video_fast_fail_on_403()
    test_ai_video_success_saves_mp4_asset()
    test_populate_reel_videos_skips_paid_generation()
    test_populate_reel_videos_falls_back_to_stock()
    test_editor_get_reports_ai_video_enabled()
    print("ALL FAL INTEGRATION TESTS PASSED!")
