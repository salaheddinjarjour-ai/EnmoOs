"use client";

import { t } from "@/i18n";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { errorMessage, fieldErrors } from "@/lib/api";
import { useDeleteAccount } from "@/lib/auth";

/*
 * A person deletes their own account from the account menu (the App Store asks that it can be done
 * in the app). It says plainly what goes and what stays, then asks for the password: a browser left
 * signed in must not be enough to erase someone. Once it is done, the sign-in page says so.
 */
export function DeleteAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t("Delete your account?")}
      description={t("This can't be undone.")}
    >
      <DeleteAccountForm onCancel={onClose} />
    </Dialog>
  );
}

function DeleteAccountForm({ onCancel }: { onCancel: () => void }) {
  const remove = useDeleteAccount();
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  // Once it worked the page is on its way to sign-in: the button keeps turning until it gets there.
  const working = remove.isPending || remove.isSuccess;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password === "") {
      setProblem(t("Enter your password"));
      return;
    }
    setProblem(null);
    remove.mutate(
      { password },
      { onError: (error) => setProblem(fieldErrors(error).password ?? null) },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 text-sm leading-relaxed text-steel">
        <p>
          {t(
            "Your name, email, WhatsApp number and password are erased, and you're signed out on every device.",
          )}
        </p>
        <p>
          {t(
            "The work you did, like tasks, posts, comments and uploads, stays with the team under the name “Deleted user”.",
          )}
        </p>
      </div>
      <Input
        label={t("Current password")}
        type="password"
        autoComplete="current-password"
        enterKeyHint="done"
        autoFocus
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        hint={t("To confirm it's you.")}
        error={problem}
        required
      />
      {/* A wrong password shows on the field; anything else (the only admin, no connection) here. */}
      {remove.isError && !problem ? <FormAlert>{errorMessage(remove.error)}</FormAlert> : null}
      <DialogActions>
        <Button variant="ghost" onClick={onCancel} disabled={working}>
          {t("Cancel")}
        </Button>
        <Button type="submit" variant="danger" loading={working}>
          {t("Delete my account")}
        </Button>
      </DialogActions>
    </form>
  );
}
