"use client";

import { useEffect, useState, type ReactNode } from "react";
import { LogoMark } from "@/components/brand/Logo";
import { activate, currentLocale, tMessage } from "./index";
import { pageLanguage } from "./language";

/*
 * Draws the app once its language is ready: at once in English, after the Arabic dictionary has
 * loaded in Arabic. Nothing under it is drawn on the server or runs before then, so every text,
 * module constants included, is read in the right language the first time, and the server's
 * (static, shared) HTML never has to know who is asking.
 */
export function LanguageGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stopped = false;
    const open = async () => {
      if (pageLanguage() === "ar") {
        const { AR, ARRIVING } = await import("./ar");
        activate("ar", AR, ARRIVING);
      }
      if (!stopped) setReady(true);
    };
    // Without the dictionary (a dropped connection) the app still opens, in English.
    open().catch(() => {
      document.documentElement.dir = "ltr";
      document.documentElement.lang = "en";
      if (!stopped) setReady(true);
    });
    return () => {
      stopped = true;
    };
  }, []);

  useEffect(() => {
    if (!ready || currentLocale() !== "ar") return;
    // The pages' names are in the server's static HTML, in English: say them in Arabic here, and
    // again whenever the next page brings its own.
    const name = () => {
      const said = document.title.split(" · ").map(tMessage).join(" · ");
      if (said !== document.title) document.title = said;
    };
    name();
    const observer = new MutationObserver(name);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [ready]);

  if (ready) return children;
  return (
    <div aria-busy className="flex min-h-dvh items-center justify-center bg-void text-paper">
      <LogoMark className="text-3xl" />
    </div>
  );
}
