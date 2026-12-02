"use client";

import { rich, t } from "@/i18n";
import {
  PASSWORD_RESET_TTL_MINUTES,
  type CreatePasswordResetResponse,
  type UserDto,
} from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { CopyField } from "@/components/ui/CopyField";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { UserText } from "@/components/ui/UserText";
import { WhatsAppLink } from "@/components/whatsapp/WhatsAppLink";
import { useCreatePasswordReset } from "@/hooks/usePasswordReset";
import { errorMessage, fieldErrors } from "@/lib/api";
import { passwordResetMessage } from "@/lib/whatsapp";

/*
 * An admin makes a one-time link that lets someone choose a new password. The admin's own password
 * is asked each time: the link hands over an account, so a browser left signed in must not be
 * enough. Like an invite, the link is shown once, here, to copy or send on WhatsApp.
 */
export function PasswordResetDialog({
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
      size="sm"
      title={<>{rich("Reset {user}'s password", { user: <UserText>{user.name}</UserText> })}</>}
      description={t(
        "They choose the new password themselves, from a link that works once, for {count} minutes.",
        { count: PASSWORD_RESET_TTL_MINUTES },
      )}
    >
      <ResetFlow user={user} onClose={onClose} />
    </Dialog>
  );
}

function ResetFlow({ user, onClose }: { user: UserDto; onClose: () => void }) {
  const create = useCreatePasswordReset(user.id);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<CreatePasswordResetResponse | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password === "") {
      setProblem(t("Enter your own password"));
      return;
    }
    setProblem(null);
    create.mutate(
      { currentPassword: password },
      {
        onSuccess: (response) => {
          setPassword("");
          setMade(response);
        },
        onError: (error) => setProblem(fieldErrors(error).currentPassword ?? null),
      },
    );
  }

  if (made) {
    const link = new URL(made.resetPath, window.location.origin).toString();
    return (
      <div className="flex flex-col gap-5">
        <CopyField
          label={t("Reset link")}
          value={link}
          buttonVariant="primary"
          hint={t(
            "This is the only time the link is shown. Send it to them alone: whoever opens it first can set the password.",
          )}
        />
        <div className="flex flex-col gap-2">
          <WhatsAppLink
            phone={user.phone}
            name={user.name}
            text={passwordResetMessage(user, link)}
            size="md"
          >
            {rich("Send to {user} on WhatsApp", { user: user.name })}
          </WhatsAppLink>
          {/* People set their own number: the admin is the one who can tell it isn't theirs. */}
          <p className="text-xs leading-relaxed text-steel">
            {user.phone ? (
              <>
                {rich("Goes to {phone}. Check that it's their number before you send it.", {
                  phone: (
                    <bdi dir="ltr" className="text-paper tabular-nums">
                      {user.phone}
                    </bdi>
                  ),
                })}
              </>
            ) : (
              t("No number is saved for them, so WhatsApp asks which chat to send it to.")
            )}
          </p>
        </div>
        <DialogActions>
          <Button variant="secondary" onClick={onClose}>
            {t("Done")}
          </Button>
        </DialogActions>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <p className="text-sm leading-relaxed text-steel">
        {t(
          "Their current password keeps working until they use the link. When they do, they are signed out on every device. Make sure it's really them asking.",
        )}
      </p>
      <Input
        label={t("Your own password")}
        type="password"
        autoComplete="current-password"
        enterKeyHint="done"
        autoFocus
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        hint={t("To confirm it's you making this link.")}
        error={problem}
        required
      />
      {create.isError && !problem ? <FormAlert>{errorMessage(create.error)}</FormAlert> : null}
      <DialogActions>
        <Button variant="ghost" onClick={onClose} disabled={create.isPending}>
          {t("Cancel")}
        </Button>
        <Button type="submit" variant="primary" loading={create.isPending}>
          {t("Make link")}
        </Button>
      </DialogActions>
    </form>
  );
}
