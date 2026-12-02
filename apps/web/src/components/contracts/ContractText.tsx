import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { parseContractMarkdown, type InlineRun } from "./contract-markdown";

/*
 * A contract's text on screen (Phase 2, unit F): the small markdown of contract-markdown.ts as
 * React elements. Every run is a text node, so nothing in a contract can become markup. The
 * contract's own "# title" is shown a level down, because the page already has its h1. Each block
 * reads in its own direction: the page's language is the reader's, not the contract's.
 */

function Runs({ runs }: { runs: InlineRun[] }) {
  return runs.map((run, index) => {
    let node: ReactNode = run.text;
    if (run.italic) node = <em>{node}</em>;
    if (run.bold) node = <strong className="font-semibold text-paper">{node}</strong>;
    return <span key={index}>{node}</span>;
  });
}

const HEADING_CLASS = {
  1: "mt-8 mb-3 font-display text-2xl font-medium tracking-tight text-paper first:mt-0",
  2: "mt-8 mb-3 font-display text-xl font-medium tracking-tight text-paper first:mt-0",
  3: "mt-6 mb-2 text-base font-semibold text-paper first:mt-0",
} as const;

export function ContractText({ body, className }: { body: string; className?: string }) {
  const blocks = parseContractMarkdown(body);
  return (
    <div className={cx("text-[15px] leading-relaxed text-paper/90", className)}>
      {blocks.map((block, index) => {
        switch (block.type) {
          case "heading": {
            const Tag = block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4";
            return (
              <Tag dir="auto" key={index} className={HEADING_CLASS[block.level]}>
                <Runs runs={block.runs} />
              </Tag>
            );
          }
          case "paragraph":
            return (
              <p dir="auto" key={index} className="my-3 whitespace-pre-line">
                <Runs runs={block.runs} />
              </p>
            );
          case "list": {
            const List = block.ordered ? "ol" : "ul";
            return (
              <List
                dir="auto"
                key={index}
                className={cx(
                  "my-3 ms-6 flex flex-col gap-1.5",
                  block.ordered ? "list-decimal" : "list-disc",
                )}
              >
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <Runs runs={item} />
                  </li>
                ))}
              </List>
            );
          }
        }
      })}
    </div>
  );
}
