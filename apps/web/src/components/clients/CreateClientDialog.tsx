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
import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { ChipInput } from "@/components/ui/ChipInput";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { useClients, useCreateClient } from "@/hooks/useClients";
import { errorMessage, fieldErrors } from "@/lib/api";
import { CLIENT_FILE_ACCEPT, uploadClientFiles, uploadFailuresLine } from "./client-files";
import { nameClash } from "./client-name";
import { DiscoveryFileButton, filledFields } from "./Discovery";
import { PlatformPicker } from "./platforms";
import { TimeZoneSelect } from "./TimeZoneSelect";

/*
 * "New client": the essentials to start briefing, typed in or drafted from the client's discovery
 * questionnaire (its CSV export), plus the files the client handed over (decks, guidelines,
 * sheets, pictures, videos). The files go to the client's shelf once it exists, and the onboarding
 * agent reads them with the website and proposes the profile (roadmap item 2). Visual style and
 * the approval chain otherwise start from the shared defaults and are refined on the client page.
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
      description="Add the client's files and website: the profile is proposed from them for you to review."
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
  const toast = useToast();
  const create = useCreateClient();
  // Archived ones too: a name that belongs to an archived client is still a second look.
  const roster = useClients({ includeArchived: true });
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [enabledPlatforms, setEnabledPlatforms] = useState<Platform[]>(() => [...Platform.options]);
  const [brandVoice, setBrandVoice] = useState("");
  const [website, setWebsite] = useState("");
  const [bannedWords, setBannedWords] = useState<string[]>([]);
  const [discovery, setDiscovery] = useState<ClientDiscovery | null>(null);
  const [profile, setProfile] = useState<DiscoveryProfile | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [folderUrl, setFolderUrl] = useState("");
  const [notes, setNotes] = useState("");

  /** Fills what the questionnaire answered, keeping anything already typed. */
  function importDiscovery(next: ClientDiscovery, drafted: DiscoveryProfile) {
    setDiscovery(next);
    setProfile(drafted);
    if (drafted.name && !name.trim()) setName(drafted.name);
    if (drafted.brandVoice && !brandVoice.trim()) setBrandVoice(drafted.brandVoice);
    if (drafted.platforms) setEnabledPlatforms(drafted.platforms);
  }

  function addFiles(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (fileInput.current) fileInput.current.value = "";
    if (picked.length === 0) return;
    setFiles((current) => {
      const names = new Set(current.map((file) => file.name));
      return [...current, ...picked.filter((file) => !names.has(file.name))];
    });
  }

  /** The files go to the shelf once the client exists; what fails to arrive is said, not hidden. */
  async function sendFiles(client: ClientDto) {
    if (files.length === 0) return;
    setSending({ done: 0, total: files.length });
    const results = await uploadClientFiles(client.id, files, (done, total) =>
      setSending({ done, total }),
    );
    setSending(null);
    const failures = uploadFailuresLine(results);
    if (failures) toast.error("Some files did not arrive", failures);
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
      website: website.trim() || null,
      ...(profile && styleFrom(profile)),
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
      onSuccess: (client) => {
        void sendFiles(client).finally(() =>
          onCreated(client, { folderUrl: folderUrl.trim() || null, notes: notes.trim() }),
        );
      },
      onError: (error) => setErrors(fieldErrors(error)),
    });
  }

  const [moreOpen, setMoreOpen] = useState(false);
  const slug = name.trim() ? slugify(name) : null;
  const clash = nameClash(name, roster.data ?? []);
  const busy = create.isPending || sending !== null;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <div className="grid gap-6">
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
      </div>
      <Input
        label="Website"
        type="url"
        inputMode="url"
        value={website}
        onChange={(event) => setWebsite(event.target.value)}
        placeholder="https://www.qahwa.example"
        hint="Optional. Read with the files for the profile, which you review before anything is applied."
        error={errors.website}
        autoComplete="off"
        spellCheck={false}
      />
      <div className="flex flex-col gap-2 rounded-lg border border-line p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-paper">
            Client files
            <span className="block text-xs text-steel">
              Optional. Decks, guidelines, sheets, pictures, videos. Read once the client exists.
            </span>
          </p>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={CLIENT_FILE_ACCEPT}
            className="sr-only"
            aria-label="Client files"
            tabIndex={-1}
            onChange={(event) => addFiles(event.target.files)}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            Add files
          </Button>
        </div>
        {files.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line" aria-label="Files to upload">
            {files.map((file) => (
              <li key={file.name} className="flex items-center justify-between gap-3 py-1.5">
                <span className="truncate text-sm text-paper text-left" dir="auto">
                  {file.name}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => setFiles(files.filter((other) => other !== file))}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <details
        open={moreOpen || discovery !== null || Object.keys(errors).length > 0}
        onToggle={(event) => setMoreOpen(event.currentTarget.open)}
        className="group"
      >
        <summary className="cursor-pointer text-sm font-medium text-steel hover:text-paper">
          More details (you can add these later)
        </summary>
        <div className="mt-4 flex flex-col gap-6">
          <div className="flex flex-col gap-2 rounded-lg border border-line bg-paper/[0.02] p-4">
            <DiscoveryFileButton
              label={
                discovery ? "Use a different questionnaire" : "Import discovery questionnaire (CSV)"
              }
              onImport={importDiscovery}
              disabled={busy}
            />
            <p className="text-xs leading-relaxed text-steel">
              {discovery && profile
                ? `${discovery.answers.length} answers from ${discovery.source}. Filled in: ${filledFields(profile).join(", ") || "nothing recognised"}. All answers are kept with the client for the agents.`
                : "From the first meeting's sheet, exported as CSV: name, voice, visual style, fonts and platforms are drafted from it."}
            </p>
          </div>
          <TimeZoneSelect value={timezone} onChange={setTimezone} error={errors.timezone} />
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
                Have a recording of the client call? Add it as a file above, or record it in
                Brainstorm or when you start the brief. It is transcribed there, and the transcript
                can go into the brief.
              </p>
            </fieldset>
          ) : null}
        </div>
      </details>
      {create.isError && Object.keys(fieldErrors(create.error)).length === 0 ? (
        <FormAlert>{errorMessage(create.error)}</FormAlert>
      ) : null}
      <DialogActions>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          {sending ? `Sending ${sending.done} of ${sending.total}…` : "Create client"}
        </Button>
      </DialogActions>
    </form>
  );
}
