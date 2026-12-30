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


def bed(duration: float, mood: str = "upbeat", seed: int = 7) -> np.ndarray:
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
        pad[s:e] += seg * env * 0.05
    pad = _lp(pad, 1400)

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
        arp[s:s + L] += np.sin(2 * np.pi * _hz(m) * t) * _env(L, 0.003, 0.12) * 0.07
        if k % 2 == 0:
            Lb = min(n - s, int(step16 * 2 * SR))
            tb = np.arange(Lb) / SR
            f = _hz(roots[idx] - 12)
            bass[s:s + Lb] += np.tanh(2.2 * np.sin(2 * np.pi * f * tb)) * _env(Lb, 0.005, 0.22) * 0.16

    # drums
    drums = np.zeros(n)
    for k in range(int(duration / beat) + 1):
        s = int(k * beat * SR)
        if s >= n:
            break
        L = min(n - s, int(0.3 * SR))
        t = np.arange(L) / SR
        f = 45 + 80 * np.exp(-t * 30)
        drums[s:s + L] += np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9) * 0.5          # kick
        if k % 2 == 1:
            Lc = min(n - s, int(0.18 * SR))
            drums[s:s + Lc] += rng.standard_normal(Lc) * np.exp(-np.arange(Lc) / SR * 28) * 0.13  # clap
        for off in (0.5,):
            sh = int((k + off) * beat * SR)
            Lh = min(n - sh, int(0.05 * SR)) if sh < n else 0
            if Lh > 0:
                hn = rng.standard_normal(Lh)
                hn = hn - np.convolve(hn, np.ones(8) / 8, "same")
                drums[sh:sh + Lh] += hn * np.exp(-np.arange(Lh) / SR * 90) * 0.08          # hat

    mix = pad + arp + bass + drums
    # gentle intro filter sweep and fade-out
    fade_in = np.minimum(1, np.arange(n) / (0.8 * SR))
    fade_out = np.minimum(1, (n - np.arange(n)) / (1.2 * SR))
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


def score(duration: float, cuts: list[float], pops: list[float], end_at: float, mood: str, out: Path) -> Path:
    mix = bed(duration, mood)
    def place(sig, at, gain=1.0):
        s = int(at * SR)
        if s >= len(mix) or s < 0:
            return
        e = min(len(mix), s + len(sig))
        mix[s:e, 0] += sig[:e - s] * gain
        mix[s:e, 1] += sig[:e - s] * gain
    for c in cuts:
        place(whoosh(), max(0, c - 0.22), 0.8)
    for p in pops:
        place(pop(), p, 0.7)
    place(riser(), max(0, end_at - 1.2), 0.8)
    peak = np.max(np.abs(mix)) or 1
    mix = np.clip(mix / peak * 0.7, -1, 1)
    pcm = (mix * 32767).astype(np.int16)
    with wave.open(str(out), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return out
