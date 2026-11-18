import { describe, expect, it } from "vitest";
import { loadConfig, SETTING_NAMES, type EnvSource } from "./config";
import { describeSettings, settingFindings } from "./config-report";
import { scrub, scrubTail } from "./services/health/scrub";

/* The settings report and the settings that are health items (audit D4, A2, C8). */

const config = (env: EnvSource = {}) => loadConfig({ NODE_ENV: "test", ...env });

const SENTINEL = "SENTINEL-do-not-show";

/** A value the config accepts for `name` that carries the sentinel, or null to leave it unset. */
function secretValue(name: string): string | null {
  if (name === "HIGGSFIELD_CREDENTIALS") return null; // the key pair below stands for it
  if (name === "TOKEN_ENC_KEY") return null; // decoded to bytes; never a string in the config
  if (name === "SEED_ADMIN_EMAIL") return `${SENTINEL.toLowerCase()}@enmo.test`;
  if (name === "SEED_ADMIN_PASSWORD") return `${SENTINEL}-Password-1234`;
  if (name === "EDGE_PROXY_SECRET") return `${SENTINEL}-${"x".repeat(32)}`;
  if (name === "R2_PRIVATE_BUCKET") return `${SENTINEL}-private`; // must differ from R2_BUCKET
  if (/_URL$|_URI$|_ORIGIN$/.test(name)) return null; // addresses: checked separately below
  if (
    /(KEY|SECRET|TOKEN|PASSWORD|CREDENTIALS|_ID|_JSON|_NAME|_DIR|_PATH|_FILE|_DOMAIN|_BUCKET)$/.test(
      name,
    )
  ) {
    return SENTINEL;
  }
  return null;
}

describe("describeSettings", () => {
  it("has a row for every setting the server reads", () => {
    expect(describeSettings(config()).map((row) => row.name)).toEqual([...SETTING_NAMES]);
  });

  it("never shows the value of a key, token, id, path or address", () => {
    const env: Record<string, string> = {
      PUBLISH_MODE: "dry-run",
      STORAGE_DRIVER: "r2",
      DATABASE_URL: "postgresql://enmo:hunter2@db.internal:5432/enmo",
      REDIS_URL: "rediss://default:hunter2@redis.internal:6379",
      API_PUBLIC_URL: "https://api.sentinel-do-not-show.test",
      R2_PUBLIC_BASE_URL: "https://assets.sentinel-do-not-show.test",
    };
    for (const name of SETTING_NAMES) {
      const value = secretValue(name);
      if (value !== null) env[name] = value;
    }
    const rows = describeSettings(config(env));
    const shown = JSON.stringify(rows).toLowerCase();
    expect(shown).not.toContain(SENTINEL.toLowerCase());
    expect(shown).not.toContain("hunter2");
    expect(shown).not.toContain("internal");
    // ...while still saying that each was given.
    const row = (name: string) => rows.find((candidate) => candidate.name === name);
    expect(row("ANTHROPIC_API_KEY")).toMatchObject({ state: "set", value: null });
    expect(row("DATABASE_URL")).toMatchObject({ state: "set", value: null });
    expect(row("META_APP_SECRET")).toMatchObject({ state: "set", value: null });
  });

  it("shows the value of a mode or a model name, and whether it was given", () => {
    const rows = describeSettings(
      config({ ANTHROPIC_API_KEY: "sk-ant-test", ANTHROPIC_MODEL: "claude-sonnet-5-5" }),
    );
    const row = (name: string) => rows.find((candidate) => candidate.name === name);
    expect(row("ANTHROPIC_MODEL")).toMatchObject({
      state: "set",
      value: "claude-sonnet-5-5",
      group: "Agents",
    });
    expect(row("DAILY_TOKEN_CAP")).toMatchObject({ state: "default", value: "2000000" });
    expect(row("LLM_PROVIDER")).toMatchObject({ state: "default", value: "anthropic" });
  });

  it("marks what runs on a stand-in, with what that means", () => {
    const rows = describeSettings(config());
    const row = (name: string) => rows.find((candidate) => candidate.name === name);
    expect(row("LLM_PROVIDER")).toMatchObject({ state: "stand_in", value: "mock" });
    expect(row("LLM_PROVIDER")?.note).toContain("canned test answer");
    expect(row("VISUAL_PROVIDER")).toMatchObject({ state: "stand_in", value: "mock" });
    expect(row("PUBLISH_MODE")).toMatchObject({ state: "stand_in", value: "dry-run" });
    expect(row("VIDEO_ASSEMBLER")).toMatchObject({ state: "stand_in", value: "noop" });
  });

  it("says what a missing video model means on a real image provider", () => {
    const rows = describeSettings(
      config({
        VISUAL_PROVIDER: "higgsfield",
        HIGGSFIELD_CREDENTIALS: "id:secret",
        HIGGSFIELD_IMAGE_MODEL: "soul",
      }),
    );
    const row = rows.find((candidate) => candidate.name === "HIGGSFIELD_VIDEO_MODEL");
    expect(row).toMatchObject({ state: "default", value: null });
    expect(row?.note).toContain("every video is made of still pictures");
  });
});

describe("settingFindings", () => {
  it("finds nothing on a test server running on its stand-ins", () => {
    expect(settingFindings(config())).toEqual([]);
  });

  it("names HIGGSFIELD_VIDEO_MODEL when a real image provider has no video model", () => {
    const findings = settingFindings(
      config({
        VISUAL_PROVIDER: "higgsfield",
        HIGGSFIELD_CREDENTIALS: "id:secret",
        HIGGSFIELD_IMAGE_MODEL: "soul",
      }),
    );
    expect(findings).toEqual([
      expect.objectContaining({ id: "setting:video-model", setting: "HIGGSFIELD_VIDEO_MODEL" }),
    ]);
    expect(findings[0]?.title).toBe(
      "No video model is set, so every video is made of still pictures.",
    );
  });

  it("is quiet once the video model is set", () => {
    expect(
      settingFindings(
        config({
          VISUAL_PROVIDER: "higgsfield",
          HIGGSFIELD_CREDENTIALS: "id:secret",
          HIGGSFIELD_IMAGE_MODEL: "soul",
          HIGGSFIELD_VIDEO_MODEL: "dop",
        }),
      ),
    ).toEqual([]);
  });

  it("flags every stand-in on a production server, a missing model key first", () => {
    const production = loadConfig({
      NODE_ENV: "production",
      TOKEN_ENC_KEY: Buffer.alloc(32, 7).toString("base64"),
      STORAGE_DRIVER: "local",
      ALLOW_LOCAL_STORAGE_IN_PRODUCTION: "true",
    });
    expect(settingFindings(production).map((finding) => [finding.id, finding.setting])).toEqual([
      ["setting:llm", "ANTHROPIC_API_KEY"],
      ["setting:visual", "VISUAL_PROVIDER"],
      ["setting:video-engine", "FFMPEG_PATH"],
      ["setting:transcription", "TRANSCRIPTION_PROVIDER"],
      ["setting:publishing", "PUBLISH_MODE"],
    ]);
  });
});

describe("scrub", () => {
  it("removes connection strings, keys and tokens, and keeps the rest", () => {
    const text =
      'connect ECONNREFUSED postgresql://enmo:hunter2@db.internal:5432/enmo while sending {"api_key":"abc123"} with Bearer abcdefghijklmnopqrstu and sk-ant-api03-ABCDEFGHIJKLMNOP';
    const out = scrub(text);
    expect(out).toContain("connect ECONNREFUSED");
    for (const secret of [
      "hunter2",
      "db.internal",
      "abc123",
      "abcdefghijklmnopqrstu",
      "ABCDEFGHIJKLMNOP",
    ]) {
      expect(out).not.toContain(secret);
    }
  });

  it("removes hosts that stand outside an address, short secrets in a query, and e-mail addresses", () => {
    const cases: [string, string][] = [
      ["P1001: Can't reach database server at `db.internal:5432`", "db.internal"],
      ["getaddrinfo ENOTFOUND cache.internal", "cache.internal"],
      ["connect ETIMEDOUT 10.0.3.17:6379", "10.0.3.17"],
      ["GET https://api.example.com/v1/files?key=s3cr3tvalue failed", "s3cr3tvalue"],
      ["login failed for pwd=hunter2", "hunter2"],
      [
        "bot 123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw rejected",
        "AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw",
      ],
      ["no such user rana@barada.example", "rana@barada.example"],
      ["401 with Authorization: Basic dXNlcjpwYXNz sent", "dXNlcjpwYXNz"],
      ["rejected: bearer abc123DEF456ghi789jkl", "abc123DEF456ghi789jkl"],
    ];
    for (const [text, secret] of cases) expect(scrub(text), text).not.toContain(secret);
  });

  it("removes long hex and base64 runs and cuts the text to its limit", () => {
    const hex = "a1b2c3d4".repeat(8);
    expect(scrub(`signature ${hex} was wrong`)).toBe("signature [redacted] was wrong");
    expect(scrub("word ".repeat(400), 100)).toHaveLength(100);
  });

  it("leaves ordinary sentences, counts and file paths alone", () => {
    for (const sentence of [
      "The card stays 0.60s; it needs at least 1.05s to type and be read.",
      "the self-test render of a basic assembly ended with 1",
      "max_tokens: 40000 is over the model's limit; inputTokens=1200",
      "ENOENT: no such file, open '/home/enmo/app/node_modules/@ffmpeg-installer/linux-x64/ffmpeg'",
      "manager.answer failed for good after 2 attempts (Error).",
      "at Object.<anonymous> (server.js:42) and schema.prisma:27",
      "read ECONNRESET at TLSWrap.onStreamRead",
    ]) {
      expect(scrub(sentence)).toBe(sentence);
    }
  });

  it("scrubs before it cuts a tail, so a credential cut in half cannot slip through", () => {
    const address = "postgresql://enmo:hunter2@db.internal:5432/enmo";
    // The cut would land inside the address if the tail were taken first.
    const text = `${"x".repeat(400)} could not connect to ${address}`;
    const out = scrubTail(text, 30);
    expect(out).not.toContain("hunter2");
    expect(out).not.toContain("db.internal");
    expect(out.endsWith("[redacted] address")).toBe(true);
  });
});
