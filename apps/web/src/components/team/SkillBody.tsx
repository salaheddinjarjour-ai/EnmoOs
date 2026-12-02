import { cx } from "@/components/ui/cx";

/*
 * A craft note's body, as the agents read it. The notes are written as Markdown bullets, so this
 * renders "- " lines as a list and anything else as a paragraph. No Markdown library and no HTML
 * from the string: every line is rendered as text.
 */

export function SkillBody({ body, className }: { body: string; className?: string }) {
  const lines = body
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const blocks: { kind: "bullets" | "text"; lines: string[] }[] = [];
  for (const line of lines) {
    const bullet = line.startsWith("- ");
    const kind = bullet ? "bullets" : "text";
    const last = blocks.at(-1);
    const text = bullet ? line.slice(2) : line;
    if (last?.kind === kind) last.lines.push(text);
    else blocks.push({ kind, lines: [text] });
  }

  return (
    <div className={cx("flex flex-col gap-2.5 text-sm leading-relaxed text-steel", className)}>
      {blocks.map((block, index) =>
        block.kind === "bullets" ? (
          <ul key={index} className="flex flex-col gap-2">
            {block.lines.map((line) => (
              <li key={line} className="flex gap-2.5">
                <span
                  aria-hidden
                  className="mt-[0.45rem] size-1 shrink-0 rounded-full bg-steel/60"
                />
                <span dir="auto" className="min-w-0 text-app-start">
                  {line}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p key={index} dir="auto" className="text-app-start">
            {block.lines.join(" ")}
          </p>
        ),
      )}
    </div>
  );
}
