# The Editor's cut list and the Visual Director's motion plan for EnmoTalkingHead, from the takes.
import json
FPS = 30
# Takes: raw in/out, and the script lines inside each with their spoken span (raw seconds).
TAKES = [
    {"in": 33.28, "out": 36.12, "lines": [("بتعرف شو أكبر فخ ممكن يقع فيه أي مشروع اليوم؟", 33.38, 36.02)]},
    {"in": 108.18, "out": 111.30, "lines": [("التركيز على اللايكات والمشاهدات بدل النتائج", 108.28, 111.18)]},
    {"in": 301.48, "out": 307.34, "lines": [("كتير مشاريع بتصرف وقت وجهد على محتوى حلو", 301.58, 304.78), ("وتصاميم بتلفت النظر بس ما بتبيع", 304.84, 307.22)]},
    {"in": 425.14, "out": 430.26, "lines": [("الانتشار لحاله ما بيكبّر المشروع", 425.24, 427.62), ("والمشاهدات تلقائياً ما بتتحول لأرباح", 427.66, 430.14)]},
    {"in": 648.92, "out": 654.68, "lines": [("المشاريع اللي بتتطور بشكل حقيقي", 649.02, 651.04), ("بتعرف إنو السر مش بالترند", 651.08, 653.10), ("السر بالتكامل", 653.14, 654.56)]},
    {"in": 811.14, "out": 818.40, "lines": [("لأن النجاح ما بيكون بالصدفة", 811.24, 813.00), ("تواصل معنا وخلّينا نكون شريكك في نمو الأعمال", 813.30, 816.28)]},
]
# Raw word timings, to place each caption word where it is spoken.
raw_words = [w for s in json.load(open("raw-16k.json", encoding="utf-8"))["segments"] for w in s["words"]]
f = lambda sec: int(round(sec * FPS))
edl, cuts, words, caption_lines, line_spans = [], [], [], [], []
t = 0.0
zooms = [1.0, 1.12]
for k, take in enumerate(TAKES):
    edl.append({"in": take["in"], "out": take["out"]})
    offset = t - take["in"]
    for li, (text, s, e) in enumerate(take["lines"]):
        # punch in (or out) at every new line: on the cut, or mid-take as a digital push
        cuts.append({"from": f(s + offset if li else t), "zoom": zooms[(len(cuts)) % 2]})
        script = text.replace("؟", "").split()
        spoken = [w for w in raw_words if s - 0.15 <= w["s"] and w["e"] <= e + 0.25]
        if len(spoken) == len(script):
            spans = [(w["s"], w["e"]) for w in spoken]
        else:  # share the line's time by word length
            total = sum(len(x) for x in script); acc = s; spans = []
            for x in script:
                d = (e - s) * len(x) / total; spans.append((acc, acc + d)); acc += d
        first = len(words)
        for x, (ws, we) in zip(script, spans):
            words.append({"text": x, "from": f(ws + offset), "to": max(f(ws + offset) + 2, f(we + offset))})
        # captions: at most five words on screen together
        n = len(script); chunks = 1 if n <= 5 else 2
        size = -(-n // chunks)
        for c in range(chunks):
            caption_lines.append({"start": first + c * size, "end": min(first + (c + 1) * size, first + n)})
        line_spans.append({"text": text, "from": f(s + offset), "to": f(e + offset), "first": first})
    t += take["out"] - take["in"]
total = f(t)
def at(line, word_index):  # frame where the line's n-th word is spoken
    return words[line_spans[line]["first"] + word_index]["from"]
def beat(line_from, line_to, headline, chips=(), icon=None, icon_at=None):
    return {"from": line_spans[line_from]["from"] - 4, "to": line_spans[line_to]["to"] + 6,
            "headline": headline, "chips": [{"text": c, "at": a} for c, a in chips], "icon": icon, "iconAt": icon_at}
beats = [
    beat(0, 0, "أكبر فخ", icon="trap", icon_at=at(0, 3)),
    beat(1, 1, "التركيز الغلط", chips=[("اللايكات", at(1, 2)), ("المشاهدات", at(1, 3)), ("بدل النتائج", at(1, 4))]),
    beat(2, 2, "كتير مشاريع", chips=[("وقت", at(2, 3)), ("جهد", at(2, 4))], icon="time", icon_at=at(2, 6)),
    beat(3, 3, "تصاميم بتلفت النظر", chips=[("بس ما بتبيع", at(3, 4))], icon="eye", icon_at=at(3, 1)),
    beat(4, 4, "الانتشار لحاله", chips=[("ما بيكبّر المشروع", at(4, 2))], icon="reach", icon_at=at(4, 0)),
    beat(5, 5, "المشاهدات", chips=[("ما بتتحول لأرباح", at(5, 2))], icon="coins", icon_at=at(5, 4)),
    beat(6, 6, "المشاريع اللي بتتطور", icon="growth", icon_at=at(6, 2)),
    beat(7, 8, "السر", chips=[("مش بالترند", at(7, 3)), ("بالتكامل", at(8, 1))], icon="puzzle", icon_at=at(8, 1)),
    beat(9, 9, "النجاح مش صدفة", icon="spark", icon_at=at(9, 2)),
    beat(10, 10, "تواصل معنا", chips=[("شريكك في نمو الأعمال", at(10, 4))], icon="partner", icon_at=at(10, 0)),
]
# beats never overlap: each ends where the next starts
for a, b in zip(beats, beats[1:]):
    a["to"] = min(a["to"], b["from"])
end_from = line_spans[-1]["to"] + 8
beats[-1]["to"] = end_from
props = {
    "video": "edit.mp4", "durationInFrames": total, "cuts": cuts, "beats": beats, "words": words,
    "lines": caption_lines,
    "endCard": {"from": end_from, "cta": "تواصل معنا", "line": "شريكك في نمو الأعمال", "url": "enmo.marketing"},
    "palette": {"accent": "#51D07D", "text": "#FFFFFF", "ink": "#060606"},
}

# ── v2: the Visual Director's motion design ────────────────────────────────────────────────────
L = line_spans
def span(i): return L[i]["from"], L[i]["to"]
cutaways = [
    {"from": at(1, 2) - 3, "to": L[1]["to"] + 4, "kind": "likes", "image": "likes.png", "title": "الأرقام الغلط", "markAt": None},
    {"from": L[3]["from"] - 2, "to": L[3]["to"] + 4, "kind": "designs", "image": "designs.png", "title": "تصاميم بتلفت النظر", "markAt": None},
    {"from": L[5]["from"] - 2, "to": L[5]["to"] + 4, "kind": "funnel", "image": None, "title": "المشاهدات", "markAt": None},
    {"from": L[8]["from"] - 4, "to": L[9]["from"] - 3, "kind": "method", "image": None, "title": "السر بالتكامل", "markAt": None},
    {"from": L[9]["from"] - 3, "to": L[9]["to"] + 6, "kind": "growth", "image": "growth.png", "title": "النجاح مش صدفة", "markAt": None},
]
cutaways[1]["markAt"] = at(3, 5) - cutaways[1]["from"]
moves = [
    {"from": 0, "to": L[1]["from"], "zoomFrom": 1.0, "zoomTo": 1.16, "drift": 0},
    {"from": L[2]["from"] - 4, "to": L[3]["from"], "zoomFrom": 1.14, "zoomTo": 1.0, "drift": 50},
    {"from": L[4]["from"] - 4, "to": L[5]["from"], "zoomFrom": 1.0, "zoomTo": 1.2, "drift": 0},
    {"from": L[6]["from"] - 4, "to": L[8]["from"], "zoomFrom": 1.06, "zoomTo": 1.2, "drift": -50},
    {"from": L[10]["from"] - 6, "to": total, "zoomFrom": 1.18, "zoomTo": 1.0, "drift": 0},
]
shakes = [at(0, 3), at(10, 0)]
sfx = []
for c in cutaways:
    sfx.append({"at": max(0, c["from"] - 3), "src": "sfx/whoosh.wav", "volume": 0.32})
sfx.append({"at": cutaways[-1]["to"] - 6, "src": "sfx/whoosh.wav", "volume": 0.32})
sfx.append({"at": cutaways[0]["to"] - 6, "src": "sfx/whoosh.wav", "volume": 0.28})
sfx.append({"at": cutaways[1]["to"] - 6, "src": "sfx/whoosh.wav", "volume": 0.28})
sfx.append({"at": cutaways[2]["to"] - 6, "src": "sfx/whoosh.wav", "volume": 0.28})
sfx.append({"at": cutaways[1]["from"] + cutaways[1]["markAt"], "src": "sfx/hit.wav", "volume": 0.5})
sfx += [{"at": s_, "src": "sfx/hit.wav", "volume": 0.35} for s_ in shakes]
for b in beats:
    for chip in b["chips"]:
        if not any(c["from"] <= chip["at"] < c["to"] for c in cutaways):
            sfx.append({"at": chip["at"], "src": "sfx/pop.wav", "volume": 0.22})
sfx.append({"at": end_from - 30, "src": "sfx/riser.wav", "volume": 0.3})
sfx.append({"at": end_from + 4, "src": "sfx/hit.wav", "volume": 0.45})
props.update({"cutaways": cutaways, "moves": moves, "shakes": shakes, "sfx": sorted(sfx, key=lambda x: x["at"])})
props["endCard"]["image"] = "mascot.png"
json.dump(props, open("props-v2.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"v2: {len(cutaways)} cutaways ({sum(c['to'] - c['from'] for c in cutaways) / FPS:.1f}s), {len(moves)} moves, {len(shakes)} shakes, {len(sfx)} sound effects")
for c in cutaways: print(f"  cutaway {c['kind']:8s} {c['from']/FPS:5.2f}-{c['to']/FPS:5.2f}s  {c['title']}")
print(f"edit {t:.2f}s = {total} frames; {len(cuts)} framings, {len(beats)} beats, {len(words)} words, {len(caption_lines)} caption lines, end card at {end_from/FPS:.2f}s")
