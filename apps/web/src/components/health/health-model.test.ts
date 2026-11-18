import { HealthListResponse, type HealthItemDto, type SettingRowDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import {
  acknowledgeProblem,
  BUILD_MISMATCH_NOTE,
  buildLines,
  CAUSE_LABEL,
  CAUSE_MEANING,
  causesShown,
  emptyHealthWords,
  hasNoSuchRoute,
  hasStoppedStep,
  healthByTask,
  isCountedOnly,
  openHref,
  queueCounts,
  queueLabel,
  readingOf,
  readProblem,
  refreshFailed,
  RETRY_LABEL,
  schedulerLine,
  setAsideDay,
  settingGroups,
  settingValue,
  splitHealth,
  staleLine,
  stoppedStepReadings,
  taskHealthId,
  utcStamp,
  worthALook,
  type EscalationRef,
} from "./health-model";

function item(fields: Partial<HealthItemDto> = {}): HealthItemDto {
  return {
    id: "agent-task:t1",
    fingerprint: "escalated@2026-11-14T08:00:00.000Z",
    cause: "work",
    source: "alert",
    kind: "escalated",
    title: "p1's motion design needs you.",
    explanation: "The agent broke the same rule on all 3 attempts.",
    playbook: "rules.same-failure",
    retry: "may_pass",
    retryNote: null,
    setting: null,
    entityType: "AgentTask",
    entityId: "t1",
    clientId: "cl1",
    campaignId: "c1",
    postId: "p1",
    href: "/brief/c1",
    action: null,
    acknowledged: null,
    createdAt: "2026-11-14T08:00:00.000Z",
    ...fields,
  };
}

function setting(fields: Partial<SettingRowDto> = {}): SettingRowDto {
  return {
    name: "LOG_LEVEL",
    group: "Server",
    state: "default",
    value: "info",
    note: null,
    ...fields,
  };
}

describe("the words for a cause and a Retry verdict", () => {
  it("names each cause and says who can do something about it", () => {
    expect(CAUSE_LABEL).toEqual({
      work: "Stuck work",
      setting: "A setting",
      code: "A code fault",
      unknown: "Not known yet",
    });
    expect(CAUSE_MEANING.work).toBe("Something in the app moves it.");
    expect(CAUSE_MEANING.setting).toBe(
      "Changed in the server's settings or the client's accounts.",
    );
    expect(CAUSE_MEANING.code).toBe("Needs a release. Nothing here can fix it.");
    expect(CAUSE_MEANING.unknown).toBe("This kind of failure has no explanation yet.");
  });

  it("keeps the system's own names for its parts out of what people read", () => {
    const shown = [
      ...Object.values(CAUSE_LABEL),
      ...Object.values(CAUSE_MEANING),
      ...Object.values(RETRY_LABEL),
      emptyHealthWords(true).description,
      emptyHealthWords(false).description,
      readProblem(null, "The health list couldn't be read."),
      staleLine(Date.UTC(2026, 10, 15, 7, 17)),
    ];
    for (const words of shown) expect(words).not.toMatch(/playbook|sweeper/i);
  });

  it("explains only the causes on the list, in one order", () => {
    expect(causesShown([])).toEqual([]);
    expect(
      causesShown([item({ cause: "unknown" }), item({ cause: "work" }), item({ cause: "work" })]),
    ).toEqual(["work", "unknown"]);
  });

  it("says whether Retry can work, in the same words everywhere", () => {
    expect(RETRY_LABEL).toEqual({
      should_pass: "Retry should pass",
      may_pass: "Retry may pass",
      unlikely: "Retry is unlikely to pass",
      cannot: "Retry cannot work",
    });
    expect(readingOf(item({ retry: "should_pass" })).verdict).toEqual({
      label: "Retry should pass",
      tone: "positive",
    });
    expect(readingOf(item({ retry: "may_pass" })).verdict?.tone).toBe("neutral");
    expect(readingOf(item({ retry: "unlikely" })).verdict?.tone).toBe("warning");
    expect(readingOf(item({ retry: "cannot" })).verdict).toEqual({
      label: "Retry cannot work",
      tone: "warning",
    });
  });

  it("gives no verdict, and no note about Retry, where Retry isn't what resolves it", () => {
    expect(readingOf(item({ retry: null, retryNote: "Uses the image provider again." }))).toEqual({
      explanation: "The agent broke the same rule on all 3 attempts.",
      verdict: null,
      retryNote: null,
    });
    expect(
      readingOf(item({ retry: "may_pass", retryNote: "Uses the image provider again." })).retryNote,
    ).toBe("Uses the image provider again.");
  });
});

describe("a campaign's stopped steps", () => {
  it("finds each stopped step's item by its task", () => {
    const stopped = item();
    const byTask = healthByTask([
      stopped,
      item({ id: "post:p9", entityType: "Post" }),
      item({ id: "setting:video-model", entityType: "Setting" }),
    ]);
    expect(taskHealthId("t1")).toBe("agent-task:t1");
    expect([...byTask.keys()]).toEqual(["t1"]);
    expect(byTask.get("t1")).toBe(stopped);
    expect(healthByTask(undefined).size).toBe(0);
  });

  describe("which card carries what the list says", () => {
    const FIRST_STOP = "2026-11-14T08:00:00.000Z";
    const SECOND_STOP = "2026-11-14T10:30:00.000Z";
    const card = (messageId: string, taskId: string, at: string): EscalationRef => ({
      messageId,
      taskId,
      at,
    });
    const stoppedAt = (finishedAt: string | null, status: "ESCALATED" | "FAILED" = "ESCALATED") =>
      new Map([["t1", { status, finishedAt }]]);
    const onCards = (
      cards: readonly EscalationRef[],
      tasks: Parameters<typeof stoppedStepReadings>[1],
      items: readonly HealthItemDto[] | undefined,
    ) => [...stoppedStepReadings(cards, tasks, items).keys()];

    it("puts the list's words on the card of the stop they are about", () => {
      const readings = stoppedStepReadings([card("m1", "t1", FIRST_STOP)], stoppedAt(FIRST_STOP), [
        item({ retry: "cannot", createdAt: FIRST_STOP }),
      ]);
      expect([...readings]).toEqual([
        [
          "m1",
          {
            explanation: "The agent broke the same rule on all 3 attempts.",
            verdict: { label: "Retry cannot work", tone: "warning" },
            retryNote: null,
          },
        ],
      ]);
      // A failed step is stopped too, and the same moment written another way is the same moment.
      expect(
        onCards([card("m1", "t1", FIRST_STOP)], stoppedAt("2026-11-14T08:00:00Z", "FAILED"), [
          item({ createdAt: "2026-11-14T11:00:00.000+03:00" }),
        ]),
      ).toEqual(["m1"]);
    });

    it("stopped, retried, stopped again for another reason: only the newest card carries it", () => {
      // The step stopped on its rules, was retried, and the model then refused. One item, about
      // the second stop; two cards, the older one under its old reason.
      const cards = [card("m-rules", "t1", FIRST_STOP), card("m-refused", "t1", SECOND_STOP)];
      const refused = item({
        explanation: "The model refused to answer this request.",
        retry: "unlikely",
        createdAt: SECOND_STOP,
      });
      const readings = stoppedStepReadings(cards, stoppedAt(SECOND_STOP), [refused]);
      expect([...readings.keys()]).toEqual(["m-refused"]);
      expect(readings.get("m-refused")?.explanation).toBe(
        "The model refused to answer this request.",
      );
      // Whatever order the cards come in, and for two written in the same moment the later one.
      expect(onCards([...cards].reverse(), stoppedAt(SECOND_STOP), [refused])).toEqual([
        "m-refused",
      ]);
      expect(
        onCards(
          [card("m2", "t1", SECOND_STOP), card("m1", "t1", SECOND_STOP)],
          stoppedAt(SECOND_STOP),
          [refused],
        ),
      ).toEqual(["m2"]);
    });

    it("a reading kept from the stop before shows on no card of the new stop", () => {
      // The step has stopped again, and the list in hand was read before the Retry: it is about
      // the first stop. Until the next read lands, and for good if that read fails, no card has it.
      const cards = [card("m-first", "t1", FIRST_STOP), card("m-second", "t1", SECOND_STOP)];
      const kept = [item({ createdAt: FIRST_STOP })];
      expect(onCards(cards, stoppedAt(SECOND_STOP), kept)).toEqual([]);
      // The next read is about the stop that stands, and its words go on the newest card.
      expect(onCards(cards, stoppedAt(SECOND_STOP), [item({ createdAt: SECOND_STOP })])).toEqual([
        "m-second",
      ]);
      // A step with no hand-over time on record can't be matched to an item.
      expect(onCards(cards, stoppedAt(null), kept)).toEqual([]);
    });

    it("adds nothing for a step that moved on, one the list doesn't hold, or one it has no words for", () => {
      const cards = [card("m1", "t1", FIRST_STOP)];
      const about = [item({ createdAt: FIRST_STOP })];
      // Retried and back in the pipeline.
      expect(
        onCards(cards, new Map([["t1", { status: "QUEUED" as const, finishedAt: null }]]), about),
      ).toEqual([]);
      // No item for the step, no list at all (not read, or the read failed), or tasks not in yet.
      expect(onCards(cards, stoppedAt(FIRST_STOP), [item({ id: "post:p9" })])).toEqual([]);
      expect(onCards(cards, stoppedAt(FIRST_STOP), undefined)).toEqual([]);
      expect(onCards(cards, undefined, about)).toEqual([]);
      // A failure the list has no explanation for.
      expect(
        onCards(cards, stoppedAt(FIRST_STOP), [
          item({ cause: "unknown", explanation: null, retry: null, createdAt: FIRST_STOP }),
        ]),
      ).toEqual([]);
    });
  });

  it("reads the campaign's health only while a step waits for a person", () => {
    const tasks = new Map([
      ["t1", { status: "ESCALATED" as const }],
      ["t2", { status: "QUEUED" as const }],
      ["t3", { status: "FAILED" as const }],
    ]);
    expect(hasStoppedStep(["t1"], tasks)).toBe(true);
    expect(hasStoppedStep(["t2", "t3"], tasks)).toBe(true);
    // Retried and back in the pipeline, not listed, or not known yet.
    expect(hasStoppedStep(["t2"], tasks)).toBe(false);
    expect(hasStoppedStep(["gone"], tasks)).toBe(false);
    expect(hasStoppedStep([], tasks)).toBe(false);
    expect(hasStoppedStep(["t1"], undefined)).toBe(false);
  });
});

describe("the list", () => {
  it("keeps open items and the ones set aside apart, each in the API's order", () => {
    const ack = { by: "Rana", at: "2026-11-14T09:00:00.000Z" };
    const items = [
      item({ id: "a" }),
      item({ id: "b" }),
      item({ id: "c", acknowledged: ack }),
      item({ id: "d", acknowledged: { by: null, at: ack.at } }),
    ];
    const { open, setAside } = splitHealth(items);
    expect(open.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(setAside.map((entry) => entry.id)).toEqual(["c", "d"]);
    expect(splitHealth([])).toEqual({ open: [], setAside: [] });
  });

  it("offers Open only where it leads somewhere else", () => {
    expect(openHref("/brief/c1")).toBe("/brief/c1");
    expect(openHref("/clients/cl1?tab=accounts")).toBe("/clients/cl1?tab=accounts");
    expect(openHref("/developer?tab=status")).toBe("/developer?tab=status");
    // A setting and the server's own faults point at the tab they are listed on.
    expect(openHref("/developer?tab=health")).toBeNull();
    expect(openHref(null)).toBeNull();
  });

  it("writes the day an item was set aside in UTC", () => {
    expect(setAsideDay("2026-11-14T09:00:00.000Z")).toBe("14 Nov");
    expect(setAsideDay("2026-11-14T23:59:00.000Z")).toBe("14 Nov");
  });

  it("says an item changed when the API refuses a stale one", () => {
    expect(
      acknowledgeProblem(new ApiError(409, "CONFLICT", "This has changed since you looked")),
    ).toBe("This changed since you looked.");
    expect(acknowledgeProblem(new ApiError(404, "NOT_FOUND", "Health item not found"))).toBe(
      "This is no longer on the list.",
    );
    expect(acknowledgeProblem(new ApiError(403, "FORBIDDEN", "Not allowed"))).toBe("Not allowed");
  });

  it("says a version mismatch as one, and an outage as something to try again", () => {
    const couldnt = "The health list couldn't be read.";
    // An API from before the health list has no such route.
    expect(readProblem(new ApiError(404, "NOT_FOUND", "Route not found"), couldnt)).toBe(
      "The health list couldn't be read. The API doesn't know this request. It may be an older version than the web app: deploy them together.",
    );
    // An API whose answer this web app can't read.
    const unreadable = HealthListResponse.safeParse({ items: [{ id: "x", cause: "later" }] });
    expect(unreadable.success).toBe(false);
    expect(readProblem(unreadable.error, couldnt)).toBe(
      "The health list couldn't be read. The API answered in a form this version of the web app can't read: deploy them together.",
    );
    for (const error of [
      new ApiError(0, "NETWORK", "Can't reach the ENMO API. Check your connection."),
      new ApiError(503, "UNAVAILABLE", "Unavailable"),
      null,
    ]) {
      expect(readProblem(error, couldnt)).toBe(
        "The health list couldn't be read. Check that the API is up, then try again.",
      );
    }
  });

  it("takes only a 404 as an API that has no health list", () => {
    expect(hasNoSuchRoute(new ApiError(404, "NOT_FOUND", "Route not found"))).toBe(true);
    expect(hasNoSuchRoute(new ApiError(503, "UNAVAILABLE", "Unavailable"))).toBe(false);
    expect(hasNoSuchRoute(new ApiError(0, "NETWORK", "Can't reach the ENMO API."))).toBe(false);
    expect(hasNoSuchRoute(null)).toBe(false);
  });

  it("says nothing needs attention about the list the viewer is sent, not about the server", () => {
    expect(emptyHealthWords(true)).toEqual({
      title: "Nothing needs attention.",
      description:
        "Stopped work, settings that hold the server back and the server's own faults show here.",
    });
    // Someone who isn't sent the server's own faults isn't told they show here.
    const manager = emptyHealthWords(false);
    expect(manager.title).toBe("Nothing needs attention.");
    expect(manager.description).toBe(
      "Stopped work and settings that hold the server back show here. An admin also sees the server's own faults here.",
    );
  });

  it("says the list is older than it looks once a later read has failed", () => {
    const read = { data: [], isError: false, failureCount: 0, fetchStatus: "idle" as const };
    expect(refreshFailed(read)).toBe(false);
    // A later read failed for good, or failed and its retry is held (a hidden tab).
    expect(refreshFailed({ ...read, isError: true, failureCount: 3 })).toBe(true);
    expect(refreshFailed({ ...read, failureCount: 1, fetchStatus: "paused" })).toBe(true);
    // Still being tried: nothing is said yet.
    expect(refreshFailed({ ...read, failureCount: 1, fetchStatus: "fetching" })).toBe(false);
    // Never read: that is the failed state with its own Try again, not a stale list.
    expect(refreshFailed({ ...read, data: undefined, isError: true, failureCount: 3 })).toBe(false);
    expect(staleLine(Date.UTC(2026, 10, 15, 7, 17, 40))).toBe(
      "Couldn't refresh. Showing what was read at 15 Nov 2026 07:17 UTC.",
    );
  });
});

describe("this server", () => {
  it("writes a time the way the API writes a build's", () => {
    expect(utcStamp("2026-11-13T06:14:00.000Z")).toBe("13 Nov 2026 06:14 UTC");
    expect(utcStamp("2026-11-13T00:05:59.000Z")).toBe("13 Nov 2026 00:05 UTC");
  });

  it("shows both builds and warns only when both are stamped and differ", () => {
    const api = { id: "9c7d77c", builtAt: "2026-11-13T06:14:00.000Z" };
    expect(buildLines(api, "9c7d77c")).toEqual({
      api: "9c7d77c, packaged 13 Nov 2026 06:14 UTC",
      web: "9c7d77c",
      mismatch: false,
    });
    expect(buildLines(api, "5f53da8-dirty")).toMatchObject({
      web: "5f53da8-dirty",
      mismatch: true,
    });
    // One side without a stamp: nothing can be said about a mismatch.
    expect(buildLines(null, "9c7d77c")).toEqual({
      api: "Not a packaged build",
      web: "9c7d77c",
      mismatch: false,
    });
    expect(buildLines(api, undefined)).toMatchObject({ web: "not stamped", mismatch: false });
    expect(buildLines(null, "")).toEqual({
      api: "Not a packaged build",
      web: "not stamped",
      mismatch: false,
    });
    expect(BUILD_MISMATCH_NOTE).toBe("The web app and the API are from different builds.");
  });

  it("puts stand-ins and settings with a note first, as worth a look", () => {
    const rows = [
      setting({ name: "NODE_ENV", value: "production", state: "set" }),
      setting({
        name: "LLM_PROVIDER",
        group: "Agents",
        state: "stand_in",
        value: "mock",
        note: "A stand-in.",
      }),
      setting({ name: "ANTHROPIC_API_KEY", group: "Agents", value: null, note: "Not set." }),
      setting({ name: "DATABASE_URL", group: "Data and workers", state: "set", value: null }),
    ];
    expect(worthALook(rows).map((row) => row.name)).toEqual(["LLM_PROVIDER", "ANTHROPIC_API_KEY"]);
    expect(worthALook([rows[0]!, rows[3]!])).toEqual([]);
  });

  it("groups every setting, groups and rows in the server's order", () => {
    const rows = [
      setting({ name: "NODE_ENV" }),
      setting({ name: "LLM_PROVIDER", group: "Agents" }),
      setting({ name: "LOG_LEVEL" }),
      setting({ name: "ANTHROPIC_MODEL", group: "Agents" }),
    ];
    expect(
      settingGroups(rows).map(({ group, rows: inGroup }) => [
        group,
        inGroup.map((row) => row.name),
      ]),
    ).toEqual([
      ["Server", ["NODE_ENV", "LOG_LEVEL"]],
      ["Agents", ["LLM_PROVIDER", "ANTHROPIC_MODEL"]],
    ]);
    expect(settingGroups([])).toEqual([]);
  });

  it("shows a value, says hidden for one that is set but never shown, and nothing for a default", () => {
    expect(settingValue({ state: "set", value: "live" })).toEqual({ text: "live", hidden: false });
    expect(settingValue({ state: "stand_in", value: "mock" })).toEqual({
      text: "mock",
      hidden: false,
    });
    expect(settingValue({ state: "default", value: "info" })).toEqual({
      text: "info",
      hidden: false,
    });
    expect(settingValue({ state: "set", value: null })).toEqual({ text: "hidden", hidden: true });
    expect(settingValue({ state: "default", value: null })).toBeNull();
    expect(settingValue({ state: "stand_in", value: null })).toBeNull();
  });
});

describe("queues and timed jobs", () => {
  it("names the queues in plain words and counts what each holds", () => {
    expect(queueLabel("agents")).toBe("Agents");
    expect(queueLabel("media")).toBe("Pictures and video");
    expect(queueLabel("ops")).toBe("Publishing and timed jobs");
    expect(queueLabel("later")).toBe("later");
    expect(isCountedOnly({ name: "ops" })).toBe(true);
    expect(isCountedOnly({ name: "agents" })).toBe(false);
    expect(
      queueCounts({ counts: { waiting: 3, active: 1, delayed: 0, failed: 2 } }).map((count) => [
        count.label,
        count.value,
        count.failed,
      ]),
    ).toEqual([
      ["Waiting", 3, false],
      ["Running", 1, false],
      ["Delayed", 0, false],
      ["Failed", 2, true],
    ]);
    expect(
      queueCounts({ counts: { waiting: 0, active: 0, delayed: 0, failed: 0 } }).at(-1)?.failed,
    ).toBe(false);
  });

  it("says when a timed job runs next, and that a missing one is put back", () => {
    expect(schedulerLine({ registered: true, next: "2026-11-15T10:00:00.000Z" })).toEqual({
      text: "Next at 15 Nov 2026 10:00 UTC",
      missing: false,
    });
    expect(schedulerLine({ registered: false, next: null })).toEqual({
      text: "It is put back within a few minutes.",
      missing: true,
    });
    expect(schedulerLine({ registered: true, next: null })).toEqual({
      text: "No next time is set",
      missing: false,
    });
  });
});
