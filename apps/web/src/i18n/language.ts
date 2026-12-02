import type { Locale } from "./index";

/*
 * Which language this browser shows. The choice is kept here, and for a signed-in person on their
 * account too (User.language), so it follows them to another device. A client opening a link (a
 * review, a report, an agreement) never chose: they get the language their browser asks for.
 */

export const LANGUAGE_STORAGE_KEY = "enmo-language";

/** Pages a client opens without an account. */
const PUBLIC_PAGES = /^\/(review|report|contract)\//;

/**
 * Runs in <head> before the first paint, so an Arabic page is never drawn left to right first. The
 * same rules as chosenLanguage(), in a string because nothing else has loaded yet.
 */
export const LANGUAGE_BOOT_SCRIPT = `try{var l=localStorage.getItem("${LANGUAGE_STORAGE_KEY}");if(l!=="ar"&&l!=="en")l=${PUBLIC_PAGES.toString()}.test(location.pathname)&&/^ar\\b/i.test(navigator.language||"")?"ar":"en";if(l==="ar"){document.documentElement.lang="ar";document.documentElement.dir="rtl"}}catch(e){}`;

/** What the boot script decided: the page's own language. */
export function pageLanguage(): Locale {
  return document.documentElement.lang === "ar" ? "ar" : "en";
}

const CHOSEN_HERE_KEY = "enmo-language-chosen";

/** Shows the app in `next` from now on. The page reloads: every text on it changes. */
export function switchLanguage(next: Locale, { byAccount = false } = {}): void {
  rememberLanguage(next);
  try {
    if (!byAccount) sessionStorage.setItem(CHOSEN_HERE_KEY, next);
  } catch {
    // Only says the choice was made by hand; without it the account's choice stands.
  }
  window.location.reload();
}

/** The person picked the language in this tab (AccountLanguage tells their account). */
export function chosenHere(): boolean {
  try {
    return sessionStorage.getItem(CHOSEN_HERE_KEY) !== null;
  } catch {
    return false;
  }
}

export function forgetChosenHere(): void {
  try {
    sessionStorage.removeItem(CHOSEN_HERE_KEY);
  } catch {
    // Nothing was kept.
  }
}

export function rememberLanguage(next: Locale): void {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
  } catch {
    // Storage can be blocked (private windows); the language then lasts until the page reloads.
  }
}

const FOLLOWED_KEY = "enmo-language-followed";

/**
 * Whether to show the account's language now: once per visit, so a browser that can't keep the
 * choice doesn't reload for ever.
 */
export function followOnce(language: Locale): boolean {
  try {
    if (sessionStorage.getItem(FOLLOWED_KEY) === language) return false;
    sessionStorage.setItem(FOLLOWED_KEY, language);
    return true;
  } catch {
    return false;
  }
}
