"use client";

import { t } from "@/i18n";
import type { UserDto } from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { useSetClientAccess } from "@/hooks/useTeam";
import { errorMessage } from "@/lib/api";
import { ClientAccessFields, type ClientAccessValue } from "./ClientAccessFields";

/*
 * Which client projects an Editor on the team sees (PUT /users/:id/clients). It applies to what
 * they open next: a page already open catches up within a minute.
 */

export function ClientAccessDialog({
  user,
  open,
  onClose,
}: {
  user: UserDto;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={t("Client projects for {user}", { user: user.name })}
      description={t("Admins and managers see every project. This is for an Editor.")}
    >
      {/* A fresh form each time it opens, from what is saved. */}
      {open ? <AccessForm user={user} onClose={onClose} /> : null}
    </Dialog>
  );
}

function AccessForm({ user, onClose }: { user: UserDto; onClose: () => void }) {
  const toast = useToast();
  const save = useSetClientAccess();
  const [value, setValue] = useState<ClientAccessValue>({
    clientAccess: user.clientAccess,
    clientIds: user.clientIds,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(
      {
        userId: user.id,
        access: { clientAccess: value.clientAccess, clientIds: [...value.clientIds] },
      },
      {
        onSuccess: (updated) => {
          toast.success(
            updated.clientAccess === "ALL"
              ? t("{user} sees every client project", { user: updated.name })
              : t("{user} sees only their own client projects", { user: updated.name }),
          );
          onClose();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <ClientAccessFields value={value} onChange={setValue} disabled={save.isPending} />
      {save.isError ? <FormAlert>{errorMessage(save.error)}</FormAlert> : null}
      <DialogActions>
        <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
          {t("Cancel")}
        </Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          {t("Save")}
        </Button>
      </DialogActions>
    </form>
  );
}
