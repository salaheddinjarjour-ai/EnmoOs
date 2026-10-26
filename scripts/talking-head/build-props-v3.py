# V3 of the ENMO intro reel: the Editor's and the Visual Director's timeline for EnmoTalkingHead,
# after the reviewers' notes (no words over the head, heavier captions, fewer icons, transitions
# between scenes, music and sound effects) and the two reference reels.
# Reads props-v2.json (the same edit and word timings); writes props-v3.json and cues-v3.json.
import json

FPS = 30
v2 = json.load(open("props-v2.json", encoding="utf-8"))
words = v2["words"]
TOTAL = 945  # 31.5 s: the edit (29.97 s) plus the end card ringing out with the music
END = 847  # the end card lands on the music's final hit (beat 50)

def find(text, after=0):
    for i, w in enumerate(words):
        if i >= after and w["text"] == text:
            return i
    raise KeyError(text)

# Caption chunks: the script's lines broken where they read best, at most four words each.
CHUNKS = [4, 3, 3, 3, 3, 3, 2, 3, 3, 3, 2, 3, 2, 3, 2, 3, 3, 2, 2, 2, 3, 2, 2, 4]
assert sum(CHUNKS) == len(words), (sum(CHUNKS), len(words))
lines, start = [], 0
for n in CHUNKS:
    lines.append({"start": start, "end": start + n}); start += n

emphasis = [
    {"word": find("فخ"), "kind": "pop", "tone": "alert"},
    {"word": find("التركيز"), "kind": "stretch", "split": 3},
    {"word": find("وقت"), "kind": "icon", "split": 2, "icon": "clock"},
    {"word": find("بالترند"), "kind": "strike", "tone": "alert"},
    {"word": find("بالتكامل"), "kind": "stretch", "split": 5},
    {"word": find("تواصل"), "kind": "icon", "split": 4, "icon": "phone"},
]
W = {e["kind"] + str(i): words[e["word"]] for i, e in enumerate(emphasis)}
at = lambda text, after=0: words[find(text, after)]["from"]

# Scenes, with their edges on the music's beats (118 BPM from the cut at frame 85: a beat every
# 15.25 frames), as long as they stay clear of the words they illustrate.
cutaways = [
    {"from": 108, "to": 184, "kind": "likes", "image": "likes.png", "markAt": at("النتائج") - 108},
    {"from": 276, "to": 359, "kind": "designs", "image": "designs.png", "markAt": at("بتبيع") - 276},
    {"from": 428, "to": 512, "kind": "funnel", "image": None, "markAt": at("لأرباح") - 428},
    {"from": 634, "to": 681, "kind": "method", "image": None, "markAt": None},
]
backdrops = [
    {"from": 681, "to": 741, "kind": "growth"},
    {"from": 752, "to": END, "kind": "logo"},
]
# Every cut is a punch; the light leaks go on the drops and into the scenes, not out of them.
transitions = [
    {"at": 0, "leak": 0}, {"at": 85, "leak": 1}, {"at": 108, "leak": 2}, {"at": 184, "leak": None},
    {"at": 276, "leak": 3}, {"at": 359, "leak": None}, {"at": 428, "leak": 0}, {"at": 512, "leak": None},
    {"at": 573, "leak": None}, {"at": 634, "leak": 1}, {"at": 681, "leak": None}, {"at": 741, "leak": 2},
    {"at": END, "leak": 3},
]
moves = [
    {"from": 0, "to": 85, "zoomFrom": 1.0, "zoomTo": 1.1, "drift": 0},
    {"from": 85, "to": 108, "zoomFrom": 1.12, "zoomTo": 1.15, "drift": 0},
    {"from": 184, "to": 276, "zoomFrom": 1.0, "zoomTo": 1.12, "drift": 40},
    {"from": 359, "to": 428, "zoomFrom": 1.1, "zoomTo": 1.0, "drift": -30},
    {"from": 512, "to": 573, "zoomFrom": 1.0, "zoomTo": 1.07, "drift": 0},
    {"from": 573, "to": 634, "zoomFrom": 1.15, "zoomTo": 1.22, "drift": 0},
    {"from": 681, "to": 741, "zoomFrom": 1.0, "zoomTo": 1.06, "drift": 0},
    {"from": 741, "to": END, "zoomFrom": 1.14, "zoomTo": 1.0, "drift": 0},
]
shakes = [at("فخ"), at("بتبيع"), 634]

props = {
    "video": "graded.mp4", "subject": "subject.webm", "audio": "soundtrack.wav",
    "durationInFrames": TOTAL, "cuts": [{"from": 0, "zoom": 1.0}], "moves": moves, "shakes": shakes,
    "transitions": transitions, "words": words, "lines": lines, "emphasis": emphasis,
    "cutaways": cutaways, "backdrops": backdrops,
    "endCard": {"from": END, "cta": "تواصل معنا", "line": "شريكك في نمو الأعمال", "url": "enmo.marketing", "image": "mascot.png"},
    "palette": {"accent": "#51D07D", "text": "#FFFFFF", "ink": "#060606", "alert": "#FF5A6E"},
}
json.dump(props, open("props-v3.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)

# ── The sound designer's cue sheet: (frame, file, gain). Whooshes are centred on their cut. ──
WHOOSH_HIT = round(0.32 * FPS)
FAST_HIT = round(0.16 * FPS)
cues = []
def cue(frame, name, gain):
    cues.append({"at": max(0, frame), "src": name, "gain": gain})

cue(0, "whoosh-fast.wav", 0.4)
cue(at("فخ"), "thump.wav", 0.5)
for c in cutaways:  # into each scene: a full whoosh; out of it: a fast one
    cue(c["from"] - WHOOSH_HIT, "whoosh.wav", 0.5)
    cue(c["to"] - FAST_HIT, "whoosh-fast.wav", 0.42)
cue(85 - WHOOSH_HIT, "whoosh.wav", 0.45)
cue(573 - FAST_HIT, "whoosh-fast.wav", 0.38)
cue(741 - WHOOSH_HIT, "whoosh.wav", 0.45)
for f in range(112, 170, 3):  # the counters rolling
    cue(f, "tick.wav", 0.1)
cue(at("النتائج"), "thump.wav", 0.4)
cue(at("وقت") + 3, "pop.wav", 0.38)
cue(at("بتبيع"), "stamp.wav", 0.65)
cue(at("بتبيع"), "impact.wav", 0.35)
cue(at("لأرباح"), "coin.wav", 0.35)
cue(at("لأرباح") + 10, "coin.wav", 0.3)
cue(words[find("بالترند")]["from"] + 6, "marker.wav", 0.45)
cue(634, "impact.wav", 0.6)
for k in range(5):  # the method's steps landing
    cue(634 + k * 2, "pop.wav", 0.16)
cue(681 - 14, "shimmer.wav", 0.24)  # the ENMO mark
cue(681 - FAST_HIT, "whoosh-fast.wav", 0.4)
cue(681 + 10 - FAST_HIT, "whoosh-fast.wav", 0.3)  # the arrow shooting up
cue(at("تواصل") + 3, "pop.wav", 0.38)
cue(752, "shimmer.wav", 0.26)
cue(752, "whoosh-fast.wav", 0.28)
cue(END - FAST_HIT, "whoosh-fast.wav", 0.4)
cue(END, "impact.wav", 0.55)
cue(END + 14, "shimmer.wav", 0.2)
cues.sort(key=lambda c: c["at"])
json.dump({"fps": FPS, "frames": TOTAL, "cues": cues}, open("cues-v3.json", "w", encoding="utf-8"), indent=1)

print(f"v3: {TOTAL} frames ({TOTAL / FPS:.2f}s), end card at {END} ({END / FPS:.2f}s)")
print(f"  {len(lines)} caption chunks, {len(emphasis)} emphasised words, {len(cutaways)} scenes, {len(backdrops)} backdrops, {len(transitions)} transitions, {len(cues)} sound cues")
for i, l in enumerate(lines):
    ws = words[l["start"]:l["end"]]
    print(f"  {ws[0]['from']:4d}-{ws[-1]['to']:4d} " + " ".join(w["text"] for w in ws))
for e in emphasis:
    w = words[e["word"]]; print(f"  emphasis {e['kind']:7s} {w['text']} @{w['from']}-{w['to']}")
