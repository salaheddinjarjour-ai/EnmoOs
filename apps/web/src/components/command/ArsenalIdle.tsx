import { rich, t } from "@/i18n";
import type { ClientDto } from "@enmo/shared";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { UserText } from "@/components/ui/UserText";
import { withClient } from "@/lib/client-param";

/*
 * The Overview's empty state: what's missing, in one line, and the one action that fixes it.
 * Scoped to a client when one is selected. Work starts from a client (its discovery answers), so
 * with no active client the action is adding one rather than a brief.
 */

export function ArsenalIdle({
  client,
  noActiveClients,
}: {
  client?: Pick<ClientDto, "id" | "name">;
  /**
   * The roster has no active client and the viewer may create one: lead with that, without
   * claiming there are no clients when some are archived.
   */
  noActiveClients?: { archived: number };
}) {
  if (noActiveClients) {
    return (
      <EmptyState
        title={
          noActiveClients.archived === 0
            ? t("No clients yet.")
            : t("No active clients ({archived} archived).", { archived: noActiveClients.archived })
        }
        description={t(
          "Add a client from its discovery questionnaire, then write its first brief.",
        )}
        action={
          <ButtonLink href="/clients" variant="primary" size="lg">
            {t("Add a client")}
          </ButtonLink>
        }
      />
    );
  }

  const briefHref = withClient("/brief", client?.id);
  return (
    <EmptyState
      title={
        client ? (
          <>
            {rich("No campaigns for {client} yet.", { client: <UserText>{client.name}</UserText> })}
          </>
        ) : (
          t("No campaigns yet.")
        )
      }
      description={t(
        "Write a brief. The Manager plans the campaign, and nothing is made until you approve the plan.",
      )}
      action={
        <ButtonLink href={briefHref} variant="primary" size="lg">
          {t("Make something")}
        </ButtonLink>
      }
    />
  );
}
