# Reviews of Phase 2 (11 October 2026)

Three read-only review passes of `moe/phase2`, each by an agent that did not write the code. Each
file lists its findings with where, what is wrong, a failure scenario and a suggested fix, then what
was checked and found sound, then what was not covered. Nothing was run during the reviews; paths
were traced through the source.

| File                                                         | Scope                                                                              | Reviewed at | High | Medium | Low |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ----------- | ---- | ------ | --- |
| [Pass 1](2026-10-11-phase2-1-public-links.md)                | Everything reachable without a login: the approval, report and contract links      | `0ac569c`   | 0    | 2      | 3   |
| [Pass 2a](2026-10-11-phase2-2a-files-and-outside-content.md) | The website reader, uploads, transcription and clips, link previews                | `0ac569c`   | 0    | 4      | 7   |
| [Pass 2b](2026-10-11-phase2-2b-fixes-and-team-routes.md)     | The fixes for passes 1 and 2a, permissions on team routes, outside text and agents | `c1c5f7f`   | 0    | 3      | 10  |

## What happened to the findings

The files are kept as written, so they describe the code as it was reviewed, not as it is now. Of
the 29 findings, 27 are fixed, each with a test that failed before the fix:

- Pass 1: all five, in `eb17d10`, `43a0b10`, `25d50e6`, `087e6d3` and `31e9c0a`. Two follow-ups in
  `ab33261` and `405f165`.
- Pass 2a: all eleven, and the note about the transcription address, in `cf78cc1` to `0e89185`.
- Pass 2b: eleven of thirteen, in `7441041` to `ee1f520`.

Not fixed, by choice (both low, from pass 2b): a label in the skill-file history when the Analyst
wrote a version, and a warning when website text came from parts of a page a visitor can't see.

## Still open

- The eleven fixes for pass 2b have had no review of their own, only their tests.
- These were agent reviews. A person should still read the client-approval rule
  (`apps/api/src/services/client-gate.ts`), the public link routes, the upload routes, the ffmpeg
  input handling and the website reader.
- Raw client footage is private now: it is written to a private space (a directory `/files`
  cannot reach, or the R2 bucket named by `R2_PRIVATE_BUCKET`) and read only through the API, by
  signed-in people, with no link at all. On R2 without `R2_PRIVATE_BUCKET` it still sits in the
  public bucket under a 128-bit random key, which is the old protection, and the Footage shelf and
  the Integrations screen say so. Set the bucket before real client footage goes in.
- ffmpeg is started with a minimal environment, but not in a separate low-privilege worker.
