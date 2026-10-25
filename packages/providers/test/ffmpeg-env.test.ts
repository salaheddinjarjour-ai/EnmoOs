import { EventEmitter } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractAudio, type SpawnFunction } from "../src";
import { ffmpegEnvironment, runFfmpeg } from "../src/video/ffmpeg";

/*
 * ffmpeg parses files that came from outside (uploads, a provider's clips). A bug in a demuxer or a
 * decoder must not hand the attacker the server's secrets, so ffmpeg is started with a minimal
 * environment, not a copy of process.env.
 */

const SECRETS = {
  DATABASE_URL: "postgres://app:db-password-1@db.internal/enmo",
  R2_SECRET_ACCESS_KEY: "r2-secret-2",
  SESSION_SECRET: "session-secret-3",
  TOKEN_ENC_KEY: "token-key-4",
  ANTHROPIC_API_KEY: "sk-ant-5",
  TRANSCRIPTION_API_KEY: "sk-stt-6",
  ENMO_SOMETHING_NEW: "whatever-7",
};

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "enmo-ffmpeg-env-"));
  for (const [name, value] of Object.entries(SECRETS)) vi.stubEnv(name, value);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

/** A spawn that records its options and finishes cleanly. */
function recordingSpawn() {
  const seen: { options: Record<string, unknown>; args: readonly string[] }[] = [];
  const spawn = ((_command: string, args: readonly string[], options: Record<string, unknown>) => {
    seen.push({ options, args });
    const child = new EventEmitter();
    const output = args.at(-1)!;
    void writeFile(output, "out").then(() => child.emit("close", 0, null));
    return Object.assign(child, { stderr: null, kill: () => true });
  }) as unknown as SpawnFunction;
  return { spawn, seen };
}

function expectNoSecrets(options: Record<string, unknown>) {
  expect(options.env).toBeDefined();
  const env = options.env as Record<string, string>;
  const text = JSON.stringify(options);
  for (const [name, value] of Object.entries(SECRETS)) {
    expect(Object.keys(env), name).not.toContain(name);
    expect(text, name).not.toContain(value);
  }
  // What ffmpeg needs to run is there.
  expect(env.PATH).toBe(process.env.PATH);
}

describe("ffmpegEnvironment", () => {
  it("keeps the path and what fonts and temp files need, and nothing else", () => {
    const env = ffmpegEnvironment({
      PATH: "/usr/bin",
      HOME: "/home/app",
      TMPDIR: "/tmp/x",
      FONTCONFIG_PATH: "/etc/fonts",
      LANG: "C.UTF-8",
      DATABASE_URL: "postgres://secret",
      NODE_OPTIONS: "--require /evil.js",
      AWS_SECRET_ACCESS_KEY: "nope",
    });
    expect(env).toEqual({
      PATH: "/usr/bin",
      HOME: "/home/app",
      TMPDIR: "/tmp/x",
      FONTCONFIG_PATH: "/etc/fonts",
      LANG: "C.UTF-8",
    });
  });

  it("reads process.env by default, leaving out what is not set", () => {
    const env = ffmpegEnvironment();
    expect(Object.keys(env).every((name) => name in process.env)).toBe(true);
    expect(env.PATH).toBe(process.env.PATH);
    for (const name of Object.keys(SECRETS)) expect(env).not.toHaveProperty(name);
  });
});

describe("every ffmpeg spawn", () => {
  it("runFfmpeg passes the minimal environment", async () => {
    const { spawn, seen } = recordingSpawn();
    await runFfmpeg({
      spawn,
      command: "ffmpeg",
      args: ["-i", "in", path.join(dir, "out.mp4")],
      cwd: dir,
      timeoutMs: 5_000,
      doing: "testing",
    });
    expectNoSecrets(seen[0]!.options);
  });

  it("the audio extraction (uploaded media) passes it too", async () => {
    const input = path.join(dir, "in.mp4");
    await writeFile(
      input,
      Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(16)]),
    );
    const { spawn, seen } = recordingSpawn();
    await extractAudio("ffmpeg", input, path.join(dir, "out.mp3"), {
      mimeType: "video/mp4",
      spawn: spawn,
    });
    expectNoSecrets(seen[0]!.options);
  });
});
