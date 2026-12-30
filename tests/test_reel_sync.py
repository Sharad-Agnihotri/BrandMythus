import asyncio
import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.agents import writer
from backend.app.editor import doc
from backend.app.production import voice


def test_calm_voice_defaults():
    vid, rate, pitch = voice.NARRATOR["latin"]
    assert rate in ("-2%", "+0%"), f"Expected calm natural rate, got {rate}"
    assert pitch == "+0Hz", f"Expected neutral pitch, got {pitch}"
    print("test_calm_voice_defaults passed!")


def test_caption_sync_matches_vo_words():
    vo = "Most rides fail when morning rain catches you off guard."
    cap = writer._sync_caption(vo, "morning rain")
    assert cap.replace("*", "") == vo
    assert "*morning rain*" in cap
    print("test_caption_sync_matches_vo_words passed!")


def test_reel_audio_zero_drift_timing():
    fake_vo = {
        "duration": 10.0,
        "starts": [0.0, 3.1, 6.4],
        "line_words": [[0.0, 1.0], [3.1, 4.2], [6.4, 7.5]],
    }

    async def _run():
        with patch.object(voice, "take", AsyncMock(return_value=fake_vo)), \
             patch("backend.app.production.music.score"):
            out = await doc.reel_audio("sync-test", ["Line zero here", "Line one here", "Line two"], "ava", "warm", [None, None, None], 3.2, True)
            starts = out["starts"]
            # Scene 0 starts at 0.0; speech starts at 0.12. Subsequent scenes start at 0.12 + take['starts'][i]
            assert abs(starts[0] - 0.0) < 0.001
            assert abs(starts[1] - (0.12 + 3.1)) < 0.005, f"Expected ~3.22, got {starts[1]}"
            assert abs(starts[2] - (0.12 + 6.4)) < 0.005, f"Expected ~6.52, got {starts[2]}"

    asyncio.run(_run())
    print("test_reel_audio_zero_drift_timing passed!")


def test_expressive_prosody_and_edit_defaults():
    from backend.app.agents import kit as creative_kit
    from backend.app.production import music

    # Prosody shifts naturally across story beats instead of staying flat
    hook_p = voice._scene_prosody("hook", "curious", "warm", "-2%", "+0Hz")
    conflict_p = voice._scene_prosody("conflict", "tense", "warm", "-2%", "+0Hz")
    payoff_p = voice._scene_prosody("payoff", "relieved", "warm", "-2%", "+0Hz")
    assert hook_p != conflict_p and payoff_p != conflict_p, f"Expected dynamic prosody, got {hook_p}, {conflict_p}, {payoff_p}"

    # Music bed supports hero turnaround hit & score
    hit_sig = music.hit()
    assert len(hit_sig) > 1000

    # New campaigns default to cohesive filmic grade, cinematic pacing, and dynamic cut/whip/flash transitions
    brief = {"brand": "TestBrand", "product": "product", "truth": "works better", "audience": "people", "language": "English", "color": "#D0643A"}
    d = doc.build({"run_id": "edit-defaults-test", "brief": brief, "kit": creative_kit.fallback(brief)})
    assert d["reel"]["grade"] == "filmic"
    assert d["reel"]["pace"] == "cinematic"
    trs = [s["transition"] for s in d["reel"]["scenes"]]
    assert "whip" in trs and "flash" in trs
    print("test_expressive_prosody_and_edit_defaults passed!")


if __name__ == "__main__":
    test_calm_voice_defaults()
    test_caption_sync_matches_vo_words()
    test_reel_audio_zero_drift_timing()
    test_expressive_prosody_and_edit_defaults()
    print("ALL REEL SYNC & VOICE QUALITY TESTS PASSED!")
