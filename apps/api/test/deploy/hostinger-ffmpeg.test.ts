import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/*
 * The Hostinger upload's own ffmpeg (deploy/hostinger/api-ffmpeg.mjs, docs/HOSTINGER.md "Video").
 * With FFMPEG_PATH unset, start.mjs points it at the binary npm installed from ffmpeg-static
 * before the server reads its config; a missing, broken or hanging binary only leaves the API
 * without ffmpeg, as it was before. The stand-in ffmpegs are shell scripts, and the start file
 * runs in a package laid out as scripts/hostinger-package.mjs lays it out, with a stub Prisma
 * and a stub server that prints the FFMPEG_PATH it was started with.
 */

const DEPLOY = path.resolve(import.meta.dirname, "../../../../deploy/hostinger");

interface BundledFfmpeg {
  ffmpegPath: string | null;
  message: string;
}
type UseBundledFfmpeg = (options: {
  dir: string;
  env: Record<string, string | undefined>;
  timeoutMs?: number;
}) => BundledFfmpeg;

async function loadUseBundledFfmpeg(): Promise<UseBundledFfmpeg> {
  const url = pathToFileURL(path.join(DEPLOY, "api-ffmpeg.mjs")).href;
  const module = (await import(url)) as { useBundledFfmpeg: UseBundledFfmpeg };
  return module.useBundledFfmpeg;
}

/** What the static build John Van Sickle publishes prints first for `-version`. */
const VERSION_LINE =
  "ffmpeg version 6.0-static https://johnvansickle.com/ffmpeg/  Copyright (c) 2000-2023 the FFmpeg developers";
const WORKS = `echo "${VERSION_LINE}"`;

/**
 * ffmpeg-static as npm leaves it in `dir`: its index exports the binary's path beside it, and the
 * binary is a shell script with `body`, or missing (null) as after a failed download. Its mode is
 * 0644, without the execute bit, as Hostinger's install can leave a downloaded binary.
 */
function installFfmpegStatic(dir: string, body: string | null): string {
  const pkg = path.join(dir, "node_modules/ffmpeg-static");
  mkdirSync(pkg, { recursive: true });
  writeFileSync(path.join(pkg, "package.json"), '{"name":"ffmpeg-static","main":"index.js"}\n');
  writeFileSync(
    path.join(pkg, "index.js"),
    'module.exports = require("path").join(__dirname, "ffmpeg");\n',
  );
  const binary = path.join(pkg, "ffmpeg");
  if (body !== null) writeFileSync(binary, `#!/bin/sh\n${body}\n`, { mode: 0o644 });
  return binary;
}

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "enmo-hostinger-ffmpeg-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("useBundledFfmpeg", () => {
  it("sets FFMPEG_PATH to the bundled ffmpeg once it runs, restoring its execute bit", async () => {
    const useBundledFfmpeg = await loadUseBundledFfmpeg();
    const binary = installFfmpegStatic(dir, WORKS);
    const env: Record<string, string | undefined> = { PATH: process.env.PATH };

    const result = useBundledFfmpeg({ dir, env });

    expect(result).toEqual({
      ffmpegPath: binary,
      message: `ffmpeg: the bundled ffmpeg 6.0-static (${binary})`,
    });
    expect(env.FFMPEG_PATH).toBe(binary);
    expect(statSync(binary).mode & 0o111).toBe(0o111);
  });

  it("leaves an FFMPEG_PATH that is already set alone", async () => {
    const useBundledFfmpeg = await loadUseBundledFfmpeg();
    installFfmpegStatic(dir, WORKS);
    const env = { FFMPEG_PATH: "/usr/bin/ffmpeg" };

    expect(useBundledFfmpeg({ dir, env })).toEqual({
      ffmpegPath: "/usr/bin/ffmpeg",
      message: "ffmpeg: FFMPEG_PATH (/usr/bin/ffmpeg); the bundled ffmpeg is not used",
    });
    expect(env.FFMPEG_PATH).toBe("/usr/bin/ffmpeg");
  });

  it("treats a blank FFMPEG_PATH as unset, as the config does", async () => {
    const useBundledFfmpeg = await loadUseBundledFfmpeg();
    const binary = installFfmpegStatic(dir, WORKS);
    const env: Record<string, string | undefined> = { FFMPEG_PATH: "  ", PATH: process.env.PATH };

    expect(useBundledFfmpeg({ dir, env }).ffmpegPath).toBe(binary);
    expect(env.FFMPEG_PATH).toBe(binary);
  });

  it.each([
    {
      case: "ffmpeg-static is not installed",
      body: undefined,
      says: "ffmpeg: none (ffmpeg-static is not installed; npm leaves it out when its download fails)",
    },
    {
      case: "its install step didn't download the binary",
      body: null,
      says: "/node_modules/ffmpeg-static/ffmpeg: its install step didn't download one)",
    },
    {
      case: "ffmpeg-static can't be loaded",
      body: WORKS,
      broken: true,
      says: "ffmpeg: none (ffmpeg-static could not be loaded: ",
    },
    {
      case: "the binary fails",
      body: 'echo "Illegal instruction" >&2; exit 132',
      says: "exited with 132: Illegal instruction)",
    },
    {
      case: "the binary is not ffmpeg",
      body: 'echo "hello"',
      says: "did not print an ffmpeg version)",
    },
  ])("boots without ffmpeg when $case", async ({ body, broken, says }) => {
    const useBundledFfmpeg = await loadUseBundledFfmpeg();
    if (body !== undefined) installFfmpegStatic(dir, body);
    if (broken) writeFileSync(path.join(dir, "node_modules/ffmpeg-static/index.js"), "}\n");
    const env: Record<string, string | undefined> = { PATH: process.env.PATH };

    const result = useBundledFfmpeg({ dir, env });

    expect(result.ffmpegPath).toBeNull();
    expect(result.message).toContain(says);
    expect(result.message).toMatch(
      /, so videos keep their first clip and clips can't be rendered$/,
    );
    expect(env.FFMPEG_PATH).toBeUndefined();
  });

  it("gives up on a binary that hangs once the probe times out", async () => {
    const useBundledFfmpeg = await loadUseBundledFfmpeg();
    installFfmpegStatic(dir, "exec sleep 30");
    const env: Record<string, string | undefined> = { PATH: process.env.PATH };

    const started = Date.now();
    const result = useBundledFfmpeg({ dir, env, timeoutMs: 300 });

    expect(Date.now() - started).toBeLessThan(5_000);
    expect(result.ffmpegPath).toBeNull();
    expect(result.message).toContain("timed out after 300 ms");
    expect(env.FFMPEG_PATH).toBeUndefined();
  });
});

describe("start.mjs", () => {
  /** The upload as scripts/hostinger-package.mjs writes it, with a Prisma and a server stub. */
  function layOutUpload(): void {
    copyFileSync(path.join(DEPLOY, "api-start.mjs"), path.join(dir, "start.mjs"));
    copyFileSync(path.join(DEPLOY, "api-ffmpeg.mjs"), path.join(dir, "ffmpeg.mjs"));
    mkdirSync(path.join(dir, "node_modules/@prisma/engines"), { recursive: true });
    mkdirSync(path.join(dir, "node_modules/prisma/build"), { recursive: true });
    writeFileSync(path.join(dir, "node_modules/prisma/package.json"), '{"name":"prisma"}\n');
    writeFileSync(path.join(dir, "node_modules/prisma/build/index.js"), "process.exit(0);\n");
    mkdirSync(path.join(dir, "dist"));
    writeFileSync(
      path.join(dir, "dist/server.js"),
      'console.log(`server FFMPEG_PATH=${process.env.FFMPEG_PATH ?? "unset"}`);\n',
    );
  }

  function start(): { status: number | null; stdout: string; stderr: string } {
    const run = spawnSync(process.execPath, ["start.mjs"], {
      cwd: dir,
      env: { PATH: process.env.PATH },
      encoding: "utf8",
      timeout: 20_000,
    });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  }

  it("starts the server with FFMPEG_PATH pointing at the bundled ffmpeg", () => {
    layOutUpload();
    const binary = installFfmpegStatic(dir, WORKS);

    const run = start();

    expect(run.status).toBe(0);
    expect(run.stdout).toContain(`ffmpeg: the bundled ffmpeg 6.0-static (${binary})\n`);
    expect(run.stdout).toContain(`server FFMPEG_PATH=${binary}\n`);
  });

  it("still starts the server when the bundled ffmpeg doesn't run", () => {
    layOutUpload();
    installFfmpegStatic(dir, "exit 1");

    const run = start();

    expect(run.status).toBe(0);
    expect(run.stderr).toContain("ffmpeg: none (the bundled ffmpeg at ");
    expect(run.stdout).toContain("server FFMPEG_PATH=unset\n");
  });

  it.each([
    { case: "is missing from the upload", file: null },
    { case: "can't be loaded", file: "export const broken = ;\n" },
  ])("still starts the server when ffmpeg.mjs $case", ({ file }) => {
    layOutUpload();
    installFfmpegStatic(dir, WORKS);
    if (file === null) rmSync(path.join(dir, "ffmpeg.mjs"));
    else writeFileSync(path.join(dir, "ffmpeg.mjs"), file);

    const run = start();

    expect(run.status).toBe(0);
    expect(run.stderr).toMatch(
      /ffmpeg: none \(ffmpeg\.mjs could not be loaded: .+\), so videos keep their first clip and clips can't be rendered\n/,
    );
    expect(run.stdout).toContain("server FFMPEG_PATH=unset\n");
  });
});
