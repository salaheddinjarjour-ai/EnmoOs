import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "./lib/logger";
import { BootReport, readBootReport, type BootAttempt } from "./services/health/build";

interface BootStep {
  step: string;
  ok: boolean;
  detail: string | null;
}

/** The start file's own module, as it ships in the API upload (plain JavaScript, no types). */
interface BootReportModule {
  DETAIL_MAX_CHARS: number;
  FAILED_STARTS_KEPT: number;
  failedStarts: (file: string) => BootAttempt[];
  startAttempt: (now?: Date) => { at: string; steps: BootStep[] };
  step: (name: string, ok: boolean, output?: string) => BootStep;
  writeBootReport: (file: string, report: unknown) => void;
}

const { DETAIL_MAX_CHARS, FAILED_STARTS_KEPT, failedStarts, startAttempt, step, writeBootReport } =
  (await import(
    pathToFileURL(
      path.resolve(import.meta.dirname, "../../../deploy/hostinger/api-boot-report.mjs"),
    ).href
  )) as BootReportModule;

/*
 * What the start file writes (deploy/hostinger/api-boot-report.mjs) is what the API reads
 * (services/health/build.ts): the two are separate programs that share only this file.
 */

const logger = createLogger({ level: "silent", name: "test" });
let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "enmo-boot-report-"));
  file = path.join(dir, "boot-report.json");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("the start file's report", () => {
  it("is read by the API as it is written", () => {
    const attempt = startAttempt(new Date("2026-11-15T06:00:00Z"));
    attempt.steps.push(step("migrate", true, "ignored when it passed"));
    attempt.steps.push(step("ffmpeg", false, "bundled ffmpeg not used: it has no libx264"));
    writeBootReport(file, { current: attempt, failed: [] });

    expect(readBootReport(file, logger)).toEqual({
      current: {
        at: "2026-11-15T06:00:00.000Z",
        steps: [
          { step: "migrate", ok: true, detail: null },
          { step: "ffmpeg", ok: false, detail: "bundled ffmpeg not used: it has no libx264" },
        ],
      },
      failed: [],
    });
  });

  it("carries a start that failed at migration over to the next start", () => {
    const failed = startAttempt(new Date("2026-11-15T06:00:00Z"));
    failed.steps.push(step("migrate", false, "P1001: Can't reach database server"));
    writeBootReport(file, { current: null, failed: [...failedStarts(file), failed] });

    // The next start reads what is on file before it writes its own.
    const earlier = failedStarts(file);
    expect(earlier).toHaveLength(1);
    const next = startAttempt(new Date("2026-11-15T06:05:00Z"));
    next.steps.push(step("migrate", true));
    writeBootReport(file, { current: next, failed: earlier });

    const report = readBootReport(file, logger);
    expect(report?.failed.map((attempt) => attempt.steps[0])).toEqual([
      { step: "migrate", ok: false, detail: "P1001: Can't reach database server" },
    ]);
    expect(report?.current?.at).toBe("2026-11-15T06:05:00.000Z");
  });

  it("keeps the end of a long output and a bounded number of failed starts", async () => {
    const long = `${"x".repeat(5000)} the error is at the end`;
    const detail = step("migrate", false, long).detail ?? "";
    expect(detail).toHaveLength(DETAIL_MAX_CHARS);
    expect(detail.endsWith("the error is at the end")).toBe(true);

    const many = Array.from({ length: 40 }, (_, index) => ({
      ...startAttempt(new Date(Date.UTC(2026, 10, 15, 6, index))),
      steps: [step("migrate", false, `failure ${index}`)],
    }));
    await writeFile(file, JSON.stringify({ current: null, failed: many }));
    const kept = failedStarts(file);
    // Room is left for the start that is failing now.
    expect(kept).toHaveLength(FAILED_STARTS_KEPT - 1);
    expect(kept.at(-1)?.steps[0]?.detail).toBe("failure 39");
    const attempt = startAttempt();
    writeBootReport(file, { current: null, failed: [...kept, attempt] });
    expect(BootReport.safeParse(JSON.parse(await readFile(file, "utf8"))).success).toBe(true);
  });

  it("starts from nothing when the file is missing or broken", async () => {
    expect(failedStarts(file)).toEqual([]);
    await writeFile(file, "{ not json");
    expect(failedStarts(file)).toEqual([]);
    expect(readBootReport(file, logger)).toBeNull();
  });
});
