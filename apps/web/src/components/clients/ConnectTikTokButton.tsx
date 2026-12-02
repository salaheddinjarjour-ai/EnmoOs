"use client";

import { rich, t } from "@/i18n";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useStartTikTokOAuth } from "@/hooks/useOAuth";
import { errorMessage } from "@/lib/api";
import { useRuntimeCapabilities } from "@/lib/capabilities";

/*
 * ADMIN only (the parent gates it): sends the browser to TikTok's consent screen for this client
 * (PKCE; the API keeps the verifier with the state). TikTok signs in one creator, so its callback
 * connects that account at once and comes back to the accounts tab, where OAuthResultNotice says
 * how it went. Without the TikTok app's credentials on the API there is no consent screen to go
 * to, so the button says so instead of failing on click; until TikTok audits the app, what it
 * publishes goes out SELF_ONLY, and the button says that too.
 */
export function ConnectTikTokButton({ clientId }: { clientId: string }) {
  const toast = useToast();
  const runtime = useRuntimeCapabilities();
  const start = useStartTikTokOAuth();
  const unavailable = runtime.data?.integrations.tiktok === false;
  const unaudited = runtime.data?.tiktok.audited === false;

  return (
    <div className="flex flex-col items-start gap-3">
      <Button
        variant="primary"
        // Stays busy after success: the page is on its way to TikTok.
        loading={start.isPending || start.isSuccess}
        disabled={unavailable}
        aria-describedby={unavailable ? "connect-tiktok-unavailable" : undefined}
        onClick={() =>
          start.mutate(clientId, {
            onError: (error) =>
              toast.error(t("Couldn't start the TikTok sign-in"), errorMessage(error)),
          })
        }
      >
        {t("Connect TikTok")}
      </Button>
      {unavailable ? (
        <p id="connect-tiktok-unavailable" className="max-w-xl text-xs leading-relaxed text-steel">
          {t(
            "TikTok sign-in needs the TikTok app's credentials on the API (TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET). Until they are set, connect an account with a pasted token below.",
          )}
        </p>
      ) : null}
      {unaudited ? (
        <p className="max-w-xl text-xs leading-relaxed text-steel">
          {rich(
            "<span>SELF_ONLY</span>TikTok hasn't audited the app yet, so posts go out visible to the account alone.",
            {
              span: (text) => (
                <span className="me-1.5 tabular-nums text-xs text-amber-200">{text}</span>
              ),
            },
          )}
        </p>
      ) : null}
    </div>
  );
}
