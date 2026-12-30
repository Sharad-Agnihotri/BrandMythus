"""Local natural-voice service for reels (OmniVoice, runs on this PC's graphics card).

Run with its own Python:   tools\\omnivoice\\venv\\Scripts\\python.exe tools\\omnivoice\\server.py
The main app calls it on http://127.0.0.1:8130 and falls back to its regular voices when it isn't running.

Voices: a few designed once and then frozen (so every line of every reel sounds like the same person), plus any
3-10 second recording dropped into tools/omnivoice/voices/ as <name>.wav (with permission from the person speaking).
"""
import os
import re
import threading
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

HERE = Path(__file__).parent
VOICES = HERE / "voices"
VOICES.mkdir(exist_ok=True)
SR = 24000
PORT = int(os.getenv("OMNIVOICE_PORT", "8130"))

# designed voices: a description, and a sample sentence read once to freeze the voice
DESIGNED = {
    "asha": ("Asha · natural, warm (Indian English)", "female, young adult, indian accent"),
    "arjun": ("Arjun · natural, calm (Indian English)", "male, young adult, low pitch, indian accent"),
    "maya": ("Maya · natural, friendly (American)", "female, young adult, american accent"),
    "leo": ("Leo · natural, easy (British)", "male, middle-aged, low pitch, british accent"),
}
SAMPLE = "Honestly, mornings used to be chaos. Now I make a cup, sit by the window, and the day finally feels like mine."
# soothing narrators: a low, unhurried voice, frozen from the gentlest of several readings of a calm sample
CALM = {
    "tara": ("Tara · soft and soothing", "female, young adult, low pitch, american accent"),
    "noor": ("Noor · soft and soothing (Indian English)", "female, young adult, low pitch, indian accent"),
    "kabir": ("Kabir · warm and soothing (male)", "male, middle-aged, low pitch, british accent"),
}
CALM_SAMPLE = "There's no rush. Take a slow breath, settle in, and let the day be a little gentler. Everything you need is right here."
DESIGNED.update(CALM)

app = FastAPI()
lock = threading.Lock()  # one generation at a time on a small graphics card
model = None
asr = None  # checks that what was spoken is the line asked for (generation now and then comes out as noise)
ready = False  # true once the voices are built, not just when the model is loaded
prompts: dict = {}


def heard_ok(a: np.ndarray, text: str) -> bool:
    """True when speech recognition hears most of the line. Only English lines are checked."""
    if asr is None or not re.search(r"[A-Za-z]", text) or re.search(r"[^\x00-\x7F\u2018-\u201d\u2014\u2013\u2026]", text):
        return True
    import librosa
    got = re.findall(r"[a-z']+", asr({"raw": librosa.resample(a, orig_sr=SR, target_sr=16000), "sampling_rate": 16000})["text"].lower())
    want = [w for w in re.findall(r"[a-z']+", text.lower()) if not w.isdigit()]
    return not want or sum(w in got for w in want) / len(want) >= 0.6


def say(text: str, seeds=(0, 11, 23, 37), **kw) -> np.ndarray:
    """Generates a line and checks it; tries a few fresh starts before giving up on it."""
    a = None
    for sd in seeds:
        torch.manual_seed(sd)
        a = np.asarray(model.generate(text=text, **kw)[0], dtype=np.float32)
        if heard_ok(a, text):
            return a
        print("line came out wrong, making it again:", text[:60], flush=True)
    return a


def calm_score(a: np.ndarray) -> float:
    """Higher is more soothing: a lower voice, an even loudness (no punching words) and an unhurried pace."""
    import librosa
    f0 = librosa.yin(a, fmin=70, fmax=400, sr=SR)
    rms = librosa.feature.rms(y=a)[0]
    rms = rms[rms > 0.02 * rms.max()]
    voiced = np.mean(np.abs(a) > 0.02)
    return -float(np.median(f0)) / 60 - float(np.std(rms) / (np.mean(rms) + 1e-6)) * 3 - float(np.std(f0) / (np.median(f0) + 1e-6)) * 4 + len(a) / SR / 3 - voiced


def gentlest(instruct: str) -> np.ndarray:
    takes = []
    for sd in (5, 17, 29, 41, 53, 67):
        torch.manual_seed(sd)
        a = np.asarray(model.generate(text=CALM_SAMPLE, instruct=instruct, speed=0.9)[0], dtype=np.float32)
        if heard_ok(a, CALM_SAMPLE):
            takes.append((calm_score(a), sd, a))
    if not takes:
        return say(CALM_SAMPLE, instruct=instruct)
    takes.sort(key=lambda x: -x[0])
    print("calm voice", instruct, "picked seed", takes[0][1], "of", [(round(x[0], 2), x[1]) for x in takes], flush=True)
    return takes[0][2]


def load():
    global model, asr, ready
    from omnivoice import OmniVoice
    from transformers import pipeline
    asr = pipeline("automatic-speech-recognition", model="openai/whisper-small.en", device="cpu")
    dev = "cuda:0" if torch.cuda.is_available() else "cpu"
    model = OmniVoice.from_pretrained("k2-fsa/OmniVoice", device_map=dev, dtype=torch.float16 if dev != "cpu" else torch.float32,
                                      asr_device="cpu")
    for vid, (_, instruct) in DESIGNED.items():  # freeze each designed voice once
        ref, pt = VOICES / f"_{vid}.wav", VOICES / f"_{vid}.pt"
        if not pt.exists():
            text = CALM_SAMPLE if vid in CALM else SAMPLE
            if not ref.exists():
                sf.write(ref, gentlest(instruct) if vid in CALM else say(SAMPLE, seeds=(7, 3, 11, 19, 29), instruct=instruct), SR)
            model.create_voice_clone_prompt(ref_audio=str(ref), ref_text=text).save(str(pt))
    refresh()
    ready = True


def refresh():
    from omnivoice import VoiceClonePrompt
    prompts.clear()
    for vid in DESIGNED:
        p = VOICES / f"_{vid}.pt"
        if p.exists():
            prompts[vid] = VoiceClonePrompt.load(str(p))
    for wav in VOICES.glob("*.wav"):  # a person's own recording
        if wav.stem.startswith("_"):
            continue
        pt = wav.with_suffix(".pt")
        if not pt.exists() or pt.stat().st_mtime < wav.stat().st_mtime:
            txt = wav.with_suffix(".txt")
            model.create_voice_clone_prompt(ref_audio=str(wav), ref_text=txt.read_text(encoding="utf-8").strip() if txt.exists() else None).save(str(pt))
        prompts[wav.stem.lower()] = VoiceClonePrompt.load(str(pt))


class Take(BaseModel):
    lines: list[str]
    voice: str = "asha"
    speed: float = 1.0
    out: str  # where to write the .wav
    roles: list[str] | None = None
    emotions: list[str] | None = None
    mood: str = "warm"


_ROLE_SPEED = {"hook": 1.03, "conflict": 0.94, "escalation": 1.02, "twist_hero": 0.99, "payoff": 1.04, "tagline": 0.92}
_ROLE_GAP = {"hook": 0.16, "conflict": 0.24, "escalation": 0.34, "twist_hero": 0.22, "payoff": 0.30, "tagline": 0.0}
_EMO_SPEED = {"curious": 1.03, "tense": 0.96, "hopeful": 1.01, "relieved": 1.03, "warm": 0.95}


@app.get("/health")
def health():
    return {"ok": ready, "gpu": torch.cuda.is_available(),
            "voices": {**{k: n for k, (n, _) in DESIGNED.items() if k in prompts}, **{k: f"{k.title()} · your recording" for k in prompts if k not in DESIGNED}}}


@app.post("/take")
def take(t: Take):
    """Each line read in the same voice with expressive role-based pacing and breaths."""
    if not ready:
        raise HTTPException(503, "loading")
    vid = t.voice.lower() if t.voice.lower() in prompts else "asha" if "asha" in prompts else "maya" if "maya" in prompts else next(iter(prompts))
    p, calm = prompts[vid], vid in CALM
    base_speed = t.speed * (0.96 if calm else 1.0)
    r_list = list(t.roles or []) + [""] * len(t.lines)
    e_list = list(t.emotions or []) + [""] * len(t.lines)
    parts, starts, line_words, pos = [], [], [], 0.0
    with lock:
        for idx, line in enumerate(t.lines):
            text = re.sub(r"!{2,}", "!", line.strip()) or "."
            role, emo = r_list[idx], e_list[idx]
            sp = max(0.84, min(1.14, base_speed * _ROLE_SPEED.get(role, 1.0) * (_EMO_SPEED.get(emo, 1.0) * 0.4 + 0.6)))
            if text == ".":
                a = np.zeros(int(SR * 0.4), dtype=np.float32)
            else:
                a = trim(say(text, voice_clone_prompt=p, speed=sp))
            starts.append(round(pos, 3))
            d = len(a) / SR
            words = [w for w in re.findall(r"\S+", text) if re.search(r"\w", w)]
            total = sum(len(w) + 1 for w in words) or 1
            acc, ws = 0, []
            for w in words:
                ws.append(round(pos + d * acc / total, 3))
                acc += len(w) + 1
            line_words.append(ws)
            parts.append(a)
            gap_s = _ROLE_GAP.get(role, 0.24) * (1.15 if calm else 1.0)
            if idx < len(t.lines) - 1 and gap_s > 0.02:
                gap = np.zeros(int(SR * gap_s), dtype=np.float32)
                parts.append(gap)
                pos += d + len(gap) / SR
            else:
                pos += d
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    audio = np.concatenate(parts) if parts else np.zeros(1, dtype=np.float32)
    peak = float(np.max(np.abs(audio))) or 1.0
    sf.write(t.out, audio * (0.89 / peak), SR)
    return {"duration": round(len(audio) / SR, 3), "starts": starts, "line_words": line_words}


def trim(a: np.ndarray) -> np.ndarray:
    """Cut silence at both ends so lines sit close together like one read."""
    loud = np.where(np.abs(a) > 0.012)[0]
    if not len(loud):
        return a
    return a[max(0, loud[0] - int(SR * 0.04)): min(len(a), loud[-1] + int(SR * 0.08))]


@app.post("/refresh")
def reload_voices():
    refresh()
    return health()


if __name__ == "__main__":
    threading.Thread(target=load, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
