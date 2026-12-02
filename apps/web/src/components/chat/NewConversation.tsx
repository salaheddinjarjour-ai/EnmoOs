"use client";

import { rich, t, tMessage } from "@/i18n";
import type { ClientListItem, CreationIntent, IntentQuestion } from "@enmo/shared";
import { INTENT_LABEL } from "@/i18n/shared";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { FormAlert } from "@/components/ui/Field";
import { VoiceNoteButton } from "@/components/uploads/VoiceNoteButton";
import { useStartConversation } from "@/hooks/useConversations";
import { errorMessage } from "@/lib/api";
import {
  composerPlaceholder,
  conversationHref,
  isLogoRequest,
  startBody,
  STARTERS,
  starterLine,
} from "./conversation-model";
import { MessageField } from "./MessageField";

/*
 * The start of a conversation for one client: three starters (an image now, a campaign with a
 * plan first, a question) and the composer. A chosen starter decides what the next message does;
 * with none chosen the words decide, and when they could mean an image or a campaign the API
 * creates nothing and sends one question back. It is shown under the composer with its answers as
 * buttons, the typed text stays where it is, and the answer sends the same message again.
 */

/** The composer's name, for assistive tech and the browser tests. */
export const NEW_CONVERSATION_LABEL = t("What do you need?");

interface Asked {
  clientId: string;
  /** The message the question is about, as it was sent. */
  message: string;
  ask: IntentQuestion;
}

export function NewConversation({
  client,
  initialIntent,
  initialText,
  insert,
  autoFocus,
}: {
  client: Pick<ClientListItem, "id" | "name">;
  /** The starter chosen on arrival (Home's "Start a campaign", a brief handed over). */
  initialIntent: CreationIntent | null;
  /** Text another screen handed over (Brainstorm, a transcript), ready to edit before sending. */
  initialText?: string;
  /** A starter's opening words, added once. */
  insert?: { key: string; text: string } | null;
  autoFocus?: boolean;
}) {
  const router = useRouter();
  const start = useStartConversation();
  const id = useId();
  const [intent, setIntent] = useState<CreationIntent | null>(initialIntent);
  const [voiceNote, setVoiceNote] = useState<{ key: string; text: string } | null>(null);
  const [question, setQuestion] = useState<Asked | null>(null);
  // Where the last send came from, so its error shows next to the control that was used.
  const [sentFrom, setSentFrom] = useState<"composer" | "question">("composer");
  // A question asked about one client's message is not an offer for another client.
  const asked = question?.clientId === client.id ? question : null;
  // The question arrives under the composer, which on a phone can be below the window's edge.
  const questionBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (asked) questionBox.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [asked]);

  async function send(
    message: string,
    chosen: CreationIntent | null,
    from: "composer" | "question",
  ): Promise<boolean> {
    setSentFrom(from);
    if (from === "composer") setQuestion(null);
    // A logo isn't a picture or a post: it has its own short page, wherever it is asked for.
    if (isLogoRequest(message, chosen)) {
      router.push(`/logo?text=${encodeURIComponent(message)}`);
      return true;
    }
    try {
      const started = await start.mutateAsync(startBody(client.id, message, chosen));
      if (started.conversation) {
        router.push(conversationHref(started.conversation));
        return true;
      }
      if (started.ask) setQuestion({ clientId: client.id, message, ask: started.ask });
      // Nothing was created: the text stays in the field.
      return false;
    } catch {
      return false;
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-labelledby={`${id}-starters`} className="flex flex-col gap-2">
        <p id={`${id}-starters`} className="sr-only">
          {t("Ways to start")}
        </p>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {STARTERS.map((starter) => {
            const pressed = intent === starter.intent;
            return (
              <li
                key={starter.intent}
                className={cx(
                  // The whole card presses the button (its ::after covers the card); the button's
                  // name is its own words, and the note under it is its description.
                  "relative flex h-full min-h-16 min-w-0 flex-col items-start gap-1 rounded-xl border px-4 py-3 text-start transition duration-200 ease-enmo has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-enmo",
                  pressed
                    ? "border-enmo bg-enmo-soft"
                    : "border-dashed border-line-strong bg-panel hover:border-paper/25 hover:bg-raised",
                )}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-pressed={pressed}
                    aria-describedby={`${id}-starter-${starter.intent}-note`}
                    onClick={() => setIntent(pressed ? null : starter.intent)}
                    className="text-start text-sm font-semibold text-paper outline-none after:absolute after:inset-0 after:rounded-xl after:content-['']"
                  >
                    {starter.label}
                  </button>
                  {pressed ? (
                    <span aria-hidden className="shrink-0 text-xs font-semibold text-enmo">
                      {t("✓ Chosen")}
                    </span>
                  ) : null}
                </span>
                <span id={`${id}-starter-${starter.intent}-note`} className="text-xs text-steel">
                  {starter.note}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="px-1 text-xs leading-relaxed text-steel">{starterLine(intent)}</p>
      </div>

      <MessageField
        label={NEW_CONVERSATION_LABEL}
        labelHidden
        placeholder={composerPlaceholder(intent, client.name)}
        submitLabel={t("Send")}
        pending={start.isPending}
        error={start.isError && sentFrom === "composer" ? errorMessage(start.error) : null}
        onSubmit={(text) => send(text, intent, "composer")}
        rows={3}
        autoFocus={autoFocus}
        initialText={initialText}
        insert={voiceNote ?? insert}
        toolbar={
          <VoiceNoteButton
            clientId={client.id}
            onUse={(text) => setVoiceNote({ key: `${Date.now()}`, text })}
          />
        }
        className="w-full text-start"
      />

      {/* Always in the page, so the question is read out when it arrives. */}
      <div role="status" aria-live="polite">
        {asked ? (
          <div
            ref={questionBox}
            role="group"
            aria-labelledby={`${id}-asked`}
            className="flex scroll-mb-6 flex-col gap-3 rounded-2xl border border-line-strong bg-raised px-4 py-4"
          >
            <div className="flex flex-col gap-1">
              <p id={`${id}-asked`} className="text-sm font-semibold text-paper">
                {tMessage(asked.ask.question)}
              </p>
              <p dir="auto" className="line-clamp-3 text-xs leading-relaxed break-words text-steel">
                {rich("You wrote: “{message}”", { message: asked.message.trim() })}
              </p>
              <p className="text-xs leading-relaxed text-steel">
                {t("Nothing has been made yet.")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {asked.ask.options.map((option) => (
                <Button
                  key={option}
                  disabled={start.isPending}
                  onClick={() => void send(asked.message, option, "question")}
                >
                  {INTENT_LABEL[option]}
                </Button>
              ))}
            </div>
            {start.isError && sentFrom === "question" ? (
              <FormAlert>{errorMessage(start.error)}</FormAlert>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
