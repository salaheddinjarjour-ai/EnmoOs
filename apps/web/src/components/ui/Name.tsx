import type { ReactNode } from "react";

/*
 * A name someone typed (a client, a campaign, a teammate, a post's hook) inside our own copy. Many
 * are Arabic, and in a line of English an Arabic run takes the separators and numbers after it
 * into itself: "Barada Pack - بردى باك · 0 campaigns" reads "Barada Pack - 0 · بردى باك campaigns".
 * <bdi> isolates the name: it keeps its own direction, and the line around it keeps its order. It
 * adds no characters, so what people copy, and the names screen readers and tests find, stay the
 * same. A name alone in its own element needs none of this.
 */
export function Name({ children, className }: { children: ReactNode; className?: string }) {
  return <bdi className={className}>{children}</bdi>;
}

/*
 * The same isolation for a plain string the browser draws, such as a title tooltip, which can't
 * hold a <bdi>: FIRST STRONG ISOLATE and POP DIRECTIONAL ISOLATE around the name. Labels only a
 * screen reader hears are read in typed order and don't need it.
 */
export function isolate(name: string): string {
  return `⁨${name}⁩`;
}
