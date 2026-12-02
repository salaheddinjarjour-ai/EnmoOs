"use client";

import { t } from "@/i18n";
import { VerbatimText, type FeedbackTarget, type PostDto } from "@enmo/shared";
import { useState } from "react";
import { agentsCanRevise } from "@/components/clips/clip-post-model";
import { ClientAnswerLine } from "@/components/review/ClientAnswerLine";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { Textarea } from "@/components/ui/Textarea";
import { formatDateTime } from "@/components/ui/time";
import { useToast } from "@/components/ui/Toast";
import { UserText } from "@/components/ui/UserText";
import { useDecide } from "@/hooks/useApprovals";
import { errorMessage } from "@/lib/api";
import { useRuntimeCapabilities } from "@/lib/capabilities";
import {
  composeFeedback,
  inferTarget,
  modeNotice,
  placeLabel,
  type PinnedNote,
  type StudioMode,
  type StudioPlace,
  type VersionEntry,
} from "./studio-model";

/*
 * Changes: the Studio's chat with the team. Notes pin to the picked place (a scene, a slide, the
 * image, the caption) and queue here; free text goes under them; "Send to the team" files them as
 * ONE change request (the same decision the Request changes dialog makes), so the agents revise
 * once. Who does the work is read off the pins and can be switched. Above the composer, what was
 * asked before and what the client answered. While the post can't take a request (the agents are
 * on it, it is approved, it went out) the panel says so and the composer waits.
 */

const TARGETS: ReadonlyArray<{ value: FeedbackTarget; label: string; hint: string }> = [
  { value: "COPY", label: t("Words"), hint: t("The Copywriter redrafts.") },
  { value: "VISUAL", label: t("Visuals"), hint: t("The Visual Director reshoots.") },
  { value: "BOTH", label: t("Both"), hint: t("Words first, then new visuals.") },
];

export function ChangesPanel({
  post,
  mode,
  selected,
  asked,
  notes,
  onNotesChange,
}: {
  post: PostDto;
  mode: StudioMode;
  selected: StudioPlace;
  /** Earlier requests, newest first (the version log's "asked" entries). */
  asked: readonly VersionEntry[];
  notes: readonly PinnedNote[];
  onNotesChange: (notes: PinnedNote[]) => void;
}) {
  const toast = useToast();
  const decide = useDecide();
  const runtime = useRuntimeCapabilities();
  const visualsEnabled = runtime.data?.pipelineActions.includes("direct") ?? false;
  const [noteText, setNoteText] = useState("");
  const [text, setText] = useState("");
  const [target, setTarget] = useState<FeedbackTarget | null>(null);
  const [error, setError] = useState<string | null>(null);

  const revisable = agentsCanRevise(post);
  const canSend = mode.kind === "review" && revisable && post.currentApproval !== null;
  const notice = canSend ? null : modeNotice(mode, revisable);
  const chosen = target ?? inferTarget(notes);
  const feedback = composeFeedback(notes, text);

  function pin() {
    if (noteText.trim().length === 0) return;
    onNotesChange([
      ...notes,
      { id: `${Date.now()}-${notes.length}`, place: selected, text: noteText.trim() },
    ]);
    setNoteText("");
  }

  function send() {
    const requestId = post.currentApproval?.id;
    if (!requestId || !canSend) return;
    if (!VerbatimText.safeParse(feedback).success) {
      setError(t("Pin a note, or say what should change."));
      return;
    }
    setError(null);
    decide.mutate(
      { requestId, postId: post.id, decision: "REQUEST_CHANGES", feedback, target: chosen },
      {
        onSuccess: () => {
          toast.success(
            t("Changes requested on {ref}", { ref: post.ref }),
            t(
              "The team has your notes, word for word. The canvas updates here as the new version lands.",
            ),
          );
          onNotesChange([]);
          setText("");
          setTarget(null);
        },
        onError: (caught) => setError(errorMessage(caught)),
      },
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section aria-label={t("Asked so far")} className="flex flex-col gap-3">
        <ClientAnswerLine review={post.clientReview} />
        {asked.length === 0 ? (
          <p className="text-sm leading-relaxed text-steel">
            {t(
              "Nothing asked yet. Pick a place under the canvas, pin a note on it, and send your notes to the team in one go.",
            )}
          </p>
        ) : (
          <ol className="flex flex-col gap-3">
            {asked.slice(0, 4).map((entry) => (
              <li key={entry.id} className="flex flex-col gap-1">
                <p className="text-xs font-medium text-steel">
                  {entry.title} · {formatDateTime(entry.at)}
                </p>
                {entry.detail ? (
                  <blockquote
                    dir="auto"
                    className="border-s-2 border-paper/20 ps-3 text-sm whitespace-pre-wrap text-paper/85"
                  >
                    {entry.detail}
                  </blockquote>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-label={t("Notes")} className="flex flex-col gap-3">
        {notes.length > 0 ? (
          <ul aria-label={t("Pinned notes")} className="flex flex-col gap-2">
            {notes.map((note) => (
              <li
                key={note.id}
                className="flex items-start gap-2 rounded-lg border border-line bg-raised/60 px-3 py-2"
              >
                <span className="shrink-0 rounded-full bg-enmo-soft px-2 py-0.5 text-xs font-medium text-enmo">
                  {placeLabel(note.place)}
                </span>
                <span className="min-w-0 flex-1 text-sm leading-snug text-paper/90">
                  <UserText>{note.text}</UserText>
                </span>
                <button
                  type="button"
                  aria-label={t("Remove the note on {placeLabel}", {
                    placeLabel: placeLabel(note.place),
                  })}
                  onClick={() => onNotesChange(notes.filter((other) => other.id !== note.id))}
                  className="-me-1 rounded p-1 text-steel transition-colors duration-200 hover:text-paper"
                >
                  <svg
                    aria-hidden
                    viewBox="0 0 16 16"
                    className="size-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.5}
                    strokeLinecap="round"
                  >
                    <path d="m4 4 8 8M12 4l-8 8" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
          <Textarea
            label={t("Note on {placeLabel}", { placeLabel: placeLabel(selected) })}
            value={noteText}
            onChange={(event) => setNoteText(event.target.value)}
            rows={2}
            placeholder={
              selected.kind === "caption"
                ? t("Shorter, and lead with the offer.")
                : t("Slower push-in, warmer light, keep the roll in frame.")
            }
            hint={t("Pick another place under the canvas to pin a note there.")}
            disabled={decide.isPending}
          />
          <div className="flex justify-end">
            <Button size="sm" onClick={pin} disabled={noteText.trim().length === 0}>
              {t("Pin the note")}
            </Button>
          </div>
        </div>
      </section>

      <section aria-label={t("Send")} className="flex flex-col gap-4">
        <Textarea
          label={t("Anything else, in your own words")}
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={3}
          placeholder={t("Keep the ending as it is.")}
          disabled={decide.isPending}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-xs font-medium text-steel">{t("Who does the work")}</legend>
          <div role="group" className="grid grid-cols-3 gap-1.5">
            {TARGETS.map((option) => {
              const disabled = option.value !== "COPY" && !visualsEnabled;
              const active = chosen === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled}
                  title={option.hint}
                  onClick={() => setTarget(option.value)}
                  className={cx(
                    "h-8 rounded-full border text-sm pointer-coarse:h-11 font-medium transition-colors duration-200 ease-enmo disabled:opacity-40",
                    active
                      ? "border-paper/40 bg-paper/[0.06] text-paper"
                      : "border-line text-steel hover:text-paper",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-steel">
            {TARGETS.find((option) => option.value === chosen)?.hint}
          </p>
        </fieldset>
        {error ? <FormAlert>{error}</FormAlert> : null}
        {notice ? <p className="text-sm leading-relaxed text-steel">{notice}</p> : null}
        <div className="flex items-center justify-end gap-3">
          <Button
            variant="primary"
            onClick={send}
            loading={decide.isPending}
            disabled={!canSend || feedback.length === 0}
          >
            {t("Send to the team")}
          </Button>
        </div>
      </section>
    </div>
  );
}
