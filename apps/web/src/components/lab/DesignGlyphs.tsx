import type { DesignArtifactKind } from "@enmo/shared";

/*
 * The small line marks the Design file list and the "From Design" cards use for a file's kind: a
 * frame with a horizon for a picture, a frame with a play mark for a video, a folded page for
 * anything else. Shapes only, never a person.
 */

export function FileGlyph({ kind, className }: { kind: DesignArtifactKind; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {kind === "IMAGE" ? (
        <>
          <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
          <circle cx="15.5" cy="9" r="1.5" />
          <path d="m4 17 5-5 4 4 2.5-2.5L20 18" />
        </>
      ) : kind === "VIDEO" ? (
        <>
          <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
          <path d="M10.5 9.5v5l4-2.5z" />
        </>
      ) : (
        <>
          <path d="M7 3.5h7l4.5 4.5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15.5a1 1 0 0 1 1-1z" />
          <path d="M14 3.5V8h4.5" />
          <path d="M9 12.5h6M9 15.5h6" />
        </>
      )}
    </svg>
  );
}
