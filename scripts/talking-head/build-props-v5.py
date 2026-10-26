# V5 of the ENMO intro reel (final): V4.1 with music C, plus what the reviewers still wanted —
# professional text animation (kinetic cards: letter-by-letter typing, two-tier lines, hand-drawn
# strokes, icons flying onto stretched words) and a mix of the stock B-roll with V3's animated
# scenes (the likes/views counter, the method ring closing into the ENMO mark).
# Every frame stays modest (the client's rule). Reads props-v2.json; writes props-v5.json and
# cues-v5.json.
import json

FPS = 30
v2 = json.load(open("props-v2.json", encoding="utf-8"))
words = v2["words"]
TOTAL = 945
END = 847
BOTTOM = 360  # the ink of the bottom line (rows are trimmed to their ink)


def W(*texts_after):
    """Word indexes by text, each searched after the previous one."""
    out, after = [], 0
    for text in texts_after:
        for i in range(after, len(words)):
            if words[i]["text"] == text:
                out.append(i)
                after = i + 1
                break
        else:
            raise KeyError(text)
    return out


def line(idx, size, anim="type"):
    return {"words": idx, "size": size, "anim": anim}


def card(start, end, lines, deco=(), bottom=BOTTOM):
    return {"from": start, "to": end, "bottom": bottom, "lines": lines,
            "deco": [{"kind": k, "line": l, "delay": d, "tone": t} for k, l, d, t in deco]}


cards = [
    card(2, 44, [line([0, 1, 2], 70), line([3], 128)], [("underline", 1, 0, "alert")]),
    card(44, 86, [line([4, 5, 6], 66, "rise"), line([7, 8, 9], 96)], [("swoosh", 1, 2, "text")]),
    card(87, 128, [line([10], 112), line([11, 12], 70, "rise")], [("underline", 1, 0, "text")]),
    # 128–181: the counter scene; its rows are the caption (likes, views, then results at 159)
    card(182, 247, [line([16, 17, 18], 68), line([19, 20], 108)]),
    card(247, 280, [line([21, 22], 72), line([23], 118)], [("swoosh", 1, 0, "accent")]),
    card(280, 326, [line([24], 74), line([25, 26], 102)], [("underline", 1, 0, "text")]),
    card(326, 355, [line([27], 72), line([28, 29], 120)], [("underline", 1, 0, "alert")]),
    card(355, 391, [line([30], 76), line([31], 120)]),
    card(391, 430, [line([32, 33], 108), line([34], 76, "rise")]),
    card(430, 472, [line([35, 36], 86)], [("underline", 0, 2, "text")]),
    card(472, 511, [line([37, 38], 78), line([39], 124)], [("underline", 1, 0, "alert")]),
    card(511, 572, [line([40, 41], 72), line([42, 43, 44], 96)], [("underline", 1, 0, "accent")]),
    card(572, 605, [line([45, 46], 72), line([47], 128)], [("circle", 1, 0, "accent")]),
    card(608, 634, [line([48], 76), line([49], 120)]),
    card(634, 683, [line([50], 76), line([51], 116)]),
    card(684, 745, [line([52, 53], 100), line([54, 55, 56], 76)], [("swoosh", 1, 2, "text")]),
    card(745, 794, [line([57, 58], 108), line([59, 60], 74, "rise")]),
    card(794, END, [line([61], 120), line([62, 63, 64], 78)], [("underline", 1, 0, "accent")]),
]
used = sorted(i for c in cards for l in c["lines"] for i in l["words"])
assert used == sorted(set(used))
missing = sorted(set(range(len(words))) - set(used))
assert missing == [13, 14, 15], missing  # said over the counter scene, whose rows show them

emphasis = [
    {"word": 3, "kind": "key", "tone": "alert"},
    {"word": 9, "kind": "key"},
    {"word": 10, "kind": "stretch", "split": 3},
    {"word": 19, "kind": "icon", "split": 2, "icon": "clock"},
    {"word": 20, "kind": "key"},
    {"word": 23, "kind": "key"},
    {"word": 28, "kind": "key", "tone": "alert"},
    {"word": 29, "kind": "key", "tone": "alert"},
    {"word": 31, "kind": "stretch", "split": 4},
    {"word": 32, "kind": "key", "tone": "alert"},
    {"word": 33, "kind": "key", "tone": "alert"},
    {"word": 37, "kind": "key", "tone": "alert"},
    {"word": 38, "kind": "key", "tone": "alert"},
    {"word": 42, "kind": "key"},
    {"word": 47, "kind": "key"},
    {"word": 49, "kind": "strike", "tone": "alert"},
    {"word": 51, "kind": "stretch", "split": 5},
    {"word": 53, "kind": "key"},
    {"word": 57, "kind": "icon", "split": 4, "icon": "phone"},
    {"word": 61, "kind": "key"},
]
for e in emphasis:
    e.setdefault("split", 0); e.setdefault("icon", None); e.setdefault("tone", "accent")

broll = [
    {"from": 106, "to": 128, "src": "broll41/likes.mp4"},  # التركيز على اللايكات: likes piling up
    {"from": 247, "to": 280, "src": "broll41/creator.mp4"},  # على محتوى حلو
    {"from": 280, "to": 326, "src": "broll41/designs.mp4"},  # وتصاميم بتلفت النظر
    {"from": 355, "to": 392, "src": "broll41/reach.mp4"},  # الانتشار لحاله
    {"from": 472, "to": 511, "src": "broll41/chartdown.mp4"},  # ما بتتحول لأرباح
    {"from": 511, "to": 538, "src": "broll41/plan.mp4"},  # المشاريع اللي: a rising curve drawn under "Plan"
    {"from": 538, "to": 572, "src": "broll41/team.mp4"},  # بتتطور بشكل حقيقي
]
SHADE = {"broll41/chartdown.mp4": 0.72, "broll41/designs.mp4": 0.55, "broll41/creator.mp4": 0.55}
for b in broll:  # written out: inputProps skip schema defaults
    b.update({"zoomFrom": 1.0, "zoomTo": 1.0 if b["src"].endswith("plan.mp4") else 1.06, "shade": SHADE.get(b["src"], 0.42)})
# V3's animated scenes, mixed in: the counter on "والمشاهدات بدل النتائج", the method on "السر بالتكامل".
cutaways = [
    {"from": 128, "to": 182, "kind": "likes", "image": "likes.png", "markAt": words[15]["from"] - 128},
    {"from": 634, "to": 681, "kind": "method", "image": None, "markAt": None},
]
cuts = [
    {"from": 0, "zoom": 1.0}, {"from": words[3]["from"], "zoom": 1.14}, {"from": 55, "zoom": 1.04},
    {"from": 85, "zoom": 1.1}, {"from": 182, "zoom": 1.0}, {"from": 326, "zoom": 1.14},
    {"from": 392, "zoom": 1.12}, {"from": 430, "zoom": 1.0}, {"from": 572, "zoom": 1.14},
    {"from": 605, "zoom": 1.06}, {"from": 681, "zoom": 1.06}, {"from": 741, "zoom": 1.0},
]
moves = [
    {"from": 0, "to": words[3]["from"], "zoomFrom": 1.0, "zoomTo": 1.04, "drift": 0},
    {"from": 182, "to": 247, "zoomFrom": 1.0, "zoomTo": 1.06, "drift": 0},
    {"from": 681, "to": 741, "zoomFrom": 1.06, "zoomTo": 1.12, "drift": 0},
]
props = {
    "video": "graded.mp4", "subject": None, "audio": "soundtrack.wav",
    "durationInFrames": TOTAL, "cuts": cuts, "moves": moves, "shakes": [],
    "transitions": [{"at": 634, "leak": 1}], "words": words, "lines": [{"start": 0, "end": 1}],
    "captionStyle": "cards", "cards": cards, "emphasis": emphasis, "broll": broll,
    "cutaways": cutaways, "backdrops": [],
    "endCard": {"from": END, "cta": "تواصل معنا", "line": "شريكك في نمو الأعمال", "url": "enmo.marketing", "image": None, "video": "mascot.mp4"},
    "palette": {"accent": "#51D07D", "text": "#FFFFFF", "ink": "#060606", "alert": "#FF5A6E"},
}
json.dump(props, open("props-v5.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def typed_at(index):  # roughly when a word finishes typing (a letter a frame from its spoken start)
    return words[index]["from"] - 1 + len(words[index]["text"])


cues = [
    {"at": typed_at(19) + 2, "src": "sfx-pop.wav", "gain": 0.32},  # the clock lands
    {"at": typed_at(49) + 3, "src": "sfx-pencil.wav", "gain": 0.5},  # بالترند crossed out
    {"at": words[15]["from"], "src": "sfx-pop.wav", "gain": 0.3},  # results: 0
    {"at": 634, "src": "sfx-impact2.wav", "gain": 0.32},
    {"at": typed_at(57) + 2, "src": "sfx-pop.wav", "gain": 0.32},  # the phone lands
    {"at": END, "src": "sfx-impact.wav", "gain": 0.5},
] + [{"at": f, "src": "sfx-click.wav", "gain": 0.09} for f in range(131, 172, 4)]  # counters rolling
music = {"c": {"file": "music-c-close-up.wav", "hit": 90.50, "lufs": -16.0}}
json.dump({"fps": FPS, "frames": TOTAL, "end": END, "cues": sorted(cues, key=lambda c: c["at"]), "music": music},
          open("cues-v5.json", "w", encoding="utf-8"), indent=1)
print(f"v5: {len(cards)} cards, {len(emphasis)} key words, {len(broll)} inserts, {len(cutaways)} animated scenes, {len(cues)} cues")
