"use client";

import { Dialog } from "@/components/ui/Dialog";
import { useCompact } from "@/lib/use-compact";

/*
 * Help, from the foot of the right rail (on a phone, from the bottom bar's More): how work moves through ENMO OS, in four steps and plain
 * words, and where each step happens. It describes the product, so it is the same on every screen.
 */

const STEPS: readonly { title: string; body: string }[] = [
  {
    title: "Say what you want in Brief",
    body: "Pick the client, then type it the way you would tell a colleague. A campaign comes back as a plan to read first.",
  },
  {
    title: "Read the plan",
    body: "It lists what will be made, for which platforms and in what order. Ask for a change in the same chat and you get a new version to read.",
  },
  {
    title: "Review each piece in EnmoLab",
    body: "Every image, video and post is there. Ask for a change under the piece itself; it updates in place and keeps its older versions.",
  },
  {
    title: "Approve, then publish",
    body: "Approving a piece says it is ready. Posting it is a separate step on the Calendar, and Results show how it did.",
  },
];

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const compact = useCompact();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title="How ENMO OS works"
      description="Four steps, from an idea to a published post."
    >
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
            The bar at the bottom has the main places, and More has the rest. The tabs under the
            client&apos;s name change with the place you are in.
          </>
        ) : (
          <>
            The tabs across the top are the main places. The tools on the right change with the
            place you are in. For the keyboard shortcuts, close this and press{" "}
            <kbd className="rounded border border-line-strong px-1 text-xs">?</kbd>.
          </>
        )}
      </p>
    </Dialog>
  );
}
