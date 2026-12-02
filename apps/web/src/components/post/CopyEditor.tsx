"use client";

import { rich, t, tPlural } from "@/i18n";
import {
  carryCaptionEdit,
  COPY_LIMITS,
  EDITED_COPY_BOUNDS,
  type CopywriterOutput,
  type Platform,
  type PostDto,
  type Scene,
  type Slide,
} from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { ChipInput } from "@/components/ui/ChipInput";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useClient } from "@/hooks/useClients";
import { useUpdatePostCopy } from "@/hooks/usePosts";
import { errorMessage } from "@/lib/api";
import {
  bannedHitsOf,
  copyMatcher,
  describeHits,
  hashtagPath,
  hitsByPath,
  ruleIssuesOf,
  scanCopy,
} from "./copy-editing";
import { formatSeconds } from "./format";

/*
 * Human edits to a post's copy (PATCH /posts/:id/copy). Every text field the audience sees is
 * editable; scene timings stay as the Copywriter set them, because the script's timing rules are
 * checked as a whole. Banned words are flagged under the field as you type, with the matcher the
 * API uses; if the API still refuses (the list changed meanwhile), its 422 hits land in the same
 * places, as do the Copywriter rules it holds every edit to (no blank caption, "#" hashtags).
 * The platform captions are what go out, so the ones that follow the main caption (the same
 * words, or the same words plus a line of their own) follow an edit of it as it is typed, until
 * they are edited by hand (carryCaptionEdit; the API applies the same rule when it stores the
 * edit). Saving a post that is in (or past) approval opens a new approval round.
 */

/** "Instagram and Facebook" */
function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return t("{names} and {names2}", {
    names: names.slice(0, -1).join(", "),
    names2: names[names.length - 1],
  });
}

/** What the editor says, before anything is typed, about the round an edit would close. */
export function roundNotice(post: PostDto): string | null {
  const approval = post.currentApproval;
  if (!approval) return null;
  if (approval.status === "PENDING") {
    const step =
      approval.stepCount > 1
        ? t(", at step {currentStep} of {stepCount}", {
            currentStep: approval.currentStep + 1,
            stepCount: approval.stepCount,
          })
        : "";
    return t(
      "Round {round} is open on this post{step}. Saving closes it, approvals already given with it, and opens a new round.",
      { round: approval.round, step },
    );
  }
  if (approval.status === "APPROVED") {
    const scheduled = post.publishing.some(
      (entry) => entry.status === "SCHEDULED" || entry.status === "QUEUED",
    );
    return scheduled
      ? scheduled
        ? t(
            "This post is approved and scheduled. Saving opens a new approval round and takes it off the schedule.",
          )
        : t("This post is approved and scheduled. Saving opens a new approval round.")
      : scheduled
        ? t(
            "This post is approved. Saving opens a new approval round and takes it off the schedule.",
          )
        : t("This post is approved. Saving opens a new approval round.");
  }
  return null;
}

export function CopyEditor({
  post,
  copy,
  onSaved,
  onCancel,
}: {
  post: PostDto;
  copy: CopywriterOutput;
  onSaved: (post: PostDto) => void;
  onCancel: () => void;
}) {
  const client = useClient(post.clientId);
  const update = useUpdatePostCopy(post.id, post.currentApproval?.round ?? null);
  const [draft, setDraft] = useState<CopywriterOutput>(copy);
  const [submitted, setSubmitted] = useState<CopywriterOutput | null>(null);
  // Platform captions edited by hand: they stop following the main caption.
  const [touched, setTouched] = useState<ReadonlySet<Platform>>(() => new Set());

  const bannedWords = client.data?.bannedWords;
  const matcher = useMemo(() => copyMatcher(bannedWords ?? []), [bannedWords]);
  const localHits = useMemo(() => scanCopy(draft, matcher), [draft, matcher]);
  // The API's answer describes what was sent: it stands until the draft changes.
  const answered = submitted === draft;
  const serverHits = answered ? bannedHitsOf(update.error) : [];
  const ruleIssues = answered ? ruleIssuesOf(update.error) : new Map<string, string>();
  const byPath = hitsByPath([...localHits, ...serverHits]);
  const warn = (path: string) => describeHits(byPath.get(path)) ?? ruleIssues.get(path) ?? null;
  const hashtagWarning =
    describeHits(draft.hashtags.flatMap((_, index) => byPath.get(hashtagPath(index)) ?? [])) ??
    ruleIssues.get("hashtags") ??
    draft.hashtags.map((_, index) => ruleIssues.get(hashtagPath(index))).find(Boolean) ??
    null;

  const dirty = draft !== copy;
  const reopensApproval =
    post.currentApproval?.status === "PENDING" || post.currentApproval?.status === "APPROVED";
  const notice = roundNotice(post);
  const platformNames = listNames(
    draft.platformCaptions.map((entry) => PLATFORM_LABEL[entry.platform]),
  );

  function patch(changes: Partial<CopywriterOutput>) {
    setDraft((current) => ({ ...current, ...changes }));
  }

  /** The main caption, carried into the platform captions still following the saved one. */
  function patchCaption(caption: string) {
    setDraft((current) => {
      const platformCaptions = current.platformCaptions.map((entry) =>
        touched.has(entry.platform)
          ? entry
          : (copy.platformCaptions.find((saved) => saved.platform === entry.platform) ?? entry),
      );
      return {
        ...current,
        caption,
        platformCaptions: carryCaptionEdit(copy, { caption, platformCaptions }),
      };
    });
  }

  function patchPlatformCaption(platform: Platform, caption: string) {
    setTouched((current) => new Set(current).add(platform));
    setDraft((current) => ({
      ...current,
      platformCaptions: current.platformCaptions.map((entry) =>
        entry.platform === platform ? { ...entry, caption } : entry,
      ),
    }));
  }

  function patchScene(index: number, changes: Partial<Scene>) {
    setDraft((current) =>
      current.script
        ? {
            ...current,
            script: {
              ...current.script,
              scenes: current.script.scenes.map((scene, i) =>
                i === index ? { ...scene, ...changes } : scene,
              ),
            },
          }
        : current,
    );
  }

  function patchSlide(index: number, changes: Partial<Slide>) {
    setDraft((current) =>
      current.slides
        ? {
            ...current,
            slides: current.slides.map((slide, i) =>
              i === index ? { ...slide, ...changes } : slide,
            ),
          }
        : current,
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(draft);
    // The "saved" toast comes from the hook, which outlives this editor.
    update.mutate({ copy: draft }, { onSuccess: onSaved });
  }

  const bannedError = serverHits.length > 0;
  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={t("Edit {ref} copy", { ref: post.ref })}
      className="flex flex-col gap-7"
    >
      {notice ? (
        <p className="rounded-md border border-amber-300/25 bg-amber-300/[0.05] px-3 py-2 text-sm leading-relaxed text-amber-100">
          {notice}
        </p>
      ) : null}

      <Section title={t("Captions")}>
        <Textarea
          label={t("Caption")}
          value={draft.caption}
          onChange={(event) => patchCaption(event.target.value)}
          rows={6}
          maxLength={COPY_LIMITS.captionMaxChars}
          showCount
          hint={
            draft.platformCaptions.length > 0
              ? tPlural(
                  draft.platformCaptions.length,
                  {
                    one: "The {platformNames} caption below is what goes out. While one matches this caption it follows your edits here; edit it by hand to make it different.",
                    other:
                      "The {platformNames} captions below are what goes out. While one matches this caption it follows your edits here; edit it by hand to make it different.",
                  },
                  { platformNames },
                )
              : undefined
          }
          error={warn("caption")}
        />
        {draft.platformCaptions.map((entry, index) => (
          <Textarea
            key={entry.platform}
            label={t("{platform} caption", { platform: PLATFORM_LABEL[entry.platform] })}
            value={entry.caption}
            onChange={(event) => patchPlatformCaption(entry.platform, event.target.value)}
            rows={3}
            maxLength={COPY_LIMITS.captionMaxChars}
            showCount
            error={warn(`platformCaptions[${index}].caption`)}
          />
        ))}
      </Section>

      {draft.script ? (
        <Section
          title={t("Script")}
          aside={t("{seconds} · hook at {seconds2}", {
            seconds: formatSeconds(draft.script.totalDurationSec),
            seconds2: formatSeconds(draft.script.hookTimestampSec),
          })}
        >
          <Input
            label={t("Hook")}
            value={draft.script.hookText}
            onChange={(event) =>
              setDraft((current) =>
                current.script
                  ? { ...current, script: { ...current.script, hookText: event.target.value } }
                  : current,
              )
            }
            error={warn("script.hookText")}
          />
          <ol className="flex flex-col gap-4">
            {draft.script.scenes.map((scene, index) => (
              <li key={scene.index} className="rounded-lg border border-line p-4">
                <p className="mb-3 text-xs text-steel font-medium">
                  {rich("Scene {index} · {seconds}–{seconds2}", {
                    index: index + 1,
                    seconds: formatSeconds(scene.startSec),
                    seconds2: formatSeconds(scene.startSec + scene.durationSec),
                  })}
                </p>
                <div className="flex flex-col gap-3">
                  <Textarea
                    label={t("Scene {index} voiceover", { index: index + 1 })}
                    value={scene.voiceover}
                    onChange={(event) => patchScene(index, { voiceover: event.target.value })}
                    rows={2}
                    error={warn(`script.scenes[${index}].voiceover`)}
                  />
                  <Input
                    label={t("Scene {index} on-screen text", { index: index + 1 })}
                    value={scene.overlayText}
                    onChange={(event) => patchScene(index, { overlayText: event.target.value })}
                    error={warn(`script.scenes[${index}].overlayText`)}
                  />
                  <Input
                    label={t("Scene {index} visual note", { index: index + 1 })}
                    hint={t("For the Visual Director; never shown to the audience.")}
                    value={scene.visualNote}
                    onChange={(event) => patchScene(index, { visualNote: event.target.value })}
                    error={warn(`script.scenes[${index}].visualNote`)}
                  />
                </div>
              </li>
            ))}
          </ol>
        </Section>
      ) : null}

      {draft.slides ? (
        <Section title={t("Slides")} aside={t("{count} slides", { count: draft.slides.length })}>
          <ol className="flex flex-col gap-4">
            {draft.slides.map((slide, index) => (
              <li
                key={slide.index}
                className="flex flex-col gap-3 rounded-lg border border-line p-4"
              >
                <Input
                  label={t("Slide {index} headline", { index: index + 1 })}
                  value={slide.headline}
                  onChange={(event) => patchSlide(index, { headline: event.target.value })}
                  error={warn(`slides[${index}].headline`)}
                />
                <Textarea
                  label={t("Slide {index} body", { index: index + 1 })}
                  value={slide.body}
                  onChange={(event) => patchSlide(index, { body: event.target.value })}
                  rows={2}
                  error={warn(`slides[${index}].body`)}
                />
              </li>
            ))}
          </ol>
        </Section>
      ) : null}

      {draft.onScreenText !== null ? (
        <Section title={t("On-screen text")}>
          <Textarea
            label={t("On-screen text")}
            value={draft.onScreenText}
            onChange={(event) => patch({ onScreenText: event.target.value })}
            rows={2}
            error={warn("onScreenText")}
          />
        </Section>
      ) : null}

      <Section title={t("Details")}>
        <ChipInput
          label={t("Hashtags")}
          value={draft.hashtags}
          onChange={(hashtags) => patch({ hashtags })}
          max={COPY_LIMITS.hashtagsMax}
          maxLength={EDITED_COPY_BOUNDS.hashtagMaxChars}
          placeholder={t("Type a hashtag, then Enter")}
          hint={t('Up to {hashtagsMax}, each a "#" and one word.', {
            hashtagsMax: COPY_LIMITS.hashtagsMax,
          })}
          error={hashtagWarning}
        />
        <Input
          label={t("Call to action")}
          value={draft.cta}
          onChange={(event) => patch({ cta: event.target.value })}
          error={warn("cta")}
        />
        <Textarea
          label={t("Alt text")}
          value={draft.altText}
          onChange={(event) => patch({ altText: event.target.value })}
          rows={2}
          error={warn("altText")}
        />
      </Section>

      {bannedError ? (
        <FormAlert>
          {t("The API refused the copy: it still uses banned words. They are flagged above.")}
        </FormAlert>
      ) : update.isError && answered ? (
        <FormAlert>{errorMessage(update.error)}</FormAlert>
      ) : null}

      <div className="sticky bottom-[calc(var(--shell-bottom)-var(--pinned-inset,0px))] -mx-4 -mb-6 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-panel px-4 py-3 sm:-bottom-6 sm:-mx-6 sm:px-6 sm:py-4">
        <p className="text-xs text-steel">
          {localHits.length > 0
            ? t("Remove the flagged words: the API refuses banned words.")
            : reopensApproval
              ? t("Saving opens a new approval round for this post.")
              : t("Edits are counted on the post.")}
        </p>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={update.isPending}>
            {t("Cancel")}
          </Button>
          <Button type="submit" variant="primary" loading={update.isPending} disabled={!dirty}>
            {t("Save copy")}
          </Button>
        </div>
      </div>
    </form>
  );
}

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <header className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-sm font-medium tracking-tight text-paper">{title}</h3>
        {aside ? <span className="text-xs text-steel font-medium">{aside}</span> : null}
      </header>
      {children}
    </section>
  );
}
