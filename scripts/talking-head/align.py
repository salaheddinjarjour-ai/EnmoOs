# Finds where each line of the expected cut comes from in the raw clip (audio cross-correlation).
import json, wave
import numpy as np
def load(p):
    with wave.open(p) as w:
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
SR = 16000
raw, exp = load("raw-16k.wav"), load("expected1-16k.wav")
lines = json.load(open("expected1-16k.json", encoding="utf-8"))["segments"]
def norm(x):
    x = x - x.mean(); return x / (np.linalg.norm(x) + 1e-9)
n = 1 << int(np.ceil(np.log2(len(raw) + SR * 4)))
R = np.fft.rfft(raw, n)
# running energy of raw for normalisation
c2 = np.concatenate([[0], np.cumsum(raw.astype(np.float64) ** 2)])
out = []
for s in lines:
    a, b = int(s["start"] * SR), int(s["end"] * SR)
    seg = norm(exp[a:b]); L = len(seg)
    corr = np.fft.irfft(R * np.conj(np.fft.rfft(seg, n)), n)[: len(raw) - L]
    energy = np.sqrt(c2[L:len(raw)] - c2[: len(raw) - L])[: len(corr)] + 1e-9
    score = corr / energy
    i = int(np.argmax(score))
    out.append({"line": s["text"], "expected": [s["start"], s["end"]], "raw": [round(i / SR, 2), round((i + L) / SR, 2)], "match": round(float(score[i]), 3)})
    print(f"exp {s['start']:5.2f}-{s['end']:5.2f}  raw {i/SR:7.2f}-{(i+L)/SR:7.2f}  match {score[i]:.2f}  {s['text']}")
json.dump(out, open("editor-picks.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
