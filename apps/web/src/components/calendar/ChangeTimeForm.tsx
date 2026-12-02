"use client";

import { t } from "@/i18n";
import type { ScheduleProposalDto } from "@enmo/shared";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import type { ChangeScheduleMutation } from "@/hooks/useSchedulePlan";
import { errorMessage } from "@/lib/api";
import { changeError, sameTime } from "./plan-model";
import { zoneName } from "@/lib/zone-name";

/*
 * "Change time" for a suggested publishing time (milestone 7): a day and an hour in the client's
 * own zone, and an optional note saying why, kept with the new version. Saving makes a new version
 * of the suggestion, still waiting for approval; it schedules nothing. A refusal shows the
 * server's words as they come. Opening it puts the focus on its first field; whoever opened it
 * puts the focus back on its "Change time" once it closes. The save (`change`) belongs to a screen
 * that stays (the plan, the calendar), so its answer arrives even if the form is gone by then (its
 * row left the list, its dialog closed): a success still reaches `onSaved`, and a refusal the form
 * can no longer show goes to `onRefusedUnseen`.
 */

export function ChangeTimeForm({
  change,
  proposalId,
  date: initialDate,
  time: initialTime,
  timezone,
  onSaved,
  onRefusedUnseen,
  onCancel,
}: {
  /** useChangeSchedule(), held by the screen; reset it when a form opens. */
  change: ChangeScheduleMutation;
  proposalId: string;
  /** The suggestion's own day and time, in `timezone`. */
  date: string;
  time: string;
  timezone: string;
  onSaved: (proposal: ScheduleProposalDto) => void;
  /** The save was refused after this form was gone: say it somewhere that is still on screen. */
  onRefusedUnseen: (error: unknown) => void;
  onCancel: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  // Whether this form is still on screen to show a refusal itself.
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    form.current?.querySelector<HTMLInputElement>("input")?.focus();
    return () => {
      shown.current = false;
    };
  }, []);
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const invalid = changeError(date, time);
  const unchanged = sameTime({ localDate: initialDate, localTime: initialTime }, date, time);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTried(true);
    if (invalid || unchanged || change.isPending) return;
    const trimmed = note.trim();
    change.mutate(
      { id: proposalId, date, time, ...(trimmed ? { note: trimmed } : {}) },
      {
        onSuccess: onSaved,
        onError: (error) => {
          if (!shown.current) onRefusedUnseen(error);
        },
      },
    );
  }

  return (
    <form
      ref={form}
      onSubmit={submit}
      noValidate
      aria-label={t("Change the time")}
      className="flex flex-col gap-3 rounded-xl border border-line bg-raised/50 p-3"
    >
      <div className="flex flex-wrap items-end gap-2">
        <Input
          label={t("Day")}
          type="date"
          value={date}
          required
          onChange={(event) => setDate(event.target.value)}
          className="w-44"
        />
        <Input
          label={t("Time ({timezone})", { timezone: zoneName(timezone) })}
          type="time"
          value={time}
          required
          step={60}
          onChange={(event) => setTime(event.target.value.slice(0, 5))}
          className="w-36"
        />
      </div>
      <Input
        label={t("Why (optional)")}
        value={note}
        maxLength={300}
        onChange={(event) => setNote(event.target.value)}
        placeholder={t("The client's opening hours")}
        hint={t("Kept with the new version.")}
      />
      {tried && invalid ? <FormAlert>{invalid}</FormAlert> : null}
      {change.isError ? <FormAlert>{errorMessage(change.error)}</FormAlert> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={change.isPending}>
          {t("Cancel")}
        </Button>
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          loading={change.isPending}
          disabled={unchanged}
        >
          {t("Save as a new version")}
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-steel">
        {t("The new time waits for approval like the first one: nothing is scheduled yet.")}
      </p>
    </form>
  );
}
