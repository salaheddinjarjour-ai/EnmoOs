import { readFileSync, writeFileSync } from "node:fs";
import { BuildInfo } from "@enmo/shared";
import { z } from "zod";
import type { Logger } from "../../lib/logger";

/*
 * Which build is running, and what its start file did before the API booted (audit D1, D3).
 *
 * build.json is written when the uploads are packaged (scripts/hostinger-package.mjs) and the
 * start file points ENMO_BUILD_FILE at it. A server that was not packaged (a developer's machine,
 * the tests) has none, and says so instead of inventing a version.
 *
 * The boot report is the start file's own record (deploy/hostinger/api-start.mjs): the result of
 * this start's migrations and ffmpeg check, and every earlier start that never got as far as the
 * API. Those reach nobody otherwise, the API being what would have told them.
 */

export function readBuildInfo(file: string | undefined, logger: Logger): BuildInfo | null {
  if (!file) return null;
  try {
    return BuildInfo.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch (error) {
    logger.warn({ err: error, file }, "the build stamp could not be read");
    return null;
  }
}

/** "9c7d77c · 13 Nov 2026 06:14 UTC", as Developer shows it. */
export function describeBuild(build: BuildInfo | null): string | null {
  if (!build) return null;
  const at = new Date(build.builtAt);
  const day = at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const time = at.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
  return `${build.id} · ${day} ${time} UTC`;
}

const BootStep = z.object({
  /** migrate | ffmpeg */
  step: z.string().max(40),
  ok: z.boolean(),
  /** What the step printed when it failed; scrubbed before it is stored. */
  detail: z.string().max(4000).nullable(),
});

const BootAttempt = z.object({
  at: z.iso.datetime(),
  steps: z.array(BootStep).max(10),
});
export type BootAttempt = z.infer<typeof BootAttempt>;

export const BootReport = z.object({
  /** This start. */
  current: BootAttempt.nullable(),
  /** Earlier starts that stopped before the API booted, oldest first. */
  failed: z.array(BootAttempt).max(20),
});
export type BootReport = z.infer<typeof BootReport>;

export function readBootReport(file: string | undefined, logger: Logger): BootReport | null {
  if (!file) return null;
  try {
    return BootReport.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch (error) {
    logger.warn({ err: error, file }, "the start file's report could not be read");
    return null;
  }
}

/**
 * Once a failed start is recorded as an event it is dropped from the file; `remaining` are the
 * ones that could not be recorded this time and stay for the next start.
 */
export function keepFailedStarts(
  file: string,
  report: BootReport,
  remaining: readonly BootAttempt[],
  logger: Logger,
): void {
  try {
    writeFileSync(file, `${JSON.stringify({ ...report, failed: remaining }, null, 2)}\n`);
  } catch (error) {
    logger.warn({ err: error, file }, "the start file's report could not be updated");
  }
}
