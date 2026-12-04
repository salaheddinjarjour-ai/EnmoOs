"use client";

import { rich, t } from "@/i18n";
import { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { Tabs } from "@/components/ui/Tabs";
import { useCompact } from "@/lib/use-compact";

/*
 * Help, from the foot of the right rail (on a phone, from the bottom bar's More) and from the message
 * box of a new conversation. Two pages: how work moves through ENMO OS, in four steps and plain words,
 * and how to write a request so the first result is the right one, with the same request said vaguely
 * and clearly. It describes the product, so it is the same on every screen.
 */

export type HelpTopic = "app" | "requests";

const STEPS: readonly { title: string; body: string }[] = [
  {
    title: t("Say what you want in Brief"),
    body: t(
      "Pick the client, then type it the way you would tell a colleague. A campaign comes back as a plan to read first.",
    ),
  },
  {
    title: t("Read the plan"),
    body: t(
      "It lists what will be made, for which platforms and in what order. Ask for a change in the same chat and you get a new version to read.",
    ),
  },
  {
    title: t("Review each piece in EnmoLab"),
    body: t(
      "Every image, video and post is there. Ask for a change under the piece itself; it updates in place and keeps its older versions.",
    ),
  },
  {
    title: t("Approve, then publish"),
    body: t(
      "Approving a piece says it is ready. Posting it is a separate step on the Calendar, and Results show how it did.",
    ),
  },
];

const TIPS: readonly { title: string; body: string }[] = [
  {
    title: t("Write the way you talk"),
    body: t(
      "Any dialect, English words in between, even typing mistakes. What counts is what you want, not how you spell it.",
    ),
  },
  {
    title: t("Start with what you want made"),
    body: t(
      "A picture is made at once. A reel, a post or a carousel is planned first: a small plan starts by itself, a bigger one waits for your approval. When you want movement say “reel” or “video”: a picture never moves.",
    ),
  },
  {
    title: t("Name the product and what must appear"),
    body: t(
      "The product, the price or the offer, the phone number, the branch. Words to be written on the picture go between quotation marks.",
    ),
  },
  {
    title: t("Say where and when it is posted"),
    body: t(
      "Instagram or TikTok, on Thursday or next week. The client's voice, colours and logo are already known: there is no need to repeat them.",
    ),
  },
  {
    title: t("For a change, say only what changes"),
    body: t("Everything you don't mention stays as it is."),
  },
];

/** The same request twice; in Arabic each pair is in another dialect, as people here write. */
const PAIRS: readonly { vague: string; clear: string; why: string }[] = [
  {
    vague: t("I want a reel for the rolls"),
    clear: t(
      "I want a 15-second reel about the clear PET rolls. Show the four finishes and end with the WhatsApp number. For Instagram, on Thursday.",
    ),
    why: t("It says which rolls, what must be seen, how it ends and when it is posted."),
  },
  {
    vague: t("I need a nice coffee picture"),
    clear: t(
      "I need a picture of an iced latte in a glass on a wooden table, morning light, vertical for a story.",
    ),
    why: t("The picture is made from these words: the place, the light and the shape."),
  },
  {
    vague: t("I don't like it"),
    clear: t("The same picture, but closer to the glass and with a beige background."),
    why: t("It says what to change, so the rest is kept."),
  },
  {
    vague: t("Post something about the offer"),
    clear: t(
      "A four-slide carousel about Friday's offer: 20% off the boxes until the 15th. The last slide says “Order now”.",
    ),
    why: t("The offer, its last day and the words on the slide are all there. Nothing is guessed."),
  },
];

export function HelpDialog({
  open,
  onClose,
  about = "app",
}: {
  open: boolean;
  onClose: () => void;
  /** The page it opens on. */
  about?: HelpTopic;
}) {
  const [topic, setTopic] = useState<HelpTopic>(about);
  const requests = topic === "requests";
  return (
    <Dialog
      open={open}
      onClose={() => {
        onClose();
        setTopic(about);
      }}
      size="md"
      title={requests ? t("How to write a clear request") : t("How ENMO OS works")}
      description={
        requests
          ? t("The clearer the request, the closer the first result.")
          : t("Four steps, from an idea to a published post.")
      }
    >
      <Tabs
        label={t("Help")}
        value={topic}
        onValueChange={(id) => setTopic(id as HelpTopic)}
        items={[
          { id: "app", label: t("The steps"), content: <AppHelp /> },
          { id: "requests", label: t("Writing a request"), content: <RequestHelp /> },
        ]}
      />
    </Dialog>
  );
}

function AppHelp() {
  const compact = useCompact();
  return (
    <>
      <ol className="flex flex-col gap-4">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex gap-3.5">
            <span
              aria-hidden
              className="grid size-7 flex-none place-items-center rounded-full bg-enmo-soft text-xs font-semibold tabular-nums text-enmo"
            >
              {index + 1}
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="text-sm font-semibold text-paper">{step.title}</h3>
              <p className="text-sm leading-relaxed text-steel">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-sm leading-relaxed text-steel">
        {compact ? (
          <>
            {t(
              "The bar at the bottom has the main places, and More has the rest. The tabs under the client's name change with the place you are in.",
            )}
          </>
        ) : (
          <>
            {rich(
              "The tabs across the top are the main places. The tools on the right change with the place you are in. For the keyboard shortcuts, close this and press {kbd}.",
              { kbd: <kbd className="rounded border border-line-strong px-1 text-xs">?</kbd> },
            )}
          </>
        )}
      </p>
    </>
  );
}

function RequestHelp() {
  return (
    <div className="flex flex-col gap-6">
      <ul className="flex flex-col gap-3.5">
        {TIPS.map((tip) => (
          <li key={tip.title} className="flex flex-col gap-0.5">
            <h3 className="text-sm font-semibold text-paper">{tip.title}</h3>
            <p className="text-sm leading-relaxed text-steel">{tip.body}</p>
          </li>
        ))}
      </ul>
      <section aria-labelledby="vague-and-clear" className="flex flex-col gap-3">
        <h3 id="vague-and-clear" className="text-sm font-semibold text-paper">
          {t("The same request, vague and clear")}
        </h3>
        <ul className="flex flex-col gap-3">
          {PAIRS.map((pair) => (
            <li
              key={pair.vague}
              className="flex flex-col gap-3 rounded-xl border border-line bg-raised px-4 py-3.5"
            >
              <Said label={t("Vague##request")} text={pair.vague} />
              <Said label={t("Clear##request")} text={pair.clear} clear />
              <p className="text-xs leading-relaxed text-steel">{pair.why}</p>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-sm leading-relaxed text-steel">
        {t(
          "In a hurry? Write it roughly and press “Improve the request” under the message box. You get a clear version to read and change before you send it.",
        )}
      </p>
    </div>
  );
}

function Said({ label, text, clear = false }: { label: string; text: string; clear?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span
        className={clear ? "text-xs font-semibold text-enmo" : "text-xs font-medium text-steel"}
      >
        {label}
      </span>
      <p className={clear ? "text-sm leading-relaxed text-paper" : "text-sm text-steel"}>{text}</p>
    </div>
  );
}
