"use client";

import { isArabic, t } from "@/i18n";
import { CHAT_MESSAGE_MAX_LENGTH } from "@enmo/shared";
import { useId, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FieldError } from "@/components/ui/Field";

/*
 * The Claude-style input shared by the thread composer, the clarify reply and the new-brief form:
 * Enter sends, Shift+Enter breaks the line, and the text is sent exactly as typed (the API trims
 * brief turns itself; plan feedback must stay verbatim). On a phone's keyboard there is no Shift+Enter,
 * so Enter breaks the line and the button sends.
 */

/** Typing on glass: the device's main input is a finger. */
const onTouchKeyboard = () => window.matchMedia("(hover: none) and (pointer: coarse)").matches;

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
  /** What the field starts with; change the component's key to start over. */
  initialText?: string;
  /**
   * Text to add after what is already typed (a voice note's transcript). Each new `key` adds its
   * text once; the same key again does nothing.
   */
  insert?: { key: string; text: string } | null;
}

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
  initialText = "",
  insert = null,
}: MessageFieldProps) {
  const id = useId();
  const [text, setText] = useState(initialText);
  const [insertedKey, setInsertedKey] = useState<string | null>(null);
  const blank = text.trim().length === 0;
  const inline = !toolbar && labelHidden && submitLabel.length <= 6;

  // A new insert joins the typed text (React's way of reacting to a changed prop during render).
  if (insert && insert.key !== insertedKey) {
    setInsertedKey(insert.key);
    setText(text.trim() ? `${text.trimEnd()}\n\n${insert.text}` : insert.text);
  }

  async function send() {
    if (blank || disabled || pending) return;
    if (await onSubmit(text)) setText("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    if (onTouchKeyboard()) return;
    event.preventDefault();
    void send();
  }

  function onFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send();
  }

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
        id={id}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        rows={rows}
        // In Arabic an English message still reads left to right as it is typed; an empty field
        // keeps the page's direction, for its placeholder.
        dir={isArabic() && text ? "auto" : undefined}
        maxLength={CHAT_MESSAGE_MAX_LENGTH}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : `${id}-hint`}
        className="field-sizing-content max-h-72 min-h-12 w-full resize-none max-sm:max-h-40 max-sm:py-1 bg-transparent px-1 text-[15px] leading-relaxed text-paper placeholder:text-steel focus-visible:outline-none disabled:cursor-not-allowed disabled:text-steel disabled:placeholder:text-steel"
      />
      {error ? (
        <div className={cx(inline && "max-sm:order-last max-sm:col-span-2")}>
          <FieldError id={`${id}-error`}>{error}</FieldError>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className={cx(
            "flex min-w-0 flex-1 flex-wrap items-center gap-3",
            inline && "max-sm:hidden",
          )}
        >
          {toolbar}
          <span id={`${id}-hint`} className="text-xs font-medium text-steel">
            <span className="pointer-coarse:hidden">
              {t("Enter to send · Shift+Enter for a new line")}
            </span>
          </span>
        </div>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          loading={pending}
          disabled={disabled || blank}
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
