"use client";

import { t } from "@/i18n";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { useCan } from "@/lib/auth";
import { useRuntimeCapabilities } from "@/lib/capabilities";
import {
  higgsfieldTourSteps,
  markTourSeen,
  readTourSeen,
  shouldShowHiggsfieldTour,
} from "./tour-model";

const browserStorage = () => window.localStorage;

/**
 * A short, one-time walkthrough of the first real Higgsfield render: brief → approve the plan →
 * watch it render → review. It opens once per browser when the API runs VISUAL_PROVIDER=higgsfield.
 */
export function HiggsfieldTour() {
  const capabilities = useRuntimeCapabilities();
  const canApprovePlans = useCan("plan.approve");
  // The shell renders only in the browser (behind AuthGate), so storage is readable up front.
  const [seen, setSeen] = useState(
    () => typeof window === "undefined" || readTourSeen(browserStorage),
  );
  const [step, setStep] = useState(0);

  if (!capabilities.data || !shouldShowHiggsfieldTour(capabilities.data, seen)) return null;
  const steps = higgsfieldTourSteps({
    publishMode: capabilities.data.publish.mode,
    canApprovePlans,
  });
  const current = steps[step] ?? steps[0]!;
  const last = step === steps.length - 1;

  function finish() {
    markTourSeen(browserStorage);
    setSeen(true);
  }

  return (
    <Dialog
      open
      onClose={finish}
      size="sm"
      title={current.title}
      description={t("Step {step} of {count}", { step: step + 1, count: steps.length })}
    >
      <p className="text-sm leading-relaxed text-paper">{current.body}</p>
      <div className="mt-5 flex gap-1.5" aria-hidden>
        {steps.map((candidate, index) => (
          <span
            key={candidate.title}
            className={`h-1 flex-1 rounded-full ${index <= step ? "bg-enmo" : "bg-line"}`}
          />
        ))}
      </div>
      <DialogActions className="mt-5">
        {step === 0 ? (
          <Button variant="ghost" onClick={finish}>
            {t("Skip")}
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => setStep(step - 1)}>
            {t("Back")}
          </Button>
        )}
        {last ? (
          <ButtonLink variant="primary" href="/brief" onClick={finish}>
            {t("Write a brief")}
          </ButtonLink>
        ) : (
          <Button variant="primary" onClick={() => setStep(step + 1)}>
            {t("Next")}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
