import type { Dictionary } from "../index";
import { agents } from "./agents";
import { calendar } from "./calendar";
import { chat } from "./chat";
import { clients } from "./clients";
import { common } from "./common";
import { lab } from "./lab";
import { legal } from "./legal";
import { post } from "./post";
import { server } from "./server";
import { shell } from "./shell";
import { team } from "./team";

/**
 * Every Arabic text, by its English. One file per part of the app; no key is in two of them, except
 * that the server says some of the app's own words: those are shown as the app says them.
 */
export const PARTS = {
  common,
  shell,
  clients,
  chat,
  calendar,
  lab,
  post,
  team,
  legal,
  agents,
  server,
} as const;

export const AR: Dictionary = Object.assign(
  {},
  server,
  ...Object.values(PARTS).filter((part) => part !== server),
) as Dictionary;

/** What arrives finished, made by the server or the shared package (see tMessage). */
export const ARRIVING: Dictionary = { ...server, ...agents };
