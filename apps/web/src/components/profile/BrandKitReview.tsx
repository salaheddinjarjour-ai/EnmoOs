"use client";

import { rich, t, tPlural } from "@/i18n";
import {
  SKILL_MAX_CHARS,
  type BrandKitFindings,
  type BrandKitProposalDto,
  type BrandFont,
  type ClientDto,
} from "@enmo/shared";
import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Name } from "@/components/ui/Name";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { useApplyBrandKit, useDismissBrandKit } from "@/hooks/useClientProfile";
import { errorMessage } from "@/lib/api";
import {
  FONT_LABEL,
  FONT_OPTIONS,
  PALETTE_COLOUR_LABEL,
  PALETTE_LABEL,
  PALETTE_SLOTS,
  TYPE_FONT_LABEL,
  TYPE_LABEL,
  TYPE_SLOTS,
  VOICE_MAX_CHARS,
  chosenCount,
  currentNote,
  draftErrors,
  draftToRequest,
  guessedPaletteSlots,
  paletteSlotIsSet,
  savedParts,
  toReviewDraft,
  typeSlotIsSet,
  type ReviewDraft,
} from "./profile-model";
import { commaList } from "@/lib/comma-list";

/*
 * A finished scan, for a person to go through. Each part the scan offers has a tick and can be
 * edited first; only the ticked parts are applied, and until then the client is unchanged. A part
 * the client already has starts unticked ("Keep current"); ticking it replaces the current value.
 */

const SWATCH_BORDER = "border border-paper/20";

function Swatch({ hex }: { hex: string }) {
  const valid = /^#[0-9a-fA-F]{6}$/.test(hex.trim());
  return (
    <span
      aria-hidden
      className={`inline-block size-6 shrink-0 rounded-md ${SWATCH_BORDER}`}
      style={valid ? { backgroundColor: hex.trim() } : undefined}
    />
  );
}

/**
 * What the scan found, under the page it read. The page's own title and the client's name, often
 * Arabic, are each a <Name>.
 */
export function ScanSummary({
  findings,
  clientName,
}: {
  findings: Pick<BrandKitFindings, "title" | "colors" | "fonts" | "logos">;
  clientName: string;
}) {
  return (
    <p className="text-sm text-steel">
      {findings.title ? (
        <>
          {rich("“{title}”", { title: <Name>{findings.title}</Name> })}
          {" · "}
        </>
      ) : null}
      {rich(
        "{colours} colours, {fonts} fonts and {logos} logo candidates found. Tick what to apply and edit it first if you like. What {client} already has is kept unless you tick it. Nothing changes until you press Apply.",
        {
          colours: findings.colors.length,
          fonts: findings.fonts.length,
          logos: findings.logos.length,
          client: <Name>{clientName}</Name>,
        },
      )}
    </p>
  );
}

/** "Keep current: https://…": the word for what the client has now, then its value. */
function CurrentValue({
  use,
  isSet = true,
  children,
}: {
  use: boolean;
  isSet?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      {currentNote(use, isSet)}: <bdi>{children}</bdi>
    </>
  );
}

export function BrandKitReview({
  proposal,
  client,
  currentSkill,
  canWrite,
}: {
  proposal: BrandKitProposalDto;
  client: ClientDto;
  currentSkill: string | null;
  canWrite: boolean;
}) {
  const toast = useToast();
  const apply = useApplyBrandKit(client.id);
  const dismiss = useDismissBrandKit(client.id);
  const [draft, setDraft] = useState<ReviewDraft>(() =>
    toReviewDraft(proposal, client, currentSkill),
  );
  const colorListId = useId();
  const groupId = useId();
  const findings = proposal.findings;
  const errors = draftErrors(draft);
  const count = chosenCount(draft);
  const busy = apply.isPending || dismiss.isPending;
  const style = client.visualStyle;
  const guessed = guessedPaletteSlots(client);

  if (!findings) return null;

  function submit() {
    apply.mutate(
      { proposalId: proposal.id, body: draftToRequest(draft) },
      {
        onSuccess: (result) =>
          toast.success(t("Brand kit applied"), savedParts(count, client.name, result.notice)),
      },
    );
  }

  function setAside() {
    dismiss.mutate(proposal.id, {
      onSuccess: () =>
        toast.success(
          t("Proposal set aside"),
          t("{client} is unchanged.", { client: client.name }),
        ),
    });
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (canWrite && count > 0 && Object.keys(errors).length === 0) submit();
      }}
      className="flex flex-col gap-8 rounded-xl border border-line p-5"
    >
      <div className="flex flex-col gap-1">
        <h3 className="font-display text-base font-medium text-paper">
          {rich("Read from {url}", { url: <bdi>{findings.pageUrl}</bdi> })}
        </h3>
        <ScanSummary findings={findings} clientName={client.name} />
      </div>

      <fieldset className="flex flex-col gap-2" disabled={!canWrite || busy}>
        <legend className="mb-1 text-xs font-medium tracking-wide text-steel">
          {t("Website")}
        </legend>
        <Checkbox
          checked={draft.website}
          onChange={(event) => setDraft({ ...draft, website: event.target.checked })}
          label={t("Set {client}'s website to {url}", { client: client.name, url: proposal.url })}
          description={
            client.website ? (
              <CurrentValue use={draft.website}>{client.website}</CurrentValue>
            ) : (
              t("Now: none")
            )
          }
        />
      </fieldset>

      <fieldset className="flex flex-col gap-3" disabled={!canWrite || busy}>
        <legend className="mb-1 text-xs font-medium tracking-wide text-steel">{t("Logo")}</legend>
        {findings.logos.length === 0 ? (
          <p className="text-sm text-steel">{t("No logo candidates were found on the site.")}</p>
        ) : (
          <>
            <Checkbox
              checked={draft.logo.use}
              onChange={(event) =>
                setDraft({ ...draft, logo: { ...draft.logo, use: event.target.checked } })
              }
              label={t("Use one of these as the client's logo")}
              description={
                client.logoUrl ? (
                  <CurrentValue use={draft.logo.use}>{client.logoUrl}</CurrentValue>
                ) : (
                  t("Now: none")
                )
              }
            />
            {errors.logo ? <p className="text-xs text-red-300">{errors.logo}</p> : null}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {findings.logos.map((logo) => (
                <label
                  key={logo.url}
                  className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-line p-3 text-center text-xs text-steel has-[:checked]:border-paper/60 has-[:checked]:text-paper"
                >
                  {/* Another site's picture, shown as-is: no image optimiser, and no referrer sent. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={logo.url}
                    alt={logo.alt ?? t("Logo candidate")}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="h-14 w-full rounded-md bg-paper/90 object-contain p-1"
                  />
                  <span className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name={`${groupId}-logo`}
                      checked={draft.logo.url === logo.url}
                      onChange={() => setDraft({ ...draft, logo: { use: true, url: logo.url } })}
                    />
                    {LOGO_KIND_LABEL[logo.kind]}
                  </span>
                </label>
              ))}
            </div>
          </>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3" disabled={!canWrite || busy}>
        <legend className="mb-1 text-xs font-medium tracking-wide text-steel">
          {t("Palette")}
        </legend>
        {findings.colors.length > 0 ? (
          <ul className="flex flex-wrap gap-2" aria-label={t("Colours found on the site")}>
            {findings.colors.map((color) => (
              <li
                key={color.hex}
                className="flex items-center gap-2 rounded-full border border-line py-1 ps-1.5 pe-3 text-xs text-steel"
                title={tPlural(color.uses, {
                  one: "Used {count} time in the site's CSS",
                  other: "Used {count} times in the site's CSS",
                })}
              >
                <Swatch hex={color.hex} />
                <span dir="ltr" className="font-mono text-paper/90">
                  {color.hex}
                </span>
                {color.role ? <span>{PALETTE_LABEL[color.role].toLowerCase()}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-steel">{t("No colours were found on the site.")}</p>
        )}
        <datalist id={colorListId}>
          {findings.colors.map((color) => (
            <option key={color.hex} value={color.hex} />
          ))}
        </datalist>
        {PALETTE_SLOTS.map((slot) => {
          const entry = draft.palette[slot];
          return (
            <div key={slot} className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[11rem_1fr]">
              <Checkbox
                checked={entry.use}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    palette: { ...draft.palette, [slot]: { ...entry, use: event.target.checked } },
                  })
                }
                label={PALETTE_LABEL[slot]}
                description={
                  <span className="inline-flex items-center gap-1.5">
                    {currentNote(entry.use, paletteSlotIsSet(style, slot))}{" "}
                    <Swatch hex={style.palette[slot]} />
                    <span dir="ltr" className="font-mono">
                      {style.palette[slot]}
                    </span>
                    {guessed.has(slot) ? (
                      <span>{t("(guessed from the questionnaire)")}</span>
                    ) : null}
                  </span>
                }
              />
              <div className="flex items-start gap-2">
                <Swatch hex={entry.hex} />
                <Input
                  label={PALETTE_COLOUR_LABEL[slot]}
                  labelHidden
                  list={colorListId}
                  value={entry.hex}
                  error={errors[`palette.${slot}`] ?? null}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      palette: {
                        ...draft.palette,
                        [slot]: { use: true, hex: event.target.value },
                      },
                    })
                  }
                  autoComplete="off"
                  spellCheck={false}
                  dir="ltr"
                  inputClassName="font-mono text-app-start"
                  className="w-40"
                />
              </div>
            </div>
          );
        })}
      </fieldset>

      <fieldset className="flex flex-col gap-3" disabled={!canWrite || busy}>
        <legend className="mb-1 text-xs font-medium tracking-wide text-steel">{t("Fonts")}</legend>
        <p className="text-sm text-steel">
          {findings.fonts.length === 0
            ? t("No fonts were found on the site.")
            : t("On the site: {fonts}.", {
                fonts: commaList(
                  findings.fonts.map((font) =>
                    font.brandFont
                      ? font.family
                      : t("{font} (not one we ship)", { font: font.family }),
                  ),
                ),
              })}
        </p>
        {TYPE_SLOTS.map((slot) => {
          const entry = draft.typography[slot];
          return (
            <div key={slot} className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[11rem_1fr]">
              <Checkbox
                checked={entry.use}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    typography: {
                      ...draft.typography,
                      [slot]: { ...entry, use: event.target.checked },
                    },
                  })
                }
                label={TYPE_LABEL[slot]}
                description={
                  <CurrentValue use={entry.use} isSet={typeSlotIsSet(style, slot)}>
                    {FONT_LABEL[style.typography[slot]]}
                  </CurrentValue>
                }
              />
              <Select<BrandFont>
                label={TYPE_FONT_LABEL[slot]}
                labelHidden
                options={FONT_OPTIONS}
                value={entry.font}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    typography: {
                      ...draft.typography,
                      [slot]: { use: true, font: event.target.value as BrandFont },
                    },
                  })
                }
                className="w-56"
              />
            </div>
          );
        })}
      </fieldset>

      <fieldset className="flex flex-col gap-3" disabled={!canWrite || busy}>
        <legend className="mb-1 text-xs font-medium tracking-wide text-steel">
          {t("Brand voice")}
        </legend>
        <Checkbox
          checked={draft.voice.use}
          onChange={(event) =>
            setDraft({ ...draft, voice: { ...draft.voice, use: event.target.checked } })
          }
          label={t("Replace the brand voice with this summary")}
          description={
            !client.brandVoice.trim()
              ? t("Now: none")
              : draft.voice.use
                ? t("Replaces: the voice guide on file")
                : t("Keep current: the voice guide on file")
          }
        />
        <Textarea
          label={t("Brand voice summary")}
          labelHidden
          rows={5}
          maxLength={VOICE_MAX_CHARS}
          value={draft.voice.text}
          error={errors.voice ?? null}
          onChange={(event) =>
            setDraft({ ...draft, voice: { use: true, text: event.target.value } })
          }
        />
      </fieldset>

      <fieldset className="flex flex-col gap-3" disabled={!canWrite || busy}>
        <legend className="mb-1 text-xs font-medium tracking-wide text-steel">
          {t("Skill file")}
        </legend>
        <Checkbox
          checked={draft.skill.use}
          onChange={(event) =>
            setDraft({ ...draft, skill: { ...draft.skill, use: event.target.checked } })
          }
          label={t("Save this as the next version of the skill file")}
          description={
            !currentSkill
              ? t("The client has no skill file yet.")
              : draft.skill.use
                ? t(
                    "It becomes the newest version. The current one stays in the list of earlier versions.",
                  )
                : t("Keep current: the skill file stays as it is unless you tick this.")
          }
        />
        <Textarea
          label={t("Skill file draft")}
          labelHidden
          rows={14}
          maxLength={SKILL_MAX_CHARS}
          showCount
          value={draft.skill.text}
          error={errors.skill ?? null}
          onChange={(event) =>
            setDraft({ ...draft, skill: { use: true, text: event.target.value } })
          }
          textareaClassName="font-mono text-[13px] leading-relaxed"
        />
      </fieldset>

      {apply.isError ? <FormAlert>{errorMessage(apply.error)}</FormAlert> : null}
      {dismiss.isError ? <FormAlert>{errorMessage(dismiss.error)}</FormAlert> : null}
      {canWrite ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
          <p className="text-xs text-steel">
            {count === 0
              ? t("Nothing is ticked.")
              : tPlural(count, {
                  one: "{count} part will be applied.",
                  other: "{count} parts will be applied.",
                })}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={setAside} disabled={busy} loading={dismiss.isPending}>
              {t("Set this aside")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={apply.isPending}
              disabled={busy || count === 0 || Object.keys(errors).length > 0}
            >
              {t("Apply")}
            </Button>
          </div>
        </div>
      ) : null}
    </form>
  );
}

const LOGO_KIND_LABEL = {
  "page-logo": t("On the page"),
  "apple-touch-icon": t("App icon"),
  icon: t("Site icon"),
  "social-image": t("Share picture"),
} as const;
