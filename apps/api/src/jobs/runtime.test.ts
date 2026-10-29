import { InvalidAgentInput } from "@enmo/agents";
import { UnrecoverableError } from "bullmq";
import { describe, expect, it } from "vitest";
import { JOB, parseJobData } from "./queues";
import { processors } from "./registry";
import { asUnrecoverable, queuesToConsume } from "./runtime";

describe("failures no retry can fix", () => {
  it("fails a job with malformed data for good", () => {
    expect(() => parseJobData(JOB.taskRun, { taskId: "", revision: -1 })).toThrow(
      UnrecoverableError,
    );
    expect(() => parseJobData(JOB.taskRun, { taskId: "", revision: -1 })).toThrow(
      /Invalid task\.run job data/,
    );
  });

  it("does not retry an agent input its contract rejects", () => {
    const invalid = new InvalidAgentInput({
      agent: "COPYWRITER",
      action: "write",
      issues: [{ path: "post.ref", message: "Invalid string" }],
    });
    const converted = asUnrecoverable(invalid);
    expect(converted).toBeInstanceOf(UnrecoverableError);
    expect((converted as Error).message).toBe(invalid.message);
  });

  it("leaves transport and infrastructure errors to BullMQ's retries", () => {
    const transient = new Error("ECONNRESET");
    expect(asUnrecoverable(transient)).toBe(transient);
  });
});

describe("the queues a process consumes", () => {
  it("is every queue with processors by default, in queue order", () => {
    expect(queuesToConsume(processors, ["agents", "media", "ops"])).toEqual([
      "agents",
      "media",
      "ops",
    ]);
  });

  it("is narrowed by WORKER_QUEUES: a render worker takes media alone, its API keeps the rest", () => {
    expect(queuesToConsume(processors, ["media"])).toEqual(["media"]);
    expect(queuesToConsume(processors, ["agents", "ops"])).toEqual(["agents", "ops"]);
  });

  it("skips a named queue that has no processors", () => {
    expect(queuesToConsume({ ...processors, media: {} }, ["media", "ops"])).toEqual(["ops"]);
    expect(queuesToConsume({ ...processors, media: {} }, ["media"])).toEqual([]);
  });
});
