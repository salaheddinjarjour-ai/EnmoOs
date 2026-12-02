"use client";

import { rich, t } from "@/i18n";
import { VERBATIM_TEXT_MAX_LENGTH } from "@enmo/shared";
import Link from "next/link";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Textarea } from "@/components/ui/Textarea";
import { errorMessage } from "@/lib/api";

/*
 * Regenerate (MASTER_PLAN §03 The Vault): the Visual Director gets the take's original context back
 * (its shot, the post's copy and the brand) plus the note, which is sent exactly as typed, never
 * trimmed. A blank note sends none, and the Director re-rolls the shot. The note lives with the
 * drawer, so it survives the stage switching to the new version (and comes back on a refusal).
 * On a version brought in from Design it says what Regenerate does there: a fresh take of the shot
 * by the Visual Director, never a change to the design, which is changed in Design and brought in
 * again.
 */

export function RegenerateForm({
  note,
  onNoteChange,
  blockedReason,
  pending,
  error,
  onSubmit,
  designHref = null,
}: {
  note: string;
  onNoteChange: (note: string) => void;
  /** Set on a version brought in from Design: the client's Design workspace. */
  designHref?: string | null;
  /** Why a Regenerate can't start right now (a take of the shot is still rendering). */
  blockedReason: string | null;
  pending: boolean;
  error: unknown;
  onSubmit: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pending && blockedReason === null) onSubmit();
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {designHref ? (
        <p className="text-sm leading-relaxed text-steel">
          {rich(
            "This version was made in Design. Regenerate asks the Visual Director for a fresh take of the shot from its plan; it doesn't change the design. To change the design itself, change it in <link>Design</link> and bring it in again.",
            {
              link: (text) => (
                <Link
                  href={designHref}
                  className="text-paper underline underline-offset-4 transition-colors duration-200 hover:text-enmo"
                >
                  {text}
                </Link>
              ),
            },
          )}
        </p>
      ) : (
        <p className="text-sm leading-relaxed text-steel">
          {t(
            "Say what to change. The Visual Director gets this take's shot, the post's copy and the brand back, and renders the next version here. Posts keep the current take until the new one passes review.",
          )}
        </p>
      )}
      <Textarea
        label={t("Instruction (optional)")}
        value={note}
        onChange={(event) => onNoteChange(event.target.value)}
        rows={3}
        maxLength={VERBATIM_TEXT_MAX_LENGTH}
        showCount
        placeholder={t("Warmer light, and bring the glass closer to camera.")}
        hint={t("Sent verbatim. Leave it empty to let the Visual Director re-roll the shot.")}
        disabled={pending}
      />
      {error ? <FormAlert>{errorMessage(error)}</FormAlert> : null}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {blockedReason && !pending ? (
          <p className="me-auto text-xs text-steel">{blockedReason}</p>
        ) : null}
        <Button type="submit" variant="primary" loading={pending} disabled={blockedReason !== null}>
          {t("Regenerate")}
        </Button>
      </div>
    </form>
  );
}
