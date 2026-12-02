import { beforeEach, describe, expect, it } from "vitest";
import { readerLanguage } from "../../src/services/reader-language";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import { createTeam, seedCampaign, type Team } from "../helpers/route-fixtures";

/*
 * Which language an agent writes to the team in (User.language): whoever asked for the work, else
 * whoever started the campaign, else what most of the active team chose.
 */

let team: Team;

beforeEach(async () => {
  team = await createTeam();
  await testDb().user.updateMany({ data: { language: null } });
});

const choose = (id: string, language: string | null) =>
  testDb().user.update({ where: { id }, data: { language } });

describe("readerLanguage", () => {
  it("is the language of whoever asked, and English until they choose", async () => {
    const db = testDb();
    const asked = { campaignId: null, readerId: team.manager.id };
    expect(await readerLanguage(db, asked)).toBe("en");
    await choose(team.manager.id, "ar");
    expect(await readerLanguage(db, asked)).toBe("ar");
    // Anything this build doesn't know reads as English.
    await choose(team.manager.id, "fr");
    expect(await readerLanguage(db, asked)).toBe("en");
  });

  it("follows whoever started the campaign when nobody is named", async () => {
    const db = testDb();
    const client = await createClient();
    const { campaign } = await seedCampaign({ createdBy: team.manager, client });
    await choose(team.manager.id, "ar");
    expect(await readerLanguage(db, { campaignId: campaign.id })).toBe("ar");
    expect(await readerLanguage(db, { campaignId: campaign.id, readerId: team.admin.id })).toBe(
      "en",
    );
  });

  it("is Arabic for work nobody asked for once most of the active team chose it", async () => {
    const db = testDb();
    const nobody = { campaignId: null, readerId: null };
    expect(await readerLanguage(db, nobody)).toBe("en");
    const active = await db.user.findMany({ where: { isActive: true }, select: { id: true } });
    const most = active.slice(0, Math.floor(active.length / 2) + 1).map((user) => user.id);
    await db.user.updateMany({ where: { id: { in: most.slice(1) } }, data: { language: "ar" } });
    expect(await readerLanguage(db, nobody)).toBe("en");
    await db.user.updateMany({ where: { id: { in: most } }, data: { language: "ar" } });
    expect(await readerLanguage(db, nobody)).toBe("ar");
  });
});
