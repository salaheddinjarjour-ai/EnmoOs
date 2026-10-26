# The Editor: every take of every script line in the raw clip, scored; the best one picked.
import json, re, difflib
SCRIPT = [
    "بتعرف شو أكبر فخ ممكن يقع فيه أي مشروع اليوم",
    "التركيز على اللايكات والمشاهدات بدل النتائج",
    "كتير مشاريع بتصرف وقت وجهد على محتوى حلو",
    "وتصاميم بتلفت النظر بس ما بتبيع",
    "الانتشار لحاله ما بيكبر المشروع",
    "والمشاهدات تلقائيا ما بتتحول لأرباح",
    "المشاريع اللي بتتطور بشكل حقيقي",
    "بتعرف انو السر مش بالترند",
    "السر بالتكامل",
    "لأن النجاح ما بيكون بالصدفة",
    "تواصل معنا وخلينا نكون شريكك في نمو الأعمال",
]
def norm(t):
    t = re.sub(r"[ً-ْـ]", "", t)
    t = re.sub(r"[أإآ]", "ا", t).replace("ة", "ه").replace("ى", "ي")
    return re.sub(r"[^ء-ي ]", "", t).strip()
words = []
for s in json.load(open("raw-16k.json", encoding="utf-8"))["segments"]:
    for w in s["words"]:
        if norm(w["w"]): words.append({**w, "n": norm(w["w"])})
results = []
for li, line in enumerate(SCRIPT):
    target = norm(line).split()
    k = len(target); cands = []
    for i in range(len(words)):
        for span in range(max(1, k - 2), k + 3):
            j = i + span
            if j > len(words): break
            chunk = words[i:j]
            if chunk[-1]["e"] - chunk[0]["s"] > k * 0.9 + 2: break  # too slow or a pause inside
            sim = difflib.SequenceMatcher(None, " ".join(target), " ".join(w["n"] for w in chunk)).ratio()
            if sim < 0.72: continue
            dur = chunk[-1]["e"] - chunk[0]["s"]
            conf = sum(w["p"] for w in chunk) / len(chunk)
            gaps = max([chunk[x + 1]["s"] - chunk[x]["e"] for x in range(len(chunk) - 1)] or [0])
            cands.append({"in": chunk[0]["s"], "out": chunk[-1]["e"], "sim": sim, "conf": conf, "dur": dur, "maxgap": gaps, "text": " ".join(w["w"] for w in chunk)})
    # one candidate per take: keep the best-matching window among overlapping ones
    cands.sort(key=lambda c: -c["sim"])
    takes = []
    for c in cands:
        if all(c["out"] <= t["in"] or c["in"] >= t["out"] for t in takes): takes.append(c)
    takes.sort(key=lambda c: c["in"])
    for n, t in enumerate(takes):
        pace = len(target) / max(t["dur"], 0.1)
        t["score"] = round(0.55 * t["sim"] + 0.3 * t["conf"] + 0.1 * min(1, pace / 3.2) - 0.15 * max(0, t["maxgap"] - 0.45) + 0.03 * n / max(1, len(takes) - 1), 3)
    best = max(takes, key=lambda t: t["score"]) if takes else None
    results.append({"line": line, "takes": takes, "best": best})
    print(f"\nL{li+1} {line}  ({len(takes)} takes)")
    for t in takes:
        mark = "  <== pick" if t is best else ""
        print(f"   {t['in']:7.2f}-{t['out']:7.2f}  sim {t['sim']:.2f} conf {t['conf']:.2f} dur {t['dur']:.2f}s gap {t['maxgap']:.2f}  score {t['score']}{mark}")
json.dump(results, open("takes.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
