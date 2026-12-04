import { AgentEscalation, BudgetExceeded } from "@enmo/agents";
import { defaultVisualStyle, type ReadOutput } from "@enmo/shared";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Deps } from "../deps";
import { runAgentFor } from "../orchestrator/agent-run";
import type { ServiceUser } from "./actor";
import { improveRequest, readMessage, type MessageToRead } from "./read-message";

vi.mock("../orchestrator/agent-run", () => ({ runAgentFor: vi.fn() }));

const PHOTOS = [
  { id: "cmx4go6k2000v28l4r9jsp9oh", fileName: "rolls.jpg", note: "Rolls in four finishes" },
  { id: "cmx4go6j0000u28l4hhbtq9xh", fileName: "clear.jpg", note: "Clear roll" },
];

const client = {
  id: "c1",
  name: "Barada Pack",
  timezone: "Africa/Cairo",
  brandVoice: "Plain.",
  bannedWords: [],
  visualStyle: defaultVisualStyle(),
  enabledPlatforms: ["INSTAGRAM"],
  discovery: null,
  archivedAt: null,
} as unknown as MessageToRead["client"];

const stored = vi.fn();

const deps = {
  storage: { get: stored },
  config: { READER_MODEL: "claude-haiku-5-5" },
  logger: { warn: vi.fn() },
  prisma: {
    upload: { findMany: vi.fn().mockResolvedValue(PHOTOS) },
    chatMessage: { findMany: vi.fn().mockResolvedValue([]) },
    client: { findUnique: vi.fn().mockResolvedValue(client) },
  },
} as unknown as Deps;

const asked = (message: string, over: Partial<MessageToRead> = {}): MessageToRead => ({
  client,
  threadId: null,
  message,
  chosen: null,
  changing: false,
  picture: null,
  ...over,
});

const output: ReadOutput = {
  intent: "image",
  newPicture: true,
  picture: "A clear PET roll on a wooden table.",
  change: "",
  aspectRatio: "9:16",
  photoIds: ["photo2"],
  modest: true,
  understood: "صورة لرول شفاف على طاولة خشب.</br>",
};

const answers = (value: object) => vi.mocked(runAgentFor).mockResolvedValue({ output: value });
const fails = (error: Error) => vi.mocked(runAgentFor).mockRejectedValue(error);
const escalation = () =>
  new AgentEscalation({ agent: "MANAGER", action: "read", reason: "INVALID_OUTPUT", issues: [] });

// In braces: vitest would run a returned mock as the test's clean-up.
beforeEach(() => {
  vi.mocked(runAgentFor).mockReset();
});
afterEach(() => vi.useRealTimers());

describe("readMessage", () => {
  it("takes the reader's word for it, with the photos' own ids back and the sentence tidied", async () => {
    answers(output);
    const reading = await readMessage(deps, asked("بدي صورة لرول شفاف على طاولة خشب"));
    expect(reading).toMatchObject({
      intent: "image",
      picture: "A clear PET roll on a wooden table.",
      referenceIds: ["cmx4go6j0000u28l4hhbtq9xh"],
      understood: "صورة لرول شفاف على طاولة خشب.",
    });
    const [, key, input, , options] = vi.mocked(runAgentFor).mock.calls[0]!;
    expect(key).toBe("MANAGER.read");
    expect(input).toMatchObject({ photos: [{ id: "photo1" }, { id: "photo2" }] });
    expect(options).toEqual({ model: "claude-haiku-5-5", maxRetries: 1, images: [] });
  });

  it("shows the reader the picture a message may be about, and manages without its file", async () => {
    answers({ ...output, newPicture: false });
    const png = await sharp({
      create: { width: 900, height: 1600, channels: 3, background: "#c8a27a" },
    })
      .png()
      .toBuffer();
    const picture = {
      description: "An iced latte.",
      aspectRatio: "9:16",
      storageKey: "a.png",
    } as const;
    stored.mockResolvedValueOnce({ body: png, mimeType: "image/png" });
    await readMessage(deps, asked("شيل الزريعة", { picture }));
    const [, , input, , options] = vi.mocked(runAgentFor).mock.calls[0]!;
    expect(input).toMatchObject({
      picture: { description: "An iced latte.", aspectRatio: "9:16" },
    });
    expect(options?.images).toMatchObject([{ type: "image", width: 432, height: 768 }]);

    stored.mockRejectedValueOnce(new Error("the storage is away"));
    await readMessage(deps, asked("شيل الزريعة", { picture }));
    expect(vi.mocked(runAgentFor).mock.calls[1]![4]?.images).toEqual([]);
  });

  it("asks nobody when the person already chose, or plainly wants a logo", async () => {
    expect((await readMessage(deps, asked("أي شيء", { chosen: "campaign" }))).intent).toBe(
      "campaign",
    );
    expect((await readMessage(deps, asked("what?", { chosen: "question" }))).intent).toBe(
      "question",
    );
    expect((await readMessage(deps, asked("design me a logo"))).intent).toBe("logo");
    expect(runAgentFor).not.toHaveBeenCalled();
  });

  it("reads the picture when the person pressed the button for one", async () => {
    answers(output);
    await readMessage(deps, asked("رول شفاف", { chosen: "image" }));
    expect(runAgentFor).toHaveBeenCalledOnce();
  });

  it("falls back on the word rules when the reader can't answer", async () => {
    for (const error of [
      escalation(),
      new BudgetExceeded({ day: "2026-12-03", used: 1, cap: 1 }),
    ]) {
      fails(error);
      expect(await readMessage(deps, asked("a photo of the shop front"))).toMatchObject({
        intent: "image",
        picture: "a photo of the shop front",
        referenceIds: [],
        understood: "",
      });
    }
  });

  it("falls back on them when the answer doesn't come in time", async () => {
    vi.useFakeTimers();
    vi.mocked(runAgentFor).mockReturnValue(new Promise(() => undefined));
    const reading = readMessage(deps, asked("plan a campaign for Friday"));
    await vi.advanceTimersByTimeAsync(9_500);
    expect((await reading).intent).toBe("campaign");
  });
});

describe("improveRequest", () => {
  const user = { id: "u1" } as ServiceUser;
  const body = { clientId: "c1", text: " بدي ريل للرولات " };

  it("gives the clear request back, and what is missing", async () => {
    answers({ text: "ريل عن الرولات.", missing: ["ما المدة؟", " "] });
    expect(await improveRequest(deps, user, body)).toEqual({
      text: "ريل عن الرولات.",
      missing: ["ما المدة؟"],
    });
    expect(vi.mocked(runAgentFor).mock.calls[0]![2]).toMatchObject({ text: "بدي ريل للرولات" });
  });

  it("says so in plain words when it can't, and never loses what was typed", async () => {
    fails(escalation());
    await expect(improveRequest(deps, user, body)).rejects.toThrow("Send it as it is");
    fails(new BudgetExceeded({ day: "2026-12-03", used: 1, cap: 1 }));
    await expect(improveRequest(deps, user, body)).rejects.toThrow("AI allowance");
  });
});
