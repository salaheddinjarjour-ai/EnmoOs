/*
 * Light is the default appearance; dark is kept as a choice in the account menu. The choice lives
 * in this browser only and is applied as data-theme="dark" on <html> (globals.css keys off it).
 */

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "enmo-theme";

/** Runs in <head> before first paint, so a dark choice never flashes light on load. */
export const THEME_BOOT_SCRIPT = `try{if(localStorage.getItem("${THEME_STORAGE_KEY}")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/** Calls back whenever the appearance changes, whoever changed it (for useSyncExternalStore). */
export function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

/**
 * The colour a phone paints its status bar and browser chrome: the header's own background
 * (--color-panel in each appearance, globals.css), so the top of the window is one surface.
 */
export const THEME_COLOR: Readonly<Record<Theme, string>> = { light: "#ffffff", dark: "#151d19" };

/** Points the page's theme-color at the appearance in use (it is light as served). */
export function syncThemeColor(): void {
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_COLOR[currentTheme()]);
}

export function applyTheme(theme: Theme): void {
  if (theme === "dark") document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
  syncThemeColor();
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage can be blocked (private windows); the choice then lasts until the page reloads.
  }
}
