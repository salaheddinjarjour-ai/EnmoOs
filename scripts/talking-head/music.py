# An original music bed for the ENMO intro reel, synthesised from scratch (no samples, no licence).
# Upbeat A-minor pop at ~118 BPM, written to the edit: a filtered intro under the hook question, the
# first drop on the cut to "التركيز على اللايكات", a stop for the "ما بتبيع" stamp, a build under
# "بتعرف إنو السر مش بالترند", the second drop on "السر بالتكامل", and a final hit on the end card.
# Usage: python music.py out.wav [length_seconds]
import sys
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

SR = 48000
LENGTH = float(sys.argv[2]) if len(sys.argv) > 2 else 31.5
N = int(LENGTH * SR)
rng = np.random.default_rng(7)

DROP1 = 2.83
DROP2 = 21.13
BEAT = (DROP2 - DROP1) / 36  # 0.5083 s, 118 BPM; the end card lands on beat 50
STEP = BEAT / 4


def t_of(beat):
    return DROP1 + beat * BEAT


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def lp(x, f, order=2):
    return sosfilt(butter(order, f, "low", fs=SR, output="sos"), x)


def hp(x, f, order=2):
    return sosfilt(butter(order, f, "high", fs=SR, output="sos"), x)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], "band", fs=SR, output="sos"), x)


def place(bus, sig, at, gain=1.0):
    """Add a mono or stereo signal into a stereo bus at time `at` (s)."""
    i = int(round(at * SR))
    if i >= N:
        return
    if sig.ndim == 1:
        sig = np.stack([sig, sig], axis=1)
    j = min(N, i + len(sig))
    if i < 0:
        sig, i = sig[-i:], 0
    bus[i:j] += sig[: j - i] * gain


def saw(f, n, phase=0.0):
    ph = (phase + f * np.arange(n) / SR) % 1.0
    return 2 * ph - 1


def env_adsr(n, a, d, s, r, hold):
    """Attack, decay, sustain level, release (s); `hold` is the note length before release."""
    t = np.arange(n) / SR
    e = np.where(t < a, t / max(a, 1e-4), s + (1 - s) * np.exp(-(t - a) / max(d, 1e-4)))
    rel = np.clip(1 - (t - hold) / max(r, 1e-4), 0, 1)
    return e * np.where(t > hold, rel, 1)


# ── instruments ─────────────────────────────────────────────────────────────────────────────
def kick(gain=1.0):
    n = int(0.45 * SR)
    t = np.arange(n) / SR
    f = 46 + 110 * np.exp(-t / 0.028)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.22)
    click = hp(rng.standard_normal(n), 2500) * np.exp(-t / 0.004) * 0.35
    return np.tanh(1.6 * (body + click)) * gain


def clap():
    n = int(0.35 * SR)
    t = np.arange(n) / SR
    noise = bp(rng.standard_normal(n), 900, 4200)
    e = np.zeros(n)
    for k, off in enumerate((0.0, 0.011, 0.022)):
        i = int(off * SR)
        e[i:] += np.exp(-(t[: n - i]) / (0.008 if k < 2 else 0.12))
    tone = np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.05) * 0.25
    return (noise * e + tone) * 0.55


def snare(gain=1.0):
    n = int(0.2 * SR)
    t = np.arange(n) / SR
    noise = hp(rng.standard_normal(n), 1400) * np.exp(-t / 0.07)
    tone = np.sin(2 * np.pi * 200 * t) * np.exp(-t / 0.04)
    return (noise * 0.5 + tone * 0.4) * gain


def hat(open_=False, gain=1.0):
    n = int((0.22 if open_ else 0.05) * SR)
    t = np.arange(n) / SR
    x = hp(rng.standard_normal(n), 7500, 4) * np.exp(-t / (0.07 if open_ else 0.012))
    return x * 0.35 * gain


def pluck(note, length=0.32, bright=1.0):
    """Additive pluck: each harmonic decays faster than the one below, like a filter closing."""
    n = int(length * SR)
    t = np.arange(n) / SR
    f = midi(note)
    x = np.zeros(n)
    for k in range(1, 16):
        if f * k > 12000:
            break
        x += (1 / k) * np.sin(2 * np.pi * f * k * t + k) * np.exp(-t * (6 + 9 * k / bright))
    return x * np.minimum(1, t / 0.002) * 0.5


def bell(note, length=1.4):
    """FM bell: a bright attack that mellows."""
    n = int(length * SR)
    t = np.arange(n) / SR
    f = midi(note)
    index = 2.2 * np.exp(-t / 0.18)
    x = np.sin(2 * np.pi * f * t + index * np.sin(2 * np.pi * f * 3.5 * t))
    return x * np.exp(-t / 0.55) * np.minimum(1, t / 0.003) * 0.35


def pad_chord(notes, length, cutoff=2600):
    n = int(length * SR)
    out = np.zeros((n, 2))
    for note in notes:
        for side in (0, 1):
            for d in (-11, -4, 3, 10):  # cents, different per side for width
                cents = d + (2 if side else -2)
                out[:, side] += saw(midi(note) * 2 ** (cents / 1200), n, rng.random())
    out /= len(notes) * 4
    for side in (0, 1):
        out[:, side] = lp(out[:, side], cutoff, 2)
    e = env_adsr(n, 0.25, 0.6, 0.85, 0.35, length - 0.35)
    return out * e[:, None] * 0.6


def bass_note(note, length):
    n = int(length * SR)
    t = np.arange(n) / SR
    f = midi(note)
    sub = np.sin(2 * np.pi * f * t)
    # an octave-up saw, filtered, so the bass line still reads on a phone speaker
    upper = lp(saw(f * 2, n), 420, 2) * 0.45
    e = env_adsr(n, 0.008, 0.3, 0.8, 0.06, length - 0.06)
    return np.tanh(1.3 * (sub + upper)) * e * 0.55


# ── the arrangement ────────────────────────────────────────────────────────────────────────
drums = np.zeros((N, 2))
bass = np.zeros((N, 2))
pads = np.zeros((N, 2))
keys = np.zeros((N, 2))
fx = np.zeros((N, 2))
kicks = []  # kick times, for the sidechain pump

CHORDS = {  # pad voicing, bass root, arpeggio tones
    "Am": ([57, 60, 64, 69], 33, [69, 72, 76, 81]),
    "F": ([53, 57, 60, 65], 29, [65, 69, 72, 77]),
    "C": ([52, 55, 60, 64], 36, [67, 72, 76, 79]),
    "G": ([55, 59, 62, 67], 31, [67, 71, 74, 79]),
}
PROG = ["Am", "F", "C", "G"]

# Intro (0 → drop 1): the Am pad opening up, a soft tick on the beat, a reverse swell into the drop.
intro_pad = pad_chord(CHORDS["Am"][0], DROP1 + 0.4, cutoff=900)
sweep = np.linspace(0, 1, len(intro_pad)) ** 2
bright = pad_chord(CHORDS["Am"][0], DROP1 + 0.4, cutoff=3200)
place(pads, intro_pad * (1 - sweep[:, None]) + bright * sweep[:, None], 0.0, 0.9)
for b in range(-5, 0):
    place(drums, hat(False, 0.5), t_of(b))
    place(keys, pluck(81, 0.25, 0.6), t_of(b), 0.25)
swell_n = int(1.6 * SR)
swell = hp(rng.standard_normal(swell_n), 3000) * (np.linspace(0, 1, swell_n) ** 3) * 0.22
place(fx, swell, DROP1 - 1.6)


def section(b0, b1, style):
    for b in range(b0, b1):
        bar, beat_in_bar = divmod(b, 4)
        chord = PROG[bar % 4]
        voicing, root, arp = CHORDS[chord]
        tb = t_of(b)
        if beat_in_bar == 0:
            place(pads, pad_chord(voicing, 4 * BEAT + 0.3, 2400 if style == "A" else 3400), tb, 0.8)
        for s in range(4):  # 16th steps
            step = beat_in_bar * 4 + s
            ts = tb + s * STEP
            if style == "A":  # half-time groove
                if step in (0, 10):
                    place(drums, kick(), ts)
                    kicks.append(ts)
                if step == 8:
                    place(drums, clap(), ts)
                if s in (0, 2):
                    place(drums, hat(False, 0.9 if s == 2 else 0.6), ts)
                if s == 2 and beat_in_bar % 2 == 1:
                    place(drums, hat(True, 0.5), ts)
            else:  # four on the floor
                if s == 0:
                    place(drums, kick(1.05), ts)
                    kicks.append(ts)
                if s == 0 and beat_in_bar in (1, 3):
                    place(drums, clap(), ts, 1.1)
                if s == 2:
                    place(drums, hat(True, 0.7), ts)
                else:
                    place(drums, hat(False, 0.45), ts)
            # bass: root on 8ths, octave jump on the last 8th of the bar
            if s in (0, 2):
                note = root + (12 if step == 14 else 0)
                place(bass, bass_note(note, 2 * STEP - 0.01), ts)
            # arpeggio: 16ths (B) or 8ths (A)
            if style == "B" or s % 2 == 0:
                tone = arp[(step // (1 if style == "B" else 2)) % 4]
                place(keys, pluck(tone, 0.3, 1.2 if style == "B" else 0.8), ts, 0.32 if style == "B" else 0.26)


section(0, 16, "A")
# The stop under "بس ما بتبيع": only the pad, closed down.
place(pads, pad_chord(CHORDS["Am"][0], 2 * BEAT + 0.4, 700), t_of(16), 0.9)
section(18, 32, "A")
# The build (beats 32–35): snare roll speeding up, a riser, the pad opening; the kick drops out.
for b in range(32, 36):
    bar, beat_in_bar = divmod(b, 4)
    if beat_in_bar == 0:
        place(pads, pad_chord(CHORDS["G"][0], 4 * BEAT + 0.2, 1500), t_of(b), 0.8)
    if b < 35:
        place(drums, kick(0.9), t_of(b))
        kicks.append(t_of(b))
    div = {32: 2, 33: 4, 34: 4, 35: 8}[b]
    for k in range(div):
        ts = t_of(b) + k * BEAT / div
        place(drums, snare(0.35 + 0.65 * ((b - 32) * BEAT + k * BEAT / div) / (4 * BEAT)), ts)
    place(bass, bass_note(31, BEAT - 0.02), t_of(b))
riser_n = int(4 * BEAT * SR)
rt = np.linspace(0, 1, riser_n)
riser = np.zeros(riser_n)
noise = rng.standard_normal(riser_n)
block = 2048
zi = None
for i in range(0, riser_n, block):  # a band-pass sweeping up, block by block
    c = 400 + 7000 * rt[i] ** 2
    sos = butter(2, [c * 0.7, min(c * 1.4, 20000)], "band", fs=SR, output="sos")
    if zi is None:
        zi = np.zeros((sos.shape[0], 2))
    riser[i : i + block], zi = sosfilt(sos, noise[i : i + block], zi=zi)
riser *= rt**1.5 * 0.5
tone_f = 220 * 2 ** (rt * 2)
riser += np.sin(2 * np.pi * np.cumsum(tone_f) / SR) * rt**2 * 0.12
place(fx, riser, t_of(32))

# Drop 2 (beats 36–49): four on the floor, a 16th arpeggio and a bell motif.
section(36, 50, "B")
MOTIF = [  # (beat offset in the bar, midi note)
    (0, 76), (1, 72), (2, 69), (3.5, 72),
    (0, 77), (1, 76), (2, 72), (3, 69),
    (0, 79), (1, 76), (2, 72), (3.5, 76),
    (0, 74), (1, 71), (2, 67), (3, 71),
]
for bar in range(3):  # bars at beats 36, 40, 44 (the end card cuts the 4th)
    for off, note in MOTIF[(bar % 4) * 4 : (bar % 4) * 4 + 4]:
        place(keys, bell(note), t_of(36 + bar * 4 + off), 0.5)
# Into the end card: a short swell, then the final hit on beat 50 with the Am chord ringing out.
place(fx, swell[-int(0.9 * SR) :], t_of(50) - 0.9, 1.2)
end = t_of(50)
place(drums, kick(1.2), end)
kicks.append(end)
crash_n = int(2.6 * SR)
ct = np.arange(crash_n) / SR
crash = hp(rng.standard_normal(crash_n), 4500) * np.exp(-ct / 0.9) * 0.3
place(fx, crash, end)
tail = LENGTH - end
place(pads, pad_chord(CHORDS["Am"][0] + [76], tail, 3000) * np.linspace(1, 0, int(tail * SR))[:, None] ** 1.5, end, 1.0)
place(bass, bass_note(33, 1.6) * np.exp(-np.arange(int(1.6 * SR)) / SR / 0.8), end, 1.0)
for k, note in enumerate([69, 72, 76, 81]):
    place(keys, bell(note, 2.4), end + k * 0.06, 0.4)

# ── mix ─────────────────────────────────────────────────────────────────────────────────────
# Sidechain pump: the pad and the bass dip under every kick.
pump = np.ones(N)
for k in kicks:
    i = int(k * SR)
    n = min(N - i, int(0.3 * SR))
    if n > 0:
        pump[i : i + n] = np.minimum(pump[i : i + n], 1 - 0.55 * np.exp(-np.arange(n) / SR / 0.09))
pads *= pump[:, None]
bass *= (0.4 + 0.6 * pump)[:, None]


def reverb(x, seconds=2.0, decay=0.45, mix=0.3):
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = np.stack([lp(rng.standard_normal(n), 6000) * np.exp(-t / decay) for _ in (0, 1)], axis=1)
    ir[: int(0.012 * SR)] = 0  # pre-delay
    ir /= np.sqrt((ir**2).sum(axis=0))
    wet = np.stack([fftconvolve(x[:, c], ir[:, c])[:N] for c in (0, 1)], axis=1)
    return x + wet * mix


pads = reverb(pads, 2.4, 0.6, 0.35)
keys = reverb(keys, 2.0, 0.45, 0.4)
drums = drums + reverb(drums * 0.25, 1.2, 0.25, 1.0) - drums * 0.25
fx = reverb(fx, 2.0, 0.5, 0.3)
mix = drums * 0.9 + bass * 0.85 + pads * 0.55 + keys * 0.7 + fx * 0.8
mix = hp(mix.T, 28).T

# Glue compression, then a soft limiter.
env = np.abs(mix).max(axis=1)
coef = np.exp(-1 / (0.08 * SR))
from scipy.signal import lfilter

level = lfilter([1 - coef], [1, -coef], env)
thr = 0.35
gain = np.where(level > thr, (thr + (level - thr) / 2.5) / np.maximum(level, 1e-9), 1.0)
mix *= gain[:, None]
mix = np.tanh(mix * 1.4) / np.tanh(1.4)
mix /= np.abs(mix).max() / 0.89
fade = int(0.02 * SR)
mix[:fade] *= np.linspace(0, 1, fade)[:, None]

from scipy.io import wavfile

wavfile.write(sys.argv[1], SR, (mix * 32767).astype(np.int16))
print(f"music {LENGTH}s, {60 / BEAT:.2f} BPM, end hit at {end:.3f}s, {len(kicks)} kicks")
