import wave, numpy as np, sys
with wave.open("raw-16k.wav") as w:
    a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
SR, HOP = 16000, 320  # 20 ms
rms = np.sqrt(np.convolve(a ** 2, np.ones(HOP) / HOP, mode="same")[::HOP])
db = 20 * np.log10(rms + 1e-6)
noise = np.percentile(db, 20); thr = noise + 14
speech = db > thr
def regions(t0, t1, min_gap=0.25):
    i0, i1 = int(t0 * SR / HOP), int(t1 * SR / HOP)
    out, start, quiet = [], None, 0
    for i in range(i0, i1):
        if speech[i]:
            if start is None: start = i
            quiet = 0
        elif start is not None:
            quiet += 1
            if quiet * HOP / SR >= min_gap:
                out.append((start * HOP / SR, (i - quiet + 1) * HOP / SR)); start, quiet = None, 0
    if start is not None: out.append((start * HOP / SR, i1 * HOP / SR))
    return [(round(s, 2), round(e, 2)) for s, e in out if e - s > 0.3]
print(f"noise floor {noise:.1f} dB, threshold {thr:.1f} dB")
for t0, t1 in [(25, 40), (80, 140), (295, 310), (325, 365), (405, 432), (605, 660), (790, 820)]:
    print(f"{t0}-{t1}s:", regions(t0, t1))
