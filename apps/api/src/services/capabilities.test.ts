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
