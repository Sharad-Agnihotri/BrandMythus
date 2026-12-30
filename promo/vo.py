"""Promo voice-over: one line per beat, then a timeline (scene starts follow the voice)."""
import asyncio, json, sys
from pathlib import Path

import edge_tts

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.app.production.common import probe_duration  # noqa: E402

OUT = Path(__file__).parent / "build"
OUT.mkdir(exist_ok=True)
VOICE, RATE = "en-US-BrianNeural", "-3%"

# (scene, line, pad after the line in seconds) - the pad is where the visuals breathe
LINES = [
    ("open", "Every brand wants to be the one people talk about.", 0.5),
    ("open", "Getting there used to take an agency, weeks of work, and a big budget.", 0.9),
    ("logo", "Meet Nukkad. India's first AI creative agency.", 1.1),
    ("brief", "Tell it about your brand in four lines. It reads your website, studies your audience, and finds the truth worth telling.", 0.8),
    ("idea", "Three creative teams pitch. A creative director picks the strongest idea.", 1.2),
    ("make", "Then it makes the real thing. A finished ad, with voice, music and captions. Designed posts. Ready to launch.", 1.2),
    ("hq", "And it never stops working. Brand HQ learns your brand, your culture, and your market.", 0.9),
    ("post", "Type POST. It reads your growth, picks today's best opportunity, writes the campaign, checks the quality, and gets it ready to publish.", 1.4),
    ("learn", "Every result teaches it what actually grows your brand.", 1.0),
    ("edit", "Want control? Step into the Edit Room. Pick a look. Change any word, any picture, any cut.", 1.3),
    ("download", "Then take it all. Carousels, posts and video, in one click.", 0.9),
    ("lang", "In the language your audience actually speaks.", 1.2),
    ("end", "Nukkad. Your creative agency, always on.", 3.2),
]
INTRO = 1.4  # silence before the first word


async def main():
    t, lines = INTRO, []
    for i, (scene, text, pad) in enumerate(LINES):
        path = OUT / f"vo{i:02d}.mp3"
        if not path.exists():
            await edge_tts.Communicate(text, VOICE, rate=RATE).save(str(path))
        d = await probe_duration(path)
        lines.append({"i": i, "scene": scene, "text": text, "start": round(t, 3), "dur": round(d, 3), "file": path.name})
        t += d + pad
    scenes, order = {}, []
    for l in lines:
        if l["scene"] not in scenes:
            scenes[l["scene"]] = {"name": l["scene"], "start": l["start"] - (0.6 if order else INTRO)}
            order.append(l["scene"])
    for a, b in zip(order, order[1:]):
        scenes[a]["end"] = scenes[b]["start"]
    scenes[order[-1]]["end"] = round(t, 3)
    tl = {"total": round(t, 3), "lines": lines, "scenes": [scenes[n] for n in order]}
    (OUT / "timeline.json").write_text(json.dumps(tl, indent=1), encoding="utf-8")
    for s in tl["scenes"]:
        print(f"{s['name']:9s} {s['start']:6.2f} -> {s['end']:6.2f}  ({s['end'] - s['start']:.1f}s)")
    print("total", tl["total"])

asyncio.run(main())
