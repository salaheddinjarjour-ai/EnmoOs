"use client";

import { t } from "@/i18n";
import { ForgotPasswordRequest, PASSWORD_RESET_TTL_MINUTES } from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { useForgotPassword } from "@/hooks/usePasswordReset";
import { errorMessage } from "@/lib/api";
import { AuthLayout, AuthPanel } from "./AuthLayout";

/*
 * /forgot-password: asks the admins for a reset link. ENMO sends no email, so the page says plainly
 * who answers and how. It says the same thing whatever email is typed: whether an account exists is
 * nobody else's business.
 */
export function ForgotPasswordScreen() {
  const forgot = useForgotPassword();
  const [email, setEmail] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = ForgotPasswordRequest.safeParse({ email });
    setProblem(parsed.success ? null : t("Enter the email you sign in with"));
    if (parsed.success) forgot.mutate(parsed.data);
  }

  if (forgot.isSuccess) {
    return (
      <AuthLayout>
        <AuthPanel title={t("Your request is with the admins")}>
          <div role="status" className="flex flex-col gap-4 text-sm leading-relaxed text-steel">
            <p>
              {t(
                "If that email has an account, an admin will send you a link, usually on WhatsApp. It works once, for {count} minutes.",
                { count: PASSWORD_RESET_TTL_MINUTES },
              )}
            </p>
            <p>
              {t("In a hurry? Message an admin yourself and tell them you asked for a reset link.")}
            </p>
          </div>
          <ButtonLink href="/login" variant="secondary" size="lg" className="mt-6 w-full">
            {t("Back to sign in")}
          </ButtonLink>
        </AuthPanel>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthPanel
        title={t("Forgot your password?")}
        description={t("Tell us your email and an admin will send you a link to choose a new one.")}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <Input
            label={t("Email")}
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            enterKeyHint="send"
            dir="ltr"
            inputClassName="text-app-start"
            autoFocus
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={problem}
            required
          />
          {forgot.isError ? <FormAlert>{errorMessage(forgot.error)}</FormAlert> : null}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={forgot.isPending}
            className="w-full"
          >
            {t("Ask for a link")}
          </Button>
          <ButtonLink href="/login" variant="ghost" className="w-full">
            {t("Back to sign in")}
          </ButtonLink>
        </form>
      </AuthPanel>
    </AuthLayout>
  );
}
