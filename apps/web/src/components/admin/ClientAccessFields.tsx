"use client";

import { t, tPlural } from "@/i18n";
import type { ClientAccess } from "@enmo/shared";
import { useId } from "react";
import { Checkbox } from "@/components/ui/Checkbox";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { useClients } from "@/hooks/useClients";
import { errorMessage } from "@/lib/api";

/*
 * Which client projects an Editor sees (services/client-access.ts in the API): every one, or only
 * their own, which are the ones ticked here and any they start themselves. Used when inviting
 * someone and when changing it for someone on the team. Admins and managers always see every one.
 */

export interface ClientAccessValue {
  clientAccess: ClientAccess;
  clientIds: readonly string[];
}

export function ClientAccessFields({
  value,
  onChange,
  disabled = false,
}: {
  value: ClientAccessValue;
  onChange: (next: ClientAccessValue) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const own = value.clientAccess === "CHOSEN";
  return (
    <fieldset className="flex flex-col gap-3" disabled={disabled}>
      <legend className="mb-1 text-xs font-medium tracking-wide text-steel">
        {t("Client projects they see")}
      </legend>
      <Choice
        name={id}
        checked={!own}
        onSelect={() => onChange({ ...value, clientAccess: "ALL" })}
        label={t("All client projects")}
        description={t("Every project, the ones there now and the ones started later.")}
      />
      <Choice
        name={id}
        checked={own}
        onSelect={() => onChange({ ...value, clientAccess: "CHOSEN" })}
        label={t("Only their own")}
        description={t("The ones you tick below, and any they start themselves.")}
      />
      {own ? <ClientChecklist value={value} onChange={onChange} /> : null}
    </fieldset>
  );
}

function Choice({
  name,
  checked,
  onSelect,
  label,
  description,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  label: string;
  description: string;
}) {
  return (
    <label
      className={cx(
        "flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors duration-200 ease-enmo",
        checked ? "border-enmo/40 bg-enmo-soft" : "border-line hover:border-line-strong",
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onSelect}
        className="mt-1 size-4 shrink-0 accent-enmo pointer-coarse:size-5"
      />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium text-paper">{label}</span>
        <span className="text-xs leading-relaxed text-steel">{description}</span>
      </span>
    </label>
  );
}

function ClientChecklist({
  value,
  onChange,
}: {
  value: ClientAccessValue;
  onChange: (next: ClientAccessValue) => void;
}) {
  const clients = useClients();
  const chosen = new Set(value.clientIds);

  function toggle(clientId: string, on: boolean) {
    const next = new Set(chosen);
    if (on) next.add(clientId);
    else next.delete(clientId);
    onChange({ ...value, clientIds: [...next] });
  }

  if (clients.isPending) {
    return (
      <div className="flex flex-col gap-2 ps-1">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-5 w-40" />
      </div>
    );
  }
  if (clients.isError) return <FormAlert>{errorMessage(clients.error)}</FormAlert>;
  if (clients.data.length === 0) {
    return (
      <p className="ps-1 text-xs leading-relaxed text-steel">
        {t("There are no client projects yet. They will see the ones they start.")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="max-h-60 overflow-y-auto overscroll-contain rounded-xl border border-line px-4 py-2">
        <ul className="flex flex-col">
          {clients.data.map((client) => (
            <li key={client.id}>
              <Checkbox
                checked={chosen.has(client.id)}
                onChange={(event) => toggle(client.id, event.target.checked)}
                label={<span dir="auto">{client.name}</span>}
                className="w-full py-1.5"
              />
            </li>
          ))}
        </ul>
      </div>
      <p className="ps-1 text-xs text-steel">
        {chosen.size === 0
          ? t("None ticked: they start with only the projects they create.")
          : tPlural(chosen.size, {
              one: "{count} project ticked.",
              other: "{count} projects ticked.",
            })}
      </p>
    </div>
  );
}
