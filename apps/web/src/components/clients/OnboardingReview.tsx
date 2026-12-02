"use client";

import { rich, t, tPlural } from "@/i18n";
import {
  SKILL_MAX_CHARS,
  type BrandFont,
  type ClientDto,
  type OnboardingFieldState,
  type OnboardingFields,
  type OnboardingProposalDto,
} from "@enmo/shared";
import { useState, type ReactNode } from "react";
import { FONT_LABEL, FONT_OPTIONS } from "@/components/profile/profile-model";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { ChipInput } from "@/components/ui/ChipInput";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { useAcceptOnboarding, useDismissOnboarding } from "@/hooks/useClientOnboarding";
import { errorMessage } from "@/lib/api";
import {
  FIELD_LABEL,
  LIST_KEYS,
  PALETTE_SLOTS,
  TEXT_KEYS,
  TYPE_SLOTS,
  canTick,
  chosenCount,
  draftErrors,
  draftToRequest,
  keptWords,
  knowledgeFields,
  listField,
  textField,
  toReviewDraft,
  type ListKey,
  type PaletteSlot,
  type ReviewDraft,
  type TextKey,
  type TypeSlot,
} from "./onboarding-model";
import { PlatformPicker } from "./platforms";

/*
 * A proposed profile, for a person to go through: one row per field with its source. A field the
 * client has nothing for starts ticked; one with a value does not; one a person set by hand is
 * kept and cannot be ticked. Only the ticked parts are accepted, with the values as edited, and
 * until then the client is unchanged.
 */

const SLOT_LABEL: Record<PaletteSlot, string> = {
  primary: t("Primary"),
  secondary: t("Secondary"),
  accent: t("Accent"),
  background: "Background",
  text: t("Text"),
};
const TYPE_LABEL: Record<TypeSlot, string> = { display: "Headlines", body: t("Body text") };

function Swatch({ hex }: { hex: string }) {
  const valid = /^#[0-9a-fA-F]{6}$/.test(hex.trim());
  return (
    <span
      aria-hidden
      className="inline-block size-5 shrink-0 rounded-md border border-paper/20"
      style={valid ? { backgroundColor: hex.trim() } : undefined}
    />
  );
}

/** "from brand-guide.pdf, p. 2", with the quote on hover. */
function Source({ label, quote }: { label: string | null; quote: string | null }) {
  if (!label) return null;
  return (
    <span className="text-xs text-steel" title={quote || undefined}>
      {rich("from {label}", { label })}
    </span>
  );
}

/** One row: the tick (or the kept note) on the left, the value and its source on the right. */
function Row({
  label,
  state,
  keptReason,
  use,
  onUse,
  current,
  source,
  disabled,
  children,
}: {
  label: string;
  state: OnboardingFieldState;
  keptReason: string | null;
  use: boolean;
  onUse: (use: boolean) => void;
  current: ReactNode;
  source: ReactNode;
  disabled: boolean;
  children: ReactNode;
}) {
  const kept = state === "kept";
  return (
    <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[12rem_1fr]">
      {kept ? (
        <div className="flex flex-col gap-0.5 text-sm text-paper">
          <span>{label}</span>
          <span className="text-xs text-steel">{keptWords(keptReason)}</span>
        </div>
      ) : (
        <Checkbox
          checked={use}
          disabled={disabled || !canTick(state)}
          onChange={(event) => onUse(event.target.checked)}
          label={label}
          description={current}
        />
      )}
      <div className="flex min-w-0 flex-col gap-1.5">
        {kept ? <p className="text-sm text-steel">{current}</p> : children}
        {kept ? null : source}
      </div>
    </div>
  );
}

const now = (value: string | readonly string[]): string => {
  const text = Array.isArray(value) ? value.join(", ") : (value as string);
  return text.trim() ? t("Now: {text}", { text }) : t("Now: none");
};

export function OnboardingReview({
  proposal,
  fields,
  client,
  canWrite,
}: {
  proposal: OnboardingProposalDto;
  fields: OnboardingFields;
  client: ClientDto;
  canWrite: boolean;
}) {
  const toast = useToast();
  const accept = useAcceptOnboarding(client.id);
  const dismiss = useDismissOnboarding(client.id);
  const [draft, setDraft] = useState<ReviewDraft>(() => toReviewDraft(fields));
  const errors = draftErrors(draft);
  const count = chosenCount(draft);
  const busy = accept.isPending || dismiss.isPending;
  const disabled = !canWrite || busy;

  // The form leaves the screen as soon as the proposal is accepted or set aside, and a callback
  // given to mutate() does not fire for an unmounted form; the promise's does.
  function submit() {
    void accept
      .mutateAsync({ proposalId: proposal.id, body: draftToRequest(draft, fields) })
      .then((result) =>
        toast.success(
          t("Profile accepted"),
          count === 1
            ? result.notice
              ? t("One part is saved to {client}. {notice}", {
                  client: client.name,
                  notice: result.notice,
                })
              : t("One part is saved to {client}.", { client: client.name })
            : result.notice
              ? t("{count} parts are saved to {client}. {notice}", {
                  count,
                  client: client.name,
                  notice: result.notice,
                })
              : t("{count} parts are saved to {client}.", { count, client: client.name }),
        ),
      )
      .catch(() => undefined);
  }

  function setAside() {
    void dismiss
      .mutateAsync(proposal.id)
      .then(() =>
        toast.success(
          t("Proposal set aside"),
          t("{client} is unchanged.", { client: client.name }),
        ),
      )
      .catch(() => undefined);
  }

  const setText = (key: TextKey, change: Partial<ReviewDraft["texts"][TextKey]>) =>
    setDraft({ ...draft, texts: { ...draft.texts, [key]: { ...draft.texts[key], ...change } } });
  const setList = (key: ListKey, change: Partial<ReviewDraft["lists"][ListKey]>) =>
    setDraft({ ...draft, lists: { ...draft.lists, [key]: { ...draft.lists[key], ...change } } });

  const knowledge = knowledgeFields(fields);

  return (
    <form
      noValidate
      aria-label={t("Proposed profile")}
      onSubmit={(event) => {
        event.preventDefault();
        if (canWrite && count > 0 && Object.keys(errors).length === 0) submit();
      }}
      className="flex flex-col gap-6 rounded-xl border border-line p-5"
    >
      {TEXT_KEYS.map((key) => {
        const field = textField(fields, key);
        if (!field || field.state === "empty") return null;
        return (
          <Row
            key={key}
            label={FIELD_LABEL[key]}
            state={field.state}
            keptReason={field.keptReason}
            use={draft.texts[key].use}
            onUse={(use) => setText(key, { use })}
            current={now(field.current)}
            source={<Source label={field.sourceLabel} quote={field.source?.quote ?? null} />}
            disabled={disabled}
          >
            <Textarea
              label={t("{key}, proposed", { key: FIELD_LABEL[key] })}
              labelHidden
              rows={key === "voice" ? 4 : 2}
              maxLength={key === "voice" ? 10_000 : 1000}
              value={draft.texts[key].text}
              error={errors[key] ?? null}
              disabled={disabled}
              onChange={(event) => setText(key, { use: true, text: event.target.value })}
            />
          </Row>
        );
      })}

      {LIST_KEYS.map((key) => {
        const field = listField(fields, key);
        if (!field || field.state === "empty") return null;
        return (
          <Row
            key={key}
            label={FIELD_LABEL[key]}
            state={field.state}
            keptReason={field.keptReason}
            use={draft.lists[key].use}
            onUse={(use) => setList(key, { use })}
            current={now(field.current)}
            source={<Source label={field.sourceLabel} quote={field.source?.quote ?? null} />}
            disabled={disabled}
          >
            <ChipInput
              label={t("{key}, proposed", { key: FIELD_LABEL[key] })}
              labelHidden
              value={draft.lists[key].items}
              onChange={(items) => setList(key, { use: true, items })}
              error={errors[key] ?? null}
              disabled={disabled}
              max={key === "bannedWords" ? 500 : key === "keywords" ? 12 : 20}
              maxLength={key === "bannedWords" ? 100 : key === "keywords" ? 40 : 80}
            />
          </Row>
        );
      })}

      {fields.palette.state !== "empty" ? (
        <Row
          label={FIELD_LABEL.palette}
          state={fields.palette.state}
          keptReason={fields.palette.keptReason}
          use={draft.palette.use}
          onUse={(use) => setDraft({ ...draft, palette: { ...draft.palette, use } })}
          current={
            <span className="inline-flex flex-wrap items-center gap-1.5">
              {rich("Now {PALETTE_SLOTS}", {
                PALETTE_SLOTS: PALETTE_SLOTS.map((slot) => (
                  <Swatch key={slot} hex={client.visualStyle.palette[slot]} />
                )),
              })}
            </span>
          }
          source={
            <Source
              label={fields.palette.sourceLabel}
              quote={fields.palette.source?.quote ?? null}
            />
          }
          disabled={disabled}
        >
          <div className="flex flex-wrap gap-3">
            {PALETTE_SLOTS.filter((slot) => draft.palette.hex[slot] !== undefined).map((slot) => (
              <div key={slot} className="flex items-center gap-2">
                <Swatch hex={draft.palette.hex[slot] ?? ""} />
                <Input
                  label={t("{slot} colour", { slot: SLOT_LABEL[slot] })}
                  labelHidden
                  value={draft.palette.hex[slot] ?? ""}
                  disabled={disabled}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      palette: {
                        use: true,
                        hex: { ...draft.palette.hex, [slot]: event.target.value },
                      },
                    })
                  }
                  autoComplete="off"
                  spellCheck={false}
                  inputClassName="font-mono"
                  className="w-32"
                  aside={<span className="text-xs text-steel">{SLOT_LABEL[slot]}</span>}
                />
              </div>
            ))}
          </div>
          {errors.palette ? <p className="text-xs text-red-300">{errors.palette}</p> : null}
        </Row>
      ) : null}

      {fields.typography.state !== "empty" ? (
        <Row
          label={FIELD_LABEL.typography}
          state={fields.typography.state}
          keptReason={fields.typography.keptReason}
          use={draft.typography.use}
          onUse={(use) => setDraft({ ...draft, typography: { ...draft.typography, use } })}
          current={t("Now: {display} / {body}", {
            display: FONT_LABEL[client.visualStyle.typography.display],
            body: FONT_LABEL[client.visualStyle.typography.body],
          })}
          source={
            <Source
              label={fields.typography.sourceLabel}
              quote={fields.typography.source?.quote ?? null}
            />
          }
          disabled={disabled}
        >
          <div className="flex flex-wrap gap-3">
            {TYPE_SLOTS.filter((slot) => draft.typography.fonts[slot] !== undefined).map((slot) => (
              <Select<BrandFont>
                key={slot}
                label={t("{slot} font", { slot: TYPE_LABEL[slot] })}
                labelHidden
                options={FONT_OPTIONS}
                value={draft.typography.fonts[slot]}
                disabled={disabled}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    typography: {
                      use: true,
                      fonts: { ...draft.typography.fonts, [slot]: event.target.value as BrandFont },
                    },
                  })
                }
                className="w-48"
              />
            ))}
          </div>
        </Row>
      ) : null}

      {fields.platforms.state !== "empty" ? (
        <Row
          label={FIELD_LABEL.platforms}
          state={fields.platforms.state}
          keptReason={fields.platforms.keptReason}
          use={draft.platforms.use}
          onUse={(use) => setDraft({ ...draft, platforms: { ...draft.platforms, use } })}
          current={now(client.enabledPlatforms)}
          source={
            <Source
              label={fields.platforms.sourceLabel}
              quote={fields.platforms.source?.quote ?? null}
            />
          }
          disabled={disabled}
        >
          <PlatformPicker
            value={draft.platforms.items}
            disabled={disabled}
            onChange={(items) => setDraft({ ...draft, platforms: { use: true, items } })}
          />
        </Row>
      ) : null}

      {fields.logo.uploadId !== null ? (
        <Row
          label={t("Logo")}
          state={fields.logo.state}
          keptReason={fields.logo.keptReason}
          use={draft.logo.use}
          onUse={(use) => setDraft({ ...draft, logo: { use } })}
          current={fields.logo.current ? t("Now: a logo is set") : t("Now: none")}
          source={<Source label={fields.logo.fileName} quote={null} />}
          disabled={disabled}
        >
          <p className="text-sm text-paper">
            {rich("Use {fileName} as the logo.", { fileName: fields.logo.fileName })}
          </p>
        </Row>
      ) : null}

      {knowledge.length > 0 ? (
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[12rem_1fr]">
          <p className="text-sm text-paper">
            {rich("In the skill file<span>Accepted with it, below.</span>", {
              span: (text) => <span className="block text-xs text-steel">{text}</span>,
            })}
          </p>
          <dl className="flex flex-col gap-2">
            {knowledge.map((field) => (
              <div key={field.key} className="flex flex-col gap-0.5">
                <dt className="text-xs font-medium text-steel">{FIELD_LABEL[field.key]}</dt>
                <dd className="text-sm text-paper" dir="auto">
                  {field.state === "kept"
                    ? keptWords(field.keptReason)
                    : Array.isArray(field.proposed)
                      ? field.proposed.join(", ")
                      : field.proposed}{" "}
                  <Source label={field.sourceLabel} quote={field.source?.quote ?? null} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      <Row
        label={t("Skill file")}
        state={fields.skillFile.state}
        keptReason={fields.skillFile.keptReason}
        use={draft.skill.use}
        onUse={(use) => setDraft({ ...draft, skill: { ...draft.skill, use } })}
        current={fields.skillFile.current ? t("Now: a version is on file") : t("Now: none")}
        source={null}
        disabled={disabled}
      >
        <Textarea
          label={t("Skill file, proposed")}
          labelHidden
          rows={10}
          maxLength={SKILL_MAX_CHARS}
          value={draft.skill.text}
          error={errors.skill ?? null}
          disabled={disabled}
          onChange={(event) =>
            setDraft({ ...draft, skill: { use: true, text: event.target.value } })
          }
          textareaClassName="font-mono text-[13px] leading-relaxed"
        />
      </Row>

      {accept.isError ? <FormAlert>{errorMessage(accept.error)}</FormAlert> : null}
      {dismiss.isError ? <FormAlert>{errorMessage(dismiss.error)}</FormAlert> : null}
      {canWrite ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
          <p className="text-xs text-steel">
            {count === 0
              ? t("Nothing is ticked.")
              : tPlural(count, {
                  one: "{count} part will be accepted.",
                  other: "{count} parts will be accepted.",
                })}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={setAside} disabled={busy} loading={dismiss.isPending}>
              {t("Set aside")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={accept.isPending}
              disabled={busy || count === 0 || Object.keys(errors).length > 0}
            >
              {t("Accept")}
            </Button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
