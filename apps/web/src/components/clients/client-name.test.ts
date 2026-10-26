import { describe, expect, it } from "vitest";
import { nameClash } from "./client-name";

const roster = [
  { name: "Barada Pack - بردى باك", slug: "barada-pack", archivedAt: null },
  { name: "Qahwa Co", slug: "qahwa-co", archivedAt: "2026-10-01T00:00:00.000Z" },
];

describe("nameClash", () => {
  it("says nothing for an empty or a new name", () => {
    expect(nameClash("", roster)).toBeNull();
    expect(nameClash("   ", roster)).toBeNull();
    expect(nameClash("Khobz Baladi", roster)).toBeNull();
  });

  it("names the client that already has the name, whatever the case or spacing", () => {
    expect(nameClash("  barada pack - بردى باك ", roster)).toBe(
      "A client called “Barada Pack - بردى باك” already exists. Continue only if this is a different business.",
    );
  });

  it("says when the match is archived", () => {
    expect(nameClash("QAHWA CO", roster)).toContain("“Qahwa Co” (archived) already exists");
  });

  it("warns when only the slug would collide, and says what the new slug would be", () => {
    expect(nameClash("Barada Pack", roster)).toBe(
      "/barada-pack belongs to “Barada Pack - بردى باك”, so this client would be /barada-pack-2.",
    );
  });
});
