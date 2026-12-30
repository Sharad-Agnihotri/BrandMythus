"""Local checks for the brief -> art direction -> editable post path. No external requests."""
import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import AsyncMock, patch

from backend.app.agents import art, composition
from backend.app.editor import doc
from backend.app.production import concepts


def design(look, answer=None, **extra):
    brief = {"brand": "Leaf", "product": "Loose leaf tea", "look": look, **extra}
    kit = {"brand": {}, "idea": {"line": "Take a break"},
           "posts": [{"type": t, "headline": title} for t, title in
                     [("product", "The morning cup"), ("tips", "Steep slowly"), ("story", "A quiet ritual")]]}
    with patch.object(art, "_recent", return_value=([], None)), patch.object(
            art.llm, "complete_json", AsyncMock(return_value=(answer, "local"))):
        kit["worlds"] = asyncio.run(art.direct(kit, brief))
    return kit, brief


class PostDirectionTests(TestCase):
    def test_explicit_brief_overrides_defaults(self):
        kit, _ = design("Monochrome full bleed, headline at the bottom, Anton. No CTA.",
                        {"directions": [{"boards": {"tips": {"mode": "type"}}}]})
        for world in kit["worlds"]:
            assert world["dl"]["treat"] == "mono"
            assert world["dl"]["hideAction"]
            assert world["fonts"]["head"] == "Anton"
            assert all(b["copy"] == "bottom" and b["mode"] == "bleed" for b in world["boards"].values())
        kit, _ = design("Framed, cream background, forest green, headline at the top, Instrument Serif.")
        w = kit["worlds"][0]
        board = w["boards"]["product"]
        assert w["pal"][board["ground"]] == "#FFF5DE"
        assert w["pal"]["accent"] == "#153D30"
        assert board["copy"] == "top" and board["mode"] == "inset"
        assert w["fonts"]["head"] == "Instrument Serif"


    def test_model_geometry_and_scene_survive_validation(self):
        answer = {"directions": [{"name": "Loose ink", "boards": {
            "product": {"mode": "inset", "scene": "Floating tea leaves", "copy": "left", "share": .45,
                        "frame": [.48, .1, .48, .75], "align": "right"},
            "tips": {"mode": "bad", "scene": "A kettle", "copy": "top", "share": 100,
                     "frame": [0, 0, 2, 2], "scale": -300},
        }}]}
        kit, _ = design("Hand painted watercolor", answer, never="plastic packaging")
        world = kit["worlds"][0]
        a, b = world["boards"]["product"], world["boards"]["tips"]
        assert a["frame"] == [.48, .1, .48, .75] and a["align"] == "right"
        assert b["share"] == .62 and b["frame"] is None and b["scale"] == .07
        prompt = composition.scene_prompt(world, a)
        assert all(t in prompt for t in ["Floating tea leaves", "Hand painted watercolor", "plastic packaging"])
        assert "studio background" not in prompt


    def test_type_only_does_not_generate_or_attach_pictures(self):
        kit, brief = design("Type only. No photos, black background.")
        with patch.object(concepts.frames, "generate", AsyncMock()) as generate, patch.object(concepts, "run_dir"):
            assert asyncio.run(concepts.make("demo", kit, None, brief)) == 0
            generate.assert_not_awaited()
        posts = doc.singles(kit, brief, {}, [{"kind": "product", "id": "original"}], {"id": "hero"})
        assert all(p["img"] is None for p in posts)


    def test_fresh_scenes_and_real_product(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        tmp_path = Path(temp.name)
        kit, brief = design("Watercolor landscape", product_ids=["uploaded"])
        prompts = []

        async def draw(prompt, path, seed, width, height):
            prompts.append(prompt)
            path.touch()
            return "ai"

        with patch.object(concepts.frames, "generate", draw), patch.object(concepts, "run_dir", return_value=tmp_path):
            assert asyncio.run(concepts.make("demo", kit, None, brief)) == 2
        assert len(set(prompts)) == 2
        assert all("Watercolor landscape" in p for p in prompts)
        assert "scene_file" not in kit["posts"][0]
        assert kit["posts"][1]["scene_file"] == "scene-1.jpg"
        kit["posts"][1]["_concept_id"] = "art"
        posts = doc.singles(kit, brief, {}, [{"kind": "product", "id": "original"}], None)
        assert posts[0]["img"] == "original"
        assert posts[1]["img"] == "art"
