"use client";

import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { useRuntimeCapabilities } from "@/lib/capabilities";
import {
  HIGGSFIELD_TOUR_STEPS,
  markTourSeen,
  readTourSeen,
  shouldShowHiggsfieldTour,
} from "./tour-model";

/**
 * A short, one-time walkthrough of the first real Higgsfield render: brief → approve the plan →
 * watch it render → review. It opens once per browser when the API runs VISUAL_PROVIDER=higgsfield.
 */
export function HiggsfieldTour() {
  const capabilities = useRuntimeCapabilities();
  // The shell renders only in the browser (behind AuthGate), so storage is readable up front.
  const [seen, setSeen] = useState(
    () => typeof window === "undefined" || readTourSeen(window.localStorage),
  );
  const [step, setStep] = useState(0);

  const open = shouldShowHiggsfieldTour(capabilities.data, seen);
  const current = HIGGSFIELD_TOUR_STEPS[step] ?? HIGGSFIELD_TOUR_STEPS[0]!;
  const last = step === HIGGSFIELD_TOUR_STEPS.length - 1;

  function finish() {
    markTourSeen(window.localStorage);
    setSeen(true);
  }

  return (
    <Dialog
      open={open}
      onClose={finish}
      size="sm"
      title={current.title}
      description={`Step ${step + 1} of ${HIGGSFIELD_TOUR_STEPS.length}`}
    >
      <p className="text-sm leading-relaxed text-paper">{current.body}</p>
      <div className="mt-5 flex gap-1.5" aria-hidden>
        {HIGGSFIELD_TOUR_STEPS.map((candidate, index) => (
          <span
            key={candidate.title}
            className={`h-1 flex-1 rounded-full ${index <= step ? "bg-enmo" : "bg-line"}`}
          />
        ))}
      </div>
      <DialogActions className="mt-5">
        {step === 0 ? (
          <Button variant="ghost" onClick={finish}>
            Skip
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => setStep(step - 1)}>
            Back
          </Button>
        )}
        {last ? (
          <ButtonLink variant="primary" href="/brief" onClick={finish}>
            Write a brief
          </ButtonLink>
        ) : (
          <Button variant="primary" onClick={() => setStep(step + 1)}>
            Next
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
