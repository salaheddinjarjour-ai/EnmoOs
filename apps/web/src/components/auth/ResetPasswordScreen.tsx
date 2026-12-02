"use client";

import { t } from "@/i18n";
import {
  NewPassword,
  PASSWORD_MIN_LENGTH,
  PASSWORD_RESET_TTL_MINUTES,
  type PasswordResetPreviewResponse,
} from "@enmo/shared";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { SkeletonText } from "@/components/ui/Skeleton";
import { UserText } from "@/components/ui/UserText";
import { usePasswordResetPreview, useResetPassword } from "@/hooks/usePasswordReset";
import { ApiError, errorMessage } from "@/lib/api";
import { forgetResetToken, heldResetToken, subscribeResetToken } from "@/lib/reset-token";
import { AuthLayout, AuthPanel } from "./AuthLayout";

/*
 * /reset-password#<secret>: the one-time link an admin made. Shows whose account it is, takes the
 * new password twice, and sends the person to sign in with it: the link itself signs nobody in.
 */
export function ResetPasswordScreen() {
  const token = useSyncExternalStore(subscribeResetToken, heldResetToken, () => undefined);
  const [finished, setFinished] = useState(false);

  return (
    <AuthLayout>
      {token === undefined ? (
        <Checking />
      ) : token ? (
        // Another link opened in the same tab starts over.
        <Reset key={token} token={token} onDone={() => setFinished(true)} />
      ) : finished ? (
        <Done />
      ) : (
        <Unavailable />
      )}
    </AuthLayout>
  );
}

function Reset({ token, onDone }: { token: string; onDone: () => void }) {
  const preview = usePasswordResetPreview();
  const { mutate: look } = preview;
  useEffect(() => look(token), [look, token]);

  if (preview.data) {
    return <ResetForm token={token} account={preview.data} onDone={onDone} />;
  }
  if (preview.isError) {
    return isDead(preview.error) ? (
      <Unavailable />
    ) : (
      <AuthPanel
        title={t("The link couldn't be checked")}
        description={errorMessage(preview.error)}
      >
        <Button variant="secondary" className="w-full" onClick={() => look(token)}>
          {t("Try again")}
        </Button>
      </AuthPanel>
    );
  }
  return <Checking />;
}

function Checking() {
  return (
    <AuthPanel title={t("Checking your link")}>
      <div role="status" aria-live="polite">
        <span className="sr-only">{t("Checking the reset link…")}</span>
        <SkeletonText lines={3} />
      </div>
    </AuthPanel>
  );
}

const isDead = (error: unknown) => error instanceof ApiError && error.status === 404;

function ResetForm({
  token,
  account,
  onDone,
}: {
  token: string;
  account: PasswordResetPreviewResponse;
  onDone: () => void;
}) {
  const reset = useResetPassword();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = NewPassword.safeParse(password);
    const next = {
      ...(parsed.success ? {} : { password: parsed.error.issues[0]?.message }),
      ...(confirm === password ? {} : { confirm: t("The passwords don't match") }),
    };
    setErrors(next);
    if (next.password || next.confirm) return;
    reset.mutate(
      { token, password },
      {
        onSuccess: () => {
          forgetResetToken();
          onDone();
        },
      },
    );
  }

  if (reset.isError && isDead(reset.error)) return <Unavailable />;

  return (
    <AuthPanel
      title={t("Choose a new password")}
      description={t("You'll be signed out on every device, then sign in with this one.")}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <div className="flex flex-col gap-1 rounded-md border border-line bg-void/50 px-3.5 py-3">
          <span className="text-sm text-paper">
            <UserText>{account.name}</UserText>
          </span>
          <span className="truncate text-xs text-steel">{account.email}</span>
        </div>
        {/* Tells a password manager which account the new password belongs to. */}
        <input
          type="email"
          name="email"
          autoComplete="username"
          value={account.email}
          readOnly
          hidden
        />
        <Input
          label={t("New password")}
          type="password"
          name="password"
          autoComplete="new-password"
          enterKeyHint="next"
          autoFocus
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          hint={t(
            "At least {PASSWORD_MIN_LENGTH} characters. A few words together are easy to remember.",
            { PASSWORD_MIN_LENGTH },
          )}
          error={errors.password}
          required
        />
        <Input
          label={t("Confirm new password")}
          type="password"
          name="confirm"
          autoComplete="new-password"
          enterKeyHint="done"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          error={errors.confirm}
          required
        />
        {reset.isError ? <FormAlert>{errorMessage(reset.error)}</FormAlert> : null}
        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={reset.isPending}
          className="mt-1 w-full"
        >
          {t("Save new password")}
        </Button>
      </form>
    </AuthPanel>
  );
}

function Done() {
  return (
    <AuthPanel title={t("Your password is changed")}>
      <p role="status" className="text-sm leading-relaxed text-steel">
        {t("You're signed out everywhere. Sign in with your new password to carry on.")}
      </p>
      <ButtonLink href="/login" variant="primary" size="lg" className="mt-6 w-full">
        {t("Sign in")}
      </ButtonLink>
    </AuthPanel>
  );
}

/** No secret in the address, or one that doesn't work any more: the way out is the same. */
function Unavailable() {
  return (
    <AuthPanel
      title={t("This link doesn't work")}
      description={t(
        "Reset links work once, for {PASSWORD_RESET_TTL_MINUTES} minutes. Open the link again from the message, or ask for a new one.",
        { PASSWORD_RESET_TTL_MINUTES },
      )}
    >
      <div className="flex flex-col gap-2">
        <ButtonLink href="/forgot-password" variant="primary" size="lg" className="w-full">
          {t("Ask for a new link")}
        </ButtonLink>
        <ButtonLink href="/login" variant="ghost" className="w-full">
          {t("Back to sign in")}
        </ButtonLink>
      </div>
    </AuthPanel>
  );
}
