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
import { PALETTE_LABEL, PALETTE_SLOTS } from "@/components/profile/profile-model";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { ChipInput } from "@/components/ui/ChipInput";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useClients, useCreateClient } from "@/hooks/useClients";
import { errorMessage, fieldErrors } from "@/lib/api";
import { nameClash } from "./client-name";
import { DiscoveryFileButton } from "./Discovery";
import { importNote, paletteIsGuessed, startingPalette } from "./discovery-model";
import { PlatformPicker } from "./platforms";
import { TimeZoneSelect } from "./TimeZoneSelect";

/*
 * "New client": the essentials to start briefing, typed in or drafted from the client's discovery
 * questionnaire (its CSV export). Visual style and the approval chain otherwise start from the
 * shared defaults (CreateClientRequest) and are refined on the client page.
 */

/** What a new client starts with besides its profile: it goes into the first brief (R10). */
export interface StartingMaterial {
  /** A shared folder (Google Drive, Dropbox) with the brand's files; https only. */
  folderUrl: string | null;
  notes: string;
}

export function CreateClientDialog({
  open,
  onClose,
  onCreated,
  withStartingMaterial = false,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (client: ClientDto, material: StartingMaterial) => void;
  /** From The Brief: also take a shared-folder link and notes for the first brief. */
  withStartingMaterial?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New client"
      description="Import the discovery questionnaire to draft the profile, or type the essentials. Everything can be refined on the client's page."
      size="lg"
    >
      <CreateClientForm
        onCancel={onClose}
        onCreated={onCreated}
        withStartingMaterial={withStartingMaterial}
      />
    </Dialog>
  );
}

/** A shared-folder link as typed: blank is fine, anything else must be an https URL. */
export function folderUrlError(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  try {
    return new URL(text).protocol === "https:" ? null : "Use the https:// link to the folder";
  } catch {
    return "Paste the folder's full link, starting with https://";
  }
}

/**
 * The visual style the questionnaire drafted; leaves it didn't answer keep their defaults. Its
 * palette goes in only when `withPalette` (the person kept the colours ticked).
 */
function styleFrom(
  profile: DiscoveryProfile,
  withPalette: boolean,
): Pick<CreateClientInput, "visualStyle"> {
  const palette = withPalette ? startingPalette(profile) : {};
  const visualStyle = {
    ...(profile.keywords && { keywords: profile.keywords }),
    ...(profile.imagery && { imagery: profile.imagery }),
    ...(profile.avoid && { avoid: profile.avoid }),
    ...(profile.typography && { typography: profile.typography }),
    ...(Object.keys(palette).length > 0 && { palette }),
  };
  return Object.keys(visualStyle).length > 0 ? { visualStyle } : {};
}

const FRIENDLY_ERRORS: Readonly<Record<string, string>> = {
  name: "Give the client a name",
  enabledPlatforms: "Pick at least one platform",
  website: "Use the full address, starting with https://",
};

function CreateClientForm({
  onCancel,
  onCreated,
  withStartingMaterial,
}: {
  onCancel: () => void;
  onCreated: (client: ClientDto, material: StartingMaterial) => void;
  withStartingMaterial: boolean;
}) {
  const create = useCreateClient();
  // Archived ones too: a name that belongs to an archived client is still a second look.
  const roster = useClients({ includeArchived: true });
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [enabledPlatforms, setEnabledPlatforms] = useState<Platform[]>(() => [...Platform.options]);
  const [brandVoice, setBrandVoice] = useState("");
  const [website, setWebsite] = useState("");
  const [bannedWords, setBannedWords] = useState<string[]>([]);
  const [discovery, setDiscovery] = useState<ClientDiscovery | null>(null);
  const [profile, setProfile] = useState<DiscoveryProfile | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [folderUrl, setFolderUrl] = useState("");
  const [notes, setNotes] = useState("");
  // The questionnaire's colours: null until the person ticks or unticks them (see keepPalette).
  const [paletteChoice, setPaletteChoice] = useState<boolean | null>(null);

  /** Fills what the questionnaire answered, keeping anything already typed. */
  function importDiscovery(next: ClientDiscovery, drafted: DiscoveryProfile) {
    setDiscovery(next);
    setProfile(drafted);
    setPaletteChoice(null);
    if (drafted.name && !name.trim()) setName(drafted.name);
    if (drafted.brandVoice && !brandVoice.trim()) setBrandVoice(drafted.brandVoice);
    if (drafted.platforms) setEnabledPlatforms(drafted.platforms);
  }

  // Colour codes the client gave are used as they are. Colours guessed from their names start the
  // palette only without a website: the website's own colours are read for the empty slots then.
  const guessed = profile !== null && paletteIsGuessed(profile);
  const keepPalette = Boolean(profile?.palette) && (paletteChoice ?? (!guessed || !website.trim()));
  const voiceDrafted = Boolean(profile?.brandVoice) && brandVoice === profile?.brandVoice;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input: CreateClientInput = {
      name,
      timezone,
      enabledPlatforms,
      brandVoice,
      bannedWords,
      discovery,
      website: website.trim() || null,
      ...(profile && styleFrom(profile, keepPalette)),
    };
    const parsed = CreateClientRequest.safeParse(input);
    const folderError = withStartingMaterial ? folderUrlError(folderUrl) : null;
    if (!parsed.success || folderError) {
      const issues = parsed.success ? {} : fieldErrors(parsed.error);
      setErrors({
        ...Object.fromEntries(
          Object.entries(issues).map(([path, message]) => [path, FRIENDLY_ERRORS[path] ?? message]),
        ),
        ...(folderError && { folderUrl: folderError }),
      });
      return;
    }
    setErrors({});
    // The API applies the defaults (style, chain); send what the user chose.
    create.mutate(input, {
      onSuccess: (client) =>
        onCreated(client, { folderUrl: folderUrl.trim() || null, notes: notes.trim() }),
      onError: (error) => setErrors(fieldErrors(error)),
    });
  }

  const slug = name.trim() ? slugify(name) : null;
  const clash = nameClash(name, roster.data ?? []);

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
            ? importNote(discovery, profile)
            : "From the first meeting's sheet, exported as CSV: name, voice, visual style, fonts and platforms are drafted from it."}
        </p>
        {profile?.palette ? (
          <div className="flex flex-col gap-2 border-t border-line pt-3">
            <ul className="flex flex-wrap gap-2" aria-label="Colours from the questionnaire">
              {PALETTE_SLOTS.map((slot) => {
                const color = profile.palette?.[slot];
                if (!color) return null;
                return (
                  <li
                    key={slot}
                    className="flex items-center gap-2 rounded-full border border-line py-1 pl-1.5 pr-3 text-xs text-steel"
                  >
                    <span
                      aria-hidden
                      className="inline-block size-5 rounded-md border border-paper/20"
                      style={{ backgroundColor: color.hex }}
                    />
                    <span className="text-paper/90">{PALETTE_LABEL[slot]}</span>
                    <span className="font-mono">{color.hex}</span>
                    <span>
                      {color.name ?? "to read on the background"}
                      {color.guessed ? " (a guess)" : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
            <Checkbox
              checked={keepPalette}
              onChange={(event) => setPaletteChoice(event.target.checked)}
              disabled={create.isPending}
              label="Start the palette from these colours"
              description={
                guessed
                  ? website.trim()
                    ? "Guessed from the colour names. The website's own colours are read after the client is created, so these are left out unless you tick this."
                    : "Guessed from the colour names, not the brand guidelines: check them on the Visual style tab, or add the website below to read the real ones."
                  : "The colour codes from the questionnaire."
              }
            />
          </div>
        ) : profile?.colorsNamed ? (
          <p className="border-t border-line pt-3 text-xs leading-relaxed text-steel">
            Colours named: “{profile.colorsNamed}”, with no codes to read. Add the website below to
            read them from the site, or set them on the Visual style tab.
          </p>
        ) : null}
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
            clash ? (
              <span role="status" className="text-amber-200">
                {clash}
              </span>
            ) : slug ? (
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
      <Input
        label="Website"
        type="url"
        inputMode="url"
        value={website}
        onChange={(event) => setWebsite(event.target.value)}
        placeholder="https://www.qahwa.example"
        hint="Optional. The site is read for a logo, colours, fonts and a first skill file, which you review before anything is applied."
        error={errors.website}
        autoComplete="off"
        spellCheck={false}
      />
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
        hint={
          voiceDrafted
            ? "Drafted from the questionnaire's answers on personality and words to avoid: check it. Every agent reads it before writing."
            : "Optional now. Every agent reads it before writing."
        }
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
      {withStartingMaterial ? (
        <fieldset className="flex flex-col gap-4 rounded-lg border border-line p-4">
          <legend className="px-1 text-xs font-medium text-steel">For the first brief</legend>
          <Input
            label="Brand folder link"
            type="url"
            inputMode="url"
            value={folderUrl}
            onChange={(event) => setFolderUrl(event.target.value)}
            placeholder="https://drive.google.com/drive/folders/…"
            hint="Google Drive or Dropbox. The link goes into the first brief for the Manager; pulling the files in automatically comes next."
            error={errors.folderUrl}
          />
          <Textarea
            label="What you know so far"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={3}
            maxLength={4000}
            placeholder="Launching a new iced line in March. Wants reels and a media plan for Jordan and the Gulf."
            hint="Optional. Starts the brief; you can edit it before sending."
          />
          <p className="rounded-md border border-dashed border-line px-3 py-2.5 text-sm leading-relaxed text-steel">
            Have a recording of the client call? Once the client is created, record or upload it in
            Brainstorm or when you start the brief. It is transcribed there, and the transcript can
            go into the brief.
          </p>
        </fieldset>
      ) : null}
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
