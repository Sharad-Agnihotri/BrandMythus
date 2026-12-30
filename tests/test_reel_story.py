"""Verification test for narrative reel storytelling and scene architecture."""
import sys
from pathlib import Path

# Add project root to path
root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root))

from backend.app.agents import kit as creative_kit
from backend.app.editor import doc as editor_doc

def test_fallback_reel_storyline():
    brief = {
        "brand": "ChaiShai",
        "product": "instant artisanal masala chai",
        "truth": "gives authentic tapri taste in 30 seconds",
        "audience": "busy tech professionals in Bangalore",
        "language": "English",
        "color": "#D0643A"
    }
    fb = creative_kit.fallback(brief)
    assert "storyline" in fb
    assert len(fb["storyline"]) > 10
    reel = fb["reel"]
    assert len(reel) >= 5
    
    # Check that each beat has the narrative agency fields
    roles = [b.get("role") for b in reel]
    assert "hook" in roles
    assert "twist_hero" in roles
    assert "tagline" in roles
    
    for b in reel:
        assert "vo" in b and len(b["vo"]) > 0
        assert "text" in b and len(b["text"]) > 0
        assert "action" in b and len(b["action"]) > 0
        assert "broll" in b and len(b["broll"]) > 0
        assert b["show"] in ("video", "photo", "product", "type")
    print("test_fallback_reel_storyline passed!")

def test_doc_build_does_not_inject_static_post_pieces_into_reel():
    brief = {
        "brand": "ChaiShai",
        "product": "instant artisanal masala chai",
        "truth": "gives authentic tapri taste in 30 seconds",
        "audience": "busy tech professionals",
        "language": "English",
        "color": "#D0643A"
    }
    kit = creative_kit.fallback(brief)
    kit["worlds"] = [{"motion": ["slide", "cut"]}]
    
    run = {
        "run_id": "test_run_123",
        "brief": brief,
        "kit": kit
    }
    
    doc = editor_doc.build(run)
    reel_doc = doc["reel"]
    assert "storyline" in reel_doc
    scenes = reel_doc["scenes"]
    assert len(scenes) >= 5
    
    # Verify that NO scene was replaced by a static post card ("type": "piece")
    for s in scenes:
        vis_type = s["visual"]["type"]
        assert vis_type != "piece", f"Scene {s['id']} was turned into a static post graphic! Should be video/image/product."
        assert "action" in s
        assert "role" in s
    print("test_doc_build_does_not_inject_static_post_pieces_into_reel passed!")

if __name__ == "__main__":
    test_fallback_reel_storyline()
    test_doc_build_does_not_inject_static_post_pieces_into_reel()

    # Test clean() with AI output
    brief = {
        "brand": "ChaiShai",
        "product": "instant masala chai",
        "truth": "authentic taste in 30s",
        "audience": "engineers",
        "language": "English",
    }
    raw_ai = {
        "idea": {"name": "The 30s Chai", "line": "Steep, don't wait.", "summary": "Chai on demand", "why": "Saves time"},
        "storyline": "When afternoon code bugs drain your energy, 30-second chai revives your brain.",
        "reel": [
            {"role": "hook", "vo": "It is 4 PM and your code is broken.", "text": "4 PM. *Code broken*.", "action": "Staring at red error screen", "broll": "coding error screen", "camera": "close_up", "show": "video"},
            {"role": "conflict", "vo": "The tea stall downstairs takes 20 minutes.", "text": "20 minute *queue*.", "action": "Long crowded line outside", "broll": "crowded tea stall", "camera": "wide", "show": "photo"},
            {"role": "twist_hero", "vo": "Unless you have this in your desk.", "text": "In your *desk*.", "action": "Packet of ChaiShai pulled out", "broll": "chai sachet desk", "camera": "macro", "show": "product"},
            {"role": "payoff", "vo": "Pour hot water, stir once, and you are back.", "text": "*30 seconds*.", "action": "Steam rising from hot chai mug", "broll": "steaming chai mug", "camera": "close_up", "show": "video"},
            {"role": "tagline", "vo": "Steep, don't wait.", "text": "Steep, *don't wait*.", "action": "Smiling developer taking a sip", "broll": "smiling person sip", "camera": "medium", "show": "product"}
        ],
        "posts": [
            {"type": "product", "headline": "Bug fixed. *Chai hot*.", "sub": "Ready in 30 seconds."}
        ]
    }
    cleaned = creative_kit.clean(raw_ai, brief)
    assert cleaned["storyline"] == raw_ai["storyline"]
    assert len(cleaned["reel"]) == 5
    assert cleaned["reel"][0]["role"] == "hook"
    assert cleaned["reel"][0]["show"] == "video"
    assert cleaned["reel"][2]["role"] == "twist_hero"
    assert cleaned["reel"][2]["show"] == "product"
    print("test_clean_ai_output passed!")

    # Test writer.reels produces rich storyboard
    import asyncio
    from backend.app.agents import writer
    res = asyncio.run(writer.reels(brief, "CONTEXT", cleaned, ["Post Headline 1", "Post Headline 2"]))
    assert "scenes" in res
    assert len(res["scenes"]) >= 4
    for sc in res["scenes"]:
        assert "role" in sc
        assert "action" in sc
        assert "broll" in sc
        assert sc["show"] in ("video", "photo", "product", "type")
    print("test_writer_reels_creates_narrative_storyboard passed!")

    print("ALL TESTS PASSED SUCCESSFULLY!")
