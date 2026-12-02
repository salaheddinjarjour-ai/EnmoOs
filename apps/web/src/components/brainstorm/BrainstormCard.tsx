"use client";

import { rich, t } from "@/i18n";
import {
  BRAINSTORM_TEXT_MAX_LENGTH,
  BRAINSTORM_TITLE_MAX_LENGTH,
  brainstormLinkHost,
  type BrainstormItemDto,
} from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { RelativeTime } from "@/components/ui/time";
import { MediaPlayer } from "@/components/uploads/MediaPlayer";
import { SampleTranscriptNote } from "@/components/uploads/SampleTranscriptNote";
import { formatClock, uploadStatus } from "@/components/uploads/upload-model";
import { useUpdateBrainstormItem } from "@/hooks/useBrainstorm";
import { useUpload } from "@/hooks/useUploads";
import { errorMessage, mediaUrl } from "@/lib/api";
import { BrainstormComments } from "./BrainstormComments";
import {
  itemHeading,
  KIND_LABEL,
  namedHeading,
  previewByline,
  safeLinkHref,
  youtubeFrameSrc,
} from "./brainstorm-model";

/*
 * One card of the board: what was saved, its preview, and what the team can do with it (choose it
 * for a brief, pin, edit the words, put it away, talk about it). A link's preview is plain text and
 * a thumbnail; the only thing that ever plays is a YouTube link, in a youtube-nocookie.com frame.
 */

export function BrainstormCard({
  item,
  selected,
  onToggleSelect,
  showClient,
  canWrite,
  onBrief,
}: {
  item: BrainstormItemDto;
  selected: boolean;
  onToggleSelect: () => void;
  /** Turns this idea alone into a brief for its client; absent for those who can't brief. */
  onBrief?: () => void;
  /** The board shows every client's cards, so each says whose it is. */
  showClient: boolean;
  canWrite: boolean;
}) {
  const update = useUpdateBrainstormItem();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const archived = item.archivedAt !== null;

  const change = (body: { pinned?: boolean; archived?: boolean }) =>
    update.mutate(
      { id: item.id, clientId: item.client.id, ...body },
      {
        onSuccess: () => {
          // A put-away card leaves the board: say where it went and how to get it back.
          if (body.archived === true) {
            toast.success(
              t("Put away"),
              t("Choose “Show put-away ideas” to see it and bring it back."),
            );
          } else if (body.archived === false) {
            toast.success(t("Brought back"));
          }
        },
      },
    );

  return (
    <li
      className={cx(
        "flex min-w-0 flex-col rounded-xl border bg-panel p-4",
        selected ? "border-paper/40" : "border-line",
        archived && "opacity-70",
      )}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Checkbox
          label={
            <span className="sr-only">
              {rich("Choose “{itemHeading}” for a brief", {
                itemHeading: <UserText>{itemHeading(item)}</UserText>,
              })}
            </span>
          }
          checked={selected}
          onChange={onToggleSelect}
        />
        <Badge tone="muted">{KIND_LABEL[item.kind]}</Badge>
        {item.pinned ? <Badge>{t("Pinned")}</Badge> : null}
        {archived ? <Badge tone="muted">{t("Put away")}</Badge> : null}
        {showClient ? (
          <span dir="auto" className="truncate text-xs text-steel text-app-start">
            {item.client.name}
          </span>
        ) : null}
      </div>

      {editing ? (
        <EditForm
          item={item}
          onDone={() => setEditing(false)}
          save={(fields, done) =>
            update.mutate({ id: item.id, clientId: item.client.id, ...fields }, { onSuccess: done })
          }
          saving={update.isPending}
          error={update.isError ? errorMessage(update.error) : null}
        />
      ) : (
        <Body item={item} />
      )}

      {update.isError && !editing ? (
        <FormAlert className="mt-3">{errorMessage(update.error)}</FormAlert>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-steel">
        <span dir="auto">{item.createdBy?.name ?? t("Someone on the team")}</span>
        <RelativeTime iso={item.createdAt} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {onBrief && !archived ? (
          <Button size="sm" variant="secondary" onClick={onBrief}>
            {t("Turn into a brief")}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={commenting}
          onClick={() => setCommenting((open) => !open)}
        >
          {item.commentCount > 0
            ? t("Comments ({commentCount})", { commentCount: item.commentCount })
            : t("Comment")}
        </Button>
        {canWrite ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={item.pinned}
              disabled={update.isPending}
              onClick={() => change({ pinned: !item.pinned })}
            >
              {item.pinned ? t("Unpin") : t("Pin")}
            </Button>
            <Button size="sm" variant="ghost" disabled={editing} onClick={() => setEditing(true)}>
              {t("Edit")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={update.isPending}
              onClick={() => change({ archived: !archived })}
            >
              {archived ? t("Bring back") : t("Put away")}
            </Button>
          </>
        ) : null}
      </div>

      {commenting ? <BrainstormComments item={item} canWrite={canWrite} /> : null}
    </li>
  );
}

function Body({ item }: { item: BrainstormItemDto }) {
  const name = namedHeading(item);
  const href = safeLinkHref(item.url);
  const byline = previewByline(item);
  // A note's text is its body; for the rest it is the team's words about the saved thing.
  const words = item.text.trim();

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {item.kind === "LINK" ? <LinkMedia item={item} heading={itemHeading(item)} /> : null}
      {item.kind === "IMAGE" && href ? (
        // eslint-disable-next-line @next/next/no-img-element -- the address is the team's own, shown as is
        <img
          src={href}
          alt={item.title || t("Saved image")}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="max-h-72 w-full rounded-lg bg-void object-cover"
        />
      ) : null}
      {item.kind === "VOICE" ? <VoiceBody item={item} /> : null}

      {name ? (
        <h3 dir="auto" className="break-words text-sm font-medium text-paper">
          {name}
        </h3>
      ) : null}
      {item.kind === "LINK" && byline ? (
        <p className="text-xs text-steel">
          {item.embed ? (
            <>{byline}</>
          ) : (
            rich("{byline}. No preview came back for this link.", { byline })
          )}
        </p>
      ) : null}
      {words ? (
        <p
          dir="auto"
          className="whitespace-pre-wrap break-words text-sm leading-relaxed text-paper/85"
        >
          {words}
        </p>
      ) : null}
      {item.kind === "LINK" && href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="w-fit max-w-full truncate text-xs text-steel underline-offset-2 hover:text-paper hover:underline"
        >
          {rich("Open on {brainstormLinkHost}", {
            brainstormLinkHost: brainstormLinkHost(href) ?? t("the site"),
          })}
        </a>
      ) : null}
    </div>
  );
}

/** A link's picture: its thumbnail (with a play button for YouTube), or the player itself. */
function LinkMedia({ item, heading }: { item: BrainstormItemDto; heading: string }) {
  const [playing, setPlaying] = useState(false);
  const frame = youtubeFrameSrc(item);
  const thumbnail = item.embed?.thumbnailUrl ?? null;

  if (frame && playing) {
    return (
      <iframe
        src={`${frame}?autoplay=1&rel=0`}
        title={heading}
        allow={t("autoplay; encrypted-media; picture-in-picture; fullscreen")}
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video w-full rounded-lg bg-void"
      />
    );
  }
  if (thumbnail) {
    return (
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element -- the provider's own thumbnail, never fetched by the server */}
        <img
          src={thumbnail}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="aspect-video w-full rounded-lg bg-void object-cover"
        />
        {frame ? (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            aria-label={t("Play “{heading}”", { heading })}
            className="absolute inset-0 flex items-center justify-center rounded-lg bg-void/30 text-sm font-medium text-paper transition-colors duration-200 hover:bg-void/50"
          >
            <span className="rounded-full border border-paper/40 bg-void/70 px-4 py-1.5">
              {t("Play")}
            </span>
          </button>
        ) : null}
      </div>
    );
  }
  return frame ? (
    <Button size="sm" variant="secondary" className="w-fit" onClick={() => setPlaying(true)}>
      {t("Play video")}
    </Button>
  ) : null;
}

function VoiceBody({ item }: { item: BrainstormItemDto }) {
  const upload = useUpload(item.uploadId, item.client.id);
  const data = upload.data;
  if (upload.isError) {
    return <p className="text-xs text-red-300">{errorMessage(upload.error)}</p>;
  }
  if (!data) return <p className="text-xs text-steel">{t("Loading the recording…")}</p>;
  return (
    <div className="flex flex-col gap-2">
      {data.status === "READY" && mediaUrl(data.url) ? (
        <MediaPlayer kind="audio" noun="recording" src={mediaUrl(data.url) ?? ""} />
      ) : (
        <p className="text-xs text-steel">{uploadStatus(data).label}</p>
      )}
      <p className="text-xs tabular-nums text-steel">
        {data.durationSec ? `${formatClock(data.durationSec * 1000)} · ` : ""}
        {data.transcript?.status === "READY"
          ? t("Transcript ready")
          : data.transcript?.status === "FAILED"
            ? t("The transcript failed")
            : t("Writing out what was said…")}
      </p>
      {data.transcript?.status === "READY" && data.transcript.snippet ? (
        <p dir="auto" className="break-words text-sm leading-relaxed text-paper/85">
          {data.transcript.snippet}
        </p>
      ) : null}
      <SampleTranscriptNote transcript={data.transcript} />
    </div>
  );
}

function EditForm({
  item,
  onDone,
  save,
  saving,
  error,
}: {
  item: BrainstormItemDto;
  onDone: () => void;
  save: (fields: { title: string; text: string }, done: () => void) => void;
  saving: boolean;
  error: string | null;
}) {
  const [title, setTitle] = useState(item.title);
  const [text, setText] = useState(item.text);
  const empty = item.kind === "NOTE" && text.trim() === "";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!empty) save({ title, text }, onDone);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Input
        label={t("Title")}
        dir="auto"
        value={title}
        maxLength={BRAINSTORM_TITLE_MAX_LENGTH}
        onChange={(event) => setTitle(event.target.value)}
      />
      <Textarea
        label={item.kind === "NOTE" ? t("Note") : t("Your words about it")}
        dir="auto"
        value={text}
        maxLength={BRAINSTORM_TEXT_MAX_LENGTH}
        rows={4}
        error={empty ? t("A note needs some text.") : undefined}
        onChange={(event) => setText(event.target.value)}
      />
      {error ? <FormAlert>{error}</FormAlert> : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="primary" loading={saving} disabled={empty}>
          {t("Save")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          {t("Cancel")}
        </Button>
      </div>
    </form>
  );
}
