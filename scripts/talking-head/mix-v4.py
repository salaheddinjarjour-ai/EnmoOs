# V4 soundtrack, one per music option: the voice, a stock track back-timed so its final hit lands
# on the end card (faded in at the start, ducked about 11 dB under the voice), and the few cues.
# Levelled afterwards to -14 LUFS by ffmpeg's loudnorm.
# Usage: python mix-v4.py voice.wav audio_dir cues-v4.json out_prefix
import json, os, sys
import numpy as np
from scipy.io import wavfile

voice_f, adir, cues_f, prefix = sys.argv[1:5]
SR = 48000


def load(path):
    sr, x = wavfile.read(path)
    assert sr == SR, (path, sr)
    x = x.astype(np.float32) / (32768.0 if x.dtype == np.int16 else 1.0)
    return np.stack([x, x], 1) if x.ndim == 1 else x


spec = json.load(open(cues_f, encoding="utf-8"))
fps = spec["fps"]
n = int(round(spec["frames"] / fps * SR))
t = np.arange(n) / SR
end_t = spec["end"] / fps
voice = np.zeros((n, 2), np.float32)
v = load(voice_f)[:n]
voice[: len(v)] = v

# Ducking envelope from the voice.
level = np.abs(voice).max(1)
w = int(0.03 * SR)
rms = np.sqrt(np.convolve(level**2, np.ones(w) / w, mode="same"))
speech = (rms > 0.02).astype(np.float32)
attack, release = np.exp(-1 / (0.04 * SR)), np.exp(-1 / (0.35 * SR))
env = np.zeros(n, np.float32)
e = 0.0
for i in range(0, n, 64):
    target = speech[i]
    e = target + (e - target) * (attack if target > e else release) ** 64
    env[i : i + 64] = e
duck = 1.0 - (1.0 - 10 ** (-11 / 20)) * env

sfx = np.zeros((n, 2), np.float32)
for c in spec["cues"]:
    s = load(os.path.join(adir, c["src"])) * c["gain"]
    i = int(round(c["at"] / fps * SR))
    j = min(n, i + len(s))
    sfx[i:j] += s[: j - i]

for key, m in spec["music"].items():
    track = load(os.path.join(adir, m["file"]))
    offset = m["hit"] - end_t  # track time at video time 0
    i0 = int(round(offset * SR))
    music = track[i0 : i0 + n]
    if len(music) < n:
        music = np.concatenate([music, np.zeros((n - len(music), 2), np.float32)])
    music = music * 10 ** ((-10.0 - m["lufs"]) / 20)  # all three to about -10 LUFS before mixing
    fade = np.clip(t / 0.4, 0, 1) * np.interp(t, [end_t - 0.2, end_t], [1.0, 1.35])
    music *= (0.3 * duck * fade)[:, None]
    mix = voice + music + sfx
    peak = np.abs(mix).max()
    if peak > 0.98:
        mix *= 0.98 / peak
    out = f"{prefix}-{key}.wav"
    wavfile.write(out, SR, (mix * 32767).astype(np.int16))
    print(f"{out}: track from {offset:.2f}s, peak before trim {peak:.2f}")
