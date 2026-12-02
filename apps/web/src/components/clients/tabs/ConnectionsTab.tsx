"use client";

import { rich, t } from "@/i18n";
import type { ClientConnections, ClientDto } from "@enmo/shared";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { CONNECTION_FIELD_INFO } from "@/components/integrations/connection-fields";
import { useClientConnections, useSaveClientConnections } from "@/hooks/useIntegrations";
import { errorMessage } from "@/lib/api";
import { useCan } from "@/lib/auth";
import { EditorForm, EditorSection, SaveBar } from "../EditorFrame";
import {
  connectionRows,
  draftErrors,
  draftToRequest,
  isDirty,
  splitConnectionRows,
  toDraft,
  type ConnectionsDraft,
} from "./connections-model";

/*
 * Connections tab: this client's own ids at other services. The live Instagram, Facebook and
 * TikTok accounts stay on the Accounts tab. Only the ad account ids are shown anywhere so far (in a
 * media plan, as where to set it up by hand); the rest are reserved. They are public identifiers,
 * never keys, and keys belong in the server's environment.
 */

export function ConnectionsTab({
  client,
  readOnlyReason,
  onShowAccounts,
}: {
  client: ClientDto;
  /** Why the viewer can't change this client (their role, or the client is archived); null if they can. */
  readOnlyReason: string | null;
  /** Switches the client page to its Accounts tab. */
  onShowAccounts?: () => void;
}) {
  const connections = useClientConnections(client.id);
  // Saving needs clientProfile.write, which Managers and Admins hold.
  const canWrite = useCan("clientProfile.write");
  const reason =
    readOnlyReason ?? (canWrite ? null : t("View only · Managers and Admins edit client settings"));

  return (
    <div className="flex flex-col gap-12">
      {/* One line, not a section: the live accounts have a tab of their own. */}
      <p className="text-sm leading-relaxed text-steel">
        {rich(
          "The Instagram, Facebook and TikTok accounts the Publisher posts through are on the <tab>Accounts tab</tab>. This tab keeps the client's ids at other services.",
          {
            tab: (text) =>
              onShowAccounts ? (
                <button
                  type="button"
                  onClick={onShowAccounts}
                  className="font-medium text-paper underline decoration-line underline-offset-4 hover:decoration-paper"
                >
                  {text}
                </button>
              ) : (
                text
              ),
          },
        )}
      </p>

      {connections.data ? (
        <ConnectionsForm
          // Remount (dropping the draft) only when the saved ids change underneath.
          key={JSON.stringify(connections.data)}
          client={client}
          saved={connections.data}
          readOnlyReason={reason}
        />
      ) : connections.isError ? (
        <div className="flex flex-col items-start gap-4">
          <FormAlert>{errorMessage(connections.error)}</FormAlert>
          <Button onClick={() => void connections.refetch()}>{t("Try again")}</Button>
        </div>
      ) : (
        <LoadingRegion label={t("Loading connections")}>
          <Skeleton className="h-64 w-full rounded-xl" />
        </LoadingRegion>
      )}
    </div>
  );
}

function ConnectionsForm({
  client,
  saved,
  readOnlyReason,
}: {
  client: ClientDto;
  saved: ClientConnections;
  readOnlyReason: string | null;
}) {
  const toast = useToast();
  const save = useSaveClientConnections(client.id);
  const [savedDraft, setSavedDraft] = useState<ConnectionsDraft>(() => toDraft(saved));
  const [draft, setDraft] = useState<ConnectionsDraft>(savedDraft);

  const errors = draftErrors(draft);
  const dirty = isDirty(draft, savedDraft);

  function submit() {
    save.mutate(draftToRequest(draft), {
      onSuccess: (next) => {
        const nextDraft = toDraft(next);
        setSavedDraft(nextDraft);
        setDraft(nextDraft);
        toast.success(
          t("Connections saved"),
          t("The ids for {client} are stored.", { client: client.name }),
        );
      },
    });
  }

  const { inUse, reserved } = splitConnectionRows(connectionRows());

  function fieldsets(rows: typeof inUse, badge: { text: string; title: string }) {
    return (
      <div className="flex flex-col gap-8">
        {rows.map(({ integration, fields }) => (
          <fieldset key={integration.id} className="flex min-w-0 flex-col gap-4">
            <legend className="mb-1 text-xs font-medium tracking-wide text-steel">
              {integration.name}
            </legend>
            {fields.map((field) => {
              const info = CONNECTION_FIELD_INFO[field];
              return (
                <Input
                  key={field}
                  label={info.label}
                  aside={
                    <Badge tone="muted" title={badge.title}>
                      {badge.text}
                    </Badge>
                  }
                  hint={info.hint}
                  error={errors[field] ?? null}
                  value={draft[field]}
                  onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
                  // "e.g." so an empty field's example can't be read as a saved id.
                  placeholder={t("e.g. {example}", { example: info.placeholder })}
                  disabled={readOnlyReason !== null}
                  autoComplete="off"
                  spellCheck={false}
                  dir="ltr"
                  inputClassName="font-mono text-app-start"
                />
              );
            })}
          </fieldset>
        ))}
      </div>
    );
  }

  return (
    <EditorForm onSubmit={submit}>
      <EditorSection
        title={t("Ad accounts")}
        description={t(
          "Where a person sets up an approved media plan by hand. A media plan shows these ids under “Apply in this account”; ENMO OS never calls the ad account with them.",
        )}
      >
        {fieldsets(inUse, {
          text: t("Shown in media plans"),
          title: t("A media plan for this client names this account"),
        })}
      </EditorSection>
      <EditorSection
        title={t("Reserved for later")}
        description={t(
          "Not connected yet, and nothing in ENMO OS reads these ids. You can leave them empty and fill them in the day a service is switched on. They are ids, not passwords: never paste a key or a token.",
        )}
      >
        <details className="group rounded-xl border border-line">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-paper marker:hidden [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="me-2 text-steel group-open:hidden">
              +
            </span>
            <span aria-hidden className="me-2 hidden text-steel group-open:inline">
              -
            </span>
            {rich("{count} services keep an id here for later", { count: reserved.length })}
          </summary>
          <div className="border-t border-line p-4">
            {fieldsets(reserved, {
              text: t("Reserved: nothing uses this yet"),
              title: t("The place is ready; nothing uses this id yet"),
            })}
          </div>
        </details>
      </EditorSection>
      <SaveBar
        dirty={dirty}
        saving={save.isPending}
        error={save.isError ? errorMessage(save.error) : null}
        invalid={Object.keys(errors).length > 0}
        saveLabel={t("Save connections")}
        onDiscard={() => setDraft(savedDraft)}
        readOnlyReason={readOnlyReason}
      />
    </EditorForm>
  );
}
