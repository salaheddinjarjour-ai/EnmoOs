# V4 of the ENMO intro reel, after the reviewers found V3 "fine, but could be better" and an
# independent critique (Codex): real B-roll instead of drawn scenes, captions that reveal each
# word as it is spoken with one coloured key word per line, a brighter natural grade, sharp punch-ins
# instead of blur transitions (two accents only), the flat wordmark behind the head, the animated
# mascot behind the end card, stock music and a handful of recorded sound effects.
# V4.1, after the client's rule (no women with uncovered hair or revealing clothes, anywhere) and a
# second critique: modest, concrete inserts that show the gap between engagement and sales, colour-
# matched; whole phrases instead of word-by-word captions; no logo behind the head; a clean
# dissolve into the end card.
# Reads props-v2.json (the edit's word timings); writes props-v4.json and cues-v4.json.
import json

FPS = 30
v2 = json.load(open("props-v2.json", encoding="utf-8"))
words = v2["words"]
TOTAL = 945
END = 847


def find(text, after=0):
    for i, w in enumerate(words):
        if i >= after and w["text"] == text:
            return i
    raise KeyError(text)


at = lambda text, after=0: words[find(text, after)]["from"]

CHUNKS = [4, 3, 3, 3, 3, 3, 2, 3, 3, 3, 2, 3, 2, 3, 2, 3, 3, 2, 2, 2, 3, 2, 2, 4]
assert sum(CHUNKS) == len(words)
lines, start = [], 0
for n in CHUNKS:
    lines.append({"start": start, "end": start + n})
    start += n

# One key word per idea, at most: green for the point, red for what goes wrong.
emphasis = [
    {"word": find("فخ"), "kind": "key", "tone": "alert"},
    {"word": find("التركيز"), "kind": "stretch", "split": 3},
    {"word": find("النتائج"), "kind": "key"},
    {"word": find("وقت"), "kind": "icon", "split": 2, "icon": "clock"},
    {"word": find("بتبيع"), "kind": "key", "tone": "alert"},
    {"word": find("لحاله"), "kind": "key"},
    {"word": find("بتتحول"), "kind": "key", "tone": "alert"},
    {"word": find("بتتطور"), "kind": "key"},
    {"word": find("السر"), "kind": "key"},
    {"word": find("بالترند"), "kind": "strike", "tone": "alert"},
    {"word": find("بالتكامل"), "kind": "stretch", "split": 5},
    {"word": find("النجاح"), "kind": "key"},
    {"word": find("تواصل"), "kind": "icon", "split": 4, "icon": "phone"},
    {"word": find("شريكك"), "kind": "key"},
]

# B-roll on the words it shows; the speaker carries the hook and the conclusion. Two take cuts
# (355, 508) fall inside inserts; the others are punch-ins on the speaker.
broll = [
    {"from": 106, "to": 150, "src": "broll41/likes.mp4"},  # اللايكات والمشاهدات: a feed, likes piling up
    {"from": 247, "to": 280, "src": "broll41/creator.mp4"},  # على محتوى حلو: filming content
    {"from": 280, "to": 324, "src": "broll41/designs.mp4"},  # وتصاميم بتلفت النظر: bold lettering
    {"from": 355, "to": 392, "src": "broll41/reach.mp4"},  # الانتشار لحاله: analytics
    {"from": 472, "to": 511, "src": "broll41/chartdown.mp4"},  # ما بتتحول لأرباح: the line falls
    {"from": 511, "to": 548, "src": "broll41/owner.mp4"},  # المشاريع اللي بتتطور: an owner at work
    {"from": 634, "to": 681, "src": "broll41/team.mp4"},  # السر بالتكامل: working together
]
# Framings: sharp punch-ins on the words that land, and back out at the next idea.
cuts = [
    {"from": 0, "zoom": 1.0}, {"from": at("فخ"), "zoom": 1.14}, {"from": 55, "zoom": 1.04},
    {"from": 85, "zoom": 1.1}, {"from": 150, "zoom": 1.13}, {"from": 179, "zoom": 1.0},
    {"from": 324, "zoom": 1.14}, {"from": 392, "zoom": 1.12}, {"from": 430, "zoom": 1.0},
    {"from": 548, "zoom": 1.04}, {"from": 572, "zoom": 1.14}, {"from": 605, "zoom": 1.06},
    {"from": 681, "zoom": 1.06}, {"from": 741, "zoom": 1.0},
]
moves = [
    {"from": 0, "to": at("فخ"), "zoomFrom": 1.0, "zoomTo": 1.04, "drift": 0},
    {"from": 183, "to": 247, "zoomFrom": 1.0, "zoomTo": 1.06, "drift": 0},
    {"from": 681, "to": 741, "zoomFrom": 1.06, "zoomTo": 1.12, "drift": 0},
]
for b in broll:  # a slow push across each insert (written out: inputProps skip schema defaults)
    b.update({"zoomFrom": 1.0, "zoomTo": 1.06})
transitions = [{"at": 634, "leak": 1}]  # the end card dissolves in (no punch, no leak)

props = {
    "video": "graded.mp4", "subject": "subject.webm", "audio": "soundtrack.wav",
    "durationInFrames": TOTAL, "cuts": cuts, "moves": moves, "shakes": [],
    "transitions": transitions, "words": words, "lines": lines, "captionStyle": "phrase",
    "emphasis": emphasis, "broll": broll, "cutaways": [],
    "backdrops": [],
    "endCard": {"from": END, "cta": "تواصل معنا", "line": "شريكك في نمو الأعمال", "url": "enmo.marketing", "image": None, "video": "mascot.mp4"},
    "palette": {"accent": "#51D07D", "text": "#FFFFFF", "ink": "#060606", "alert": "#FF5A6E"},
}
json.dump(props, open("props-v4.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)

# A handful of recorded effects (Mixkit), on things that happen on screen; no whooshes.
cues = [
    {"at": at("وقت") + 3, "src": "sfx-pop.wav", "gain": 0.35},
    {"at": at("بالترند") + 6, "src": "sfx-pencil.wav", "gain": 0.5},
    {"at": 634, "src": "sfx-impact2.wav", "gain": 0.32},
    {"at": at("تواصل") + 3, "src": "sfx-pop.wav", "gain": 0.35},
    {"at": END, "src": "sfx-impact.wav", "gain": 0.5},
]
# Each track back-timed so its final hit lands on the end card.
music = {
    "a": {"file": "music-a-motivating-mornings.wav", "hit": 91.24, "lufs": -9.9},
    "b": {"file": "music-b-running-out-of-time.wav", "hit": 90.46, "lufs": -10.1},
    "c": {"file": "music-c-close-up.wav", "hit": 90.50, "lufs": -16.0},
}
json.dump({"fps": FPS, "frames": TOTAL, "end": END, "cues": cues, "music": music}, open("cues-v4.json", "w", encoding="utf-8"), indent=1)
print(f"v4: {len(broll)} inserts ({sum(b['to'] - b['from'] for b in broll) / FPS:.1f}s), {len(emphasis)} key words, {len(cuts)} framings, {len(transitions)} accent transitions, {len(cues)} sound cues")
