"""Voiceover. Natural voices from the local voice service (tools/omnivoice) when it is running on this PC;
otherwise the free neural read-aloud voices (edge-tts).

speak(): one line -> mp3 (used for short clips).
take():  the whole reel read as ONE continuous performance, with the time each scene's words start,
         so the edit follows the voice instead of chopping it into robotic fragments."""
import asyncio
import shutil
import tempfile
import time
import wave
from pathlib import Path

import edge_tts
import httpx

from .common import ffmpeg, probe_duration, script_of, spoken

NATURAL = "http://127.0.0.1:8130"  # the local natural-voice service
_seen = {"t": 0.0, "voices": {}}
VOCAL_MASTER = (
    "highpass=f=85,equalizer=f=185:t=q:w=1.2:g=2.4,equalizer=f=3200:t=q:w=1.4:g=1.6,"
    "highshelf=f=6500:g=-2.2,acompressor=threshold=-20dB:ratio=2.3:attack=20:release=260,alimiter=limit=0.92"
)


async def natural_voices() -> dict:
    """The natural voices on offer right now ({} when the service isn't running). Checked at most every 20 seconds."""
    if time.time() - _seen["t"] < 20:
        return _seen["voices"]
    try:
        async with httpx.AsyncClient(timeout=1.5) as c:
            h = (await c.get(NATURAL + "/health")).json()
        _seen["voices"] = h.get("voices", {}) if h.get("ok") else {}
    except Exception:
        _seen["voices"] = {}
    _seen["t"] = time.time()
    return _seen["voices"]


async def menu() -> dict:
    """The editor's voice menu: natural voices first when available."""
    return {**await natural_voices(), **{k: n for k, (_, n) in PUBLIC.items()}}


async def _natural_take(lines: list[str], path: Path, voice: str, *, roles: list[str] | None = None,
                         emotions: list[str] | None = None, mood: str = "warm") -> dict | None:
    wav = path.with_suffix(".wav")
    try:
        payload = {"lines": lines, "voice": voice, "out": str(wav.resolve()), "mood": mood}
        if roles:
            payload["roles"] = roles
        if emotions:
            payload["emotions"] = emotions
        async with httpx.AsyncClient(timeout=600) as c:
            r = await c.post(NATURAL + "/take", json=payload)
        r.raise_for_status()
        t = r.json()
        if path.suffix.lower() != ".wav":
            await ffmpeg("-i", str(wav), "-af", VOCAL_MASTER, "-codec:a", "libmp3lame", "-q:a", "2", str(path))
            wav.unlink(missing_ok=True)
        words = [(o, 0.0, w) for ws, ln in zip(t["line_words"], lines) for o, w in zip(ws, ln.split())]
        return {"duration": t["duration"], "starts": t["starts"], "words": words, "lines": lines, "line_words": t["line_words"]}
    except Exception as e:
        print("natural voice unavailable, using the regular voice:", type(e).__name__, str(e)[:120])
        return None

# Calm, natural, emotionally expressive storytelling voices
NARRATOR = {"latin": ("en-US-AvaMultilingualNeural", "-2%", "+0Hz")}


async def speak(text: str, path: Path, narrator: bool) -> float:
    line = spoken(text)
    if len(line) < 2:
        return 0.0
    _, voice_a, voice_b = script_of(line)
    try:
        await edge_tts.Communicate(line, voice_a if narrator else voice_b, rate="+0%").save(str(path))
        return await probe_duration(path)
    except Exception:
        return 0.0


def _voice_for(text: str):
    font, va, _ = script_of(text)
    if font == "Bricolage Grotesque":
        return NARRATOR["latin"]
    return (va, "-2%", "+0Hz")


VOICES = {  # the editor's voice menu (all free edge-tts neural voices)
    "en-US-AvaMultilingualNeural": "Ava · warm, natural & expressive",
    "en-US-AndrewMultilingualNeural": "Andrew · calm, thoughtful storyteller",
    "en-US-JennyNeural": "Jenny · gentle, friendly & clear",
    "en-IN-NeerjaExpressiveNeural": "Neerja · Indian English, expressive",
    "en-IN-PrabhatNeural": "Prabhat · Indian English, grounded",
    "hi-IN-SwaraNeural": "Swara · Hindi, warm & expressive",
    "hi-IN-MadhurNeural": "Madhur · Hindi, deep & calm",
    "en-GB-RyanNeural": "Ryan · British, understated",
}


PUBLIC = {name.split(" ")[0].lower(): (vid, name) for vid, name in VOICES.items()}  # what the site sees: "neerja", not an engine's id


def public_id(vid: str) -> str:
    return next((k for k, (v, _) in PUBLIC.items() if v == vid), vid)


ROLE_DELIVERY = {
    "hook":       (1, +2, 0.16),   # engaged upward curiosity, quick pickup into story
    "conflict":   (-4, -2, 0.24),  # intimate lowered friction
    "escalation": (2, +1, 0.34),   # slight rise + dramatic beat before hero turn
    "twist_hero": (-1, +2, 0.22),  # warm inflection as solution lands
    "payoff":     (2, +3, 0.32),   # lifted relief & genuine warmth, beat before closer
    "tagline":    (-5, -1, 0.0),   # unhurried memorable anchor
}
EMOTION_DELIVERY = {
    "curious":  (1, +2),
    "tense":    (-3, -2),
    "hopeful":  (0, +2),
    "relieved": (2, +3),
    "warm":     (-3, +0),
}
MOOD_NUDGE = {"upbeat": (2, 1), "playful": (3, 2), "warm": (-1, 0), "dramatic": (-2, -2), "none": (0, 0)}


def _parse_pct(v: str) -> int:
    try:
        return int(str(v).replace("%", "").replace("+", "").strip())
    except Exception:
        return 0


def _fmt_signed(v: int, unit: str) -> str:
    return f"+{v}{unit}" if v >= 0 else f"{v}{unit}"


def _scene_prosody(role: str, emotion: str, mood: str, base_rate: str, base_pitch: str) -> tuple[str, str, float]:
    dr, dp, gap = ROLE_DELIVERY.get(role or "", (0, 0, 0.22))
    er, ep = EMOTION_DELIVERY.get(emotion or "", (0, 0))
    mr, mp = MOOD_NUDGE.get(mood or "warm", (0, 0))
    rate_pct = max(-14, min(14, _parse_pct(base_rate) + round((dr + er) * 0.65) + mr))
    pitch_hz = max(-8, min(8, _parse_pct(base_pitch.replace("Hz", "")) + round((dp + ep) * 0.65) + mp))
    return _fmt_signed(rate_pct, "%"), _fmt_signed(pitch_hz, "Hz"), gap


def _write_silence_wav(path: Path, seconds: float, sr: int = 24000) -> None:
    frames = max(1, int(round(seconds * sr)))
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(b"\x00\x00" * frames)


async def take(lines: list[str], path: Path, voice_id: str | None = None, rate: str | None = None, *,
               roles: list[str] | None = None, emotions: list[str] | None = None, mood: str = "warm") -> dict:
    """Reads all lines with expressive per-beat prosody and continuous mastering.
    Returns {"duration", "starts": [start time of each line], "words": [...]}."""
    clean = [spoken(l) for l in lines]
    clean = [c if c.endswith((".", "!", "?", "।", "…")) else c + "." for c in clean if c]
    if not clean:
        return {"duration": 0.0, "starts": [], "words": []}
    text = " ".join(clean)
    # natural voice: asked for by name, or by default for Latin-script English when the local service is running
    nat = await natural_voices()
    want = (voice_id or "").lower()
    if nat and (want in nat or (not voice_id and script_of(text)[0] == "Bricolage Grotesque")):
        pick = want if want in nat else next((v for v in ("maya", "asha", "noor", "tara") if v in nat), next(iter(nat)))
        got = await _natural_take(clean, path, pick, roles=roles, emotions=emotions, mood=mood)
        if got:
            return got
    voice, rate_, pitch = _voice_for(text)
    voice_id = PUBLIC.get(voice_id or "", (voice_id,))[0]
    if voice_id in VOICES:
        voice = voice_id
    base_rate = rate or rate_
    r_list = list(roles or []) + [""] * len(clean)
    e_list = list(emotions or []) + [""] * len(clean)

    td = Path(tempfile.mkdtemp(prefix="bm_vo_"))
    try:
        async def _synth_seg(idx: int, line_txt: str):
            r_s, p_s, gap = _scene_prosody(r_list[idx], e_list[idx], mood, base_rate, pitch)
            raw_mp3 = td / f"seg_{idx}_raw.mp3"
            trim_wav = td / f"seg_{idx}.wav"
            seg_words, audio = [], bytearray()
            comm = edge_tts.Communicate(line_txt, voice, rate=r_s, pitch=p_s, boundary="WordBoundary")
            async for ch in comm.stream():
                if ch["type"] == "audio":
                    audio += ch["data"]
                elif ch["type"] == "WordBoundary":
                    seg_words.append((ch["offset"] / 1e7, ch["duration"] / 1e7, ch["text"]))
            raw_mp3.write_bytes(bytes(audio))
            # Trim only trailing digital dead air so word-boundary offsets from 0.0 stay exact
            await ffmpeg(
                "-i", str(raw_mp3), "-af",
                "areverse,silenceremove=start_periods=1:start_duration=0.04:start_threshold=-44dB,areverse,aresample=24000",
                "-ac", "1", "-c:a", "pcm_s16le", str(trim_wav),
            )
            seg_dur = await probe_duration(trim_wav)
            return trim_wav, seg_dur, seg_words, gap

        segs = await asyncio.gather(*[_synth_seg(idx, ln) for idx, ln in enumerate(clean)])
        concat_entries, starts, line_words, words = [], [], [], []
        pos = 0.0
        for idx, (wav_p, seg_dur, seg_words, gap) in enumerate(segs):
            starts.append(round(pos, 3))
            lw = []
            for w_off, w_dur, w_txt in seg_words:
                abs_off = round(pos + w_off, 3)
                words.append((abs_off, w_dur, w_txt))
                lw.append(abs_off)
            if not lw:
                # Fallback interpolation within this scene segment if WordBoundary skipped short tokens
                toks = clean[idx].split()
                for wi, tok in enumerate(toks):
                    abs_off = round(pos + (seg_dur * 0.85 * wi / max(1, len(toks))), 3)
                    words.append((abs_off, 0.15, tok))
                    lw.append(abs_off)
            line_words.append(lw)
            concat_entries.append(f"file '{wav_p.name}'\n")
            pos += seg_dur
            if idx < len(segs) - 1 and gap > 0.03:
                gwav = td / f"gap_{idx}.wav"
                _write_silence_wav(gwav, gap, 24000)
                concat_entries.append(f"file '{gwav.name}'\n")
                pos += gap
        lst = td / "concat.txt"
        lst.write_text("".join(concat_entries), encoding="utf-8")
        await ffmpeg(
            "-f", "concat", "-safe", "0", "-i", str(lst),
            "-af", VOCAL_MASTER, "-codec:a", "libmp3lame", "-q:a", "2", str(path),
        )
        duration = await probe_duration(path)
        return {"duration": duration, "starts": starts, "words": words, "lines": clean, "line_words": line_words}
    except Exception:
        return {"duration": 0.0, "starts": [], "words": []}
    finally:
        shutil.rmtree(td, ignore_errors=True)
