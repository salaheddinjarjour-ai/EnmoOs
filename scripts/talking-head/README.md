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

`packages/agents/scripts/check-intro-copy.ts` runs the brief and copy through EnmoOS's contracts and
the Copywriter validator.
