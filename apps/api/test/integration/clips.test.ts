import { writeFile } from "node:fs/promises";
import path from "node:path";
import { MockLlm, AgentEscalation } from "@enmo/agents";
import type { Client, Upload } from "@enmo/db";
import {
  NoClipCutter,
  VideoAssemblyError,
  type ClipCutRequest,
  type ClipCutter,
  type TranscriptionProvider,
} from "@enmo/providers";
import {
  CLIP_LIMITS,
  clipCaptionWords,
  transcriptSentences,
  type ClipCandidateDto,
  type ClipListResponse,
  type TranscriptSegment,
} from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clipRenderProcessor } from "../../src/jobs/processors/clip-render";
import { clipsPickProcessor } from "../../src/jobs/processors/clips-pick";
import { uploadTranscribeProcessor } from "../../src/jobs/processors/upload-transcribe";
import type { QueuedJob } from "../../src/jobs/types";
import { pickState } from "../../src/services/clips";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import {
  createTeam,
  obliterateQueues,
  queuedJobs,
  sender,
  type Team,
} from "../helpers/route-fixtures";

/*
 * Clips cut from footage (Phase 2, unit G): the routes (their access rules, the 404 for another
 * client's upload or clip, the refusals), the clips.pick job with the mock agent (candidates stay
 * inside the footage, start and end on sentence boundaries and never overlap) and the clip.render
 * job with a fake cutter (the chosen range and the transcript's own words go to it).
 */

let t: TestApp;
let team: Team;
let client: Client;
const send = sender(() => t.app);

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
});

beforeEach(async () => {
  await obliterateQueues(t.deps);
  team = await createTeam();
  client = await createClient();
});

/* ── fixtures ── */

const WORD_MS = 400;
const PAUSE_MS = 300;

function segment(text: string, startMs: number): TranscriptSegment {
  const spoken = text.split(" ");
  return {
    startMs,
    endMs: startMs + spoken.length * WORD_MS,
    text,
    words: spoken.map((word, i) => ({
      text: word,
      startMs: startMs + i * WORD_MS,
      endMs: startMs + (i + 1) * WORD_MS,
    })),
  };
}

const english = (i: number) =>
  `sentence ${i} is about how the new menu was planned, tested and priced.`;
const arabic = (i: number) =>
  `الجملة ${i} تتحدث عن كيف تم تخطيط القائمة الجديدة واختبارها وتسعيرها بعناية.`;

/** `count` sentences of a recording: 5.5 s each with their words timed. */
function transcript(count: number, sentence: (i: number) => string = english): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const next = segment(sentence(i), at);
    segments.push(next);
    at = next.endMs + PAUSE_MS;
  }
  return segments;
}

interface FootageOptions {
  segments?: TranscriptSegment[];
  language?: string;
  kind?: Upload["kind"];
  status?: Upload["status"];
  transcript?: "READY" | "RUNNING" | "none";
  durationSec?: number | null;
  forClient?: Client;
}

async function seedFootage(options: FootageOptions = {}): Promise<Upload> {
  const owner = options.forClient ?? client;
  const segments = options.segments ?? transcript(60);
  const upload = await testDb().upload.create({
    data: {
      clientId: owner.id,
      kind: options.kind ?? "FOOTAGE",
      status: options.status ?? "READY",
      fileName: "interview.mp4",
      mimeType: "video/mp4",
      bytes: 10_000,
      durationSec:
        options.durationSec === undefined
          ? Math.ceil(segments.at(-1)!.endMs / 1000)
          : options.durationSec,
      note: "The owner talks about the new menu.",
    },
  });
  const key = `clients/${owner.id}/uploads/${upload.id}.mp4`;
  const stored = await testDb().upload.update({
    where: { id: upload.id },
    data: { storageKey: key, url: `http://files.test/${key}` },
  });
  const transcriptStatus = options.transcript ?? "READY";
  if (transcriptStatus !== "none") {
    await testDb().transcript.create({
      data: {
        uploadId: upload.id,
        status: transcriptStatus,
        language: options.language ?? "en",
        text: segments.map((s) => s.text).join(" "),
        segments,
        provider: "mock",
      },
    });
  }
  return stored;
}

const pickJob = (uploadId: string, attemptsMade = 0): QueuedJob => ({
  name: "clips.pick",
  data: { uploadId },
  attemptsMade,
  opts: { attempts: 3 },
});

const renderJob = (clipId: string, attemptsMade = 0): QueuedJob => ({
  name: "clip.render",
  data: { clipId },
  attemptsMade,
  opts: { attempts: 3 },
});

async function pickClips(upload: Upload) {
  await clipsPickProcessor(pickJob(upload.id), t.deps);
  return testDb().clipCandidate.findMany({
    where: { uploadId: upload.id },
    orderBy: { rank: "asc" },
  });
}

const get = (url: string, cookie = team.cookies.editor) => send("GET", url, cookie);

/* ── reading ── */

describe("GET /clips", () => {
  it("lists an upload's clips best first, leaving dropped ones out unless asked", async () => {
    const upload = await seedFootage();
    const clips = await pickClips(upload);
    expect(clips.length).toBeGreaterThan(1);
    await testDb().clipCandidate.update({
      where: { id: clips[0]!.id },
      data: { status: "DISMISSED" },
    });

    const listed = (await get(`/v1/clips?uploadId=${upload.id}`)).json<ClipListResponse>();
    expect(listed.items.map((clip) => clip.rank)).toEqual(clips.slice(1).map((clip) => clip.rank));
    expect(listed.items[0]).toMatchObject({
      uploadId: upload.id,
      clientId: client.id,
      status: "PROPOSED",
      url: null,
    });

    const all = (
      await get(`/v1/clips?uploadId=${upload.id}&includeDismissed=true`)
    ).json<ClipListResponse>();
    expect(all.items).toHaveLength(clips.length);
  });

  it("says plainly that this server cannot render when there is no video engine", async () => {
    const upload = await seedFootage();
    const listed = (await get(`/v1/clips?uploadId=${upload.id}`)).json<ClipListResponse>();
    expect(listed).toMatchObject({ canRender: false, items: [], pick: null });
    expect(listed.renderNote).toMatch(/no video engine \(ffmpeg\)/);
  });

  it("gives another client's upload the same 404 as a missing one", async () => {
    const other = await createClient();
    const upload = await seedFootage({ forClient: other });
    const foreign = await get(`/v1/clips?uploadId=${upload.id}&clientId=${client.id}`);
    const missing = await get(`/v1/clips?uploadId=nope&clientId=${client.id}`);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toEqual(missing.json());
    expect((await get(`/v1/clips?uploadId=${upload.id}&clientId=${other.id}`)).statusCode).toBe(
      200,
    );
  });
});

/* ── finding ── */

describe("POST /clips/find", () => {
  const find = (body: object, cookie = team.cookies.editor) =>
    send("POST", "/v1/clips/find", cookie, body);

  it("queues clips.pick for a transcribed recording, and won't queue a second while one waits", async () => {
    const upload = await seedFootage();
    const response = await find({ uploadId: upload.id, clientId: client.id });
    expect(response.statusCode).toBe(202);
    expect(response.json<ClipListResponse>().pick).toEqual({ state: "QUEUED", message: null });
    const jobs = (await queuedJobs(t.deps)).filter((job) => job.name === "clips.pick");
    expect(jobs.map((job) => job.data)).toEqual([{ uploadId: upload.id }]);

    const again = await find({ uploadId: upload.id });
    expect(again.statusCode).toBe(409);
    expect(again.json<{ error: { message: string } }>().error.message).toMatch(
      /already being looked for/,
    );
    expect((await queuedJobs(t.deps)).filter((job) => job.name === "clips.pick")).toHaveLength(1);
  });

  it("refuses what has no clips to find, saying why", async () => {
    const note = await seedFootage({ kind: "VOICE_NOTE" });
    const refused = await find({ uploadId: note.id });
    expect(refused.statusCode).toBe(422);
    expect(refused.json<{ error: { message: string } }>().error.message).toMatch(/Only footage/);

    const unfinished = await seedFootage({ transcript: "RUNNING" });
    expect((await find({ uploadId: unfinished.id })).statusCode).toBe(409);
    const untranscribed = await seedFootage({ transcript: "none" });
    expect((await find({ uploadId: untranscribed.id })).statusCode).toBe(409);
    const arriving = await seedFootage({ status: "UPLOADING" });
    expect((await find({ uploadId: arriving.id })).statusCode).toBe(409);

    const short = await seedFootage({ segments: transcript(2) });
    const tooShort = await find({ uploadId: short.id });
    expect(tooShort.statusCode).toBe(422);
    expect(tooShort.json<{ error: { message: string } }>().error.message).toMatch(
      /shorter than the 15 seconds/,
    );
    expect(await queuedJobs(t.deps)).toEqual([]);
  });

  it("gives another client's upload the same 404 as a missing one", async () => {
    const other = await createClient();
    const upload = await seedFootage({ forClient: other });
    const foreign = await find({ uploadId: upload.id, clientId: client.id });
    const missing = await find({ uploadId: "nope", clientId: client.id });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toEqual(missing.json());
    expect(await queuedJobs(t.deps)).toEqual([]);
  });
});

describe("footage of an archived client", () => {
  it("is not listed, searched, trimmed, kept or rendered: every route answers 404 and queues nothing", async () => {
    const upload = await seedFootage();
    const [clip] = await pickClips(upload);
    await testDb().clipCandidate.update({ where: { id: clip!.id }, data: { status: "SELECTED" } });
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });

    const cookie = team.cookies.editor;
    const answers = {
      list: await send("GET", `/v1/clips?uploadId=${upload.id}`, cookie),
      listForClient: await send(
        "GET",
        `/v1/clips?uploadId=${upload.id}&clientId=${client.id}`,
        cookie,
      ),
      find: await send("POST", "/v1/clips/find", cookie, { uploadId: upload.id }),
      render: await send("POST", "/v1/clips/render", cookie, { uploadId: upload.id }),
      trim: await send("PATCH", `/v1/clips/${clip!.id}`, cookie, {
        startMs: clip!.startMs,
        endMs: clip!.endMs,
        title: "New title",
      }),
      select: await send("POST", `/v1/clips/${clip!.id}/select`, cookie),
      dismiss: await send("POST", `/v1/clips/${clip!.id}/dismiss`, cookie),
      restore: await send("POST", `/v1/clips/${clip!.id}/restore`, cookie),
    };
    for (const [name, response] of Object.entries(answers)) {
      expect(response.statusCode, `${name}: ${response.body}`).toBe(404);
    }
    expect(await queuedJobs(t.deps)).toEqual([]);
    expect(
      await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip!.id } }),
    ).toMatchObject({ status: "SELECTED", title: clip!.title });
  });
});

describe("where the search stands", () => {
  it("reads a finished, failed or empty search from the queue's last job for this upload", async () => {
    const job = (overrides: object) => ({
      name: "clips.pick",
      data: { uploadId: "u1" },
      finishedOn: 1,
      failedReason: undefined,
      returnvalue: { created: 3 },
      isActive: () => Promise.resolve(false),
      ...overrides,
    });
    /** A queue whose open jobs (waiting or running) and finished jobs (failed or completed) are given. */
    const deps = (open: object[], done: object[]) =>
      ({
        ...t.deps,
        queues: {
          queue: () => ({
            getJobs: (types: string[]) => Promise.resolve(types.includes("active") ? open : done),
          }),
        },
      }) as unknown as typeof t.deps;

    expect(await pickState(deps([], [job({})]), "u1")).toEqual({ state: "DONE", message: null });
    expect(await pickState(deps([], [job({ returnvalue: { created: 0 } })]), "u1")).toEqual({
      state: "DONE",
      message: "No clips found in this footage",
    });
    // The most recent finished job wins.
    const failed = job({ finishedOn: 5, failedReason: "The picker couldn't find stretches" });
    expect(await pickState(deps([], [job({ finishedOn: 2 }), failed]), "u1")).toEqual({
      state: "FAILED",
      message: "The picker couldn't find stretches",
    });
    // Another upload's job says nothing about this one.
    expect(await pickState(deps([], [job({ data: { uploadId: "u2" } })]), "u1")).toBeNull();
    expect(await pickState(deps([job({})], []), "u1")).toEqual({ state: "QUEUED", message: null });
    expect(
      await pickState(deps([job({ isActive: () => Promise.resolve(true) })], []), "u1"),
    ).toEqual({ state: "RUNNING", message: null });
  });
});

describe("clips.pick", () => {
  it.each([
    ["English", english, "en"],
    ["Arabic", arabic, "ar"],
  ])(
    "proposes %s clips inside the footage, on sentence boundaries, within the limits and never overlapping",
    async (_name, sentence, language) => {
      const segments = transcript(60, sentence);
      const upload = await seedFootage({ segments, language });
      const clips = await pickClips(upload);
      const sentences = transcriptSentences(segments);
      const starts = new Set(sentences.map((s) => s.startMs));
      const ends = new Set(sentences.map((s) => s.endMs));
      const durationMs = Math.round(upload.durationSec! * 1000);

      expect(clips.length).toBeGreaterThan(1);
      expect(clips.map((clip) => clip.rank)).toEqual(clips.map((_, i) => i + 1));
      expect(clips.every((clip) => clip.status === "PROPOSED" && clip.agentRunId)).toBe(true);
      for (const [i, clip] of clips.entries()) {
        expect(starts.has(clip.startMs), `clip ${i} starts on a sentence`).toBe(true);
        expect(ends.has(clip.endMs), `clip ${i} ends on a sentence`).toBe(true);
        expect(clip.endMs).toBeLessThanOrEqual(durationMs);
        expect(clip.endMs - clip.startMs).toBeGreaterThanOrEqual(CLIP_LIMITS.minMs);
        expect(clip.endMs - clip.startMs).toBeLessThanOrEqual(CLIP_LIMITS.maxMs);
        expect(clip.score).toBeGreaterThanOrEqual(0);
        expect(clip.score).toBeLessThanOrEqual(10);
        expect(clip.title && clip.hook && clip.reason).toBeTruthy();
        // Ranked by score: the strongest is first.
        if (i > 0) expect(clip.score).toBeLessThanOrEqual(clips[i - 1]!.score);
        for (const other of clips.slice(i + 1)) {
          expect(clip.startMs < other.endMs && other.startMs < clip.endMs).toBe(false);
        }
      }
      const runs = await testDb().agentRun.findMany({
        where: { agent: "VISUAL_DIRECTOR", action: "clips" },
      });
      expect(runs).toHaveLength(1);
      expect(runs[0]).toMatchObject({ clientId: client.id, outcome: "OK" });
    },
  );

  it("never proposes a second clip over a stretch the team kept or dropped, and leaves what they chose alone", async () => {
    const upload = await seedFootage();
    const first = await pickClips(upload);
    const [kept, dropped, ...waiting] = first;
    await testDb().clipCandidate.update({ where: { id: kept!.id }, data: { status: "SELECTED" } });
    await testDb().clipCandidate.update({
      where: { id: dropped!.id },
      data: { status: "DISMISSED" },
    });

    const second = await pickClips(upload);
    const byId = new Map(second.map((clip) => [clip.id, clip]));
    expect(byId.get(kept!.id)).toMatchObject({ status: "SELECTED", rank: kept!.rank });
    expect(byId.get(dropped!.id)).toMatchObject({ status: "DISMISSED" });
    // The proposals that were waiting are replaced by new ones, which keep clear of the two.
    for (const old of waiting) expect(byId.has(old.id)).toBe(false);
    const fresh = second.filter((clip) => clip.status === "PROPOSED");
    expect(fresh.length).toBeGreaterThan(0);
    for (const clip of fresh) {
      for (const other of [kept!, dropped!]) {
        expect(clip.startMs < other.endMs && other.startMs < clip.endMs).toBe(false);
      }
      expect(clip.rank).toBeGreaterThan(Math.max(kept!.rank, dropped!.rank));
    }
  });

  it("marks clips found in a sample transcript, and they keep the mark once a service transcribes again", async () => {
    const upload = await seedFootage();
    const [kept] = await pickClips(upload);
    await testDb().clipCandidate.update({ where: { id: kept!.id }, data: { status: "SELECTED" } });

    // A transcription service is set now, and the team transcribes the footage again.
    const staged = path.join(t.storageDir, "staged-footage.bin");
    await writeFile(staged, "footage");
    await t.deps.storage.putPrivateFile(upload.storageKey!, staged, "video/mp4");
    const segments = transcript(60);
    const service: TranscriptionProvider = {
      name: "openai",
      transcribe: () => Promise.resolve({ language: "en", text: "", segments, durationSec: null }),
    };
    const transcribeJob: QueuedJob = {
      name: "upload.transcribe",
      data: { uploadId: upload.id },
      attemptsMade: 0,
      opts: { attempts: 3 },
    };
    await uploadTranscribeProcessor(transcribeJob, { ...t.deps, transcription: service });
    const list = async () =>
      (await get(`/v1/clips?uploadId=${upload.id}`)).json<ClipListResponse>().items;
    const before = await list();
    expect(before.length).toBeGreaterThan(1);
    expect(before.every((clip) => clip.transcriptProvider === "mock")).toBe(true);

    // What a new search finds is cut from the service's words; the kept clip is still a sample's.
    await clipsPickProcessor(pickJob(upload.id), t.deps);
    const after = await list();
    expect(after.find((clip) => clip.id === kept!.id)?.transcriptProvider).toBe("mock");
    const fresh = after.filter((clip) => clip.status === "PROPOSED");
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.every((clip) => clip.transcriptProvider === "openai")).toBe(true);
  });

  it("skips what it can't read, and a recording shorter than a clip", async () => {
    const note = await seedFootage({ kind: "VOICE_NOTE" });
    expect(await clipsPickProcessor(pickJob(note.id), t.deps)).toEqual({
      skipped: "not footage that is stored",
    });
    const pending = await seedFootage({ transcript: "RUNNING" });
    expect(await clipsPickProcessor(pickJob(pending.id), t.deps)).toEqual({
      skipped: "no transcript yet",
    });
    const short = await seedFootage({ segments: transcript(2) });
    expect(await clipsPickProcessor(pickJob(short.id), t.deps)).toMatchObject({ created: 0 });
    expect(await testDb().clipCandidate.count()).toBe(0);
  });

  it("ends with a reason the team can read when the picker can't produce a usable answer", async () => {
    const upload = await seedFootage();
    const failing = {
      ...t.deps,
      llm: new MockLlm({ faults: "VISUAL_DIRECTOR.clips:invalid*9" }),
    };
    const error = await clipsPickProcessor(pickJob(upload.id), failing).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnrecoverableError);
    expect((error as Error).message).toMatch(/couldn't find stretches that fit the rules/);
    expect(await testDb().clipCandidate.count()).toBe(0);
    expect(AgentEscalation).toBeDefined();
  });
});

/* ── trimming, keeping and dropping ── */

describe("changing a clip", () => {
  async function proposed() {
    const upload = await seedFootage();
    const clips = await pickClips(upload);
    return { upload, clips };
  }
  const patch = (id: string, body: object, query = "") =>
    send("PATCH", `/v1/clips/${id}${query}`, team.cookies.editor, body);
  const move = (id: string, action: string, query = "") =>
    send("POST", `/v1/clips/${id}/${action}${query}`, team.cookies.editor);

  it("moves a new start and end to word edges, and renames", async () => {
    const { clips } = await proposed();
    const clip = clips[0]!;
    // 1 ms into a word and 1 ms before the end of another: both land on the word's edge.
    const response = await patch(clip.id, {
      startMs: clip.startMs + WORD_MS + 1,
      endMs: clip.endMs - 1,
      title: "A tighter cut",
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<ClipCandidateDto>()).toMatchObject({
      startMs: clip.startMs + WORD_MS,
      endMs: clip.endMs,
      title: "A tighter cut",
      status: "PROPOSED",
    });
  });

  it("refuses a trim that is too short, too long, past the footage, backwards or over another clip", async () => {
    const { upload, clips } = await proposed();
    const clip = clips[0]!;
    const refused = async (body: object) => (await patch(clip.id, body)).statusCode;
    expect(await refused({ startMs: clip.startMs, endMs: clip.startMs + 1_000 })).toBe(422);
    expect(await refused({ startMs: clip.startMs, endMs: clip.startMs + 95_000 })).toBe(422);
    expect(await refused({ startMs: clip.endMs, endMs: clip.startMs })).toBe(422);
    expect(
      await refused({ startMs: 0, endMs: Math.round(upload.durationSec! * 1000) + 5_000 }),
    ).toBe(422);
    // The latest other clip: a 16 s range centred on its start runs into it.
    const [later] = clips
      .filter((other) => other.id !== clip.id)
      .sort((a, b) => b.startMs - a.startMs);
    expect(await refused({ startMs: later!.startMs - 8_000, endMs: later!.startMs + 8_000 })).toBe(
      409,
    );
    const unchanged = await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip.id } });
    expect([unchanged.startMs, unchanged.endMs]).toEqual([clip.startMs, clip.endMs]);
  });

  it("keeps, drops and brings back, refusing what the clip's state does not allow", async () => {
    const { clips } = await proposed();
    const [a, b] = clips;
    expect((await move(a!.id, "select")).json<ClipCandidateDto>().status).toBe("SELECTED");
    expect((await move(a!.id, "select")).json<ClipCandidateDto>().status).toBe("SELECTED");
    expect((await move(a!.id, "dismiss")).json<ClipCandidateDto>().status).toBe("DISMISSED");
    expect((await move(a!.id, "restore")).json<ClipCandidateDto>().status).toBe("PROPOSED");

    // A dropped clip can't be trimmed, and can't come back over one the team made in its place.
    await move(b!.id, "dismiss");
    expect((await patch(b!.id, { startMs: b!.startMs, endMs: b!.endMs })).statusCode).toBe(409);
    await testDb().clipCandidate.update({
      where: { id: a!.id },
      data: { startMs: b!.startMs, endMs: b!.endMs },
    });
    expect((await move(b!.id, "restore")).statusCode).toBe(409);

    await testDb().clipCandidate.update({ where: { id: a!.id }, data: { status: "RENDERING" } });
    for (const action of ["select", "dismiss", "restore"]) {
      expect((await move(a!.id, action)).statusCode, action).toBe(409);
    }
    expect((await patch(a!.id, { startMs: a!.startMs, endMs: a!.endMs })).statusCode).toBe(409);
  });

  it("turns a rendered clip whose range moved back into a kept one, and removes its file", async () => {
    const { clips } = await proposed();
    const clip = clips[0]!;
    const key = `clients/${client.id}/clips/${clip.id}-1.mp4`;
    const posterKey = `clients/${client.id}/clips/${clip.id}-1-poster.jpg`;
    const staged = path.join(t.storageDir, "staged-render.bin");
    await writeFile(staged, "old render");
    await t.deps.storage.putPrivateFile(key, staged, "video/mp4");
    await t.deps.storage.putPrivateFile(posterKey, staged, "image/jpeg");
    await testDb().clipCandidate.update({
      where: { id: clip.id },
      data: {
        status: "READY",
        storageKey: key,
        url: "http://files.test/x.mp4",
        durationSec: 20,
        bytes: 10,
      },
    });
    // A new title alone keeps the render.
    expect(
      (
        await patch(clip.id, { startMs: clip.startMs, endMs: clip.endMs, title: "Renamed" })
      ).json<ClipCandidateDto>(),
    ).toMatchObject({ status: "READY", url: `/v1/clips/${clip.id}/file` });
    expect(await t.deps.storage.statObject("private", key)).not.toBeNull();

    const trimmed = await patch(clip.id, { startMs: clip.startMs + WORD_MS, endMs: clip.endMs });
    expect(trimmed.json<ClipCandidateDto>()).toMatchObject({
      status: "SELECTED",
      url: null,
      posterUrl: null,
      durationSec: null,
    });
    expect(await t.deps.storage.statObject("private", key)).toBeNull();
    expect(await t.deps.storage.statObject("private", posterKey)).toBeNull();
  });

  it("gives another client's clip the same 404 as a missing one, on every route", async () => {
    const { clips } = await proposed();
    const other = await createClient();
    const query = `?clientId=${other.id}`;
    const missing = (await patch("nope", { startMs: 0, endMs: 20_000 }, query)).json<unknown>();
    expect(missing).toMatchObject({ error: { code: "NOT_FOUND" } });
    const attempts = [
      await patch(clips[0]!.id, { startMs: clips[0]!.startMs, endMs: clips[0]!.endMs }, query),
      await move(clips[0]!.id, "select", query),
      await move(clips[0]!.id, "dismiss", query),
      await move(clips[0]!.id, "restore", query),
    ];
    for (const response of attempts) {
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual(missing);
    }
    expect(
      (await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clips[0]!.id } })).status,
    ).toBe("PROPOSED");
  });
});

/* ── rendering ── */

/** A cutter that records what it was asked and writes nothing. */
function fakeCutter(
  behaviour: (request: ClipCutRequest) => Promise<void> = () => Promise.resolve(),
): ClipCutter & { requests: ClipCutRequest[] } {
  const requests: ClipCutRequest[] = [];
  return {
    name: "ffmpeg",
    requests,
    async cut(request) {
      requests.push(request);
      await behaviour(request);
      return {
        storageKey: request.outKey,
        // Clips are private footage: the real cutter writes them to the private space and has no
        // public URL to give.
        url: null,
        posterKey: request.outKey.replace(/\.mp4$/, "-poster.jpg"),
        posterUrl: null,
        durationSec: Math.round(((request.endMs - request.startMs) / 1000) * 30) / 30,
        bytes: 123_456,
        captionWords: request.words.length,
      };
    },
  };
}

describe("POST /clips/render without a video engine", () => {
  it("says so plainly, queues nothing and leaves the kept clips as they are", async () => {
    const upload = await seedFootage();
    const [clip] = await pickClips(upload);
    await testDb().clipCandidate.update({ where: { id: clip!.id }, data: { status: "SELECTED" } });
    const response = await send("POST", "/v1/clips/render", team.cookies.editor, {
      uploadId: upload.id,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json<{ error: { message: string } }>().error.message).toMatch(
      /no video engine \(ffmpeg\), so clips can't be rendered yet/,
    );
    expect(await queuedJobs(t.deps, "media")).toEqual([]);
    expect(
      (await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip!.id } })).status,
    ).toBe("SELECTED");
  });

  it("fails the clip with that same sentence if a job reaches it anyway", async () => {
    const upload = await seedFootage();
    const [clip] = await pickClips(upload);
    await testDb().clipCandidate.update({ where: { id: clip!.id }, data: { status: "RENDERING" } });
    expect(t.deps.clipCutter).toBeInstanceOf(NoClipCutter);
    const error = await clipRenderProcessor(renderJob(clip!.id), t.deps).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnrecoverableError);
    const row = await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip!.id } });
    expect(row.status).toBe("FAILED");
    expect(row.error).toMatch(/no video engine \(ffmpeg\)/);
  });
});

describe("with a video engine", () => {
  let engine: TestApp;
  let engineTeam: Team;

  beforeAll(async () => {
    engine = await buildTestApp({ env: { FFMPEG_PATH: "/opt/ffmpeg/bin/ffmpeg" } });
  });

  afterAll(async () => {
    await obliterateQueues(engine.deps);
    await engine.close();
  });

  beforeEach(async () => {
    await obliterateQueues(engine.deps);
    engineTeam = await createTeam();
  });

  const render = (body: object) =>
    engine.app.inject({
      method: "POST",
      url: "/v1/clips/render",
      headers: browserHeaders(engineTeam.cookies.editor),
      payload: body,
    });

  it("queues clip.render for each kept clip only, and marks them rendering", async () => {
    const upload = await seedFootage();
    const clips = await pickClips(upload);
    const [a, b, c] = clips;
    await testDb().clipCandidate.update({ where: { id: a!.id }, data: { status: "SELECTED" } });
    await testDb().clipCandidate.update({ where: { id: b!.id }, data: { status: "SELECTED" } });

    const response = await render({ uploadId: upload.id, clientId: client.id });
    expect(response.statusCode).toBe(202);
    const body = response.json<ClipListResponse>();
    expect(body.canRender).toBe(true);
    expect(
      body.items
        .filter((clip) => clip.status === "RENDERING")
        .map((clip) => clip.id)
        .sort(),
    ).toEqual([a!.id, b!.id].sort());
    expect(body.items.find((clip) => clip.id === c!.id)!.status).toBe("PROPOSED");
    const jobs = await queuedJobs(engine.deps, "media");
    expect(
      jobs
        .filter((job) => job.name === "clip.render")
        .map((job) => job.data)
        .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))),
    ).toEqual(
      [{ clipId: a!.id }, { clipId: b!.id }].sort((x, y) =>
        JSON.stringify(x).localeCompare(JSON.stringify(y)),
      ),
    );
  });

  it("refuses when nothing is kept, and gives another client's upload a 404", async () => {
    const upload = await seedFootage();
    await pickClips(upload);
    const none = await render({ uploadId: upload.id });
    expect(none.statusCode).toBe(409);
    expect(none.json<{ error: { message: string } }>().error.message).toMatch(
      /Keep at least one clip/,
    );
    const other = await createClient();
    const foreign = await render({ uploadId: upload.id, clientId: other.id });
    expect(foreign.statusCode).toBe(404);
    expect(await queuedJobs(engine.deps, "media")).toEqual([]);
  });
});

describe("clip.render", () => {
  async function rendering(options: FootageOptions = {}) {
    const upload = await seedFootage(options);
    const [clip] = await pickClips(upload);
    await testDb().clipCandidate.update({ where: { id: clip!.id }, data: { status: "RENDERING" } });
    return {
      upload,
      clip: await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip!.id } }),
    };
  }

  it("cuts the chosen range with the transcript's own words and marks the clip READY", async () => {
    const segments = transcript(60);
    const { upload, clip } = await rendering({ segments });
    const cutter = fakeCutter();
    await clipRenderProcessor(renderJob(clip.id), { ...t.deps, clipCutter: cutter });

    expect(cutter.requests).toHaveLength(1);
    const request = cutter.requests[0]!;
    expect(request).toMatchObject({
      sourceKey: upload.storageKey,
      startMs: clip.startMs,
      endMs: clip.endMs,
      language: "en",
    });
    // A new key each render, with 128 random bits.
    expect(request.outKey).toMatch(
      new RegExp(`^clients/${client.id}/clips/${clip.id}-[0-9a-f]{32}\\.mp4$`),
    );
    // The captions are the transcript's words in the range, timed from the start of the clip.
    expect(request.words).toEqual(clipCaptionWords(segments, clip.startMs, clip.endMs));
    const inRange = segments
      .flatMap((segment) => segment.words)
      .filter((word) => word.startMs >= clip.startMs && word.endMs <= clip.endMs)
      .map((word) => word.text);
    expect(request.words.map((word) => word.text)).toEqual(inRange);
    expect(request.words[0]!.startMs).toBe(0);

    const row = await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip.id } });
    expect(row).toMatchObject({ status: "READY", error: null, bytes: 123_456 });
    expect(row).toMatchObject({ storageKey: request.outKey, url: null, posterUrl: null });
    // The length is the chosen range to within a frame.
    expect(Math.abs(row.durationSec! - (clip.endMs - clip.startMs) / 1000)).toBeLessThan(1 / 30);
  });

  it("removes the older render and its poster from the private space once the new one is cut", async () => {
    const { clip } = await rendering();
    const oldKey = `clients/${client.id}/clips/${clip.id}-${"0".repeat(32)}.mp4`;
    const oldPoster = `clients/${client.id}/clips/${clip.id}-${"0".repeat(32)}-poster.jpg`;
    const staged = path.join(t.storageDir, "staged-old-render.bin");
    await writeFile(staged, "an older render");
    await t.deps.storage.putPrivateFile(oldKey, staged, "video/mp4");
    await t.deps.storage.putPrivateFile(oldPoster, staged, "image/jpeg");
    await testDb().clipCandidate.update({ where: { id: clip.id }, data: { storageKey: oldKey } });

    const cutter = fakeCutter();
    await clipRenderProcessor(renderJob(clip.id), { ...t.deps, clipCutter: cutter });

    expect(await t.deps.storage.statObject("private", oldKey)).toBeNull();
    expect(await t.deps.storage.statObject("private", oldPoster)).toBeNull();
    const row = await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip.id } });
    expect(row).toMatchObject({ status: "READY", storageKey: cutter.requests[0]!.outKey });
  });

  it("hands Arabic words over whole, in order, with the language", async () => {
    const segments = transcript(60, arabic);
    const { clip } = await rendering({ segments, language: "ar" });
    const cutter = fakeCutter();
    await clipRenderProcessor(renderJob(clip.id), { ...t.deps, clipCutter: cutter });
    const request = cutter.requests[0]!;
    expect(request.language).toBe("ar");
    expect(request.words.length).toBeGreaterThan(20);
    expect(request.words.every((word) => /[؀-ۿ0-9]/.test(word.text))).toBe(true);
    expect(request.words.slice(0, 3).map((word) => word.text)).toEqual(
      segments
        .flatMap((s) => s.words)
        .filter((word) => word.startMs >= clip.startMs)
        .slice(0, 3)
        .map((word) => word.text),
    );
  });

  it("retries a hiccup, and fails the clip with the reason once retries are gone", async () => {
    const { clip } = await rendering();
    const hiccup = fakeCutter(() =>
      Promise.reject(new VideoAssemblyError("Could not store it", { retryable: true })),
    );
    const first = await clipRenderProcessor(renderJob(clip.id, 0), {
      ...t.deps,
      clipCutter: hiccup,
    }).catch((e: unknown) => e);
    expect(first).toBeInstanceOf(VideoAssemblyError);
    expect(
      (await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip.id } })).status,
    ).toBe("RENDERING");

    const last = await clipRenderProcessor(renderJob(clip.id, 2), {
      ...t.deps,
      clipCutter: hiccup,
    }).catch((e: unknown) => e);
    expect(last).toBeInstanceOf(UnrecoverableError);
    expect(
      await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip.id } }),
    ).toMatchObject({
      status: "FAILED",
      error: "Could not store it",
    });

    // A failed clip can be kept again and rendered once more.
    const reselected = await send("POST", `/v1/clips/${clip.id}/select`, team.cookies.editor);
    expect(reselected.json<ClipCandidateDto>()).toMatchObject({ status: "SELECTED", error: null });
  });

  it("fails at once when ffmpeg can't do it, and skips a clip nobody asked to render", async () => {
    const { clip } = await rendering();
    const broken = fakeCutter(() =>
      Promise.reject(
        new VideoAssemblyError("ffmpeg exited with 1 while cutting the clip", { retryable: false }),
      ),
    );
    await expect(
      clipRenderProcessor(renderJob(clip.id, 0), { ...t.deps, clipCutter: broken }),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(
      (await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip.id } })).error,
    ).toMatch(/ffmpeg exited with 1/);

    const cutter = fakeCutter();
    expect(
      await clipRenderProcessor(renderJob(clip.id), { ...t.deps, clipCutter: cutter }),
    ).toEqual({
      skipped: "not waiting to be rendered",
    });
    expect(cutter.requests).toEqual([]);
  });

  it("fails the clip when its footage or transcript has gone", async () => {
    const { upload, clip } = await rendering();
    await testDb().upload.update({ where: { id: upload.id }, data: { status: "FAILED" } });
    await expect(
      clipRenderProcessor(renderJob(clip.id), { ...t.deps, clipCutter: fakeCutter() }),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(
      (await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip.id } })).error,
    ).toMatch(/footage .* isn't available/);
  });
});
