import type { DbClient, DbTransaction } from "@enmo/db";
import { AppLanguage } from "@enmo/shared";

type Db = DbClient | DbTransaction;

/*
 * Which language an agent writes to the team in: the one the person it works for uses the app in
 * (User.language). A campaign's work is for whoever started it, anything else for whoever asked.
 * What nobody asked for (the weekly analysis, the monthly report draft) goes by the language most
 * of the team has chosen. English wherever nobody chose.
 */

const asLanguage = (value: string | null | undefined): AppLanguage | null => {
  const parsed = AppLanguage.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export async function readerLanguage(
  db: Db,
  work: { campaignId: string | null; readerId?: string | null },
): Promise<AppLanguage> {
  if (work.readerId) {
    const reader = await db.user.findUnique({
      where: { id: work.readerId },
      select: { language: true },
    });
    return asLanguage(reader?.language) ?? "en";
  }
  if (work.campaignId) {
    const campaign = await db.campaign.findUnique({
      where: { id: work.campaignId },
      select: { createdBy: { select: { language: true } } },
    });
    if (campaign) return asLanguage(campaign.createdBy.language) ?? "en";
  }
  return teamLanguage(db);
}

/** Arabic once more of the active team works in it than doesn't. */
async function teamLanguage(db: Db): Promise<AppLanguage> {
  const [everyone, arabic] = await Promise.all([
    db.user.count({ where: { isActive: true } }),
    db.user.count({ where: { isActive: true, language: "ar" } }),
  ]);
  return arabic * 2 > everyone ? "ar" : "en";
}
