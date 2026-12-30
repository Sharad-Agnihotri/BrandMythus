"""Voiceover with free neural voices (edge-tts).

speak(): one line -> mp3 (used for short clips).
take():  the whole reel read as ONE continuous performance, with the time each scene's words start,
         so the edit follows the voice instead of chopping it into robotic fragments."""
from pathlib import Path

import edge_tts

from .common import probe_duration, script_of, spoken

# expressive Indian voices; Devanagari & other scripts use their native voices
NARRATOR = {"latin": ("en-IN-NeerjaExpressiveNeural", "+4%", "+0Hz")}


async def speak(text: str, path: Path, narrator: bool) -> float:
    line = spoken(text)
    if len(line) < 2:
        return 0.0
    _, voice_a, voice_b = script_of(line)
    try:
        await edge_tts.Communicate(line, voice_a if narrator else voice_b, rate="+6%").save(str(path))
        return await probe_duration(path)
    except Exception:
        return 0.0


def _voice_for(text: str):
    font, va, _ = script_of(text)
    if font == "Bricolage Grotesque":
        return NARRATOR["latin"]
    return (va, "+2%", "+0Hz")


VOICES = {  # the editor's voice menu (all free edge-tts neural voices)
    "en-IN-NeerjaExpressiveNeural": "Neerja · Indian English, warm",
    "en-IN-PrabhatNeural": "Prabhat · Indian English, calm",
    "hi-IN-SwaraNeural": "Swara · Hindi, bright",
    "hi-IN-MadhurNeural": "Madhur · Hindi, deep",
    "en-US-AndrewMultilingualNeural": "Andrew · global, easy",
    "en-US-AvaMultilingualNeural": "Ava · global, upbeat",
    "en-GB-RyanNeural": "Ryan · British, dry",
}


async def take(lines: list[str], path: Path, voice_id: str | None = None, rate: str | None = None) -> dict:
    """Reads all lines as one take. Returns {"duration", "starts": [start time of each line], "words": [...]}."""
    clean = [spoken(l) for l in lines]
    clean = [c if c.endswith((".", "!", "?", "।")) else c + "." for c in clean if c]
    text = " ".join(clean)
    voice, rate_, pitch = _voice_for(text)
    if voice_id in VOICES:
        voice = voice_id
    rate = rate or rate_
    words, audio = [], bytearray()
    try:
        comm = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch, boundary="WordBoundary")
        async for ch in comm.stream():
            if ch["type"] == "audio":
                audio += ch["data"]
            elif ch["type"] == "WordBoundary":
                words.append((ch["offset"] / 1e7, ch["duration"] / 1e7, ch["text"]))
    except Exception:
        return {"duration": 0.0, "starts": [], "words": []}
    path.write_bytes(bytes(audio))
    duration = await probe_duration(path)

    # map each spoken word back to the line it belongs to (by character position in the joined text)
    bounds, pos = [], 0
    for c in clean:
        bounds.append((pos, pos + len(c)))
        pos += len(c) + 1
    starts = [None] * len(clean)
    line_words = [[] for _ in clean]
    ptr = 0
    for off, _, w in words:
        i = text.find(w, ptr)
        if i < 0:
            continue
        ptr = i + len(w)
        li = next((k for k, (a, b) in enumerate(bounds) if a <= i < b), None)
        if li is not None:
            line_words[li].append(off)
            if starts[li] is None:
                starts[li] = off
    # fill gaps (lines the aligner missed) by interpolation
    for k in range(len(starts)):
        if starts[k] is None:
            prev = starts[k - 1] if k else 0.0
            nxt = next((s for s in starts[k + 1:] if s is not None), duration)
            starts[k] = prev + (nxt - prev) / 2 if k else 0.0
    return {"duration": duration, "starts": starts, "words": words, "lines": clean, "line_words": line_words}
