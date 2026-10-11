import { describe, expect, it } from "vitest";
import {
  AcceptContractRequest,
  CONTRACT_AMOUNT_MAX_MINOR,
  ContractDto,
  CreateContractRequest,
  DeclineContractRequest,
  PublicContractResponse,
  UpdateContractRequest,
  currencyDigits,
  formatContractMoney,
  formatMajorAmount,
  parseMajorAmount,
} from "../src";

/* What the team sends to draft and edit a contract, what a client sends back, and money in minor units (unit F). */

const HASH = "a".repeat(64);
const now = "2026-10-11T10:00:00.000Z";

describe("money in minor units", () => {
  it("knows how many decimals a currency has", () => {
    expect(currencyDigits("USD")).toBe(2);
    expect(currencyDigits("JPY")).toBe(0);
    expect(currencyDigits("KWD")).toBe(3);
    expect(currencyDigits("not a code")).toBe(2);
  });

  it("writes an amount with its code", () => {
    expect(formatContractMoney(250000, "USD")).toBe("USD 2,500.00");
    expect(formatContractMoney(1500, "JPY")).toBe("JPY 1,500");
    expect(formatMajorAmount(250050, "USD")).toBe("2500.50");
  });

  it("reads what a person types", () => {
    expect(parseMajorAmount("2,500", "USD")).toBe(250000);
    expect(parseMajorAmount(" 2500.5 ", "USD")).toBe(250050);
    expect(parseMajorAmount("0", "USD")).toBe(0);
    expect(parseMajorAmount("1500", "JPY")).toBe(1500);
    expect(parseMajorAmount("1.5", "JPY")).toBeNull();
    expect(parseMajorAmount("2500.555", "USD")).toBeNull();
    expect(parseMajorAmount("-5", "USD")).toBeNull();
    expect(parseMajorAmount("twelve", "USD")).toBeNull();
    expect(parseMajorAmount("", "USD")).toBeNull();
    expect(parseMajorAmount("99999999999", "USD")).toBeNull();
  });
});

describe("CreateContractRequest", () => {
  it("defaults the currency and the fee, and folds the currency to capitals", () => {
    expect(CreateContractRequest.parse({ clientId: "c1" })).toMatchObject({
      currency: "USD",
      amountMinor: null,
    });
    expect(CreateContractRequest.parse({ clientId: "c1", currency: " sar " }).currency).toBe("SAR");
  });

  it("refuses a bad currency, a fee out of range and a term that ends before it starts", () => {
    expect(CreateContractRequest.safeParse({ clientId: "c1", currency: "US" }).success).toBe(false);
    expect(CreateContractRequest.safeParse({ clientId: "c1", currency: "U$D" }).success).toBe(
      false,
    );
    expect(CreateContractRequest.safeParse({ clientId: "c1", amountMinor: -1 }).success).toBe(
      false,
    );
    expect(
      CreateContractRequest.safeParse({
        clientId: "c1",
        amountMinor: CONTRACT_AMOUNT_MAX_MINOR + 1,
      }).success,
    ).toBe(false);
    expect(
      CreateContractRequest.safeParse({
        clientId: "c1",
        startsOn: "2026-11-01",
        endsOn: "2026-10-01",
      }).success,
    ).toBe(false);
  });
});

describe("UpdateContractRequest", () => {
  it("needs something to change and trims the title", () => {
    expect(UpdateContractRequest.safeParse({}).success).toBe(false);
    expect(UpdateContractRequest.parse({ title: "  Service agreement " }).title).toBe(
      "Service agreement",
    );
    expect(UpdateContractRequest.safeParse({ body: "   " }).success).toBe(false);
  });

  it("lets the fee and dates be cleared", () => {
    expect(
      UpdateContractRequest.parse({ amountMinor: null, startsOn: null, endsOn: null }),
    ).toEqual({ amountMinor: null, startsOn: null, endsOn: null });
  });
});

describe("what a client sends", () => {
  it("accepts with a typed name, the version they read and an explicit yes", () => {
    expect(
      AcceptContractRequest.parse({ name: "  Ahmad Barada ", version: HASH, agree: true }),
    ).toEqual({ name: "Ahmad Barada", version: HASH, agree: true });
    for (const bad of [
      { name: "A", version: HASH, agree: true },
      { name: "Ahmad", version: "short", agree: true },
      { name: "Ahmad", version: HASH, agree: false },
      { name: "Ahmad", version: HASH },
      { version: HASH, agree: true },
    ]) {
      expect(AcceptContractRequest.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("declines with a reason kept word for word", () => {
    const words = "  Too long a term.\n\nCan we do 3 months?  ";
    expect(DeclineContractRequest.parse({ reason: words }).reason).toBe(words);
    expect(DeclineContractRequest.safeParse({ reason: "   " }).success).toBe(false);
    expect(DeclineContractRequest.safeParse({}).success).toBe(false);
  });
});

describe("response schemas are encodable", () => {
  it("serialises a contract and the client's page", () => {
    const contract = ContractDto.parse({
      id: "k1",
      number: "ENMO-2026-0001",
      client: { id: "c1", name: "Barada Pack" },
      campaign: null,
      taskGraphId: null,
      title: "Service agreement",
      status: "DRAFT",
      body: "# Agreement",
      bodyHash: HASH,
      currency: "USD",
      amountMinor: null,
      startsOn: null,
      endsOn: null,
      sentAt: null,
      acceptedAt: null,
      acceptedName: null,
      acceptedIp: null,
      acceptedBodyHash: null,
      declinedAt: null,
      declinedReason: null,
      createdBy: { id: "u1", name: "Maha" },
      createdAt: now,
      updatedAt: now,
    });
    expect(ContractDto.safeEncode(contract).success).toBe(true);

    const page = PublicContractResponse.parse({
      header: { kind: "CONTRACT", clientName: "Barada Pack", clientLogoUrl: null, expiresAt: now },
      contract: {
        number: "ENMO-2026-0001",
        title: "Service agreement",
        status: "SENT",
        body: "# Agreement",
        version: HASH,
        sentAt: now,
        acceptedAt: null,
        acceptedName: null,
        declinedAt: null,
        declinedReason: null,
      },
    });
    expect(PublicContractResponse.safeEncode(page).success).toBe(true);
  });
});
