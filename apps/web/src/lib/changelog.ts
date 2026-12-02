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
    date: "2026-12-02",
    title: "ENMO OS on the phone, and a way back from a forgotten password",
    items: [
      {
        kind: "new",
        text: "On a phone the main places are a bar at the bottom of the screen, with the rest under More. The client picker and each place's tools sit at the top, so the work gets the whole width.",
      },
      {
        kind: "new",
        text: "ENMO OS can be added to the home screen and opens like an app: Share, then Add to Home Screen on an iPhone; the browser's menu, then Install app on Android.",
      },
      {
        kind: "improved",
        text: "Windows open as sheets from the bottom on a phone, with their buttons always in reach. Pull one down to close it.",
      },
      {
        kind: "improved",
        text: "Tasks show one column at a time on a phone, the calendar shows the whole month with a dot for each post, and projects swipe from stage to stage.",
      },
      {
        kind: "improved",
        text: "Buttons, fields and links are big enough for a thumb, and typing in a field no longer zooms the page.",
      },
      {
        kind: "improved",
        text: "On a phone's keyboard, Enter starts a new line in a message and the Send button sends it.",
      },
      {
        kind: "new",
        text: "The sign-in page has Forgot your password. It tells the admins, who see it in the bell and under Admin and send back a one-time link to choose a new one.",
      },
      {
        kind: "security",
        text: "A reset link works once, for an hour. Only an admin can make one, after typing their own password, and using it signs the person out on every device.",
      },
    ],
  },
  {
    date: "2026-11-26",
    title: "Projects, WhatsApp, several people on a task",
    items: [
      {
        kind: "new",
        text: "Projects follows each client engagement stage by stage: a system from the offer to support, or a monthly service round by round, with its next step, tasks and history.",
      },
      {
        kind: "new",
        text: "A task can be given to several people, up to five, for example one to do it and one to approve it.",
      },
      {
        kind: "new",
        text: "Send on WhatsApp: a task's window has a button for each person it is given to, a project has one for its owner, and every notification in the bell can be passed to a teammate. The button opens WhatsApp with the message already written.",
      },
      {
        kind: "new",
        text: "Everyone can save their WhatsApp number from the account menu; an admin can fill in everyone's on the Admin page.",
      },
      {
        kind: "improved",
        text: "The Tasks column Waiting is now Waiting for approval.",
      },
    ],
  },
  {
    date: "2026-11-15",
    title: "A health list",
    items: [
      {
        kind: "new",
        text: "Developer has a Health tab that lists stopped work, settings that hold the server back and, for an admin, the server's own faults, each marked with one of four causes: stuck work, a setting, a code fault, or not known yet.",
      },
      {
        kind: "new",
        text: "A stopped step now says whether Retry can work, when the failure is one the system recognises.",
      },
      {
        kind: "new",
        text: "The Health tab also shows which build is running and how this server is set up, and says when the web app and the API are from different builds.",
      },
      {
        kind: "fixed",
        text: "Status no longer says Higgsfield makes the clips when no video model is set: it says a video is made of still pictures.",
      },
      {
        kind: "fixed",
        text: 'A brief left on "thinking" by a restart is picked up again.',
      },
      {
        kind: "improved",
        text: "Retry is recorded in the audit log, with what it replaced.",
      },
    ],
  },
  {
    date: "2026-10-26",
    title: "Briefs start again, the Team screen, Ctrl+K",
    items: [
      {
        kind: "fixed",
        text: "A brief can start again: the Manager's first request was being refused by the model provider for carrying too many optional fields, so every brief stopped at the intake.",
      },
      {
        kind: "fixed",
        text: "When an agent fails on our side, the thread says so instead of blaming the brief, and the failure reaches the thread's activity.",
      },
      {
        kind: "new",
        text: "The Team shows every agent, the steps it works on and the craft notes it works from; those notes now go into each agent's prompt.",
      },
      {
        kind: "new",
        text: "Ctrl+K jumps to a client or a screen, and ? lists every keyboard shortcut.",
      },
      {
        kind: "new",
        text: "A client's already delivered posts and files can be imported with the import script, so real clients and their work show up in EnmoOS.",
      },
      {
        kind: "fixed",
        text: 'The Brief and the Command Center no longer show "Something went wrong" for a campaign that has no chat thread yet.',
      },
      {
        kind: "improved",
        text: "An imported, already approved post can be scheduled; scheduling records who approved it, and any later edit or new image reopens approval before it goes out.",
      },
      {
        kind: "improved",
        text: "Editing the main caption carries into the platform captions, a client's change request holds a scheduled post, and a banned word found at publish time holds the post with a note and a Held alert.",
      },
      {
        kind: "improved",
        text: 'The bell counts only what needs action, dismissals are per person, and the Command Center no longer says "All quiet" for a client with held or unscheduled posts.',
      },
      {
        kind: "improved",
        text: "The current client travels with the navigation under one link, phone layouts for the thread, the calendar and the Admin tables, and page titles carry the campaign or client name.",
      },
    ],
  },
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
