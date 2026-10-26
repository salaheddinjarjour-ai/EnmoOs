# The speaker's matte (alpha) for every frame of the edit, with Robust Video Matting (ONNX, CPU),
# plus his colour with the curtain's spill removed at the edges (RVM's foreground estimate where the
# matte is soft, the original pixels inside), so a darker background leaves no light outline.
# The recurrent state is reset at each cut so one take's matte never ghosts into the next.
# Usage: python matte.py edit.mp4 edl.json rvm_mobilenetv3_fp32.onnx mask.mkv subject.mkv
import json, sys, time
import av, numpy as np, onnxruntime as ort

src, edl, model, out, subject_out = sys.argv[1:6]
FPS = 30
takes = json.load(open(edl, encoding="utf-8"))["takes"]
cuts, t = set(), 0.0
for take in takes:
    cuts.add(int(round(t * FPS)))
    t += take["out"] - take["in"]

sess = ort.InferenceSession(model, providers=["CPUExecutionProvider"])
zero = np.zeros([1, 1, 1, 1], dtype=np.float32)
dsr = np.array([0.25], dtype=np.float32)

inp = av.open(src)
vin = inp.streams.video[0]
outc = av.open(out, "w")
vout = outc.add_stream("ffv1", rate=FPS)
vout.width, vout.height, vout.pix_fmt = vin.width, vin.height, "gray"
subc = av.open(subject_out, "w")
sout = subc.add_stream("libx264", rate=FPS, options={"crf": "8", "preset": "fast"})
sout.width, sout.height, sout.pix_fmt = vin.width, vin.height, "yuv444p"

rec = [zero] * 4
start = time.time()
for i, frame in enumerate(inp.decode(vin)):
    if i in cuts:
        rec = [zero] * 4
    rgb = frame.to_ndarray(format="rgb24").astype(np.float32) / 255.0
    x = rgb.transpose(2, 0, 1)[None]
    fgr, pha, *rec = sess.run(None, {"src": x, "r1i": rec[0], "r2i": rec[1], "r3i": rec[2], "r4i": rec[3], "downsample_ratio": dsr})
    alpha = np.clip(pha[0, 0], 0, 1)
    w = np.clip((alpha - 0.85) / 0.13, 0, 1)[..., None]
    col = rgb * w + fgr[0].transpose(1, 2, 0) * (1 - w)
    a = (alpha * 255).astype(np.uint8)
    for packet in vout.encode(av.VideoFrame.from_ndarray(a, format="gray")):
        outc.mux(packet)
    c = (np.clip(col, 0, 1) * 255).astype(np.uint8)
    for packet in sout.encode(av.VideoFrame.from_ndarray(c, format="rgb24")):
        subc.mux(packet)
    if i % 120 == 0:
        print(f"frame {i} {time.time() - start:.0f}s", flush=True)
for packet in vout.encode():
    outc.mux(packet)
for packet in sout.encode():
    subc.mux(packet)
outc.close()
subc.close()
print("done", i + 1, "frames", f"{time.time() - start:.0f}s", "cuts", sorted(cuts))
