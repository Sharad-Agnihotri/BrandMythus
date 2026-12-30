"""Unit tests verifying strict relevance filtering for Reel stock video search and selection."""
import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from backend.app.agents import kit as kit_agent
from backend.app.agents import writer
from backend.app.editor import media
from backend.app.production import kit_desk


def test_shorter_never_degrades_to_generic_words():
    assert media._shorter("dark hallway night", strict_video=True) == ["dark hallway night", "dark hallway", "hallway", "dark"]
    assert media._shorter("ChaiShai lifestyle", strict_video=True) == ["ChaiShai lifestyle", "chaishai"]
    assert media._shorter("morning coffee", strict_video=True) == ["morning coffee", "coffee"]
    # Purely generic query is kept intact instead of chopping to "person" alone
    assert media._shorter("person smiling", strict_video=True) == ["person smiling"]
    print("test_shorter_never_degrades_to_generic_words passed!")


def test_score_video_clip_rejects_unrelated_and_offtopic():
    want = media.video_tokens("electric kettle pouring", include_generic=False)
    prod = media.video_tokens("smart electric kettle", include_generic=False)
    allowed = media.video_tokens("Brewly smart electric kettle fast boil", include_generic=True)

    # Campfire kettle is rejected due to off-topic "campfire"
    campfire = {"title": "Steel kettle on a campfire with flames", "credit": "Steel kettle / Mixkit"}
    assert media.score_video_clip(campfire, want, prod, allowed) is None

    # Completely unrelated coffee/running/pride clips are rejected
    for title in (
        "Woman drinking coffee in cafe",
        "Athletes running track",
        "Two people smiling while holding a pride flag",
        "Person adjusts his friends bow tie",
    ):
        assert media.score_video_clip({"title": title, "credit": f"{title} / Mixkit"}, want, prod, allowed) is None

    # Relevant clip passes
    good = {"title": "Pouring hot water from electric kettle in kitchen", "credit": "Pouring hot water / Mixkit"}
    sc = media.score_video_clip(good, want, prod, allowed)
    assert sc is not None and sc >= 6

    # Synonym + stem match works ("cyclist" <-> "Cycles")
    bike_want = media.video_tokens("commuter riding", include_generic=False) | media.video_tokens("Cycles", include_generic=False)
    bike_prod = media.video_tokens("Cycles", include_generic=False)
    cyc = {"title": "Cyclist riding through city street", "credit": "Cyclist / Mixkit"}
    assert media.score_video_clip(cyc, bike_want, bike_prod, set()) >= 6
    print("test_score_video_clip_rejects_unrelated_and_offtopic passed!")


def test_mixkit_filters_zero_overlap_and_offtopic_html():
    fake_html = """
    <a href="/free-stock-video/two-people-smiling-holding-pride-flag-101/">
      <video src="https://assets.mixkit.co/videos/101/101-720.mp4"></video>
    </a>
    <a href="/free-stock-video/person-adjusts-bow-tie-102/">
      <video src="https://assets.mixkit.co/videos/102/102-720.mp4"></video>
    </a>
    <a href="/free-stock-video/barista-pouring-hot-tea-cup-103/">
      <video src="https://assets.mixkit.co/videos/103/103-720.mp4"></video>
    </a>
    """

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url):
            return SimpleNamespace(status_code=200, text=fake_html)

    async def _run():
        with patch.object(media.httpx, "AsyncClient", _FakeClient):
            res = await media._mixkit("pouring tea")
            assert len(res) == 1
            assert res[0]["title"] == "Barista pouring hot tea cup"

            # Search with only unrelated clips returns empty list
            res_empty = await media._mixkit("smart laptop sleeve")
            assert res_empty == []

    asyncio.run(_run())
    print("test_mixkit_filters_zero_overlap_and_offtopic_html passed!")


def test_populate_reel_videos_preserves_brand_visual_when_no_relevant_stock():
    async def _run():
        d = {
            "run_id": "test-strict-stock",
            "library": [{"id": "ai1", "kind": "ai", "url": "/library/ai1.jpg"}],
            "reel": {
                "scenes": [
                    {"id": "sc0", "role": "hook", "text": "Wait for the water", "broll": "morning kettle", "action": "Waiting beside kettle", "wants": "video", "visual": {"type": "image", "asset": "ai1"}},
                    {"id": "sc1", "role": "twist_hero", "text": "Instant boil", "broll": "kettle boil", "action": "Kettle pouring hot tea", "wants": "photo", "visual": {"type": "product", "asset": "ai1"}},
                    {"id": "sc2", "role": "payoff", "text": "Pure chai joy", "broll": "pouring tea", "action": "Pouring steaming chai cup", "wants": "video", "visual": {"type": "color"}},
                ]
            },
        }
        searched_queries = []

        async def _fake_search(q, video=True, orientation="portrait"):
            searched_queries.append(q)
            if "kettle" in q.lower():
                return {
                    "results": media._public([
                        {"source_url": "https://mixkit.co/free-stock-video/sample-201/", "full": "https://assets.mixkit.co/videos/201/201-720.mp4", "thumb": "", "title": "Steel kettle on a campfire", "credit": "Steel kettle / Mixkit", "video": True},
                        {"source_url": "https://mixkit.co/free-stock-video/sample-202/", "full": "https://assets.mixkit.co/videos/202/202-720.mp4", "thumb": "", "title": "Two people smiling holding pride", "credit": "Pride / Mixkit", "video": True},
                    ])
                }
            if "tea" in q.lower():
                return {
                    "results": media._public([
                        {"source_url": "https://mixkit.co/free-stock-video/sample-203/", "full": "https://assets.mixkit.co/videos/203/203-720.mp4", "thumb": "", "title": "Person pouring hot tea cup", "credit": "Tea cup / Mixkit", "video": True},
                    ])
                }
            return {"results": []}

        mock_vid = AsyncMock(return_value={"error": "fal_error", "message": "Exhausted balance"})
        mock_fetch = AsyncMock(return_value={"id": "clip-tea1", "kind": "stock", "url": "/library/clip-tea1.mp4", "video": True})

        with patch.object(media, "ai_video", mock_vid), \
             patch.object(media, "search", side_effect=_fake_search), \
             patch.object(media, "fetch", mock_fetch), patch("backend.app.production.stock.permitted", AsyncMock(return_value=True)), patch("backend.app.production.direction.inspect_clip", return_value={"y": .4}):
            await kit_desk._populate_reel_videos(d, {"brand": "ChaiShai", "product": "smart electric kettle"}, {})

        # Never searched unrelated hardcoded fillers
        for forbidden in ("person smiling", "city morning", "happy people", "coffee lifestyle", "running"):
            assert forbidden not in [q.lower() for q in searched_queries], f"Unexpected fallback query: {forbidden}"

        # sc0 got only irrelevant clips (campfire/pride), so it keeps its original AI campaign image!
        assert d["reel"]["scenes"][0]["visual"] == {"type": "image", "asset": "ai1"}
        # sc1 had wants="photo" + visual="product", so it was never overwritten by stock video
        assert d["reel"]["scenes"][1]["visual"] == {"type": "product", "asset": "ai1"}
        # sc2 matched "Person pouring hot tea cup" cleanly
        assert d["reel"]["scenes"][2]["visual"] == {"type": "video", "asset": "clip-tea1"}

    asyncio.run(_run())
    print("test_populate_reel_videos_preserves_brand_visual_when_no_relevant_stock passed!")


def test_agent_fallbacks_avoid_generic_lifestyle_queries():
    brief = {"brand": "Zestora", "product": "smart electric kettle", "truth": "boils in 45 seconds", "audience": "busy parents", "goal": "sales"}
    k = kit_agent.fallback(brief)
    brolls = [s["broll"].lower() for s in k["reel"]]
    assert all("lifestyle" not in b and "happy person" not in b and "morning routine" not in b for b in brolls)
    assert all("kettle" in b for b in brolls)

    async def _run():
        with patch.object(writer.llm, "complete_json", side_effect=RuntimeError("offline")):
            r = await writer.reels(brief, "ctx", k, [])
            r_brolls = [s["broll"].lower() for s in r["scenes"]]
            assert all("commuter" not in b and "sunset person" not in b for b in r_brolls)

    asyncio.run(_run())
    print("test_agent_fallbacks_avoid_generic_lifestyle_queries passed!")


if __name__ == "__main__":
    test_shorter_never_degrades_to_generic_words()
    test_score_video_clip_rejects_unrelated_and_offtopic()
    test_mixkit_filters_zero_overlap_and_offtopic_html()
    test_populate_reel_videos_preserves_brand_visual_when_no_relevant_stock()
    test_agent_fallbacks_avoid_generic_lifestyle_queries()
    print("ALL REEL STOCK RELEVANCE TESTS PASSED!")
