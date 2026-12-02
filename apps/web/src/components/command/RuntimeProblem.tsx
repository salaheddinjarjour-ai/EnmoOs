"use client";

import { t } from "@/i18n";
import { Button } from "@/components/ui/Button";
import { runtimeProblem, type useRuntimeCapabilities } from "@/lib/capabilities";

/*
 * What the System and Runtime cards show when GET /v1/capabilities failed: why, in a sentence, and
 * Try again. While a retry runs on its own the button spins; a hidden tab holds that retry, and the
 * button runs it.
 */
export function RuntimeProblem({
  runtime,
}: {
  runtime: ReturnType<typeof useRuntimeCapabilities>;
}) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p role="alert" className="text-sm leading-relaxed text-steel">
        {runtimeProblem(runtime.error ?? runtime.failureReason)}
      </p>
      <Button
        size="sm"
        loading={runtime.fetchStatus === "fetching"}
        onClick={() => void runtime.refetch()}
      >
        {t("Try again")}
      </Button>
    </div>
  );
}
