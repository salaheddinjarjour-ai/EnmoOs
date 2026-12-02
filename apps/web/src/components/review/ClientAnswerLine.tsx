import { t } from "@/i18n";
import type { PostClientReview } from "@enmo/shared";
import { cx } from "@/components/ui/cx";
import { clientReviewLine, clientReviewTone } from "./review-model";

/**
 * The client's part in a post, as one line on its approval tile: what they answered through their
 * review link, or that scheduling waits for them. Nothing when the client has no part in the post.
 */
export function ClientAnswerLine({
  review,
  className,
}: {
  review: PostClientReview | undefined;
  className?: string;
}) {
  const line = clientReviewLine(review);
  if (!line) return null;
  const tone = clientReviewTone(review);
  return (
    <p
      dir="auto"
      className={cx(
        "text-xs leading-relaxed break-words",
        tone === "positive" && "text-enmo",
        tone === "warning" && "text-amber-200",
        tone === "muted" && "text-steel",
        className,
      )}
    >
      <span className="font-medium">{t("Client")}</span> · {line}
    </p>
  );
}
