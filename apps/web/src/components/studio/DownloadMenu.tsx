import { t } from "@/i18n";
import type { PostDto } from "@enmo/shared";
import { buttonClasses } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { downloadsOf } from "./studio-model";

/*
 * Download: the deliverable's files as they are, each platform's video and poster, its frames and
 * the shots. The client zip with everything stays on the Lab. Files are served from the API (or
 * R2) under their own names, so each opens in its own tab or saves from there.
 */

export function DownloadMenu({ post }: { post: PostDto }) {
  const files = downloadsOf(post);
  if (files.length === 0) return null;
  return (
    <details className="relative">
      <summary className={cx(buttonClasses("secondary", "sm"), "cursor-pointer list-none")}>
        {t("Download")}
      </summary>
      <ul
        aria-label={t("Files")}
        className="absolute end-0 z-30 mt-2 w-64 rounded-xl border border-line bg-panel p-1.5 shadow-[0_24px_64px_-24px_rgb(0_0_0/0.8)]"
      >
        {files.map((file) => (
          <li key={file.url}>
            <a
              href={file.url}
              download
              target="_blank"
              rel="noreferrer"
              className="block rounded-md px-3 py-2 text-sm text-paper/90 transition-colors duration-200 hover:bg-paper/[0.06]"
            >
              {file.label}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
