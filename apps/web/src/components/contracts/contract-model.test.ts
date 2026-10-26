import type { ContractDto, ContractStatus } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  CONTRACT_STATE,
  EMPTY_NEW_CONTRACT,
  buildCreateRequest,
  buildUpdateRequest,
  contractActions,
  draftFields,
  feeLine,
  fingerprint,
  formatTermDate,
  hasApprovedPlan,
  signerNameError,
  termLine,
  unfilledParts,
} from "./contract-model";

const HASH = "0123456789abcdef".repeat(4);

const contract = (overrides: Partial<ContractDto> = {}): ContractDto => ({
  id: "k1",
  number: "ENMO-2026-0001",
  client: { id: "c1", name: "Barada Pack" },
  campaign: null,
  taskGraphId: null,
  title: "Service agreement",
  status: "DRAFT",
  body: "# Agreement\n\nText.",
  bodyHash: HASH,
  currency: "USD",
  amountMinor: 250000,
  startsOn: "2027-02-08",
  endsOn: "2027-03-09",
  sentAt: null,
  acceptedAt: null,
  acceptedName: null,
  acceptedIp: null,
  acceptedBodyHash: null,
  declinedAt: null,
  declinedReason: null,
  createdBy: null,
  createdAt: "2026-10-11T09:00:00.000Z",
  updatedAt: "2026-10-11T09:00:00.000Z",
  ...overrides,
});

describe("contractActions", () => {
  const actions = (status: ContractStatus) => contractActions(status);

  it("lets a draft be edited, sent and voided, and nothing else", () => {
    expect(actions("DRAFT")).toEqual({
      edit: true,
      send: true,
      withdraw: false,
      void: true,
      link: false,
    });
  });

  it("lets a sent one be withdrawn or voided and linked, never edited", () => {
    expect(actions("SENT")).toEqual({
      edit: false,
      send: false,
      withdraw: true,
      void: true,
      link: true,
    });
  });

  it("lets a declined one go back to a draft or end", () => {
    expect(actions("DECLINED")).toMatchObject({ withdraw: true, void: true, edit: false });
  });

  it("leaves an accepted one with nothing to do but be read and shared", () => {
    expect(actions("ACCEPTED")).toEqual({
      edit: false,
      send: false,
      withdraw: false,
      void: false,
      link: true,
    });
  });

  it("leaves a void one with nothing", () => {
    expect(Object.values(actions("VOID")).some(Boolean)).toBe(false);
  });

  it("describes every state", () => {
    for (const status of ["DRAFT", "SENT", "ACCEPTED", "DECLINED", "VOID"] as const) {
      expect(CONTRACT_STATE[status].label).toBeTruthy();
      expect(CONTRACT_STATE[status].note).toBeTruthy();
    }
  });
});

describe("words for the fee and the term", () => {
  it("writes the fee with its currency, or says there is none", () => {
    expect(feeLine(contract())).toBe("USD 2,500.00");
    expect(feeLine(contract({ amountMinor: null }))).toBe("No fee named");
    expect(feeLine(contract({ currency: "JPY", amountMinor: 1500 }))).toBe("JPY 1,500");
  });

  it("writes the term whichever ends are known", () => {
    expect(formatTermDate("2027-02-08")).toBe("8 Feb 2027");
    expect(termLine(contract())).toBe("8 Feb 2027 to 9 Mar 2027");
    expect(termLine(contract({ endsOn: null }))).toBe("From 8 Feb 2027");
    expect(termLine(contract({ startsOn: null }))).toBe("Until 9 Mar 2027");
    expect(termLine(contract({ startsOn: null, endsOn: null }))).toBe("No term set");
  });

  it("finds the parts a person still has to write", () => {
    expect(unfilledParts("a {{the fee}} b {{the fee}} {{list the deliverables}}")).toEqual([
      "{{the fee}}",
      "{{list the deliverables}}",
    ]);
    expect(unfilledParts("nothing here")).toEqual([]);
  });

  it("drafts only from a campaign whose plan was approved", () => {
    expect(hasApprovedPlan({ status: "PRODUCING" })).toBe(true);
    expect(hasApprovedPlan({ status: "ACTIVE" })).toBe(true);
    expect(hasApprovedPlan({ status: "PLANNING" })).toBe(false);
    expect(hasApprovedPlan({ status: "BRIEFING" })).toBe(false);
  });
});

describe("buildCreateRequest", () => {
  it("turns the typed fee into minor units and sends only what was typed", () => {
    const result = buildCreateRequest("c1", {
      ...EMPTY_NEW_CONTRACT,
      campaignId: "cp1",
      title: " Ramadan retainer ",
      currency: "sar",
      amount: "9,000",
      endsOn: "2027-03-09",
    });
    expect(result).toEqual({
      ok: true,
      request: {
        clientId: "c1",
        campaignId: "cp1",
        title: "Ramadan retainer",
        currency: "SAR",
        amountMinor: 900000,
        endsOn: "2027-03-09",
      },
    });
  });

  it("names no fee when the amount is empty, and no campaign or title when none was chosen", () => {
    expect(buildCreateRequest("c1", EMPTY_NEW_CONTRACT)).toEqual({
      ok: true,
      request: { clientId: "c1", currency: "USD", amountMinor: null },
    });
  });

  it("explains a bad currency, amount or term", () => {
    const result = buildCreateRequest("c1", {
      ...EMPTY_NEW_CONTRACT,
      currency: "DOLLARS",
      amount: "12.345",
      startsOn: "2027-03-01",
      endsOn: "2027-02-01",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual(["currency", "endsOn"]);
    }
    const amount = buildCreateRequest("c1", { ...EMPTY_NEW_CONTRACT, amount: "12.345" });
    expect(amount.ok === false && amount.errors.amount).toBeTruthy();
  });
});

describe("buildUpdateRequest", () => {
  it("sends nothing when nothing changed, and only what changed otherwise", () => {
    const draft = contract();
    expect(buildUpdateRequest(draft, draftFields(draft))).toEqual({ ok: true, request: null });
    expect(
      buildUpdateRequest(draft, { ...draftFields(draft), amount: "3000", endsOn: "" }),
    ).toEqual({ ok: true, request: { amountMinor: 300000, endsOn: null } });
    expect(buildUpdateRequest(draft, { ...draftFields(draft), title: "  New title " })).toEqual({
      ok: true,
      request: { title: "New title" },
    });
  });

  it("reads an untouched draft as unchanged although the template's text ends with a newline", () => {
    // The drafted text comes from the template with a trailing newline; the form compares it
    // trimmed. Without this an untouched draft kept Send off with "Save your changes".
    const draft = contract({ body: "# Agreement\n\nText.\n", title: "Service agreement " });
    expect(buildUpdateRequest(draft, draftFields(draft))).toEqual({ ok: true, request: null });
    expect(
      buildUpdateRequest(draft, { ...draftFields(draft), body: "# Agreement\n\nText, edited.\n" }),
    ).toEqual({ ok: true, request: { body: "# Agreement\n\nText, edited." } });
  });

  it("round-trips the fee through the form", () => {
    const draft = contract({ amountMinor: 250050 });
    expect(draftFields(draft).amount).toBe("2500.50");
    expect(buildUpdateRequest(draft, draftFields(draft))).toEqual({ ok: true, request: null });
  });

  it("refuses an empty title or text and a bad fee", () => {
    const draft = contract();
    const result = buildUpdateRequest(draft, {
      ...draftFields(draft),
      title: " ",
      body: " ",
      amount: "lots",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["amount", "body", "title"]);
  });
});

describe("the client's name", () => {
  it("needs a typed name of a sensible length", () => {
    expect(signerNameError("")).toBe("Type your full name to accept");
    expect(signerNameError(" A ")).toBe("Type your full name to accept");
    expect(signerNameError("Ahmad Barada")).toBeNull();
    expect(signerNameError("x".repeat(121))).toMatch(/under 120/);
  });

  it("shows the hash in groups to compare", () => {
    expect(fingerprint(HASH)).toBe(Array(4).fill("01234567 89abcdef").join(" "));
    expect(fingerprint("abc")).toBe("abc");
  });
});
