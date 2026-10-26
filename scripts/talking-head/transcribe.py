# Arabic speech to text with word timings (faster-whisper "medium", CPU int8). Writes <name>.json.
import json, sys, time, wave
import numpy as np
from faster_whisper import WhisperModel
model = WhisperModel("medium", device="cpu", compute_type="int8", cpu_threads=14)
for path in sys.argv[1:]:
    t0 = time.time()
    with wave.open(path) as w:
        audio = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    segments, info = model.transcribe(audio, language="ar", beam_size=5, word_timestamps=True,
                                      vad_filter=True, condition_on_previous_text=False)
    out = []
    for s in segments:
        out.append({"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip(),
                    "words": [{"w": w.word.strip(), "s": round(w.start, 2), "e": round(w.end, 2), "p": round(w.probability, 2)} for w in (s.words or [])]})
        print(f"{s.start:7.2f}-{s.end:7.2f} {s.text.strip()}", flush=True)
    json.dump({"duration": info.duration, "segments": out}, open(path.rsplit(".", 1)[0] + ".json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"done {path} in {time.time() - t0:.0f}s", flush=True)
