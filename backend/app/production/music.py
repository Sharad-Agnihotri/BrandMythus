"""Original music bed + sound design, synthesised in numpy (no licensing, always the right length).

A warm, upbeat 4-chord loop: pads, plucked arpeggio, bass, soft kick/clap/hats; plus whooshes on
cuts, pops on text and a riser into the end card. Mixed under the voice with sidechain ducking later."""
import wave
from pathlib import Path

import numpy as np

SR = 44100
PROGRESSIONS = {
    "upbeat": ([57, 53, 60, 55], 108),   # Am F C G
    "warm": ([60, 57, 53, 55], 92),      # C Am F G
    "dramatic": ([57, 53, 50, 52], 96),  # Am F Dm E
    "playful": ([60, 55, 57, 53], 116),  # C G Am F
}


def _hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def _env(n, a=0.01, r=0.3):
    t = np.arange(n) / SR
    e = np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / max(r, 1e-4))
    return e


def _lp(x, cutoff):
    """One-pole low-pass, vectorised enough for a few seconds of audio."""
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(0, len(x), 4096):
        seg = x[i:i + 4096]
        out = np.empty_like(seg)
        for j, v in enumerate(seg):
            acc = (1 - a) * v + a * acc
            out[j] = acc
        y[i:i + 4096] = out
    return y


def _saw(f, n, detune=0.0):
    t = np.arange(n) / SR
    ph = (t * f * (1 + detune)) % 1.0
    return 2 * ph - 1


def _chord(root, minor):
    third = 3 if minor else 4
    return [root, root + third, root + 7]


def bed(duration: float, mood: str = "upbeat", seed: int = 7, hero_at: float | None = None) -> np.ndarray:
    roots, bpm = PROGRESSIONS.get(mood, PROGRESSIONS["upbeat"])
    rng = np.random.default_rng(seed)
    n = int(duration * SR)
    out = np.zeros((n, 2))
    beat = 60 / bpm
    bar = beat * 4
    minors = [r % 12 in (9, 2, 4) for r in roots]

    # pad: detuned saws through a soft low-pass, one chord per bar
    pad = np.zeros(n)
    for b in range(int(duration / bar) + 1):
        s, e = int(b * bar * SR), min(n, int((b + 1) * bar * SR))
        if s >= n:
            break
        idx = b % len(roots)
        seg = np.zeros(e - s)
        for m in _chord(roots[idx], minors[idx]):
            f = _hz(m)
            seg += _saw(f, e - s, -0.004) + _saw(f, e - s, 0.004)
        env = np.minimum(1, np.arange(e - s) / (0.25 * SR)) * np.minimum(1, (e - s - np.arange(e - s)) / (0.1 * SR))
        pad[s:e] += seg * env * 0.055
    pad = _lp(pad, 1450)

    # plucked arpeggio (16ths), bass (8ths)
    arp = np.zeros(n)
    bass = np.zeros(n)
    step16 = beat / 4
    for k in range(int(duration / step16)):
        t0 = k * step16
        idx = int(t0 / bar) % len(roots)
        notes = _chord(roots[idx] + 12, minors[idx]) + [roots[idx] + 24]
        m = notes[[0, 1, 2, 3, 2, 1, 0, 2][k % 8]]
        s = int(t0 * SR)
        L = min(n - s, int(0.32 * SR))
        if L <= 0:
            break
        t = np.arange(L) / SR
        arp[s:s + L] += np.sin(2 * np.pi * _hz(m) * t) * _env(L, 0.003, 0.12) * 0.075
        if k % 2 == 0:
            Lb = min(n - s, int(step16 * 2 * SR))
            tb = np.arange(Lb) / SR
            f = _hz(roots[idx] - 12)
            bass[s:s + Lb] += np.tanh(2.2 * np.sin(2 * np.pi * f * tb)) * _env(Lb, 0.005, 0.22) * 0.17

    # drums
    drums = np.zeros(n)
    for k in range(int(duration / beat) + 1):
        t0 = k * beat
        s = int(t0 * SR)
        if s >= n:
            break
        # Dynamic energy arc: restrained intimate intro before hero turn, fuller groove after
        pre_hero = hero_at is not None and t0 < max(0.0, hero_at - 0.15)
        gain = 0.52 if pre_hero else 1.0
        L = min(n - s, int(0.3 * SR))
        t = np.arange(L) / SR
        f = 45 + 80 * np.exp(-t * 30)
        drums[s:s + L] += np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9) * 0.5 * gain          # kick
        if k % 2 == 1 and not (pre_hero and k < 2):
            Lc = min(n - s, int(0.18 * SR))
            drums[s:s + Lc] += rng.standard_normal(Lc) * np.exp(-np.arange(Lc) / SR * 28) * 0.14 * gain  # clap
        for off in (0.5,):
            sh = int((k + off) * beat * SR)
            Lh = min(n - sh, int(0.05 * SR)) if sh < n else 0
            if Lh > 0:
                hn = rng.standard_normal(Lh)
                hn = hn - np.convolve(hn, np.ones(8) / 8, "same")
                drums[sh:sh + Lh] += hn * np.exp(-np.arange(Lh) / SR * 90) * 0.085 * gain          # hat

    mix = pad + arp + bass + drums
    # gentle intro filter sweep and fade-out
    fade_in = np.minimum(1, np.arange(n) / (0.55 * SR))
    fade_out = np.minimum(1, (n - np.arange(n)) / (1.0 * SR))
    mix *= fade_in * fade_out
    out[:, 0] = mix * 0.98 + np.roll(arp, int(0.011 * SR)) * 0.25
    out[:, 1] = mix * 0.98 + np.roll(arp, int(0.017 * SR)) * 0.25
    return out


def whoosh(length=0.45, seed=1):
    n = int(length * SR)
    rng = np.random.default_rng(seed)
    noise = rng.standard_normal(n)
    t = np.arange(n) / n
    env = np.sin(np.pi * t) ** 2
    # rising band: mix of low-passed noise with increasing cutoff
    lo = _lp(noise, 600)
    hi = noise - _lp(noise, 2500)
    return (lo * (1 - t) + hi * t) * env * 0.35


def pop():
    n = int(0.09 * SR)
    t = np.arange(n) / SR
    f = 900 * np.exp(-t * 20) + 300
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 45) * 0.22


def riser(length=1.2, seed=3):
    n = int(length * SR)
    rng = np.random.default_rng(seed)
    t = np.arange(n) / n
    noise = rng.standard_normal(n) - _lp(rng.standard_normal(n), 1500)
    tone = np.sin(2 * np.pi * np.cumsum(300 + 900 * t ** 2) / SR)
    return (noise * 0.25 + tone * 0.12) * t ** 2


def hit():
    """Sub-bass editorial impact for reveal cuts and hero turns."""
    n = int(0.45 * SR)
    t = np.arange(n) / SR
    sub = np.sin(2 * np.pi * np.cumsum(38 + 95 * np.exp(-t * 22)) / SR) * np.exp(-t * 7.5) * 0.45
    transient = _lp(_noise(n, 17), 1600) * np.exp(-t * 48) * 0.22
    return sub + transient


def score(duration: float, cuts: list[float], pops: list[float], end_at: float, mood: str, out: Path, hero_at: float | None = None) -> Path:
    mix = bed(duration, mood, hero_at=hero_at)
    def place(sig, at, gain=1.0):
        s = int(at * SR)
        if s >= len(mix) or s < 0:
            return
        e = min(len(mix), s + len(sig))
        mix[s:e, 0] += sig[:e - s] * gain
        mix[s:e, 1] += sig[:e - s] * gain
    for c in cuts:
        place(whoosh(), max(0, c - 0.22), 0.85)
    for p in pops:
        place(pop(), p, 0.72)
    if hero_at is not None and hero_at > 0.8:
        place(riser(0.85, seed=9), max(0, hero_at - 0.85), 0.7)
        place(hit(), hero_at, 0.75)
    place(riser(), max(0, end_at - 1.2), 0.82)
    peak = np.max(np.abs(mix)) or 1
    mix = np.clip(mix / peak * 0.74, -1, 1)
    pcm = (mix * 32767).astype(np.int16)
    with wave.open(str(out), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return out


# ------------------------------------------------------------------ the sounds things make (posts and scenes that move)
def _noise(n, seed):
    return np.random.default_rng(seed).standard_normal(n)


def _paper(seed=4):
    n = int(0.28 * SR)
    t = np.arange(n) / n
    x = _noise(n, seed) - _lp(_noise(n, seed + 1), 1800)
    return x * np.sin(np.pi * t) ** 1.5 * (0.6 + 0.4 * np.sin(2 * np.pi * 13 * t)) * 0.16


def _tear(seed=5):
    n = int(0.5 * SR)
    t = np.arange(n) / n
    x = _noise(n, seed) - _lp(_noise(n, seed), 1200)
    return x * (0.35 + 0.65 * (np.random.default_rng(seed).random(n // 400 + 1).repeat(400)[:n])) * np.minimum(1, t * 8) * (1 - t) ** 0.6 * 0.2


def _stamp():
    n = int(0.22 * SR)
    t = np.arange(n) / SR
    return (np.sin(2 * np.pi * np.cumsum(150 * np.exp(-t * 26) + 48) / SR) * np.exp(-t * 20) * 0.75 + _lp(_noise(n, 6), 2400) * np.exp(-t * 70) * 0.5) * 0.85


def _write(seed=7):
    n = int(0.42 * SR)
    t = np.arange(n) / SR
    x = _lp(_noise(n, seed) - _lp(_noise(n, seed), 900), 5200)
    return x * np.clip(np.sin(2 * np.pi * 8.5 * t) + 0.35, 0, 1) * np.exp(-t * 2.4) * 0.12


def _type():
    out = np.zeros(int(0.42 * SR))
    for k in range(5):
        n = int(0.03 * SR)
        s = int((0.012 + k * 0.078) * SR)
        out[s:s + n] += _noise(n, 20 + k) * np.exp(-np.arange(n) / SR * 210) * 0.22
    return out


def _print():
    n = int(0.3 * SR)
    t = np.arange(n) / SR
    return (np.sign(np.sin(2 * np.pi * 92 * t)) * 0.05 + _lp(_noise(n, 9), 3600) * 0.09) * (np.sin(2 * np.pi * 14 * t) > -0.2) * np.minimum(1, (0.3 - t) * 18)


def _clack():
    n = int(0.08 * SR)
    t = np.arange(n) / SR
    return (_lp(_noise(n, 11), 3000) * np.exp(-t * 90) + np.sin(2 * np.pi * 420 * t) * np.exp(-t * 70) * 0.5) * 0.3


def _foley(kind):
    """Short, deterministic textures for concrete actions in the shot list."""
    t = np.arange(int(SR * 1.25)) / SR
    noise = _noise(len(t), 23)
    if kind == "pour":
        return (_lp(noise, 3400) - _lp(noise, 430)) * np.sin(np.pi*t/1.25)**2 * .11
    if kind == "steps":
        phase = t % .36
        return (_lp(noise, 850) + .22*np.sin(2*np.pi*93*t)) * np.exp(-phase*28) * .43
    return _lp(noise, 1850) * np.sin(np.pi*t/1.25)**2 * .075


def sfx(events: list[dict], duration: float, out: Path) -> Path:
    """[{t, kind}] -> one quiet track that sits over the music."""
    make = {"paper": _paper, "tear": _tear, "stamp": _stamp, "write": _write, "type": _type, "print": _print, "clack": _clack, "pop": pop, "whoosh": whoosh, "hit": hit, "boom": hit}
    gain = {"stamp": 0.8, "pop": 1.1, "paper": 1.0, "tear": 1.0, "write": 1.0, "type": 0.9, "print": 0.9, "clack": 1.0, "whoosh": 0.78, "hit": 0.85, "boom": 0.85}
    kit = {k: f() for k, f in make.items()}
    for kind in {"pour", "steps", "air"} & {e.get("kind") for e in events}:
        kit[kind] = _foley(kind)
        gain[kind] = .8
    mix = np.zeros(int((duration + 0.3) * SR))
    for e in events[:160]:
        sig = kit.get(e.get("kind"))
        at = int(float(e.get("t") or 0) * SR)
        if sig is None or at < 0 or at >= len(mix):
            continue
        end = min(len(mix), at + len(sig))
        mix[at:end] += sig[:end - at] * gain[e["kind"]]
    pcm = (np.clip(mix, -0.95, 0.95) * 32767).astype(np.int16)
    with wave.open(str(out), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return out
