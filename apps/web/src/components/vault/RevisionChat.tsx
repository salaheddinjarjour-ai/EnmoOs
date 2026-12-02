import { t } from "@/i18n";
import { cx } from "@/components/ui/cx";
import { Name } from "@/components/ui/Name";
import { RelativeTime } from "@/components/ui/time";
import { UserText } from "@/components/ui/UserText";
import type { RevisionTurn } from "./vault-model";

/*
 * A take's revision chat (UI revision R16): each request on the right (a teammate's instruction
 * quoted word for word), the Visual Director's answer on the left. A version brought in from
 * Design is the teammate's own: their line names the file, and what came of it is said plainly,
 * with no Visual Director in it. The box for the next request is the drawer's RegenerateForm,
 * right under it.
 */

export function RevisionChat({ turns }: { turns: readonly RevisionTurn[] }) {
  if (turns.length === 0) {
    return (
      <p className="text-sm leading-relaxed text-steel">
        {t(
          "No revisions yet. Ask for a change below in your own words, and the Visual Director renders the next version right here.",
        )}
      </p>
    );
  }
  return (
    <ol aria-label={t("Revision chat")} className="flex flex-col gap-4">
      {turns.map((turn) => (
        <li key={turn.id} className="flex flex-col gap-1.5">
          <div className="ms-10 flex flex-col items-end gap-1 self-end">
            <span className="text-xs text-steel">
              <Name>{turn.who}</Name> · <RelativeTime iso={turn.at} />
            </span>
            <p
              className={cx(
                "rounded-2xl rounded-se-md px-3.5 py-2 text-sm leading-snug whitespace-pre-wrap",
                turn.verbatim ? "bg-paper/[0.09] text-paper" : "border border-line text-steel",
              )}
            >
              <UserText>{turn.request}</UserText>
            </p>
          </div>
          {turn.by === "design" ? (
            <p className="me-10 self-start rounded-2xl rounded-ss-md border border-line px-3.5 py-2 text-sm leading-snug text-paper/90">
              {turn.reply}
            </p>
          ) : (
            <div className="me-10 flex items-start gap-2 self-start">
              <span
                aria-hidden
                className="mt-0.5 flex size-6 flex-none items-center justify-center rounded-full bg-paper/[0.08] text-[10px] font-semibold text-paper"
              >
                {t("VD")}
              </span>
              <p
                className={cx(
                  "rounded-2xl rounded-ss-md border px-3.5 py-2 text-sm leading-snug",
                  turn.tone === "done" && "border-enmo/30 text-paper",
                  turn.tone === "working" && "border-line text-steel",
                  turn.tone === "dropped" && "border-line text-steel",
                )}
              >
                <span className="sr-only">{t("Visual Director:")} </span>
                {turn.reply}
              </p>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
