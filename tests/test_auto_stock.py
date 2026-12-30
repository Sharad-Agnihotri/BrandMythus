import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import numpy as np

from backend.app.production import direction, stock


class AutomaticStock(unittest.IsolatedAsyncioTestCase):
    def test_motion_window(self):
        frames = np.zeros((28, 108, 192, 3), dtype=np.uint8)
        frames[12:] = np.random.default_rng(42).integers(40, 180, size=frames[12:].shape)
        data = SimpleNamespace(returncode=0, stdout=frames.tobytes(), stderr=b"Video: test 720x1280")
        with patch.object(direction.subprocess, "run", return_value=data):
            result = direction.inspect_clip("test", 2)
            self.assertGreaterEqual(result["offset"], 3)
            self.assertGreaterEqual(result["available"], 2.4)
            self.assertIsNone(direction.inspect_clip("test", 8))

    async def test_license(self):
        url = "https://assets.mixkit.co/videos/101/101-720.mp4"
        page = "https://mixkit.co/free-stock-video/coffee-101/"
        response = SimpleNamespace(status_code=200, text="commercial or personal use")
        client = SimpleNamespace(get=AsyncMock(return_value=response))
        self.assertFalse(await stock.permitted(client, url, page.replace("101", "102")))
        self.assertTrue(await stock.permitted(client, url, page))
        response.text += " Restricted License"
        self.assertFalse(await stock.permitted(client, url, page))

    def test_subjects(self):
        self.assertFalse(stock.relevant("Party in a night club", "running club", {"running"}, set()))
        self.assertFalse(stock.relevant("Pouring wine", "pouring soda", {"soda"}, set()))
        self.assertEqual(stock.cues("Open on a pottery wheel, cut to clay bowls. Avoid mist."), ["pottery wheel", "clay bowls"])

    async def test_auto_edit(self):
        scenes = [dict(visual={"type":"color"}) for _ in range(4)]
        scenes.extend([dict(visual={"type":"product","asset":"mine"}),
                       dict(visual={"type":"image","asset":"picked"}, wants="photo")])
        doc = dict(reel=dict(scenes=scenes))
        results = [dict(full=str(i), source_url="src", title="Coffee brewing") for i in range(5)]
        async def download(url, *args, **kwargs):
            return dict(video=True, id=url, url=url+".mp4")
        with (patch.object(stock.media, "search", AsyncMock(return_value=dict(results=results))),
              patch.object(stock.media, "offered", side_effect=lambda key:key),
              patch.object(stock, "permitted", AsyncMock(return_value=True)),
              patch.object(stock.media, "fetch", download),
              patch.object(direction, "inspect_clip", side_effect=lambda path,t,pace:dict(offset=t, available=8, y=.5))):
            await stock.select(doc, {"product":"coffee"}, [1,2,3,4,5,6])
        self.assertEqual(len({s["visual"]["asset"] for s in scenes[:4]}), 4)
        self.assertEqual([s["visual"]["offset"] for s in scenes[:4]], [1,2,3,4])
        self.assertEqual([s["visual"]["asset"] for s in scenes[4:]], ["mine","picked"])


if __name__ == "__main__":
    unittest.main()
