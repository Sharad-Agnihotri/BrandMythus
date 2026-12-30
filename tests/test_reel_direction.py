from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch

from backend.app.agents import kit
from backend.app.editor import doc, media
from backend.app.main import Brief
from backend.app.production import direction, kit_desk


class ReelDirectionTests(IsolatedAsyncioTestCase):
    def test_brief_to_editor(self):
        for key, preset in direction.STYLES.items():
            brief = Brief(brand="Test", product="coffee", truth="Local roast",
                          direction_reel={"style": key, "seconds": 15, "voice": "none"}).model_dump()
            self.assertIn(preset["name"], kit.prompt(brief, []))
            reel = doc.build(dict(kit=kit.fallback(brief), brief=brief, run_id="test-local"))["reel"]
            self.assertEqual(reel["style"], key)
            self.assertEqual(reel["voice"], "none")
            self.assertEqual(reel["target"], 15)
            self.assertEqual(reel["scenes"][0]["transition"], "cut")

    def test_manual_controls_override_notes(self):
        p = direction.plan({"product": "perfume", "direction_reel": {
            "note": "Monochrome, handheld, no narration", "camera": "still"}})
        self.assertEqual((p["style"], p["voice"], p["grade"], p["camera"]),
                         ("luxury", "none", "mono", "still"))

    def test_audio_and_timing(self):
        roles = ["hook", "conflict", "twist_hero"]
        durations = direction.timing([2, 2, 2], [None]*3, 15, 3.2, 100, roles, False, "story")
        self.assertAlmostEqual(sum(durations), 11.8)
        self.assertAlmostEqual(durations[0] / .6, round(durations[0] / .6))
        self.assertGreater(durations[2], durations[0])
        self.assertEqual(direction.timing([4, 4, 4], [None, 5, None], 10, 3.2, 92, roles, True, "story"),
                         [4, 5, 4])

    async def test_stock_fallback_preserves_original(self):
        scene = {"visual": {"type": "image", "asset": "local"}, "wants": "video", "broll": "pour coffee"}
        d = {"reel": {"scenes": [scene]}}
        with patch.object(media, "search", AsyncMock(return_value={"results": []})) as search, patch.object(media, "ai_video", AsyncMock()) as paid:
            await kit_desk._populate_reel_videos(d, {"product": "coffee"}, {})
            paid.assert_not_awaited()
            search.assert_awaited()
            self.assertEqual(scene["visual"]["asset"], "local")
