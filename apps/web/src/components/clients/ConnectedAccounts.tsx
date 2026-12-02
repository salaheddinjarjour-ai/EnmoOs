"use client";

import { rich, richPlural, t, tList } from "@/i18n";
import type { AccountStatus, ClientDto, SocialAccountDto } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { formatDate, formatDateTime, RelativeTime } from "@/components/ui/time";
import { useToast } from "@/components/ui/Toast";
import {
  useCheckSocialAccount,
  useDisconnectSocialAccount,
  useMakePrimarySocialAccount,
  useSocialAccounts,
} from "@/hooks/useSocialAccounts";
import { errorMessage } from "@/lib/api";
import { useRuntimeCapabilities } from "@/lib/capabilities";
import {
  accountNames,
  accountSource,
  canBecomePrimary,
  scopeCheck,
  tiktokTokens,
  tokenExpiry,
  unchosenPlatforms,
  type TokenExpiry,
} from "./accounts-model";
import { ConnectAccountForm } from "./ConnectAccountForm";
import { ConnectMetaButton } from "./ConnectMetaButton";
import { ConnectTikTokButton } from "./ConnectTikTokButton";
import { EditorSection } from "./EditorFrame";
import { MetaAccountPicker } from "./MetaAccountPicker";
import { OAuthResultNotice } from "./OAuthResultNotice";
import { PLATFORM_DOT } from "./platforms";

/*
 * Accounts tab: where the Publisher posts for this client. Everyone sees the list: each account's
 * platform, name, status, token expiry, last check, whether its token may publish, and which
 * account each platform publishes through ("Publishes"). A TikTok account says when its posts go
 * out SELF_ONLY (an app TikTok hasn't audited) and reads its tokens TikTok's way: a day-long access
 * token the API refreshes itself, and the year-long refresh token that eventually needs a new
 * connection. Only ADMINs (socialAccounts.manage) connect (Meta or TikTok sign-in, or a pasted
 * token), choose the publishing account where a platform has several, check and disconnect.
 * Tokens are never displayed: the DTO has no token fields. The sign-ins come back here with their
 * result in the address: a pick list (MetaAccountPicker), or an outcome to announce
 * (OAuthResultNotice).
 */

const STATUS: Readonly<Record<AccountStatus, { tone: BadgeTone; label: string }>> = {
  ACTIVE: { tone: "positive", label: t("Active") },
  EXPIRED: { tone: "warning", label: t("Expired") },
  REVOKED: { tone: "muted", label: t("Revoked") },
  ERROR: { tone: "negative", label: t("Error") },
};

/** What a check found, as the toast says it. */
const CHECKED_NOTICE: Readonly<Record<AccountStatus, (name: string) => string>> = {
  ACTIVE: (name) => t("{name} is active", { name }),
  EXPIRED: (name) => t("{name} is expired", { name }),
  REVOKED: (name) => t("{name} is revoked", { name }),
  ERROR: (name) => t("{name} is error", { name }),
};

export function ConnectedAccounts({
  client,
  canManage,
  readOnlyReason,
}: {
  client: ClientDto;
  canManage: boolean;
  /** Why nobody can connect accounts here right now (archived client), if that's the case. */
  readOnlyReason?: string | null;
}) {
  const accounts = useSocialAccounts(client.id);
  // Bumped after each connect so the form remounts empty (and the token fields are cleared).
  const [formGeneration, setFormGeneration] = useState(0);

  const unchosen = (accounts.data ? unchosenPlatforms(accounts.data) : []).map(
    (platform) => PLATFORM_LABEL[platform],
  );
  // Where a platform has several accounts, rows say which one publishes and offer the switch.
  const shared = new Set(
    (accounts.data ?? [])
      .map((account) => account.platform)
      .filter((platform, index, all) => all.indexOf(platform) !== index),
  );

  return (
    <div className="flex flex-col gap-12">
      <OAuthResultNotice />
      {canManage ? <MetaAccountPicker clientId={client.id} /> : null}
      <EditorSection
        title={t("Connected accounts")}
        description={t(
          "Pages and profiles the Publisher posts to. Tokens are encrypted at rest and never leave the API.",
        )}
      >
        {accounts.isPending ? (
          <LoadingRegion label={t("Loading accounts")}>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-16 w-full rounded-lg" />
              <Skeleton className="h-16 w-full rounded-lg" />
            </div>
          </LoadingRegion>
        ) : accounts.isError ? (
          <div className="flex flex-col items-start gap-3">
            <FormAlert>{errorMessage(accounts.error)}</FormAlert>
            <Button size="sm" onClick={() => void accounts.refetch()}>
              {t("Try again")}
            </Button>
          </div>
        ) : accounts.data.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line px-5 py-8 text-center text-sm text-steel">
            {canManage
              ? t("No accounts connected yet. Connect Meta or TikTok, or paste a token below.")
              : t("No accounts connected yet. An admin connects them.")}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {unchosen.length > 0 ? (
              <FormAlert>
                {canManage
                  ? t(
                      "{platforms}: several accounts are connected and none is chosen to publish through, so nothing goes out there for real. Choose one with “Publish through this”.",
                      { platforms: tList(unchosen) },
                    )
                  : t(
                      "{platforms}: several accounts are connected and none is chosen to publish through, so nothing goes out there for real. An admin chooses one.",
                      { platforms: tList(unchosen) },
                    )}
              </FormAlert>
            ) : null}
            <ul aria-label={t("Connected accounts")} className="flex flex-col gap-2">
              {accounts.data.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  clientId={client.id}
                  canManage={canManage}
                  showPublishing={shared.has(account.platform)}
                />
              ))}
            </ul>
          </div>
        )}
      </EditorSection>

      {canManage ? (
        <>
          <EditorSection
            title={t("Connect with Meta")}
            description={t(
              "Sign in with Facebook, then pick this client's Pages and the Instagram business accounts linked to them from what Meta returns. Each is connected with a long-lived token; Pages another client has can't be picked.",
            )}
          >
            <ConnectMetaButton clientId={client.id} />
          </EditorSection>
          <EditorSection
            title={t("Connect with TikTok")}
            description={t(
              "Sign in as the client's TikTok creator account. It is connected at once, with a day-long access token the API keeps refreshing and a refresh token good for a year.",
            )}
          >
            <ConnectTikTokButton clientId={client.id} />
          </EditorSection>
          <EditorSection
            title={t("Connect manually")}
            description={t(
              "Or paste a long-lived page or account token (a Meta system user's, say). It is stored encrypted and never shown again.",
            )}
          >
            <ConnectAccountForm
              key={formGeneration}
              client={client}
              onConnected={() => setFormGeneration((value) => value + 1)}
            />
          </EditorSection>
        </>
      ) : (
        <p className="border-t border-line pt-5 text-xs text-steel font-medium">
          {readOnlyReason ?? t("Only admins connect and disconnect accounts")}
        </p>
      )}
    </div>
  );
}

function TokenLine({ account }: { account: SocialAccountDto }) {
  return <ExpiryLine expiry={tokenExpiry(account)} />;
}

function ExpiryLine({ expiry }: { expiry: TokenExpiry }) {
  switch (expiry.kind) {
    case "never":
      return <dd>{t("no expiry")}</dd>;
    case "valid":
      return <dd>{rich("expires {date}", { date: formatDate(expiry.at) })}</dd>;
    case "soon":
      return (
        <dd className="text-amber-200">
          {rich("expires {date}", { date: formatDate(expiry.at) })}
        </dd>
      );
    case "expired":
      return (
        <dd className="text-red-300">{rich("expired {date}", { date: formatDate(expiry.at) })}</dd>
      );
  }
}

/** A TikTok token: refreshed by the API every day, so only the refresh token's end matters. */
function TikTokTokenLines({ account }: { account: SocialAccountDto }) {
  const tokens = tiktokTokens(account);
  return (
    <>
      <div className="flex gap-1.5">
        <dt>{t("Token")}</dt>
        {tokens.access.kind === "unknown" ? (
          <dd>{t("expiry unknown")}</dd>
        ) : tokens.reconnect ? (
          // Nothing will refresh it: its own expiry is what counts now.
          <TokenLine account={account} />
        ) : (
          <dd title={t("Expires {dateTime}", { dateTime: formatDateTime(tokens.access.at) })}>
            {tokens.access.kind === "refreshDue" ? t("refresh due") : t("refreshes daily")}
          </dd>
        )}
      </div>
      <div className="flex gap-1.5">
        <dt>{t("Refresh##token")}</dt>
        <ExpiryLine expiry={tokens.refresh} />
      </div>
    </>
  );
}

function TikTokNotes({ account }: { account: SocialAccountDto }) {
  const runtime = useRuntimeCapabilities();
  const tokens = tiktokTokens(account);
  if (!tokens.reconnect && runtime.data?.tiktok.audited !== false) return null;
  return (
    <div className="flex w-full flex-col gap-1">
      {runtime.data?.tiktok.audited === false ? (
        <p className="text-xs text-steel">
          {rich(
            "Until TikTok audits the app, what the Publisher posts here goes out SELF_ONLY: visible to {name} alone.",
            { name: accountNames(account).primary },
          )}
        </p>
      ) : null}
      {tokens.reconnect ? (
        <p className="text-xs text-red-300">
          {t("Its refresh token has run out, so it can't publish. Connect TikTok again.")}
        </p>
      ) : null}
    </div>
  );
}

function ScopeNote({ account }: { account: SocialAccountDto }) {
  const check = scopeCheck(account);
  if (check.kind === "ok") return null;
  if (check.kind === "unknown") {
    return (
      <p className="w-full tabular-nums text-xs text-steel">
        {t("Permissions unknown: none were recorded with this token.")}
      </p>
    );
  }
  if (check.kind === "unmeasured") {
    return (
      <p className="w-full text-xs text-amber-200">
        {richPlural(
          check.scopes.length,
          {
            one: "Publishes, but its posts' metrics can't be read, so they are never scored: missing {scopes}. Connect it again and grant it.",
            other:
              "Publishes, but its posts' metrics can't be read, so they are never scored: missing {scopes}. Connect it again and grant them.",
          },
          { scopes: <span className="tabular-nums text-xs">{check.scopes.join(", ")}</span> },
        )}
      </p>
    );
  }
  return (
    <p className="w-full text-xs text-amber-200">
      {rich("Can't publish yet: missing {scopes}. Connect it again and grant them.", {
        scopes: <span className="tabular-nums text-xs">{check.scopes.join(", ")}</span>,
      })}
    </p>
  );
}

function AccountRow({
  account,
  clientId,
  canManage,
  showPublishing,
}: {
  account: SocialAccountDto;
  clientId: string;
  canManage: boolean;
  /** The client has other accounts on this platform: say which one publishes. */
  showPublishing: boolean;
}) {
  const toast = useToast();
  const runtime = useRuntimeCapabilities();
  const check = useCheckSocialAccount(clientId);
  const disconnect = useDisconnectSocialAccount(clientId);
  const makePrimary = useMakePrimarySocialAccount(clientId);
  const [confirming, setConfirming] = useState(false);
  const status = STATUS[account.status];
  const names = accountNames(account);
  const source = accountSource(account);
  const name = names.primary;
  const tiktok = account.platform === "TIKTOK";

  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg border border-line bg-panel px-4 py-3.5">
      <span
        aria-hidden
        className={cx("size-2 shrink-0 rounded-full", PLATFORM_DOT[account.platform])}
      />
      <div className="flex min-w-0 flex-col">
        <span dir="auto" className="truncate text-sm text-paper text-app-start">
          {name}
        </span>
        <span className="truncate tabular-nums text-xs text-steel">
          {names.secondary}
          {source ? ` · ${source}` : ""}
        </span>
      </div>
      <Badge tone={status.tone} dot>
        {status.label}
      </Badge>
      {account.isPrimary && showPublishing ? (
        <Badge
          tone="neutral"
          title={t("The Publisher posts this client's {platform} posts here", {
            platform: PLATFORM_LABEL[account.platform],
          })}
        >
          {t("Publishes")}
        </Badge>
      ) : null}
      {tiktok && runtime.data?.tiktok.audited === false ? (
        <Badge
          tone="warning"
          title={t("TikTok hasn't audited the app: posts go out visible to the account alone")}
        >
          SELF_ONLY
        </Badge>
      ) : null}
      <dl className="flex flex-col tabular-nums text-xs text-steel sm:ms-auto sm:items-end">
        {tiktok ? (
          <TikTokTokenLines account={account} />
        ) : (
          <div className="flex gap-1.5">
            <dt>{t("Token")}</dt>
            <TokenLine account={account} />
          </div>
        )}
        <div className="flex gap-1.5">
          <dt>{t("Checked##account")}</dt>
          <dd>
            {account.lastCheckedAt ? <RelativeTime iso={account.lastCheckedAt} /> : t("never")}
          </dd>
        </div>
      </dl>
      {canManage ? (
        <div className="flex items-center gap-2">
          {showPublishing && canBecomePrimary(account) ? (
            <Button
              size="sm"
              aria-label={t("Publish through {name}", { name })}
              loading={makePrimary.isPending}
              onClick={() =>
                makePrimary.mutate(account.id, {
                  onSuccess: () =>
                    toast.success(
                      t("{platform} posts go to {name} now", {
                        platform: PLATFORM_LABEL[account.platform],
                        name,
                      }),
                      t("Posts waiting to go out there moved with it."),
                    ),
                  onError: (error) =>
                    toast.error(
                      t("Couldn't publish through {name}", { name }),
                      errorMessage(error),
                    ),
                })
              }
            >
              {t("Publish through this")}
            </Button>
          ) : null}
          <Button
            size="sm"
            aria-label={t("Check {name}", { name })}
            loading={check.isPending}
            onClick={() =>
              check.mutate(account.id, {
                onSuccess: (checked) =>
                  toast.show({
                    title: CHECKED_NOTICE[checked.status](name),
                    tone: checked.status === "ACTIVE" ? "success" : "error",
                  }),
                onError: (error) =>
                  toast.error(t("Couldn't check {name}", { name }), errorMessage(error)),
              })
            }
          >
            {t("Check##account")}
          </Button>
          <Button
            size="sm"
            variant="danger"
            aria-label={t("Disconnect {name}", { name })}
            onClick={() => setConfirming(true)}
          >
            {t("Disconnect")}
          </Button>
        </div>
      ) : null}
      <ScopeNote account={account} />
      {tiktok ? <TikTokNotes account={account} /> : null}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t("Disconnect {name}?", { name })}
        description={t(
          "Its token is deleted and scheduled posts for this account stop until it is connected again.",
        )}
        confirmLabel={t("Disconnect")}
        pending={disconnect.isPending}
        error={disconnect.isError ? errorMessage(disconnect.error) : null}
        onConfirm={() =>
          disconnect.mutate(account.id, {
            onSuccess: () => {
              setConfirming(false);
              toast.success(t("{name} disconnected", { name }));
            },
          })
        }
      />
    </li>
  );
}
