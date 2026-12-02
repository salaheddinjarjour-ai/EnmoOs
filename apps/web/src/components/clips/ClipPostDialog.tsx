"use client";

import { t } from "@/i18n";
import { COPY_LIMITS, type ClipCandidateDto, type Platform } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { useId, useMemo, useState, type FormEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { FieldError, FormAlert, LABEL_CLASS } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { useCampaigns } from "@/hooks/useCampaigns";
import { useClient } from "@/hooks/useClients";
import { useMakeClipPost } from "@/hooks/useClips";
import { errorMessage } from "@/lib/api";
import { briefHandoffHref } from "@/lib/brief-handoff";
import {
  CLIP_POST_PROMISE,
  bannedMatcher,
  canSubmit,
  defaultCampaignId,
  defaultCaption,
  defaultPlatforms,
  formProblems,
  platformChoices,
  postCampaigns,
  postFieldErrors,
  postHref,
  type PostFormValues,
} from "./clip-post-model";

/*
 * "Make a post" on a finished clip (Phase 2, unit G): the campaign (this client's campaigns in
 * production, the recording's own preselected), the platforms (the client's own, all ticked, one a
 * clip can't go to is shown off with its reason) and the caption (the clip's opening line, with the
 * count and banned-word hint every caption field has). Sending it creates a post that waits in
 * Approvals like any other; nothing is published from here. The API's refusals are set next to the
 * field that caused them.
 */

export function ClipPostDialog({
  clip,
  recordingCampaignId,
  open,
  onClose,
}: {
  clip: ClipCandidateDto;
  /** The campaign the recording was uploaded for, when it was. */
  recordingCampaignId: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const make = useMakeClipPost();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!make.isPending}
      title={t("Make a post")}
      description={t(
        "The finished clip, with the caption you write, becomes a reel post in one of this client's campaigns.",
      )}
    >
      <ClipPostForm
        clip={clip}
        recordingCampaignId={recordingCampaignId}
        make={make}
        onDone={onClose}
      />
    </Dialog>
  );
}

function ClipPostForm({
  clip,
  recordingCampaignId,
  make,
  onDone,
}: {
  clip: ClipCandidateDto;
  recordingCampaignId: string | null;
  make: ReturnType<typeof useMakeClipPost>;
  onDone: () => void;
}) {
  const toast = useToast();
  const client = useClient(clip.clientId);
  const campaigns = useCampaigns({ clientId: clip.clientId });
  const promiseId = useId();

  const options = useMemo(
    () => postCampaigns(campaigns.data ?? [], clip.clientId),
    [campaigns.data, clip.clientId],
  );
  const choices = useMemo(
    () => platformChoices(client.data?.enabledPlatforms ?? [], clip.durationSec),
    [client.data?.enabledPlatforms, clip.durationSec],
  );
  const matcher = useMemo(
    () => bannedMatcher(client.data?.bannedWords ?? []),
    [client.data?.bannedWords],
  );

  const [pickedCampaign, setPickedCampaign] = useState<string | null>(null);
  const [pickedPlatforms, setPickedPlatforms] = useState<Platform[] | null>(null);
  const [caption, setCaption] = useState(() => defaultCaption(clip));
  const [touched, setTouched] = useState(false);
  const [sentKey, setSentKey] = useState<string | null>(null);

  const campaignId = pickedCampaign ?? defaultCampaignId(options, recordingCampaignId);
  const platforms = pickedPlatforms ?? defaultPlatforms(choices);
  const values: PostFormValues = { campaignId, platforms, caption };
  const valuesKey = JSON.stringify(values);
  const problems = formProblems(values, matcher, options.length > 0);

  const loading = client.isPending || campaigns.isPending;
  const loadError = client.error ?? campaigns.error;
  // What the API said describes what was sent: it stands until the form changes.
  const answered = make.isError && sentKey === valuesKey;
  const refused = make.isError ? postFieldErrors(make.error) : null;
  // A caption already typed is judged as it is typed; "write a caption" waits for a first edit.
  const liveCaptionError = touched || caption.trim() !== "" ? problems.caption : null;
  const captionError = (answered ? refused?.caption : null) ?? liveCaptionError;
  const platformsError = (answered ? refused?.platforms : null) ?? problems.platforms;
  const campaignError =
    (answered ? refused?.campaign : null) ?? (touched ? problems.campaign : null);

  function togglePlatform(platform: Platform, on: boolean) {
    const next = on ? [...platforms, platform] : platforms.filter((each) => each !== platform);
    // The client's own order, whatever order they were ticked in.
    setPickedPlatforms(
      choices.map((choice) => choice.platform).filter((each) => next.includes(each)),
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    if (loading || !canSubmit(problems, options.length > 0)) return;
    setSentKey(valuesKey);
    make.mutate(
      { id: clip.id, clientId: clip.clientId, campaignId, platforms, caption },
      {
        onSuccess: ({ post }) => {
          toast.show({
            title: t("Post {ref} is waiting for approval", { ref: post.ref }),
            description: t("Nothing is published until it is approved and scheduled."),
            tone: "success",
            action: {
              label: t("Open it in Approvals"),
              href: postHref({ status: post.status, campaignId: post.campaignId }, post.clientId),
            },
          });
          onDone();
        },
      },
    );
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-10 w-full rounded-md" />
        <Skeleton className="h-8 w-2/3 rounded-md" />
        <Skeleton className="h-28 w-full rounded-md" />
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="flex flex-col items-start gap-3">
        <FormAlert>{errorMessage(loadError)}</FormAlert>
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() => {
              void client.refetch();
              void campaigns.refetch();
            }}
          >
            {t("Try again")}
          </Button>
          <Button size="sm" variant="ghost" onClick={onDone}>
            {t("Cancel")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {options.length === 0 ? (
        <div
          role="status"
          className="flex flex-col items-start gap-3 rounded-lg border border-line bg-paper/[0.03] px-4 py-3"
        >
          <div className="flex flex-col gap-1">
            <p className="text-sm text-paper">
              {t("This client has no campaign in production yet.")}
            </p>
            <p className="text-xs leading-relaxed text-steel">
              {t(
                "A post belongs to a campaign. Make something, approve its plan, and then come back to make a post from this clip.",
              )}
            </p>
          </div>
          <ButtonLink href={briefHandoffHref(clip.clientId)} size="sm">
            {t("Make something")}
          </ButtonLink>
        </div>
      ) : (
        <Select
          label={t("Campaign")}
          value={campaignId}
          onChange={(event) => {
            setPickedCampaign(event.target.value);
            setTouched(true);
          }}
          options={[
            { value: "", label: t("Choose a campaign"), disabled: true },
            ...options.map((campaign) => ({ value: campaign.id, label: campaign.name })),
          ]}
          error={campaignError}
        />
      )}

      <fieldset className="flex flex-col gap-2.5">
        <legend className={LABEL_CLASS}>{t("Platforms")}</legend>
        {choices.length === 0 ? (
          <p className="text-sm text-steel">{t("This client has no platform switched on.")}</p>
        ) : (
          <div className="flex flex-wrap gap-x-5 gap-y-3">
            {choices.map((choice) => (
              <Checkbox
                key={choice.platform}
                label={PLATFORM_LABEL[choice.platform]}
                description={choice.problem}
                checked={platforms.includes(choice.platform)}
                disabled={choice.problem !== null}
                onChange={(event) => togglePlatform(choice.platform, event.target.checked)}
              />
            ))}
          </div>
        )}
        {platformsError ? <FieldError>{platformsError}</FieldError> : null}
      </fieldset>

      <Textarea
        label={t("Caption")}
        value={caption}
        onChange={(event) => {
          setCaption(event.target.value);
          setTouched(true);
        }}
        rows={5}
        maxLength={COPY_LIMITS.captionMaxChars}
        showCount
        autoFocus
        dir="auto"
        hint={t("Goes out on every platform you ticked. Hashtags can be written in the caption.")}
        error={captionError}
      />

      {refused?.general ? <FormAlert>{refused.general}</FormAlert> : null}

      <p id={promiseId} className="text-xs leading-relaxed text-steel">
        {CLIP_POST_PROMISE}
      </p>
      <DialogActions>
        <Button variant="ghost" onClick={onDone} disabled={make.isPending}>
          {t("Cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          loading={make.isPending}
          disabled={!canSubmit(problems, options.length > 0)}
          aria-describedby={promiseId}
        >
          {t("Make a post")}
        </Button>
      </DialogActions>
    </form>
  );
}
