# V4.1 B-roll: each insert cut to its frames, cropped to 9:16 at 30 fps, then matched shot by shot
# (exposure and colour cast measured on the used range, pulled to one warm-neutral target) so
# the inserts sit together. The likes shot gets keyed like/comment notifications over the phone.
# Runs in WSL (python3 + ffmpeg, no numpy).
import json, os, subprocess

S = os.environ.get("STOCK_DIR", os.path.expanduser("~/raw2reel/v4/stock"))
O = os.environ.get("BROLL_DIR", os.path.expanduser("~/raw2reel/v4/assets/broll41"))
os.makedirs(O, exist_ok=True)
CLIPS = [  # name, source, start s, frames (insert length + 8 spare), crop
    ("likes", "phonefeed.mp4", 2.0, 52, "null"),
    ("creator", "creator.mp4", 2.0, 41, "null"),
    ("designs", "lettering.mp4", 0.0, 52, "null"),
    ("reach", "analyticslap.mp4", 1.0, 45, "null"),
    ("chartdown", "chartdown.mp4", 0.0, 47, "null"),
    ("plan", "plan.mp4", 8.2, 36, "null"),  # a man drawing a rising curve under "Plan"
    ("team", "hijabteam.mp4", 0.8, 55, "null"),
]
TARGET_Y, WARM = 0.44, (1.03, 1.0, 0.95)  # mean luma, and the R:G:B balance of the mean


def stats(path, start, frames, crop):
    """Mean R, G, B (0-1) over the used range, from a 64x114 thumbnail of each frame."""
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-ss", str(start), "-i", path, "-frames:v", str(frames),
                          "-vf", f"{crop},scale=64:114,format=rgb24", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    n = len(raw) // 3
    r = sum(raw[0::3]) / n / 255; g = sum(raw[1::3]) / n / 255; b = sum(raw[2::3]) / n / 255
    return r, g, b


report = {}
for name, src, start, frames, crop in CLIPS:
    path = os.path.join(S, src)
    r, g, b = stats(path, start, frames, crop)
    y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    # channel gains that pull the mean to the warm-neutral balance at the same brightness...
    gains = [min(1.25, max(0.8, (y * w) / max(c, 1e-3))) for c, w in zip((r, g, b), WARM)]
    # ...and a gamma that moves the mean luma halfway to the target (keep each shot's character)
    gamma = min(1.35, max(0.8, (TARGET_Y / max(y, 1e-3)) ** 0.5))
    look = (f"colorchannelmixer=rr={gains[0]:.3f}:gg={gains[1]:.3f}:bb={gains[2]:.3f},"
            f"eq=gamma={gamma:.3f}:contrast=1.04:saturation=1.05,vignette=angle=PI/6")
    out = os.path.join(O, f"{name}.mp4")
    vf = f"{crop},fps=30,scale=1080:1920:flags=lanczos,setsar=1,{look}"
    if name == "likes":
        # the notifications: green keyed out, scaled to the width, over the upper half of the phone
        notif = os.path.join(S, "notifs.mp4")
        graph = (f"[0:v]{vf}[base];[1:v]fps=30,chromakey=0x00FF00:0.22:0.08,scale=1080:-2,format=yuva420p[n];"
                 f"[base][n]overlay=0:470:shortest=1[v]")
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-ss", str(start), "-i", path, "-ss", "0.6", "-i", notif,
                        "-frames:v", str(frames), "-filter_complex", graph, "-map", "[v]", "-an",
                        "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", out], check=True)
    else:
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-ss", str(start), "-i", path, "-frames:v", str(frames),
                        "-vf", vf, "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", out], check=True)
    r2, g2, b2 = stats(out, 0, frames, "null")
    report[name] = {"before": [round(r, 3), round(g, 3), round(b, 3)], "after": [round(r2, 3), round(g2, 3), round(b2, 3)], "gamma": round(gamma, 3)}
    print(f"{name:10s} mean RGB {r:.2f} {g:.2f} {b:.2f} -> {r2:.2f} {g2:.2f} {b2:.2f}  gamma {gamma:.2f}")
json.dump(report, open(os.path.join(O, "match.json"), "w"), indent=1)
