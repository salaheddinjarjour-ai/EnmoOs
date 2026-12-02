"use client";

import { rich, t, tMessage } from "@/i18n";
import type { ClientDto, ClientSkillVersionDto } from "@enmo/shared";
import { useState } from "react";
import { EditorSection } from "@/components/clients/EditorFrame";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { Name } from "@/components/ui/Name";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { RelativeTime } from "@/components/ui/time";
import { useRestoreSkill, useSkillVersion } from "@/hooks/useClientProfile";
import { errorMessage } from "@/lib/api";
import { SKILL_SOURCE_LABEL } from "./profile-model";

/* The saved versions of a client's skill file: look at any of them, or make one the current text again. */

export function SkillHistory({
  client,
  history,
  readOnlyReason,
}: {
  client: ClientDto;
  history: readonly ClientSkillVersionDto[];
  readOnlyReason: string | null;
}) {
  const toast = useToast();
  const restore = useRestoreSkill(client.id);
  const [viewing, setViewing] = useState<number | null>(null);
  const current = history[0]?.version ?? null;

  function restoreVersion(version: number) {
    restore.mutate(version, {
      onSuccess: (next) => {
        setViewing(null);
        toast.success(
          t("Version restored"),
          t("It is saved as version {version}.", { version: next.version }),
        );
      },
    });
  }

  if (history.length === 0) return null;
  return (
    <EditorSection
      title={t("Earlier versions")}
      description={t(
        "Nothing is overwritten. Restoring an older version saves it again as the newest one.",
      )}
    >
      {restore.isError ? <FormAlert>{errorMessage(restore.error)}</FormAlert> : null}
      <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
        {history.map((version) => (
          <li
            key={version.id}
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2 text-sm text-paper">
                <span className="font-medium">
                  {rich("Version {version}", { version: version.version })}
                </span>
                {version.version === current ? (
                  <Badge tone="positive">{t("Current##version")}</Badge>
                ) : null}
                <Badge tone="muted">{SKILL_SOURCE_LABEL[version.source]}</Badge>
              </div>
              <p className="text-xs text-steel">
                {version.createdBy ? (
                  <>
                    <Name>{version.createdBy.name}</Name> ·{" "}
                  </>
                ) : null}
                <RelativeTime iso={version.createdAt} />
                {/* Typed by whoever saved it, or the server's own ("Restored version 2"). */}
                {version.note ? ` · ${tMessage(version.note)}` : ""}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => setViewing(version.version)}>
                {t("View")}
              </Button>
              {version.version !== current && readOnlyReason === null ? (
                <Button
                  size="sm"
                  loading={restore.isPending && restore.variables === version.version}
                  disabled={restore.isPending}
                  onClick={() => restoreVersion(version.version)}
                >
                  {t("Restore")}
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <Dialog
        open={viewing !== null}
        onClose={() => setViewing(null)}
        title={viewing === null ? "" : t("Version {version}", { version: viewing })}
        size="lg"
      >
        {viewing === null ? null : (
          <VersionText
            clientId={client.id}
            version={viewing}
            canRestore={readOnlyReason === null && viewing !== current}
            restoring={restore.isPending}
            onRestore={() => restoreVersion(viewing)}
            onClose={() => setViewing(null)}
          />
        )}
      </Dialog>
    </EditorSection>
  );
}

function VersionText({
  clientId,
  version,
  canRestore,
  restoring,
  onRestore,
  onClose,
}: {
  clientId: string;
  version: number;
  canRestore: boolean;
  restoring: boolean;
  onRestore: () => void;
  onClose: () => void;
}) {
  const text = useSkillVersion(clientId, version);
  return (
    <>
      {text.data ? (
        <pre
          dir="auto"
          className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-md border border-line bg-paper/[0.03] p-4 font-mono text-[13px] leading-relaxed text-paper/90"
        >
          {text.data.content || t("This version is empty.")}
        </pre>
      ) : text.isError ? (
        <FormAlert>{errorMessage(text.error)}</FormAlert>
      ) : (
        <LoadingRegion label={t("Loading this version")}>
          <Skeleton className="h-48 w-full rounded-md" />
        </LoadingRegion>
      )}
      <DialogActions>
        <Button variant="ghost" onClick={onClose}>
          {t("Close")}
        </Button>
        {canRestore ? (
          <Button loading={restoring} onClick={onRestore}>
            {t("Restore this version")}
          </Button>
        ) : null}
      </DialogActions>
    </>
  );
}
