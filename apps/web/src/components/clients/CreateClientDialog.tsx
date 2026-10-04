"use client";

import {
  BANNED_WORDS_MAX,
  CreateClientRequest,
  Platform,
  slugify,
  type ClientDiscovery,
  type ClientDto,
  type CreateClientInput,
  type DiscoveryProfile,
} from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { ChipInput } from "@/components/ui/ChipInput";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useCreateClient } from "@/hooks/useClients";
import { errorMessage, fieldErrors } from "@/lib/api";
import { DiscoveryFileButton, filledFields } from "./Discovery";
import { PlatformPicker } from "./platforms";
import { TimeZoneSelect } from "./TimeZoneSelect";

/*
 * "New client": the essentials to start briefing, typed in or drafted from the client's discovery
 * questionnaire (its CSV export). Visual style and the approval chain otherwise start from the
 * shared defaults (CreateClientRequest) and are refined on the client page.
 */

export function CreateClientDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (client: ClientDto) => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New client"
      description="Import the discovery questionnaire to draft the profile, or type the essentials. Everything can be refined on the client's page."
      size="lg"
    >
      <CreateClientForm onCancel={onClose} onCreated={onCreated} />
    </Dialog>
  );
}

/** The visual style the questionnaire drafted; leaves it didn't answer keep their defaults. */
function styleFrom(profile: DiscoveryProfile): Pick<CreateClientInput, "visualStyle"> {
  if (!profile.keywords && !profile.imagery && !profile.avoid && !profile.typography) return {};
  return {
    visualStyle: {
      ...(profile.keywords && { keywords: profile.keywords }),
      ...(profile.imagery && { imagery: profile.imagery }),
      ...(profile.avoid && { avoid: profile.avoid }),
      ...(profile.typography && { typography: profile.typography }),
    },
  };
}

const FRIENDLY_ERRORS: Readonly<Record<string, string>> = {
  name: "Give the client a name",
  enabledPlatforms: "Pick at least one platform",
};

function CreateClientForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (client: ClientDto) => void;
}) {
  const create = useCreateClient();
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [enabledPlatforms, setEnabledPlatforms] = useState<Platform[]>(() => [...Platform.options]);
  const [brandVoice, setBrandVoice] = useState("");
  const [bannedWords, setBannedWords] = useState<string[]>([]);
  const [discovery, setDiscovery] = useState<ClientDiscovery | null>(null);
  const [profile, setProfile] = useState<DiscoveryProfile | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  /** Fills what the questionnaire answered, keeping anything already typed. */
  function importDiscovery(next: ClientDiscovery, drafted: DiscoveryProfile) {
    setDiscovery(next);
    setProfile(drafted);
    if (drafted.name && !name.trim()) setName(drafted.name);
    if (drafted.brandVoice && !brandVoice.trim()) setBrandVoice(drafted.brandVoice);
    if (drafted.platforms) setEnabledPlatforms(drafted.platforms);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input: CreateClientInput = {
      name,
      timezone,
      enabledPlatforms,
      brandVoice,
      bannedWords,
      discovery,
      ...(profile && styleFrom(profile)),
    };
    const parsed = CreateClientRequest.safeParse(input);
    if (!parsed.success) {
      const issues = fieldErrors(parsed.error);
      setErrors(
        Object.fromEntries(
          Object.entries(issues).map(([path, message]) => [path, FRIENDLY_ERRORS[path] ?? message]),
        ),
      );
      return;
    }
    setErrors({});
    // The API applies the defaults (style, chain); send what the user chose.
    create.mutate(input, {
      onSuccess: onCreated,
      onError: (error) => setErrors(fieldErrors(error)),
    });
  }

  const slug = name.trim() ? slugify(name) : null;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <div className="flex flex-col gap-2 rounded-lg border border-line bg-paper/[0.02] p-4">
        <DiscoveryFileButton
          label={
            discovery ? "Use a different questionnaire" : "Import discovery questionnaire (CSV)"
          }
          onImport={importDiscovery}
          disabled={create.isPending}
        />
        <p className="text-xs leading-relaxed text-steel">
          {discovery && profile
            ? `${discovery.answers.length} answers from ${discovery.source}. Filled in: ${filledFields(profile).join(", ") || "nothing recognised"}. All answers are kept with the client for the agents.`
            : "From the first meeting's sheet, exported as CSV: name, voice, visual style, fonts and platforms are drafted from it."}
        </p>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <Input
          label="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoFocus
          maxLength={120}
          placeholder="Qahwa Co"
          hint={
            slug ? (
              <span className="tabular-nums">/{slug}</span>
            ) : (
              "Shown across the app and in every brief."
            )
          }
          error={errors.name}
          required
        />
        <TimeZoneSelect value={timezone} onChange={setTimezone} error={errors.timezone} />
      </div>
      <PlatformPicker
        value={enabledPlatforms}
        onChange={setEnabledPlatforms}
        error={errors.enabledPlatforms}
      />
      <Textarea
        label="Brand voice"
        value={brandVoice}
        onChange={(event) => setBrandVoice(event.target.value)}
        rows={4}
        maxLength={10_000}
        placeholder="Warm, confident and rooted in Gulf coffee culture. Short sentences. Never salesy."
        hint="Optional now. Every agent reads it before writing."
        error={errors.brandVoice}
      />
      <ChipInput
        label="Banned words"
        value={bannedWords}
        onChange={setBannedWords}
        max={BANNED_WORDS_MAX}
        maxLength={100}
        placeholder="Type a word or phrase, then Enter"
        hint="Captions containing any of these are blocked. Matching ignores case."
        error={errors.bannedWords}
      />
      {create.isError && Object.keys(fieldErrors(create.error)).length === 0 ? (
        <FormAlert>{errorMessage(create.error)}</FormAlert>
      ) : null}
      <DialogActions>
        <Button variant="ghost" onClick={onCancel} disabled={create.isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={create.isPending}>
          Create client
        </Button>
      </DialogActions>
    </form>
  );
}
