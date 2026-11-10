import { describe, expect, it } from "vitest";
import { loadConfig, type EnvSource } from "../config";
import { describeCapabilities } from "./capabilities";

function videoAssembly(env: EnvSource) {
  return describeCapabilities(loadConfig({ NODE_ENV: "test", ...env })).videoAssembly;
}

describe("describeCapabilities videoAssembly", () => {
  it("names the engine VIDEO_ASSEMBLER selects", () => {
    expect(videoAssembly({})).toBe("noop");
    expect(videoAssembly({ FFMPEG_PATH: "/usr/bin/ffmpeg" })).toBe("ffmpeg");
    expect(videoAssembly({ VIDEO_ASSEMBLER: "remotion" })).toBe("remotion");
    expect(videoAssembly({ VIDEO_ASSEMBLER: "remotion", FFMPEG_PATH: "/usr/bin/ffmpeg" })).toBe(
      "remotion",
    );
    expect(videoAssembly({ VIDEO_ASSEMBLER: "noop", FFMPEG_PATH: "/usr/bin/ffmpeg" })).toBe("noop");
  });

  it("never reports a Remotion licence key", () => {
    const capabilities = describeCapabilities(
      loadConfig({ NODE_ENV: "test", VIDEO_ASSEMBLER: "remotion", REMOTION_LICENSE_KEY: "rm-key" }),
    );
    expect(JSON.stringify(capabilities)).not.toContain("rm-key");
  });
});

describe("describeCapabilities transcription", () => {
  const transcription = (env: EnvSource) =>
    describeCapabilities(loadConfig({ NODE_ENV: "test", ...env })).transcription;

  it("says the mock writes the transcripts until TRANSCRIPTION_PROVIDER names a service", () => {
    expect(transcription({})).toEqual({ provider: "mock" });
    expect(
      transcription({
        TRANSCRIPTION_PROVIDER: "openai",
        TRANSCRIPTION_API_URL: "https://api.openai.com/v1",
        TRANSCRIPTION_API_KEY: "sk-transcribe-1234",
      }),
    ).toEqual({ provider: "openai" });
  });

  it("never reports the service's key or address", () => {
    const capabilities = describeCapabilities(
      loadConfig({
        NODE_ENV: "test",
        TRANSCRIPTION_PROVIDER: "openai",
        TRANSCRIPTION_API_URL: "https://whisper.example.test/v1",
        TRANSCRIPTION_API_KEY: "sk-transcribe-1234",
      }),
    );
    expect(JSON.stringify(capabilities)).not.toContain("sk-transcribe-1234");
    expect(JSON.stringify(capabilities)).not.toContain("whisper.example.test");
  });
});

describe("describeCapabilities footagePrivate", () => {
  const R2 = {
    STORAGE_DRIVER: "r2",
    R2_ACCOUNT_ID: "account",
    R2_ACCESS_KEY_ID: "access",
    R2_SECRET_ACCESS_KEY: "secret",
    R2_BUCKET: "enmo-assets",
  } as const;
  const storage = (env: EnvSource) =>
    describeCapabilities(loadConfig({ NODE_ENV: "test", ...env })).storage;

  it("is true with the local driver, which keeps footage in a private directory", () => {
    expect(storage({})).toEqual({ driver: "local", footagePrivate: true });
  });

  it("is false on R2 until R2_PRIVATE_BUCKET is set", () => {
    expect(storage(R2)).toEqual({ driver: "r2", footagePrivate: false });
    expect(storage({ ...R2, R2_PRIVATE_BUCKET: "enmo-private" })).toEqual({
      driver: "r2",
      footagePrivate: true,
    });
  });

  it("never reports the bucket's name", () => {
    const capabilities = describeCapabilities(
      loadConfig({ NODE_ENV: "test", ...R2, R2_PRIVATE_BUCKET: "enmo-private-4f9a" }),
    );
    expect(JSON.stringify(capabilities)).not.toContain("enmo-private-4f9a");
  });
});
