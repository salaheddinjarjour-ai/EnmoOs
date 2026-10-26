# Talking-head reel from raw footage (prototype)

How the ENMO intro reel was made from the 13-minute raw clip (C2071.MP4), stage by stage. EnmoOS
has no upload, transcription or footage-editing worker yet; these scripts stand in for them, and
the reel is drawn by the `EnmoTalkingHead` composition in `packages/motion/src/talking-head/`.

1. `transcribe.py`: Arabic speech to text with word timings (faster-whisper `medium`, local CPU).
2. `speech.py`: real speech regions from the audio energy, to trim takes to the spoken words.
3. `takes.py`: every take of every script line, scored (match to the script, confidence, pace,
   pauses); the Editor picks one per line, preferring continuous takes for neighbouring lines.
4. `align.py`: where each line of a reference edit comes from in the raw clip (for comparison).
5. `build-edit.py` (WSL): cuts the chosen takes, one 4K decoder at a time, into a 1080x1920 30 fps
   edit with its sound levelled to -14 LUFS.
6. `build-props.py`: the timeline for EnmoTalkingHead: framings, beats (headline, key words, icon),
   word-by-word captions and the end card.
7. `pnpm --filter @enmo/motion exec tsx scripts/render-talking-head.ts props.json <assets> out.mp4`
   renders the reel (assets: the edit and enmo-logo-white.svg; the brand fonts are added).

Version 2 (motion design): `build-props-v2.py` adds five full-screen cutaways (the speaker shrinks
to a corner card), camera moves, shakes and sound effects; `packages/providers/scripts/gen-visuals.ts`
renders the cutaway stills through EnmoOS's HiggsfieldProvider (4 images, about $0.03).

Version 3 (after the reviewers' notes and two reference reels by a professional editor). The
composition no longer shrinks the speaker into a corner or puts words over his head; it grades the
footage, dresses every cut, puts things behind him and carries a full soundtrack:

1. `matte.py` (Windows venv with onnxruntime and PyAV): the speaker's matte for every frame with
   Robust Video Matting (`rvm_mobilenetv3_fp32.onnx`, CPU, about 0.3 s a frame), plus his colour
   with the curtain's spill taken out at the edges. The state is reset at every cut. The model
   (github.com/PeterL1n/RobustVideoMatting, release v1.0.0, GPL-3.0) is not committed; download it
   and pass its path.
2. `grade.sh` (WSL): the curtain darkened into a deep violet with a falloff, the speaker graded
   apart from it; writes `graded.mp4` and `subject.webm` (the speaker alone, VP9 with alpha).
3. `music.py`: an original music bed (no samples, no licence), 118 BPM, with its drops on the cut
   to the second line, on "السر بالتكامل" and on the end card, and a stop under "ما بتبيع".
4. `sfx.py`: the sound effects (whooshes, impacts, a stamp, pops, ticks, coins, a marker, a shimmer).
5. `build-props-v3.py`: the timeline (captions in chunks of up to four words, six emphasised words,
   four full-screen scenes, two backdrops behind the speaker, thirteen transitions on the beat) and
   the sound cue sheet.
6. `mix.py`: voice, music ducked about 10 dB under the voice, and the cues; then ffmpeg's two-pass
   `loudnorm` to -14 LUFS (true peak -1 dB).
7. `render-talking-head.ts` renders it (with `STILLS="30,340"` it renders check frames instead);
   a last ffmpeg pass adds a light film grain.

Version 4 (after "fine, but could be better" on V3 and an independent critique): the reel cuts to
real B-roll instead of drawn scenes, and does less, better.

1. A brighter grade (natural skin, a lighter lavender curtain): `grade.sh` with V4's curves.
2. B-roll (`broll.py`): seven Pexels clips (free licence), each cut to its frames, cropped to
   9:16 at 30 fps and colour-matched shot by shot (mean exposure and cast pulled to one
   warm-neutral target), on the words they show; the likes shot gets keyed like/comment
   notifications over the phone. Every frame must be modest: no women with uncovered hair or
   revealing clothes (the client's rule), so men, women in hijab, hands and screens only.
3. Captions in `phrase` style: each idea types on as a whole; its key word takes the accent
   (green) or the alert colour (red) and lands with a pop when spoken.
4. Sharp punch-ins on the speaker instead of blur transitions; one accent (the second drop) and a
   short dissolve into the end card.
5. The end card plays the mascot animated by Higgsfield (Kling 3.0 Pro, 5 s, about $0.48):
   `hf.py` uploads the still, prices the request with `estimate`, submits it and downloads it.
6. `mix-v4.py`: three soundtracks, one per stock track (Mixkit), each back-timed so its final hit
   lands on the end card, with five recorded effects (two pops, a pencil stroke, two impacts) and
   no whooshes; each is levelled to -14 LUFS, and the same picture is muxed with each.

Version 5 (final): music C, kinetic captions and V3's animation mixed back in.
`build-props-v5.py` lays the script out as 18 cards (`captionStyle: "cards"`, drawn by
`packages/motion/src/talking-head/kinetic.tsx`):

- **Typing:** each word types on letter by letter as it is spoken, keeping its Arabic joining. The
  newest letter pops in raised and settles, with its slot measured from the font so the pop sits
  on it.
- **Lines and keys:** a card is one idea, often a small line over a big one, and a line can rise in
  whole. Key words are green or red, and kashida words stretch once typed.
- **Icons:** the clock and the phone fly in on a curve onto their stretch.
- **Strokes:** an underline, a loop swoosh or a circle draws itself after the words.
- **Exit:** a card slides up and fades as the next one types in.

The stock inserts are mixed with V3's counter scene (on "والمشاهدات بدل النتائج", whose rows stand
in for the caption) and its method ring (on "السر بالتكامل").

The media is not committed. Pexels clips are free to use but not to redistribute as stock; Mixkit
music and effects are free for social and online-ad video (not TV or radio, not Content ID) but
may not be redistributed on their own or in a tool or template. The sources are:

- Pexels videos 38410501 (a phone feed), 7451171 (notifications on green), 6325290 (filming on a
  tripod), 38385541 (lettering on a pen display), 10374892 (analytics on a laptop), 6931577 (a
  falling chart), 7691591 (a rising curve drawn under "Plan"), 8939666 (a team in hijab at work).
- Mixkit music 33 (Motivating Mornings), 77 (Running Out of Time), 1167 (Close Up); effects 3005,
  2376, 2902, 2901.

`packages/agents/scripts/check-intro-copy.ts` runs the brief and copy through EnmoOS's contracts and
the Copywriter validator.
