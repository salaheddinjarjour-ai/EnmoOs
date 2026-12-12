import { t } from "@/i18n";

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
    date: "2026-12-12",
    title: t("Delete your account, and the privacy policy"),
    items: [
      {
        kind: "new",
        text: t(
          "Delete your own account from the account menu. Your name, email, WhatsApp number and password are erased, you're signed out everywhere, and your work stays with the team under “Deleted user”.",
        ),
      },
      {
        kind: "new",
        text: t(
          "A privacy policy and a support page anyone can open, in English and Arabic, at app.enmo.marketing/privacy and /support. The account menu links to the policy.",
        ),
      },
    ],
  },
  {
    date: "2026-12-10",
    title: t("Each person sees their own client projects"),
    items: [
      {
        kind: "new",
        text: t(
          "An Editor can be limited to their own client projects: the ones they start and the ones an admin gives them. Admins and managers still see every project.",
        ),
      },
      {
        kind: "new",
        text: t(
          "When inviting someone, choose whether they see every client project or start with only their own. Change it any time under Admin, in the Client projects column.",
        ),
      },
      {
        kind: "security",
        text: t(
          "Someone limited sees only their projects' work everywhere: lists, Home, the calendar, EnmoLab, tasks and live updates. A link to another project answers as if it didn't exist.",
        ),
      },
      {
        kind: "improved",
        text: t(
          "A project's Status list changes with its stage: an offer has “Offer sent, waiting for an answer”, development has “In development”. Moving to the next stage starts it at “Not started yet”.",
        ),
      },
      {
        kind: "fixed",
        text: t(
          "On a phone, a project's date boxes fit the panel, and a date reads in the right order in Arabic.",
        ),
      },
    ],
  },
  {
    date: "2026-12-03",
    title: t("Write your requests in everyday Arabic"),
    items: [
      {
        kind: "new",
        text: t(
          "The Manager understands everyday Arabic in any dialect, mixed with English, typing mistakes and all. It asks back only when a message could really mean two things.",
        ),
      },
      {
        kind: "new",
        text: t(
          "A picture asked for in a conversation is described for the image service the way a photographer would, and can be made from the client's own photos. Each one says what the Manager understood from your words.",
        ),
      },
      {
        kind: "new",
        text: t(
          "Improve the request, under the message box, turns a rough note into a clear request to read and change before you send it, and asks for what is missing.",
        ),
      },
      {
        kind: "new",
        text: t(
          "Ready requests for a reel, a post, a carousel, a story, a picture or a week of posts: fill in the lines you know and send. For a campaign you can also choose the language or dialect of the posts.",
        ),
      },
      {
        kind: "new",
        text: t(
          "Help has a page on writing a clear request, with the same request said vaguely and clearly.",
        ),
      },
      {
        kind: "fixed",
        text: t(
          "A video no longer stops because its client photos have names too alike to tell apart.",
        ),
      },
      {
        kind: "fixed",
        text: t(
          "Videos finish several minutes sooner, and a campaign stopped halfway no longer holds up everyone's pictures.",
        ),
      },
    ],
  },
  {
    date: "2026-12-02",
    title: t("ENMO OS in Arabic, on the phone, and a way back from a forgotten password"),
    items: [
      {
        kind: "new",
        text: t(
          "ENMO OS works in Arabic, from right to left: every screen, the client's review, report and contract pages, and the messages the system writes. Switch under your name in the menu or on the sign-in page; your choice follows you to every device.",
        ),
      },
      {
        kind: "new",
        text: t(
          "The AI team writes to each person in their language: plans, replies, quality notes and reports come in Arabic to whoever works in Arabic. The posts stay in the client's own language.",
        ),
      },
      {
        kind: "new",
        text: t(
          "On a phone the main places are a bar at the bottom of the screen, with the rest under More. The client picker and each place's tools sit at the top, so the work gets the whole width.",
        ),
      },
      {
        kind: "new",
        text: t(
          "ENMO OS can be added to the home screen and opens like an app: Share, then Add to Home Screen on an iPhone; the browser's menu, then Install app on Android.",
        ),
      },
      {
        kind: "improved",
        text: t(
          "Windows open as sheets from the bottom on a phone, with their buttons always in reach. Pull one down to close it.",
        ),
      },
      {
        kind: "improved",
        text: t(
          "Tasks show one column at a time on a phone, the calendar shows the whole month with a dot for each post, and projects swipe from stage to stage.",
        ),
      },
      {
        kind: "improved",
        text: t(
          "Buttons, fields and links are big enough for a thumb, and typing in a field no longer zooms the page.",
        ),
      },
      {
        kind: "improved",
        text: t(
          "On a phone's keyboard, Enter starts a new line in a message and the Send button sends it.",
        ),
      },
      {
        kind: "new",
        text: t(
          "The sign-in page has Forgot your password. It tells the admins, who see it in the bell and under Admin and send back a one-time link to choose a new one.",
        ),
      },
      {
        kind: "security",
        text: t(
          "A reset link works once, for an hour. Only an admin can make one, after typing their own password, and using it signs the person out on every device.",
        ),
      },
    ],
  },
  {
    date: "2026-11-26",
    title: t("Projects, WhatsApp, several people on a task"),
    items: [
      {
        kind: "new",
        text: t(
          "Projects follows each client engagement stage by stage: a system from the offer to support, or a monthly service round by round, with its next step, tasks and history.",
        ),
      },
      {
        kind: "new",
        text: t(
          "A task can be given to several people, up to five, for example one to do it and one to approve it.",
        ),
      },
      {
        kind: "new",
        text: t(
          "Send on WhatsApp: a task's window has a button for each person it is given to, a project has one for its owner, and every notification in the bell can be passed to a teammate. The button opens WhatsApp with the message already written.",
        ),
      },
      {
        kind: "new",
        text: t(
          "Everyone can save their WhatsApp number from the account menu; an admin can fill in everyone's on the Admin page.",
        ),
      },
      {
        kind: "improved",
        text: t("The Tasks column Waiting is now Waiting for approval."),
      },
    ],
  },
  {
    date: "2026-11-15",
    title: t("A health list"),
    items: [
      {
        kind: "new",
        text: t(
          "Developer has a Health tab that lists stopped work, settings that hold the server back and, for an admin, the server's own faults, each marked with one of four causes: stuck work, a setting, a code fault, or not known yet.",
        ),
      },
      {
        kind: "new",
        text: t(
          "A stopped step now says whether Retry can work, when the failure is one the system recognises.",
        ),
      },
      {
        kind: "new",
        text: t(
          "The Health tab also shows which build is running and how this server is set up, and says when the web app and the API are from different builds.",
        ),
      },
      {
        kind: "fixed",
        text: t(
          "Status no longer says Higgsfield makes the clips when no video model is set: it says a video is made of still pictures.",
        ),
      },
      {
        kind: "fixed",
        text: t('A brief left on "thinking" by a restart is picked up again.'),
      },
      {
        kind: "improved",
        text: t("Retry is recorded in the audit log, with what it replaced."),
      },
    ],
  },
  {
    date: "2026-10-26",
    title: t("Briefs start again, the Team screen, Ctrl+K"),
    items: [
      {
        kind: "fixed",
        text: t(
          "A brief can start again: the Manager's first request was being refused by the model provider for carrying too many optional fields, so every brief stopped at the intake.",
        ),
      },
      {
        kind: "fixed",
        text: t(
          "When an agent fails on our side, the thread says so instead of blaming the brief, and the failure reaches the thread's activity.",
        ),
      },
      {
        kind: "new",
        text: t(
          "The Team shows every agent, the steps it works on and the craft notes it works from; those notes now go into each agent's prompt.",
        ),
      },
      {
        kind: "new",
        text: t("Ctrl+K jumps to a client or a screen, and ? lists every keyboard shortcut."),
      },
      {
        kind: "new",
        text: t(
          "A client's already delivered posts and files can be imported with the import script, so real clients and their work show up in EnmoOS.",
        ),
      },
      {
        kind: "fixed",
        text: t(
          'The Brief and the Command Center no longer show "Something went wrong" for a campaign that has no chat thread yet.',
        ),
      },
      {
        kind: "improved",
        text: t(
          "An imported, already approved post can be scheduled; scheduling records who approved it, and any later edit or new image reopens approval before it goes out.",
        ),
      },
      {
        kind: "improved",
        text: t(
          "Editing the main caption carries into the platform captions, a client's change request holds a scheduled post, and a banned word found at publish time holds the post with a note and a Held alert.",
        ),
      },
      {
        kind: "improved",
        text: t(
          'The bell counts only what needs action, dismissals are per person, and the Command Center no longer says "All quiet" for a client with held or unscheduled posts.',
        ),
      },
      {
        kind: "improved",
        text: t(
          "The current client travels with the navigation under one link, phone layouts for the thread, the calendar and the Admin tables, and page titles carry the campaign or client name.",
        ),
      },
    ],
  },
  {
    date: "2026-10-12",
    title: t("A new look, private recordings, clips become posts"),
    items: [
      {
        kind: "new",
        text: t("The green look, and the navigation across the top of every screen."),
      },
      { kind: "new", text: t("ENMO Lab and the Calendar are reorganised to fit one screen.") },
      { kind: "new", text: t("This Developer tab, for everything about how the system runs.") },
      {
        kind: "new",
        text: t(
          "A finished clip can become a post that goes through approval and scheduling like any other.",
        ),
      },
      {
        kind: "security",
        text: t(
          "Recordings, voice notes and clips are private files that play only for signed-in team members.",
        ),
      },
      {
        kind: "improved",
        text: t(
          "26 fixes from a first-time-user walkthrough: a client's report fits a phone, an untouched contract draft can be sent, and the bell shows a client's answers first.",
        ),
      },
    ],
  },
  {
    date: "2026-10-11",
    title: t("Phase 2"),
    items: [
      { kind: "new", text: t("Client approval by private link.") },
      { kind: "new", text: t("Resumable uploads, voice notes and transcripts.") },
      { kind: "new", text: t("Brainstorm, a notebook per client.") },
      {
        kind: "new",
        text: t("A skill file per client, and a brand kit read from the client's website."),
      },
      { kind: "new", text: t("Results, alerts and client reports by link.") },
      { kind: "new", text: t("Contracts accepted by link.") },
      { kind: "new", text: t("Raw footage to captioned clips.") },
      { kind: "new", text: t("Media Buyer plans (advisory).") },
      { kind: "new", text: t("Integrations and a client's Connections.") },
      {
        kind: "security",
        text: t(
          "Three independent reviews and 27 findings fixed: a post can no longer publish after the client asks for changes, one person can no longer touch another's upload in progress, and the video tool only opens local files.",
        ),
      },
    ],
  },
  {
    date: "2026-10-10",
    title: t("UI revision"),
    items: [
      {
        kind: "improved",
        text: t(
          "A calmer shell, the Command Center overview, ENMO Lab with Download all, a client-first Brief, plans in Approvals, the month calendar with a day dialog, and the notification bell.",
        ),
      },
    ],
  },
];
