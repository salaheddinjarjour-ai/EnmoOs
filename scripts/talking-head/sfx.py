# Sound effects for the ENMO intro reel, synthesised from scratch (48 kHz stereo WAVs).
# Each file's "hit point" (where it lines up with the picture) is printed, so the cue sheet can
# place it: a whoosh peaks in its middle, a riser at its end, everything else at its start.
# Usage: python sfx.py out_dir
import os, sys
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile

SR = 48000
rng = np.random.default_rng(11)
out = sys.argv[1]
os.makedirs(out, exist_ok=True)


def sweep_bp(noise, centers, q=1.6, block=1024):
    y = np.zeros_like(noise)
    zi = None
    for i in range(0, len(noise), block):
        c = float(centers[min(i, len(centers) - 1)])
        lo, hi = c / q, min(c * q, 21000)
        sos = butter(2, [lo, hi], "band", fs=SR, output="sos")
        if zi is None:
            zi = np.zeros((sos.shape[0], 2))
        y[i : i + block], zi = sosfilt(sos, noise[i : i + block], zi=zi)
    return y


def lp(x, f):
    return sosfilt(butter(2, f, "low", fs=SR, output="sos"), x)


def hp(x, f):
    return sosfilt(butter(2, f, "high", fs=SR, output="sos"), x)


def verb(x, seconds=1.2, decay=0.3, mix=0.35):
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = lp(rng.standard_normal(n), 7000) * np.exp(-t / decay)
    ir[: int(0.01 * SR)] = 0
    ir /= np.sqrt((ir**2).sum())
    wet = fftconvolve(x, ir)
    return np.concatenate([x, np.zeros(len(wet) - len(x))]) * (1 - mix) + wet * mix * 1.5


def stereo(x, pan=None):
    """pan: array from -1 (left) to 1 (right) over time, or None for centre."""
    if pan is None:
        return np.stack([x, x], 1)
    a = (pan + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], 1) * np.sqrt(2)


def save(name, x, hit):
    if x.ndim == 1:
        x = stereo(x)
    x = x / max(1e-9, np.abs(x).max()) * 0.95
    wavfile.write(os.path.join(out, name), SR, (x * 32767).astype(np.int16))
    print(f"{name:14s} {len(x) / SR:4.2f}s  hit at {hit:.2f}s")


def whoosh(length, peak, lo, hi, pan_from, pan_to, body=0.4):
    n = int(length * SR)
    t = np.arange(n) / SR
    shape = np.where(t < peak, (t / peak) ** 2.2, np.exp(-(t - peak) / (0.28 * (length - peak))))
    centers = lo + (hi - lo) * np.where(t < peak, t / peak, 1 - 0.6 * (t - peak) / (length - peak))
    air = sweep_bp(rng.standard_normal(n), centers, 1.5)
    low = lp(rng.standard_normal(n), 220) * body
    x = (air + low) * shape
    return stereo(x, np.linspace(pan_from, pan_to, n))


# Transitions: a full whoosh (peak at 0.32 s), a fast one for quick zooms (peak at 0.16 s).
save("whoosh.wav", whoosh(0.75, 0.32, 350, 4200, -0.7, 0.7), 0.32)
save("whoosh-fast.wav", whoosh(0.4, 0.16, 900, 6500, 0.6, -0.6, 0.15), 0.16)

# A reverse swell that ends on the cut (into a full-screen scene).
n = int(0.6 * SR)
t = np.arange(n) / SR
sw = sweep_bp(rng.standard_normal(n), 500 + 6000 * (t / t[-1]) ** 2, 1.4) * (t / t[-1]) ** 3
sw[-int(0.01 * SR) :] *= np.linspace(1, 0, int(0.01 * SR))
save("swell.wav", stereo(sw), 0.6)

# Impact: a sub drop, a crack and a tail.
n = int(0.9 * SR)
t = np.arange(n) / SR
f = 32 + 70 * np.exp(-t / 0.08)
sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.35)
crack = hp(rng.standard_normal(n), 1800) * np.exp(-t / 0.03) * 0.6
save("impact.wav", verb(np.tanh(1.8 * (sub + crack)), 1.4, 0.35, 0.3), 0.0)

# A softer thump for a word that lands (with the shake).
n = int(0.45 * SR)
t = np.arange(n) / SR
f = 48 + 90 * np.exp(-t / 0.04)
thump = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.16)
thump += lp(rng.standard_normal(n), 900) * np.exp(-t / 0.02) * 0.4
save("thump.wav", verb(np.tanh(1.5 * thump), 0.6, 0.15, 0.2), 0.0)

# Pop: a bubbly blip for an icon or a caption key word.
n = int(0.12 * SR)
t = np.arange(n) / SR
f = 520 + 900 * np.exp(-t / 0.012)
pop = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.035) * np.minimum(1, t / 0.0015)
pop += hp(rng.standard_normal(n), 4000) * np.exp(-t / 0.002) * 0.3
save("pop.wav", pop, 0.0)

# Tick: a counter rolling.
n = int(0.03 * SR)
t = np.arange(n) / SR
tick = (np.sin(2 * np.pi * 2600 * t) + hp(rng.standard_normal(n), 3000) * 0.5) * np.exp(-t / 0.004)
save("tick.wav", tick, 0.0)

# Coin: a bright two-note ding.
n = int(0.9 * SR)
t = np.arange(n) / SR


def ding(freq, at):
    tt = np.clip(t - at, 0, None)
    x = np.sin(2 * np.pi * freq * tt + 1.6 * np.exp(-tt / 0.08) * np.sin(2 * np.pi * freq * 2.76 * tt))
    return np.where(t >= at, x * np.exp(-tt / 0.22), 0)


save("coin.wav", verb(ding(1976, 0.0) * 0.6 + ding(2637, 0.07) * 0.6, 0.6, 0.2, 0.25), 0.0)

# Stamp: a low thud and a paper slap.
n = int(0.4 * SR)
t = np.arange(n) / SR
thud = np.sin(2 * np.pi * np.cumsum(70 + 60 * np.exp(-t / 0.02)) / SR) * np.exp(-t / 0.09)
slap = sosfilt(butter(2, [700, 5000], "band", fs=SR, output="sos"), rng.standard_normal(n)) * np.exp(-t / 0.025)
save("stamp.wav", verb(np.tanh(1.6 * (thud + slap * 0.9)), 0.5, 0.12, 0.18), 0.0)

# Marker: a quick pen stroke (the line through "الترند").
n = int(0.32 * SR)
t = np.arange(n) / SR
scr = sweep_bp(rng.standard_normal(n), 2200 + 1200 * np.sin(2 * np.pi * 9 * t), 1.3)
scr *= np.minimum(1, t / 0.02) * np.minimum(1, (t[-1] - t) / 0.04) * (0.7 + 0.3 * np.sin(2 * np.pi * 23 * t))
save("marker.wav", scr, 0.0)

# Shimmer: the logo's sting, an airy swell with a bell arpeggio.
n = int(1.8 * SR)
t = np.arange(n) / SR
air = sweep_bp(rng.standard_normal(n), 6000 + 3000 * t / t[-1], 1.5) * np.minimum(1, t / 0.25) * np.exp(-t / 0.7) * 0.5
tt = t
bells = np.zeros(n)
for fr, at in [(1319, 0.0), (1760, 0.06), (2093, 0.12), (2637, 0.18)]:
    d = np.clip(tt - at, 0, None)
    bells += np.where(tt >= at, np.sin(2 * np.pi * fr * d + 1.2 * np.exp(-d / 0.1) * np.sin(2 * np.pi * fr * 3.5 * d)) * np.exp(-d / 0.5), 0) * 0.3
save("shimmer.wav", verb(air + bells, 1.6, 0.5, 0.4), 0.0)

# Riser: noise and a tone climbing for 1.5 s, ending on the hit.
n = int(1.5 * SR)
t = np.arange(n) / SR
r = t / t[-1]
rise = sweep_bp(rng.standard_normal(n), 300 + 8000 * r**2, 1.4) * r**2
rise += np.sin(2 * np.pi * np.cumsum(180 * 2 ** (2.5 * r)) / SR) * r**2.5 * 0.25
save("riser.wav", stereo(rise, np.sin(2 * np.pi * 1.5 * t) * 0.4), 1.5)

# Flash: a bright, short "camera" burst for a light-leak transition.
n = int(0.5 * SR)
t = np.arange(n) / SR
fl = hp(rng.standard_normal(n), 5000) * np.exp(-t / 0.08) * 0.6 + np.sin(2 * np.pi * 3400 * t) * np.exp(-t / 0.03) * 0.15
save("flash.wav", verb(fl, 0.6, 0.18, 0.3), 0.0)
