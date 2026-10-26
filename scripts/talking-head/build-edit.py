# Cuts the chosen takes from the raw clip into one 1080x1920 30 fps edit with its sound.
# One 4K decoder at a time (WSL has 7 GB), then the small clips are joined and the sound levelled.
# Usage (in WSL): python3 build-edit.py edl.json out.mp4
import json, os, subprocess, sys
edl, out = sys.argv[1], sys.argv[2]
RAW = "/mnt/d/Downloads/Enmo_Raw_Input/C2071.MP4"
work = os.path.join(os.path.dirname(out), "takes"); os.makedirs(work, exist_ok=True)
takes = json.load(open(edl, encoding="utf-8"))["takes"]
clips = []
for i, t in enumerate(takes):
    d = t["out"] - t["in"]; clip = os.path.join(work, f"take{i}.mov")
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-threads", "8", "-ss", f"{t['in']:.3f}", "-t", f"{d:.3f}", "-i", RAW,
        "-vf", "scale=1080:1920:flags=lanczos,fps=30,setsar=1",
        "-af", f"aresample=48000,afade=t=in:d=0.02,afade=t=out:st={max(0, d - 0.03):.3f}:d=0.03",
        "-c:v", "prores_ks", "-profile:v", "2", "-c:a", "pcm_s16le", clip], check=True)
    clips.append(clip); print(f"take {i}: {t['in']:.2f}-{t['out']:.2f} ({d:.2f}s)", flush=True)
inputs = sum((["-i", c] for c in clips), [])
streams = "".join(f"[{i}:v][{i}:a]" for i in range(len(clips)))
graph = f"{streams}concat=n={len(clips)}:v=1:a=1[v][a];[a]loudnorm=I=-14:TP=-1.5:LRA=7,aresample=48000[an]"
subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", *inputs, "-filter_complex", graph, "-map", "[v]", "-map", "[an]",
    "-c:v", "libx264", "-preset", "medium", "-crf", "14", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k",
    "-movflags", "+faststart", out], check=True)
print("edit:", out, "takes:", len(takes), "length:", round(sum(t["out"] - t["in"] for t in takes), 2), "s")
