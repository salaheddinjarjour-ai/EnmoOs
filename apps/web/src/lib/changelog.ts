/*
 * What changed in ENMO OS, newest first: the Developer tab's "Updates". One entry per release;
 * each item is one plain sentence a person who doesn't write code can read.
 */

export type ChangeKind = "new" | "improved" | "fixed" | "security";

export interface ChangeItem {
  kind: ChangeKind;
  text: string;
}

export interface ChangelogEntry {
  /** YYYY-MM-DD. */
  date: string;
  title: string;
  items: readonly ChangeItem[];
}

export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    date: "2026-10-12",
    title: "A new look, private recordings, clips become posts",
    items: [
      { kind: "new", text: "The green look, and the navigation across the top of every screen." },
      { kind: "new", text: "ENMO Lab and the Calendar are reorganised to fit one screen." },
      { kind: "new", text: "This Developer tab, for everything about how the system runs." },
      {
        kind: "new",
        text: "A finished clip can become a post that goes through approval and scheduling like any other.",
      },
      {
        kind: "security",
        text: "Recordings, voice notes and clips are private files that play only for signed-in team members.",
      },
      {
        kind: "improved",
        text: "26 fixes from a first-time-user walkthrough: a client's report fits a phone, an untouched contract draft can be sent, and the bell shows a client's answers first.",
      },
    ],
  },
  {
    date: "2026-10-11",
    title: "Phase 2",
    items: [
      { kind: "new", text: "Client approval by private link." },
      { kind: "new", text: "Resumable uploads, voice notes and transcripts." },
      { kind: "new", text: "Brainstorm, a notebook per client." },
      {
        kind: "new",
        text: "A skill file per client, and a brand kit read from the client's website.",
      },
      { kind: "new", text: "Results, alerts and client reports by link." },
      { kind: "new", text: "Contracts accepted by link." },
      { kind: "new", text: "Raw footage to captioned clips." },
      { kind: "new", text: "Media Buyer plans (advisory)." },
      { kind: "new", text: "Integrations and a client's Connections." },
      {
        kind: "security",
        text: "Three independent reviews and 27 findings fixed: a post can no longer publish after the client asks for changes, one person can no longer touch another's upload in progress, and the video tool only opens local files.",
      },
    ],
  },
  {
    date: "2026-10-10",
    title: "UI revision",
    items: [
      {
        kind: "improved",
        text: "A calmer shell, the Command Center overview, ENMO Lab with Download all, a client-first Brief, plans in Approvals, the month calendar with a day dialog, and the notification bell.",
      },
    ],
  },
];
