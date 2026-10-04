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

`packages/agents/scripts/check-intro-copy.ts` runs the brief and copy through EnmoOS's contracts and
the Copywriter validator.
