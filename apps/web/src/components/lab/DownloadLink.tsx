"use client";

import { t } from "@/i18n";
import { useState, type ReactNode } from "react";
import { downloadPicture } from "./download";

/*
 * "Download" for one stored picture: a real link to the file (so it opens in a new tab on a
 * modified click, or with scripts off), which a plain click turns into a save under a readable
 * name. Files live on another origin than the app, where the browser ignores the link's
 * `download` attribute, so the page reads the file and saves it itself. When the file host won't
 * let the page read it, the link says so and its next click opens the file instead.
 */

export function DownloadLink({
  url,
  name,
  className,
  children = t("Download"),
}: {
  url: string;
  /** The file's name without its extension, which follows its type. */
  name: string;
  className?: string;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  // The file this page could not read; a new file (another version) gets a fresh try.
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const plain = unreadable === url;

  return (
    <a
      href={url}
      download={name}
      target="_blank"
      rel="noopener noreferrer"
      aria-busy={busy || undefined}
      className={className}
      onClick={(event) => {
        // The browser's own behaviour for a new tab or window, and once reading has failed.
        if (plain || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        void downloadPicture(url, name)
          .then((how) => {
            if (how === "unreadable") setUnreadable(url);
          })
          .finally(() => setBusy(false));
      }}
    >
      {plain ? t("Open the file to save it") : children}
    </a>
  );
}
