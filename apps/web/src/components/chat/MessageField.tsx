"use client";

import { isArabic, t } from "@/i18n";
import { CHAT_MESSAGE_MAX_LENGTH, type CreationIntent } from "@enmo/shared";
import {
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FieldError } from "@/components/ui/Field";
import { useImproveRequest } from "@/hooks/useConversations";
import { errorMessage } from "@/lib/api";
import { finishedRequest, nextOpenLine, withQuestion, type Typed } from "./request-model";

/*
 * The Claude-style input shared by the thread composer, the clarify reply and the new-brief form:
 * Enter sends, Shift+Enter breaks the line, and the text is sent exactly as typed (the API trims
 * brief turns itself; plan feedback must stay verbatim). On a phone's keyboard there is no Shift+Enter,
 * so Enter breaks the line and the button sends.
 *
 * Where a request is written (`improve`), the box also helps with the writing: "Improve the request"
 * makes a rough note clear, to read and change before sending, and asks for what is missing; and
 * lines waiting to be filled in (request-model) take Enter to the next one and are left out if empty.
 */

/** Typing on glass: the device's main input is a finger. */
const onTouchKeyboard = () => window.matchMedia("(hover: none) and (pointer: coarse)").matches;

/** Puts text in the box and the cursor where typing goes on. */
export function typeInto(
  field: HTMLTextAreaElement | null,
  setText: (text: string) => void,
  { text, caret }: Typed,
): void {
  flushSync(() => setText(text));
  field?.focus();
  field?.setSelectionRange(caret, caret);
}

export interface MessageFieldProps {
  label: string;
  /** Keep the label for assistive tech only. */
  labelHidden?: boolean;
  placeholder?: string;
  submitLabel: string;
  disabled?: boolean;
  pending?: boolean;
  error?: string | null;
  /** Extra controls on the left of the send row (e.g. a client picker). */
  toolbar?: ReactNode;
  /** Resolves true when the text was accepted, which clears the field. */
  onSubmit: (text: string) => Promise<boolean>;
  rows?: number;
  autoFocus?: boolean;
  className?: string;
  /** The text, when the screen around the field also writes in it; else the field keeps its own. */
  value?: string;
  onValueChange?: (text: string) => void;
  fieldRef?: RefObject<HTMLTextAreaElement | null>;
  /** Offers "Improve the request" for this client's work. */
  improve?: { clientId: string; intent: CreationIntent | null } | null;
}

/** A request that was made clearer: what it was, and the questions not used yet. */
interface Improved {
  before: string;
  asked: readonly string[];
  left: readonly string[];
}

const NO_QUESTIONS: readonly string[] = [];

export function MessageField({
  label,
  labelHidden = false,
  placeholder,
  submitLabel,
  disabled = false,
  pending = false,
  error,
  toolbar,
  onSubmit,
  rows = 2,
  autoFocus,
  className,
  value,
  onValueChange,
  fieldRef,
  improve = null,
}: MessageFieldProps) {
  const id = useId();
  const [own, setOwn] = useState("");
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const field = fieldRef ?? ownRef;
  const text = value ?? own;
  const setText = onValueChange ?? setOwn;

  const improving = useImproveRequest();
  const [improved, setImproved] = useState<Improved | null>(null);
  const questions = improved?.asked ?? NO_QUESTIONS;
  const finished = improve ? finishedRequest(text, questions) : text;
  const blank = finished.trim().length === 0;
  const toFillIn = improve !== null && nextOpenLine(text, 0, questions, true) !== null;
  const inline = !toolbar && labelHidden && submitLabel.length <= 6;

  async function send() {
    if (blank || disabled || pending || improving.isPending) return;
    if (!(await onSubmit(finished))) return;
    setText("");
    setImproved(null);
    improving.reset();
  }

  async function makeClear() {
    if (!improve || blank) return;
    try {
      const { text: clear, missing } = await improving.mutateAsync({
        clientId: improve.clientId,
        text: finished,
        ...(improve.intent ? { intent: improve.intent } : {}),
      });
      setImproved({ before: text, asked: missing, left: missing });
      typeInto(field.current, setText, { text: clear, caret: clear.length });
    } catch {
      // The reason is shown under the box; what was typed is still in it.
    }
  }

  function undo() {
    if (!improved) return;
    setImproved(null);
    typeInto(field.current, setText, { text: improved.before, caret: improved.before.length });
  }

  function answer(question: string) {
    setImproved(
      (current) =>
        current && { ...current, left: current.left.filter((other) => other !== question) },
    );
    typeInto(field.current, setText, withQuestion(text, question));
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    const box = event.currentTarget;
    const next = improve ? nextOpenLine(text, box.selectionEnd, questions) : null;
    if (next !== null) {
      event.preventDefault();
      box.setSelectionRange(next, next);
      return;
    }
    if (onTouchKeyboard()) return;
    event.preventDefault();
    void send();
  }

  function onFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send();
  }

  // Under the words on a phone, where the button sits beside them.
  const below = cx(inline && "max-sm:order-last max-sm:col-span-2");
  const problem = error ?? (improving.isError ? errorMessage(improving.error) : null);

  return (
    <form
      onSubmit={onFormSubmit}
      className={cx(
        // Opaque even when disabled: the thread scrolls under the pinned composer.
        "flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3 transition duration-200 ease-enmo focus-within:border-paper/30 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-enmo",
        // With nothing but Send beside it, a phone gets one row: the words, then the button.
        inline &&
          "max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-end max-sm:p-2 max-sm:ps-3",
        className,
      )}
    >
      <label
        htmlFor={id}
        className={labelHidden ? "sr-only" : "px-1 text-xs font-medium text-steel"}
      >
        {label}
      </label>
      <textarea
        ref={field}
        id={id}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          // Cleared by hand: there is nothing left to go back from.
          if (!event.target.value) setImproved(null);
        }}
        onKeyDown={onKeyDown}
        rows={rows}
        // In Arabic an English message still reads left to right as it is typed; an empty field has
        // the page's direction, for its placeholder. It is said outright: left out, Chrome puts the
        // cursor on the wrong side once a message is sent.
        dir={isArabic() ? (text ? "auto" : "rtl") : undefined}
        maxLength={CHAT_MESSAGE_MAX_LENGTH}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={improving.isPending}
        aria-busy={improving.isPending || undefined}
        autoFocus={autoFocus}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-error` : `${id}-hint`}
        className="field-sizing-content max-h-72 min-h-12 w-full resize-none max-sm:max-h-40 max-sm:py-1 bg-transparent px-1 text-[15px] leading-relaxed text-paper placeholder:text-steel focus-visible:outline-none read-only:text-steel disabled:cursor-not-allowed disabled:text-steel disabled:placeholder:text-steel"
      />
      {problem ? (
        <div className={below}>
          <FieldError id={`${id}-error`}>{problem}</FieldError>
        </div>
      ) : null}
      {improve ? (
        // Always in the page, so the note is read out when it arrives.
        <div role="status" aria-live="polite" className={cx(below, !improved && "sr-only")}>
          {improved ? (
            <ImprovedNote questions={improved.left} onAnswer={answer} onUndo={undo} />
          ) : null}
        </div>
      ) : null}
      <div
        className={cx(
          "flex flex-wrap items-center justify-between gap-3",
          inline && "max-sm:contents",
        )}
      >
        <div
          className={cx(
            "flex min-w-0 flex-1 flex-wrap items-center gap-3",
            improve && !blank ? below : inline && "max-sm:hidden",
          )}
        >
          {toolbar}
          {improve ? (
            <Button
              size="sm"
              loading={improving.isPending}
              disabled={disabled || pending || blank}
              onClick={() => void makeClear()}
            >
              {improving.isPending ? t("Improving…") : t("Improve the request")}
            </Button>
          ) : null}
          <span id={`${id}-hint`} className="text-xs font-medium text-steel">
            {toFillIn ? (
              t("Lines you leave empty aren't sent.")
            ) : (
              <span className="pointer-coarse:hidden">
                {t("Enter to send · Shift+Enter for a new line")}
              </span>
            )}
          </span>
        </div>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          loading={pending}
          disabled={disabled || blank || improving.isPending}
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** What happened to the words, the way back, and what would still help. */
function ImprovedNote({
  questions,
  onAnswer,
  onUndo,
}: {
  questions: readonly string[];
  onAnswer: (question: string) => void;
  onUndo: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-enmo-soft px-3 py-2.5">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-relaxed text-paper">
        <span>{t("This is a clearer version. Read it and change what you like, then send.")}</span>
        <button
          type="button"
          onClick={onUndo}
          className="font-semibold underline underline-offset-4 pointer-coarse:py-2"
        >
          {t("Back to my words")}
        </button>
      </p>
      {questions.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-steel">
            {t("It would help to add. Press one to answer it:")}
          </p>
          <ul className="flex flex-wrap gap-2">
            {questions.map((question) => (
              <li key={question} className="max-w-full">
                <button
                  type="button"
                  dir="auto"
                  onClick={() => onAnswer(question)}
                  className="max-w-full rounded-xl border border-line-strong bg-panel px-3 py-1.5 text-start text-xs leading-relaxed font-medium text-paper transition duration-200 ease-enmo hover:border-paper/25 hover:bg-raised pointer-coarse:py-2.5"
                >
                  {question}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
