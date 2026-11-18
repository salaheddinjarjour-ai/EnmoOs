// What the start file did before the API booted, told to the API through boot-report.json
// (docs/HOSTINGER.md). Nothing else can tell it: the start file's own output goes only to
// Hostinger's log, and a start that fails here never reaches the API at all.
//
//   current  this start: one step per check (migrate, ffmpeg), each ok or not, with what it
//            printed when it failed
//   failed   every earlier start that stopped here, oldest first, kept until an API that did boot
//            has recorded them (apps/api/src/services/health/system-events.ts recordStart)
//
// The API reads the file with the BootReport schema in apps/api/src/services/health/build.ts; a
// test holds the two together.
import { readFileSync, writeFileSync } from "node:fs";

/** The most failed starts the file keeps; the oldest go first. */
export const FAILED_STARTS_KEPT = 20;
/** The most of a step's output that is kept: its end, where the error is. */
export const DETAIL_MAX_CHARS = 1500;

/** The failed starts already on file; none when the file is missing or unreadable. */
export function failedStarts(file) {
  try {
    const stored = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(stored.failed) ? stored.failed.slice(-(FAILED_STARTS_KEPT - 1)) : [];
  } catch {
    return [];
  }
}

/** One step of a start. `output` is what it printed; it is kept only when the step failed. */
export function step(name, ok, output = "") {
  const detail = ok
    ? null
    : String(output ?? "")
        .trim()
        .slice(-DETAIL_MAX_CHARS) || null;
  return { step: name, ok, detail };
}

/** A start, beginning now. */
export function startAttempt(now = new Date()) {
  return { at: now.toISOString(), steps: [] };
}

/** Writes the report; a start is never stopped by its own bookkeeping. */
export function writeBootReport(file, report, log = console) {
  try {
    writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    log.warn(`could not write ${file}: ${error.message}`);
  }
}
