import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * deploy/hostinger/api-ffmpeg.mjs, against stand-in binaries and, where there is one, a real ffmpeg:
 * the bundled ffmpeg is used only when it runs, has what the assembly needs and can do a tiny real
 * assembly, and nothing about it can stop the API from starting.
 */

type UseBundledFfmpeg = (
  appDir: string,
  env: Record<string, string | undefined>,
  log: { warn(message: string): void },
) => string | null;

const moduleUrl = pathToFileURL(
  path.resolve(import.meta.dirname, "../../../deploy/hostinger/api-ffmpeg.mjs"),
).href;
const { useBundledFfmpeg } = (await import(moduleUrl)) as { useBundledFfmpeg: UseBundledFfmpeg };

const LISTS =
  "echo ' T.. zoompan V->V'; echo ' T.. overlay VV->V'; echo ' V.. libx264 x'; echo ' A.. aac x'";
/** The script's last argument, which for the self-test is the file it must write. */
const LAST = 'for last in "$@"; do :; done';
/** Passes -version and the lists, and writes what the self-test asks for. */
const CAPABLE = `${LISTS}\n${LAST}\ncase "$last" in *.mp4|*.png) echo x > "$last" ;; esac`;
const REAL_FFMPEG = process.env.FFMPEG_PATH?.trim() || "/usr/bin/ffmpeg";

describe("useBundledFfmpeg", () => {
  let appDir: string;
  const log = { warn: vi.fn() };

  async function installBinary(body: string) {
    const dir = path.join(appDir, "node_modules/@ffmpeg-installer/linux-x64");
    await mkdir(dir, { recursive: true });
    const binary = path.join(dir, "ffmpeg");
    // Installed without the execute bit, as a host's npm install may leave it.
    await writeFile(binary, `#!/bin/sh\n${body}\n`);
    await chmod(binary, 0o644);
    return binary;
  }

  beforeEach(async () => {
    appDir = await mkdtemp(path.join(tmpdir(), "enmo-api-ffmpeg-"));
    log.warn.mockClear();
  });
  afterEach(() => rm(appDir, { recursive: true, force: true }));

  it("sets FFMPEG_PATH to a bundled binary that runs and has what the assembly needs", async () => {
    const binary = await installBinary(CAPABLE);
    const env: Record<string, string | undefined> = {};
    expect(useBundledFfmpeg(appDir, env, log)).toBe(binary);
    expect(env.FFMPEG_PATH).toBe(binary);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("leaves the noop engine, with a warning, when it is missing, broken or lacks a filter", async () => {
    const env: Record<string, string | undefined> = {};
    expect(useBundledFfmpeg(appDir, env, log)).toBeNull();
    await installBinary("exit 3");
    expect(useBundledFfmpeg(appDir, env, log)).toBeNull();
    await installBinary("echo ' T.. overlay VV->V'; echo ' V.. libx264 x'; echo ' A.. aac x'");
    expect(useBundledFfmpeg(appDir, env, log)).toBeNull();
    expect(env.FFMPEG_PATH).toBeUndefined();
    expect(log.warn).toHaveBeenCalledTimes(3);
    expect(log.warn.mock.lastCall?.[0]).toContain("zoompan");
  });

  it("stays on the noop engine when the binary lists what's needed but refuses the render", async () => {
    await installBinary(
      `${CAPABLE}\ncase "$last" in *.mp4) echo "Unrecognized option 'filter_complex_threads'" >&2; exit 8 ;; esac`,
    );
    const env: Record<string, string | undefined> = {};
    expect(useBundledFfmpeg(appDir, env, log)).toBeNull();
    expect(env.FFMPEG_PATH).toBeUndefined();
    expect(log.warn.mock.lastCall?.[0]).toContain("ended with 8");
    expect(log.warn.mock.lastCall?.[0]).toContain("Unrecognized option");
  });

  it("stays on the noop engine when the render writes nothing, and leaves no files behind", async () => {
    await installBinary(LISTS);
    const scratch = path.join(appDir, "tmp");
    await mkdir(scratch);
    vi.stubEnv("TMPDIR", scratch);
    const env: Record<string, string | undefined> = {};
    expect(useBundledFfmpeg(appDir, env, log)).toBeNull();
    vi.unstubAllEnvs();
    expect(env.FFMPEG_PATH).toBeUndefined();
    expect(log.warn.mock.lastCall?.[0]).toContain("wrote no video.mp4");
    expect(await readdir(scratch)).toEqual([]);
  });

  it("gives up on a render that hangs within its budget", async () => {
    await installBinary(`${CAPABLE}\ncase "$last" in *.mp4) exec sleep 30 ;; esac`);
    const env: Record<string, string | undefined> = { PATH: process.env.PATH };
    const started = Date.now();
    expect(useBundledFfmpeg(appDir, env, log)).toBeNull();
    expect(Date.now() - started).toBeLessThan(8_000);
    expect(env.FFMPEG_PATH).toBeUndefined();
    expect(log.warn.mock.lastCall?.[0]).toContain("ended with SIGKILL");
  }, 15_000);

  it.skipIf(!existsSync(REAL_FFMPEG))(
    "passes with a real ffmpeg",
    async () => {
      const binary = await installBinary(`exec "${REAL_FFMPEG}" "$@"`);
      const env: Record<string, string | undefined> = { PATH: process.env.PATH };
      expect(useBundledFfmpeg(appDir, env, log)).toBe(binary);
      expect(log.warn).not.toHaveBeenCalled();
    },
    15_000,
  );

  it("gives up on a hung binary within its budget", async () => {
    await installBinary("exec sleep 30");
    const env: Record<string, string | undefined> = {};
    const started = Date.now();
    expect(useBundledFfmpeg(appDir, env, log)).toBeNull();
    expect(Date.now() - started).toBeLessThan(8_000);
    expect(env.FFMPEG_PATH).toBeUndefined();
    expect(log.warn).toHaveBeenCalledOnce();
  }, 15_000);

  it("finds the binary for VIDEO_ASSEMBLER=ffmpeg, which the config refuses without a path", async () => {
    const binary = await installBinary(CAPABLE);
    const env: Record<string, string | undefined> = { VIDEO_ASSEMBLER: "ffmpeg" };
    expect(useBundledFfmpeg(appDir, env, log)).toBe(binary);
    expect(env.FFMPEG_PATH).toBe(binary);
  });

  it("leaves a path or engine set by hand alone: VIDEO_ASSEMBLER=noop turns it off", async () => {
    await installBinary(CAPABLE);
    const chosen = { FFMPEG_PATH: "/opt/ffmpeg" };
    expect(useBundledFfmpeg(appDir, chosen, log)).toBeNull();
    expect(chosen.FFMPEG_PATH).toBe("/opt/ffmpeg");
    const off: Record<string, string | undefined> = { VIDEO_ASSEMBLER: "noop" };
    expect(useBundledFfmpeg(appDir, off, log)).toBeNull();
    expect(off.FFMPEG_PATH).toBeUndefined();
    const remotion: Record<string, string | undefined> = { VIDEO_ASSEMBLER: "remotion" };
    expect(useBundledFfmpeg(appDir, remotion, log)).toBeNull();
    expect(remotion.FFMPEG_PATH).toBeUndefined();
    expect(log.warn).not.toHaveBeenCalled();
  });
});
