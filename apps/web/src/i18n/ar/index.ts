import type { Dictionary } from "../index";
import { calendar } from "./calendar";
import { chat } from "./chat";
import { clients } from "./clients";
import { common } from "./common";
import { lab } from "./lab";
import { post } from "./post";
import { server } from "./server";
import { shell } from "./shell";
import { team } from "./team";

/** Every Arabic text, by its English. One file per part of the app; no key is in two of them. */
export const PARTS = { common, shell, clients, chat, calendar, lab, post, team, server } as const;

export const AR: Dictionary = Object.assign({}, ...Object.values(PARTS)) as Dictionary;
