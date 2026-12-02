import { intlLocale, t } from "@/i18n";
import { PASSWORD_RESET_TTL_MINUTES, type ProjectDto, type TeamTaskCardDto } from "@enmo/shared";
import { PROJECT_STAGES, TEAM_TASK_PRIORITY_LABEL } from "@/i18n/shared";

/*
 * WhatsApp, for now, is a link: wa.me opens WhatsApp (the phone app, the desktop app or WhatsApp
 * Web) on a chat with the person and the message already typed, and whoever pressed the button
 * sends it. With no number saved, WhatsApp asks which chat to send it to. Nothing is sent by ENMO
 * itself, so no WhatsApp account or API key is involved.
 */

/** The number as wa.me wants it: digits only, country code first, no leading 00 or +. */
export function whatsappDigits(phone: string): string {
  return phone.replace(/\D/g, "").replace(/^00/, "");
}

export function whatsappHref(phone: string | null | undefined, text: string): string {
  const digits = phone ? whatsappDigits(phone) : "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** "Sara Haddad" → "Sara"; "عبد الله حداد" → "عبد الله", which is one name in two words. */
const firstName = (name: string) => /^(?:(?:عبد|أبو|أم)\s+)?\S+/.exec(name.trim())?.[0] ?? name;

const DAY = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const dayLabel = (day: string) => DAY.format(new Date(`${day}T00:00:00Z`));

function taskOpening(waiting: boolean, to: { name: string } | null): string {
  if (!to) {
    return waiting ? t("a task waiting for your approval on ENMO:") : t("a task for you on ENMO:");
  }
  const name = firstName(to.name);
  return waiting
    ? t("Hi {name}, a task waiting for your approval on ENMO:", { name })
    : t("Hi {name}, a task for you on ENMO:", { name });
}

/** "Hi Sara, a task for you on ENMO:" then the task, its due date and a link that opens it. */
export function taskMessage(
  task: Pick<
    TeamTaskCardDto,
    "id" | "number" | "title" | "status" | "dueDate" | "priority" | "client"
  >,
  to: { name: string } | null,
  origin: string,
): string {
  const details = [
    task.dueDate ? t("Due {date}", { date: dayLabel(task.dueDate) }) : null,
    task.priority ? TEAM_TASK_PRIORITY_LABEL[task.priority] : null,
    task.client?.name ?? null,
  ].filter(Boolean);
  return [
    taskOpening(task.status === "WAITING", to),
    `#${task.number} ${task.title}`,
    ...(details.length > 0 ? [details.join(" · ")] : []),
    `${origin}/tasks?task=${encodeURIComponent(task.id)}`,
  ].join("\n");
}

/**
 * A reset link for someone who forgot their password. It says what the link does and that nobody
 * should be sent on to it, because whoever opens it can set the password.
 */
export function passwordResetMessage(to: { name: string }, link: string): string {
  return [
    t("Hi {name}, here is your link to choose a new ENMO password:", { name: firstName(to.name) }),
    link,
    t("It works once, for {count} minutes. Keep it to yourself.", {
      count: PASSWORD_RESET_TTL_MINUTES,
    }),
  ].join("\n");
}

/** A project's where-it-stands, for its owner: stage, next step and its date, and a link. */
export function projectMessage(
  project: Pick<
    ProjectDto,
    "id" | "number" | "name" | "track" | "stage" | "nextStep" | "nextDate" | "client" | "clientName"
  >,
  to: { name: string } | null,
  origin: string,
): string {
  const client = project.client?.name ?? project.clientName;
  const stage = PROJECT_STAGES[project.track].find((s) => s.key === project.stage)?.label;
  const next = project.nextStep
    ? project.nextDate
      ? t("Next step: {nextStep} ({date})", {
          nextStep: project.nextStep,
          date: dayLabel(project.nextDate),
        })
      : t("Next step: {nextStep}", { nextStep: project.nextStep })
    : project.nextDate
      ? t("Next date: {date}", { date: dayLabel(project.nextDate) })
      : null;
  return [
    to
      ? t("Hi {name}, about a project on ENMO:", { name: firstName(to.name) })
      : t("about a project on ENMO:"),
    `P-${project.number} ${project.name}${client ? ` · ${client}` : ""}`,
    ...(stage ? [t("Stage: {stage}", { stage })] : []),
    ...(next ? [next] : []),
    `${origin}/projects?p=${encodeURIComponent(project.id)}`,
  ].join("\n");
}

/** One of the bell's notifications, passed on: what it says and where it is handled. */
export function notificationMessage(
  notice: { label: string; text: string; href: string },
  to: { name: string } | null,
  origin: string,
): string {
  return [
    to
      ? t("Hi {name}, from ENMO: {notice}", { name: firstName(to.name), notice: notice.label })
      : t("from ENMO: {notice}", { notice: notice.label }),
    ...(notice.text ? [notice.text] : []),
    `${origin}${notice.href}`,
  ].join("\n");
}

/** Where links in a message point: this app, wherever it runs. */
export const appOrigin = () =>
  typeof window === "undefined" ? "https://app.enmo.marketing" : window.location.origin;
