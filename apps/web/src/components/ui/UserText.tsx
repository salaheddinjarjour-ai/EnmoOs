import type { ReactNode } from "react";

/*
 * Words a person wrote, shown inline in the interface: a client's, campaign's or teammate's name, a
 * conversation's or post's title (milestone 8, Arabic and mixed text). Isolated with <bdi>, so an
 * Arabic name reads right to left inside an English sentence, and the sentence around it keeps its
 * own order. The block it sits in keeps its alignment; for whole paragraphs of a person's words
 * (ideas, captions, messages) the block itself takes dir="auto" instead.
 */
export function UserText({
  children,
  className,
  title,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <bdi dir="auto" className={className} title={title}>
      {children}
    </bdi>
  );
}
