// Hostinger's entry file for api.enmo.marketing (docs/HOSTINGER.md). Applies any pending Prisma
// migrations, then boots the API. A Hostinger web app is a single process with no separate
// background worker, so the queue consumers and schedulers run inside it (EMBEDDED_WORKER=true).
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  openSync,
  readdirSync,
  readFileSync,
  statSync,
  writeSync,
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { failedStarts, startAttempt, step, writeBootReport } from "./boot-report.mjs";
import { useBundledFfmpeg } from "./ffmpeg.mjs";

process.setSourceMapsEnabled(true);

// What this file does before the API boots is told to the API through boot-report.json
// (boot-report.mjs): this start, and every start that stopped here before it.
const REPORT = path.join(import.meta.dirname, "boot-report.json");
const attempt = startAttempt();
const failedBefore = failedStarts(REPORT);
process.env.ENMO_BOOT_REPORT_FILE ??= REPORT;
process.env.ENMO_BUILD_FILE ??= path.join(import.meta.dirname, "build.json");

// Hostinger caps the threads of the whole account (this API, ffmpeg and the web app together), and
// libvips (sharp) otherwise starts one per core of a large shared machine: on 17 Nov 2026 ffmpeg
// could not get a thread and a video failed. Fewer image threads and fewer media jobs at once keep
// room for it. Read before anything loads sharp; the app's settings still win.
process.env.VIPS_CONCURRENCY ??= "2";
process.env.MEDIA_CONCURRENCY ??= "2";
// Hostinger starts two processes of this app, and Supabase's free session pooler allows about 15
// connections in all: 10 each (pg's default) ran it out on 18 Nov 2026, and the dashboard's alerts
// answered 500 while a video was being made. Five each leaves room for the migration at start.
process.env.DATABASE_POOL_MAX ??= "5";

// Hostinger's install can leave Prisma's downloaded engine binaries without the execute bit, and
// migrate deploy then fails with EACCES. Restore it before spawning them.
const enginesDir = path.join(import.meta.dirname, "node_modules/@prisma/engines");
try {
  for (const name of readdirSync(enginesDir)) {
    if (/^(schema-engine|query-engine|migration-engine)/.test(name)) {
      chmodSync(path.join(enginesDir, name), 0o755);
    }
  }
} catch (error) {
  console.warn(`could not mark Prisma engines executable: ${error.message}`);
}

const prismaDir = path.dirname(createRequire(import.meta.url).resolve("prisma/package.json"));
// Its errors are kept for the report as well as printed. Through a file, not a pipe: a pipe has
// a size limit, and a migration that printed past it would be killed half way. The file is added
// to, not replaced, so what a start that was killed mid-migration printed is still there for
// whoever looks; it starts over once it passes a megabyte.
const MIGRATE_ERRORS = path.join(import.meta.dirname, "migrate-stderr.log");
const MIGRATE_ERRORS_MAX_BYTES = 1024 * 1024;
let errorsFile = null;
let errorsFrom = 0;
try {
  const size = statSync(MIGRATE_ERRORS, { throwIfNoEntry: false })?.size ?? 0;
  const fresh = size > MIGRATE_ERRORS_MAX_BYTES;
  errorsFrom = fresh ? 0 : size;
  errorsFile = openSync(MIGRATE_ERRORS, fresh ? "w" : "a");
} catch (error) {
  console.warn(
    `could not open ${MIGRATE_ERRORS}, so a failed migration is reported without its words: ${error.message}`,
  );
}
const migrate = spawnSync(
  process.execPath,
  [path.join(prismaDir, "build/index.js"), "migrate", "deploy"],
  { cwd: import.meta.dirname, stdio: ["inherit", "inherit", errorsFile ?? "inherit"] },
);
let migrateErrors = "";
if (errorsFile !== null) {
  closeSync(errorsFile);
  try {
    // This start's part of the file only.
    migrateErrors = readFileSync(MIGRATE_ERRORS).subarray(errorsFrom).toString("utf8");
  } catch {
    // The report then says only how the migration ended.
  }
  // Written synchronously: the next line may be the exit, and the host's log must have this.
  if (migrateErrors) writeSync(2, migrateErrors);
}
const migrateEnded = migrate.error
  ? `could not run: ${migrate.error.message}`
  : `ended with ${migrate.status ?? migrate.signal}`;
attempt.steps.push(step("migrate", migrate.status === 0, migrateErrors || migrateEnded));
if (migrate.status !== 0) {
  writeBootReport(REPORT, { current: null, failed: [...failedBefore, attempt] });
  console.error(
    `prisma migrate deploy failed (${migrate.status ?? migrate.signal}); the API was not started`,
  );
  process.exit(1);
}

// Not every server uses the bundled ffmpeg (FFMPEG_PATH set, or another engine chosen): then
// there was no check to report.
const ffmpegChecked =
  !process.env.FFMPEG_PATH?.trim() &&
  !["noop", "remotion"].includes(process.env.VIDEO_ASSEMBLER?.trim() ?? "");
let ffmpegWarning = null;
const ffmpeg = useBundledFfmpeg(import.meta.dirname, process.env, {
  warn: (message) => {
    ffmpegWarning = message;
    console.warn(message);
  },
});
if (ffmpegChecked) attempt.steps.push(step("ffmpeg", ffmpeg !== null, ffmpegWarning ?? ""));
writeBootReport(REPORT, { current: attempt, failed: failedBefore });

await import("./dist/server.js");
