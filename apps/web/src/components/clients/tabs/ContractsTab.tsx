"use client";

import { t } from "@/i18n";
import type { ClientDto } from "@enmo/shared";
import { ContractsPanel } from "@/components/contracts/ContractsPanel";
import { EditorSection } from "../EditorFrame";

/*
 * A client's contracts (Phase 2, unit F): every agreement drafted for them, in whatever state,
 * and a place to draft another. Contracts from a campaign are drafted in that campaign's thread;
 * here a general agreement can be drafted, or one from any of the client's campaigns whose plan is
 * approved. Whether a viewer may draft is the contracts capability, not the client-editing rule
 * in `readOnlyReason`; only an archived client is closed to new drafts.
 */

export function ContractsTab({
  client,
}: {
  client: ClientDto;
  /** Why the viewer can't change this client (their role, or the client is archived); null if they can. */
  readOnlyReason: string | null;
}) {
  return (
    <EditorSection
      title={t("Contracts")}
      description={t(
        "Agreements for this client. Draft one, send it by private link, and keep the copy the client accepted.",
      )}
    >
      <ContractsPanel client={client} canDraft={client.archivedAt === null} />
    </EditorSection>
  );
}
