import type { ClientDto, OnboardingProposalDto, UploadDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { clientToolOf, overviewProfile, sourceLibrary } from "./client-overview-model";

const client = (overrides: Partial<ClientDto> = {}): ClientDto =>
  ({
    id: "cl1",
    name: "Qahwa Co",
    brandVoice: "",
    bannedWords: [],
    website: null,
    visualStyle: { keywords: [], imagery: "", avoid: [] },
    ...overrides,
  }) as unknown as ClientDto;

const proposal = (overrides: Partial<OnboardingProposalDto>): OnboardingProposalDto =>
  ({
    id: "p1",
    status: "READY",
    sources: [],
    acceptedAt: null,
    acceptedBy: null,
    ...overrides,
  }) as unknown as OnboardingProposalDto;

const upload = (id: string, overrides: Partial<UploadDto> = {}): UploadDto =>
  ({
    id,
    fileName: `${id}.pdf`,
    bytes: 1200,
    status: "READY",
    archivedAt: null,
    ...overrides,
  }) as unknown as UploadDto;

describe("overviewProfile", () => {
  it("reports an empty profile as empty, field by field", () => {
    const { facts, provenance } = overviewProfile(client(), []);
    expect(facts.map((fact) => fact.value)).toEqual([null, null, null, null, null, null]);
    expect(provenance).toBe(
      "No proposed profile has been accepted yet: what is here comes from the client's settings.",
    );
  });

  it("shows what the client holds", () => {
    const { facts } = overviewProfile(
      client({
        brandVoice: "  Warm and short.  ",
        bannedWords: ["cheap", "instant"],
        website: "https://qahwa.example/",
        visualStyle: {
          keywords: ["natural light"],
          imagery: "Close-ups of cups",
          avoid: ["plastic straws"],
        } as unknown as ClientDto["visualStyle"],
      }),
      [],
    );
    expect(Object.fromEntries(facts.map((fact) => [fact.label, fact.value]))).toEqual({
      "Brand voice": "Warm and short.",
      "Visual keywords": "natural light",
      Imagery: "Close-ups of cups",
      "Never show": "plastic straws",
      "Words to avoid": "cheap, instant",
      Website: "https://qahwa.example/",
    });
  });

  it("says who accepted the profile, when, and from how many sources that were read", () => {
    const { provenance } = overviewProfile(client(), [
      proposal({
        status: "ACCEPTED",
        acceptedAt: "2026-11-03T09:30:00.000Z",
        acceptedBy: { id: "u1", name: "Layla" },
        sources: [
          { kind: "website", id: "https://q.example", status: "read" },
          { kind: "upload", id: "u1", status: "read" },
          { kind: "upload", id: "u2", status: "unreadable" },
        ] as unknown as OnboardingProposalDto["sources"],
      }),
    ]);
    expect(provenance).toBe(
      "A proposed profile was accepted on 3 Nov 2026 by Layla, after 2 sources were read. Changes made in the settings since are not shown here.",
    );
  });

  it("mentions a newer proposal that waits for review", () => {
    const { provenance } = overviewProfile(client(), [
      proposal({ id: "p2", status: "READY" }),
      proposal({ status: "ACCEPTED", acceptedAt: "2026-11-03T09:30:00.000Z" }),
    ]);
    expect(provenance).toBe(
      "A proposed profile was accepted on 3 Nov 2026, after 0 sources were read. Changes made in the settings since are not shown here. A newer proposal is waiting for review.",
    );
  });
});

describe("overviewProfile, before anything was accepted", () => {
  it("says a proposal waits, without calling it newer than one that does not exist", () => {
    const { provenance } = overviewProfile(client(), [proposal({ status: "READY" })]);
    expect(provenance).toBe(
      "No proposed profile has been accepted yet: what is here comes from the client's settings. A proposed profile is waiting for review.",
    );
  });
});

describe("sourceLibrary", () => {
  it("lists the website and the files with what the latest reading made of each", () => {
    const library = sourceLibrary(
      client({ website: "https://qahwa.example/" }),
      [upload("guide"), upload("broken"), upload("new")],
      [
        // Newest first: this reading saw the guide again and the broken file.
        proposal({
          id: "p2",
          sources: [
            { kind: "upload", id: "guide", status: "read" },
            { kind: "upload", id: "broken", status: "unreadable" },
          ] as unknown as OnboardingProposalDto["sources"],
        }),
        proposal({
          id: "p1",
          sources: [
            { kind: "website", id: "https://qahwa.example/", status: "read" },
            { kind: "upload", id: "guide", status: "waiting" },
          ] as unknown as OnboardingProposalDto["sources"],
        }),
      ],
    );
    expect(library.map((source) => [source.label, source.state])).toEqual([
      ["https://qahwa.example/", "Read"],
      ["guide.pdf", "Read"],
      ["broken.pdf", "Could not be read"],
      // No reading has looked at it: it does not borrow a status.
      ["new.pdf", "Not read yet"],
    ]);
    expect(library[0]).toMatchObject({ kind: "website", bytes: null, tone: "positive" });
    expect(library[2]).toMatchObject({ kind: "upload", bytes: 1200, tone: "negative" });
  });

  it("says when a file is still on its way or did not arrive, and leaves archived ones out", () => {
    const library = sourceLibrary(
      client(),
      [
        upload("a", { status: "UPLOADING" }),
        upload("b", { status: "FAILED" }),
        upload("c", { archivedAt: "2026-11-01T00:00:00.000Z" }),
      ],
      [],
    );
    expect(library.map((source) => [source.label, source.state])).toEqual([
      ["a.pdf", "Uploading"],
      ["b.pdf", "Upload failed"],
    ]);
  });

  it("is empty for a client with nothing", () => {
    expect(sourceLibrary(client(), [], [])).toEqual([]);
  });
});

describe("clientToolOf", () => {
  it("groups the page's tabs under the rail's five tools", () => {
    expect(clientToolOf("overview")).toBe("overview");
    expect(clientToolOf("profile")).toBe("sources");
    for (const tab of ["discovery", "brand-voice", "visual-style", "banned-words"]) {
      expect(clientToolOf(tab)).toBe("brand");
    }
    expect(clientToolOf("client-access")).toBe("access");
    expect(clientToolOf("contracts")).toBe("access");
    for (const tab of ["approval-chain", "accounts", "connections"]) {
      expect(clientToolOf(tab)).toBe("settings");
    }
    expect(clientToolOf("something-else")).toBe("overview");
  });
});
