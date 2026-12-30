"""Original score for the film (numpy synthesis, no samples): warm pads, a soft piano-like arpeggio, sub bass,
a gentle pulse in the product section, swells into scene changes and impacts on the two logo reveals."""
import json
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).parent
TL = json.loads((HERE / "build" / "timeline.json").read_text(encoding="utf-8"))
SR = 44100
N = int((TL["total"] + 1.5) * SR)
SC = {s["name"]: s for s in TL["scenes"]}
L = [l["start"] for l in TL["lines"]]
rng = np.random.default_rng(7)
BEAT = 60 / 96


def hz(m): return 440 * 2 ** ((m - 69) / 12)


def lowpass(x, cut):
    X = np.fft.rfft(x, axis=0)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    g = 1 / np.sqrt(1 + (f / cut) ** 4)
    return np.fft.irfft(X * (g[:, None] if x.ndim > 1 else g), n=len(x), axis=0)


def env_curve(points):
    """piecewise-linear automation over the whole film: [(t, v), ...]"""
    t = np.arange(N) / SR
    xs, ys = zip(*points)
    return np.interp(t, xs, ys)


def place(bus, sig, t):
    i = int(t * SR)
    if i >= N: return
    j = min(N, i + len(sig))
    bus[i:j] += sig[: j - i]


# chords (MIDI): Fmaj9, Am7, Cmaj7/E, G6sus - two bars each
CHORDS = [[53, 57, 60, 64, 67], [57, 60, 64, 67, 71], [52, 55, 60, 64, 71], [55, 60, 62, 64, 69]]
BAR = BEAT * 4
chord_at = lambda t: CHORDS[int(t // (BAR * 2)) % 4]

# ---------------------------------------------------------------- pads
pad = np.zeros((N, 2))
for k in range(int(TL["total"] / (BAR * 2)) + 2):
    t0, ch = k * BAR * 2, CHORDS[k % 4]
    n = int((BAR * 2 + 2.0) * SR)
    tt = np.arange(n) / SR
    e = np.minimum(1, tt / 1.2) * np.minimum(1, np.maximum(0, (BAR * 2 + 2.0 - tt) / 2.0))
    for m in ch:
        for side, det in ((0, -0.08), (1, 0.08)):
            f = hz(m) * 2 ** (det / 12)
            ph = 2 * np.pi * f * tt + rng.uniform(0, 6)
            saw = sum(np.sin(ph * h) / h for h in range(1, 7))
            sig = saw * e * 0.05
            i = int(t0 * SR); j = min(N, i + n)
            if i < N: pad[i:j, side] += sig[: j - i]
pad = lowpass(pad, 1400)

# ---------------------------------------------------------------- arpeggio (soft piano-ish)
arp = np.zeros((N, 2))
def pluck(f, dur=1.6, vel=1.0):
    n = int(dur * SR); tt = np.arange(n) / SR
    s = (np.sin(2 * np.pi * f * tt) + .35 * np.sin(4 * np.pi * f * tt) * np.exp(-tt * 6) + .12 * np.sin(6 * np.pi * f * tt) * np.exp(-tt * 9))
    return s * np.exp(-tt * 2.6) * np.minimum(1, tt / .004) * vel
start_arp, stop_arp = SC["logo"]["start"] + 1.0, SC["end"]["start"] + 3.5
t, k = start_arp, 0
pattern = [0, 2, 4, 3, 1, 4, 2, 3]
while t < stop_arp:
    ch = chord_at(t); m = ch[pattern[k % 8] % len(ch)] + 12
    v = 0.16 * (1.0 if k % 4 == 0 else .7) * (0.6 if t < SC["brief"]["start"] else 1)
    s = pluck(hz(m), vel=v)
    pan = .5 + .3 * np.sin(k * 1.7)
    place(arp[:, 0], s * (1 - pan), t); place(arp[:, 1], s * pan, t)
    t += BEAT / 2; k += 1

# ---------------------------------------------------------------- sub bass (from the brief on)
bass = np.zeros(N)
t = SC["brief"]["start"]
while t < SC["end"]["start"] + 4:
    root = chord_at(t)[0] - 12
    n = int(BAR * SR); tt = np.arange(n) / SR
    s = np.sin(2 * np.pi * hz(root) * tt) * np.minimum(1, tt / .05) * np.minimum(1, (BAR - tt) / .2) * .2
    place(bass, s, t); t += BAR

# ---------------------------------------------------------------- pulse (product section)
drums = np.zeros(N)
def kick():
    n = int(.45 * SR); tt = np.arange(n) / SR
    f = 50 + 90 * np.exp(-tt * 28)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 7) * .55
def shaker():
    n = int(.09 * SR); tt = np.arange(n) / SR
    return np.diff(rng.normal(0, 1, n + 1)) * np.exp(-tt * 45) * .05
p0, p1 = SC["make"]["start"], SC["download"]["end"]
t = p0
while t < p1:
    if not (SC["learn"]["start"] - .2 < t < SC["learn"]["start"] + 1.0):
        place(drums, kick(), t)
    place(drums, shaker(), t + BEAT / 2)
    t += BEAT

# ---------------------------------------------------------------- transitions: swells, whooshes, impacts
fx = np.zeros(N)
def swell(dur=1.6):
    n = int(dur * SR); tt = np.arange(n) / SR
    s = rng.normal(0, 1, n) * (tt / dur) ** 2.5 * .12
    return lowpass(s, 2500)
def whoosh(dur=.8):
    n = int(dur * SR); tt = np.arange(n) / SR
    return lowpass(rng.normal(0, 1, n), 1800) * np.sin(np.pi * tt / dur) ** 2 * .1
def impact():
    n = int(3.5 * SR); tt = np.arange(n) / SR
    boom = np.sin(2 * np.pi * (38 + 40 * np.exp(-tt * 6)) * tt) * np.exp(-tt * 1.6) * .7
    air = lowpass(rng.normal(0, 1, n), 3000) * np.exp(-tt * 3) * .12
    return boom + air
for name, s in SC.items():
    if name in ("open",): continue
    place(fx, whoosh(), s["start"] - .35)
place(fx, swell(2.2), L[2] - 2.2)
place(fx, impact(), L[2] - .05)
place(fx, swell(2.0), L[12] - 2.0)
place(fx, impact(), L[12] - .05)

# ---------------------------------------------------------------- mix
pad_lvl = env_curve([(0, 0), (1.5, .55), (L[2] - .2, .7), (L[2], 1), (SC["make"]["start"], .85), (SC["lang"]["start"], .9), (L[12], 1.1), (TL["total"] - 1, .9), (TL["total"] + 1.5, 0)])
mix = pad * pad_lvl[:, None] + arp + (bass + drums + fx)[:, None]
# reverb: convolve with a 2.6 s decaying stereo noise tail
ir_n = int(2.6 * SR); it = np.arange(ir_n) / SR
ir = rng.normal(0, 1, (ir_n, 2)) * np.exp(-it * 2.4)[:, None]
ir = lowpass(ir, 5000); ir /= np.abs(ir).sum(0) / 6
size = 1 << int(np.ceil(np.log2(N + ir_n)))
wet_src = arp + (fx * .7)[:, None] + pad * .3
wet = np.fft.irfft(np.fft.rfft(wet_src, size, axis=0) * np.fft.rfft(ir, size, axis=0), size, axis=0)[:N] * .22
mix = mix + wet
mix *= env_curve([(0, 1), (TL["total"] - .6, 1), (TL["total"] + 1.2, 0)])[:, None]
mix = np.tanh(mix * 1.2) / 1.2
mix /= np.abs(mix).max() * 1.12
out = HERE / "build" / "score.wav"
with wave.open(str(out), "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((mix * 32767).astype("<i2").tobytes())
print("score", out, round(N / SR, 1), "s")
