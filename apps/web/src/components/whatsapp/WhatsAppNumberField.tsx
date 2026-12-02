"use client";

import { t, tMessage } from "@/i18n";
import { WhatsAppNumber } from "@enmo/shared";
import { useState } from "react";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { useSetWhatsAppNumber } from "@/hooks/useTeam";
import { errorMessage } from "@/lib/api";

/*
 * A person's WhatsApp number, saved when the field is left or Enter is pressed. Their own (the
 * account menu), or anyone's for an admin (the Team admin table). Empty removes it.
 */
export function WhatsAppNumberField({
  userId,
  owner,
  phone,
  label = t("WhatsApp number"),
  labelHidden = false,
  hint,
  placeholder = "+20 100 123 4567",
  className,
}: {
  userId: string;
  /** Whose number it is, for the saved message; without a name it is the viewer's own. */
  owner?: string;
  phone: string;
  label?: string;
  labelHidden?: boolean;
  hint?: string;
  /** What an empty field shows; the example number by default. */
  placeholder?: string;
  className?: string;
}) {
  const toast = useToast();
  const set = useSetWhatsAppNumber();
  const [value, setValue] = useState(phone);
  // A number saved elsewhere (or by this field) replaces what is typed once it comes back.
  const [saved, setSaved] = useState(phone);
  if (phone !== saved) {
    setSaved(phone);
    setValue(phone);
  }
  const parsed = WhatsAppNumber.safeParse(value);
  const error = parsed.success ? undefined : tMessage(parsed.error.issues[0]?.message ?? "");

  const savedNotice = (kept: boolean) => {
    if (owner === undefined)
      return kept ? t("Saved your WhatsApp number") : t("Removed your number");
    return kept
      ? t("Saved {name}'s WhatsApp number", { name: owner })
      : t("Removed {name}'s number", { name: owner });
  };

  const save = () => {
    if (!parsed.success || parsed.data === phone) return;
    set.mutate(
      { userId, phone: parsed.data },
      {
        onSuccess: () => toast.success(savedNotice(parsed.data !== "")),
        onError: (failure) => toast.error(t("The number wasn't saved"), errorMessage(failure)),
      },
    );
  };

  return (
    <Input
      label={label}
      labelHidden={labelHidden}
      hint={error ? undefined : hint}
      error={value.trim() !== phone ? error : undefined}
      type="tel"
      // A number keeps its + in front in Arabic too.
      dir="ltr"
      inputClassName="text-app-start"
      inputMode="tel"
      autoComplete="tel"
      value={value}
      placeholder={placeholder}
      onChange={(event) => setValue(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        save();
      }}
      disabled={set.isPending}
      className={className}
    />
  );
}
