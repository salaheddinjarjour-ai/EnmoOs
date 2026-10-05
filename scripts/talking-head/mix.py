# The reel's soundtrack: the voice (from the edit), the music ducked under it, and the sound
# effects from the cue sheet. Levelled afterwards to -14 LUFS by ffmpeg's loudnorm.
# Usage: python mix.py voice.wav music.wav sfx_dir cues.json out.wav
import json, os, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import lfilter

voice_f, music_f, sfx_dir, cues_f, out = sys.argv[1:6]
SR = 48000


def load(path):
    sr, x = wavfile.read(path)
    assert sr == SR, (path, sr)
    x = x.astype(np.float32) / (32768.0 if x.dtype == np.int16 else 1.0)
    return np.stack([x, x], 1) if x.ndim == 1 else x


cues = json.load(open(cues_f))
n = int(round(cues["frames"] / cues["fps"] * SR))
voice = np.zeros((n, 2), np.float32)
v = load(voice_f)[:n]
voice[: len(v)] = v
music = np.zeros((n, 2), np.float32)
m = load(music_f)[:n]
music[: len(m)] = m

# Ducking: the music dips about 10 dB under the voice, quick to dip and slow to come back.
level = np.abs(voice).max(1)
window = int(0.03 * SR)
rms = np.sqrt(np.convolve(level**2, np.ones(window) / window, mode="same"))
speech = (rms > 0.02).astype(np.float32)
attack, release = np.exp(-1 / (0.04 * SR)), np.exp(-1 / (0.35 * SR))
env = np.zeros(n, np.float32)
e = 0.0
for i in range(0, n, 64):  # block-wise envelope follower (64-sample steps)
    target = speech[i]
    coef = attack if target > e else release
    e = target + (e - target) * coef**64
    env[i : i + 64] = e
duck = 1.0 - (1.0 - 10 ** (-11 / 20)) * env
MUSIC_GAIN = 0.28
# The intro's filtered pad is quiet by design; lift it so the tension reads under the hook. The
# end card has no voice: let the final hit and its tail carry.
t = np.arange(n) / SR
lift = np.interp(t, [0, 2.6, 2.83], [2.2, 2.2, 1.0]) * np.interp(t, [28.0, 28.2], [1.0, 1.6])
music *= (MUSIC_GAIN * duck * lift)[:, None]

sfx = np.zeros((n, 2), np.float32)
cache = {}
for c in cues["cues"]:
    if c["src"] not in cache:
        cache[c["src"]] = load(os.path.join(sfx_dir, c["src"]))
    s = cache[c["src"]] * c["gain"]
    i = int(round(c["at"] / cues["fps"] * SR))
    j = min(n, i + len(s))
    sfx[i:j] += s[: j - i]

mix = voice + music + sfx
peak = np.abs(mix).max()
if peak > 0.98:
    mix *= 0.98 / peak
wavfile.write(out, SR, (mix * 32767).astype(np.int16))
for name, x in [("voice", voice), ("music", music), ("sfx", sfx)]:
    wavfile.write(out.replace(".wav", f"-{name}.wav"), SR, (np.clip(x, -1, 1) * 32767).astype(np.int16))
print(f"mix {n / SR:.2f}s, peak before trim {peak:.2f}, {len(cues['cues'])} cues")
