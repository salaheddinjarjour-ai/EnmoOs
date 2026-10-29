# Music beds for designed reels

The three beds the Designer may put under a reel (`CompositionSpec.music.bed`, catalogue in
`packages/shared/src/music-beds.ts`). They are ENMO's own: `scripts/make-music.ts` writes them by
deterministic synthesis (additive oscillators, seeded noise, simple filters), so there is no sample,
no library and no licence attached to any of them. Run `pnpm exec tsx scripts/make-music.ts` in this
package to write them again; the same script always writes the same files.

| Bed     | BPM | Mood                                                            | Body (8 bars) | Hit at  | Length  |
| ------- | --- | --------------------------------------------------------------- | ------------- | ------- | ------- |
| `pulse` | 100 | steady and confident: soft kick, low pad, bright plucks         | 19.20 s       | 21.60 s | 24.20 s |
| `warm`  | 88  | unhurried and friendly: pluck arpeggio, warm bass, brushed hats | 21.82 s       | 24.55 s | 27.15 s |
| `drive` | 120 | quick and urgent: eighth-note bass, claps, short lead stabs     | 16.00 s       | 18.00 s | 20.60 s |

## Shape

Every bed is an eight-bar body that loops without a seam (each event's decay wraps round to the
body's start), then one riser bar (air sweeping up, a roll tightening, the dominant chord swelling,
a silent last eighth of a beat) that lands on the hit (a thump, the tonic chord ringing out, a swell
of air, a shimmer), then a 2.6 s tail that decays to silence; the last 0.3 s are faded to zero. The
EnmoDesigned composition back-times the file: the riser bar ends on the end card's first frame and
the body loops backward from there to frame 0 (`designedMusic` in `src/designed/props.ts`), so the
hit lands on the end card whatever the reel's length, and the tail runs out under the card.

## Level

Each master is normalised to −14 LUFS integrated (ITU-R BS.1770-4, implemented in
`scripts/music/loudness.ts`: K-weighting, 400 ms blocks every 100 ms, the −70 LUFS absolute gate and
the −10 LU relative gate) and soft-limited so no sample passes −1 dBFS, then encoded with ffmpeg to
AAC at 160 kb/s in an MP4 container, 48 kHz mono. `beds.json` records what the script measured for
each file (its own loudness, ffmpeg's `ebur128` reading of the encoded file as a cross-check, the
peak, the size and the SHA-256); `test/music.test.ts` checks the files against it and against the
catalogue. Last written: pulse −14.02 LUFS (ffmpeg −14.0), warm −14.05 (−14.1), drive −14.02
(−14.0); peaks −1.07, −1.01 and −1.10 dBFS.
