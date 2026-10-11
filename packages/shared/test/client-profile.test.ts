import { describe, expect, it } from "vitest";
import {
  ApplyBrandKitRequest,
  CreateBrandKitRequest,
  RestoreClientSkillRequest,
  SKILL_MAX_CHARS,
  SaveClientSkillRequest,
} from "../src";

describe("skill file requests", () => {
  it("fills in the note and base version", () => {
    expect(SaveClientSkillRequest.parse({ content: "# Notes" })).toEqual({
      content: "# Notes",
      note: "",
      baseVersion: null,
    });
  });

  it("allows an empty file (to clear it) but not an over-long one", () => {
    expect(SaveClientSkillRequest.safeParse({ content: "" }).success).toBe(true);
    expect(SaveClientSkillRequest.safeParse({ content: "x".repeat(SKILL_MAX_CHARS) }).success).toBe(
      true,
    );
    expect(
      SaveClientSkillRequest.safeParse({ content: "x".repeat(SKILL_MAX_CHARS + 1) }).success,
    ).toBe(false);
  });

  it("restores a numbered version", () => {
    expect(RestoreClientSkillRequest.safeParse({ version: 2 }).success).toBe(true);
    expect(RestoreClientSkillRequest.safeParse({ version: 0 }).success).toBe(false);
  });
});

describe("brand kit requests", () => {
  it("takes an https address only", () => {
    expect(CreateBrandKitRequest.safeParse({ url: "https://qahwa.example" }).success).toBe(true);
    expect(CreateBrandKitRequest.safeParse({ url: "http://qahwa.example" }).success).toBe(false);
    expect(CreateBrandKitRequest.safeParse({ url: "ftp://qahwa.example" }).success).toBe(false);
    expect(CreateBrandKitRequest.safeParse({ url: "qahwa.example" }).success).toBe(false);
  });

  it("needs at least one thing chosen to apply", () => {
    expect(ApplyBrandKitRequest.safeParse({}).success).toBe(false);
    expect(ApplyBrandKitRequest.safeParse({ palette: {} }).success).toBe(false);
    expect(ApplyBrandKitRequest.safeParse({ typography: {} }).success).toBe(false);
    expect(ApplyBrandKitRequest.safeParse({ voice: "" }).success).toBe(false);
    expect(ApplyBrandKitRequest.safeParse({ website: true }).success).toBe(true);
    const parsed = ApplyBrandKitRequest.parse({ palette: { primary: "#7a4b2a" }, voice: "Warm." });
    expect(parsed).toMatchObject({
      website: false,
      logoUrl: null,
      palette: { primary: "#7A4B2A" },
      typography: null,
      voice: "Warm.",
      skill: null,
    });
  });

  it("holds the logo to https and the colours to #RRGGBB", () => {
    expect(ApplyBrandKitRequest.safeParse({ logoUrl: "http://qahwa.example/l.svg" }).success).toBe(
      false,
    );
    expect(ApplyBrandKitRequest.safeParse({ palette: { primary: "red" } }).success).toBe(false);
    expect(ApplyBrandKitRequest.safeParse({ typography: { body: "COMIC_SANS" } }).success).toBe(
      false,
    );
  });
});
