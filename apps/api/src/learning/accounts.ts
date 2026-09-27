import type { AccountStatus } from "@enmo/db";
import type { DecryptedAccount, MetricsProvider, MetricsTargetMode } from "@enmo/providers";
import { PLATFORM_LABEL, type Platform } from "@enmo/shared";
import type { Deps } from "../deps";
import { EventBatch } from "../orchestrator/events";
import { accountAlert } from "../publishing/context";
import { decryptAccount } from "../publishing/guards";
import { renewTikTokToken, type TikTokRenewal } from "../publishing/tiktok-tokens";

/*
 * The account a live metrics read goes through (DESIGN §F "Metrics"), and the account-expiry path
 * a refused token takes, as publishing's (Phase 4/5): a TikTok access token is renewed when due
 * before reading and once more, forced, when TikTok refuses it; any other refusal, or a TikTok
 * refresh that can't renew it, leaves the account EXPIRED with a `token_expiring` alert. A token
 * that no longer decrypts leaves it ERROR, as tick.tokens does. Nothing here throws for the account
 * itself: a read without a usable account is simply not taken until someone reconnects it.
 */

/**
 * The provider a published variant is measured with (deps.metricsProviders), or null when it can't
 * be measured at all. createMetricsProvider simulates any job without an account or app
 * credentials, which is right for a dry run; but a post that really went out and has since lost
 * its account (deleted: PublishJob.socialAccountId went null) or its platform's credentials must
 * not be given simulated numbers, which would feed the baselines, scores and the Analyst as if
 * they were real.
 */
export function metricsProviderFor(
  deps: Deps,
  platform: Platform,
  target: MetricsTargetMode,
): MetricsProvider | null {
  const provider = deps.metricsProviders.for(platform, target);
  return !target.dryRun && provider.source === "synthetic" ? null : provider;
}

/**
 * The account decrypted for one read: null when it is gone, not ACTIVE, or its token can't be
 * decrypted (which also marks it ERROR, with its alert).
 */
export async function metricsAccount(
  deps: Deps,
  accountId: string | null,
  platform: Platform,
): Promise<DecryptedAccount | null> {
  if (!accountId) return null;
  if (platform === "TIKTOK") {
    try {
      await renewTikTokToken(deps, accountId, { force: false });
    } catch (error) {
      // Best effort: the read goes out with the stored token, and a refusal renews it then.
      deps.logger.warn(
        { err: error, socialAccountId: accountId },
        "could not renew a TikTok token",
      );
    }
  }
  const row = await deps.prisma.socialAccount.findUnique({ where: { id: accountId } });
  if (!row || row.status !== "ACTIVE") return null;
  const account = decryptAccount(row, deps.tokenCipher);
  if (!account) {
    await deactivateAccount(
      deps,
      accountId,
      "ERROR",
      "its token can't be decrypted with the current key",
    );
  }
  return account;
}

/**
 * The platform refused the account's token on a metrics read. A TikTok token is renewed first:
 * renewed, or TikTok out of reach for the renewal too, the read is worth another try, and this
 * says why (the account is left as it is). Otherwise the account has left ACTIVE, with its alert,
 * and this is null.
 */
export async function refusedToken(
  deps: Deps,
  accountId: string,
  platform: Platform,
): Promise<string | null> {
  if (platform === "TIKTOK") {
    let renewal: TikTokRenewal;
    try {
      renewal = await renewTikTokToken(deps, accountId, { force: true });
    } catch (error) {
      deps.logger.warn(
        { err: error, socialAccountId: accountId },
        "could not renew a refused TikTok token; leaving the account as it is",
      );
      renewal = "unreachable";
    }
    if (renewal === "refreshed") return "its token was renewed; trying again";
    if (renewal === "unreachable") return "TikTok couldn't renew its token yet; trying again";
    // The renewal expired the account itself, with its alert.
    if (renewal === "deactivated") return null;
  }
  await deactivateAccount(
    deps,
    accountId,
    "EXPIRED",
    "its token was refused while reading post metrics",
  );
  return null;
}

/** Moves an ACTIVE account to `status` with a `token_expiring` alert; others are left alone. */
async function deactivateAccount(
  deps: Deps,
  accountId: string,
  status: Exclude<AccountStatus, "ACTIVE">,
  reason: string,
): Promise<void> {
  const [account] = await deps.prisma.socialAccount.updateManyAndReturn({
    where: { id: accountId, status: "ACTIVE" },
    data: { status, lastCheckedAt: deps.clock.now() },
    select: { id: true, clientId: true, handle: true, platform: true },
  });
  if (!account) return;
  const label = `${PLATFORM_LABEL[account.platform]} account ${account.handle}`;
  const events = new EventBatch();
  accountAlert(
    events,
    account,
    `${label} is ${status.toLowerCase()}: ${reason}. Reconnect it; nothing can publish through it until then.`,
  );
  await events.publish(deps);
}
