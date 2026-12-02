import { t } from "@/i18n";
import { newBriefHref } from "@/components/results/insights-model";

/*
 * Logo ideas' plain words (full experience plan, milestone 8): what each of a set's ideas is called
 * ("Direction 1"), the note every set carries, and the request that takes one direction on in the
 * client's Brief. That request is the composer's text only, never sent by itself: refining a mark
 * in place is not something the API does, so the Brief is where a direction goes next.
 */

/** Under every set's directions: these are ideas, not a brand. */
export const LOGO_RIGHTS_NOTE = t(
  "Illustrative marks only. Final brand use needs a proper design and rights review.",
);

/** "Direction 1", for the idea at `index` (0-based) of a set. */
export function directionLabel(index: number): string {
  return t("Direction {index}", { index: index + 1 });
}

/** What a set's ideas are called together: "Three directions" when all three came. */
export function directionsHeading(count: number): string {
  return count === 3 ? t("Three directions") : count === 1 ? t("One direction") : t("Directions");
}

/** The Brief composer's text for taking one direction further, naming the business and concept. */
export function logoBriefText(businessName: string, concept: string, index: number): string {
  return t(
    "Take logo {directionLabel} for {businessName} further: “{concept}”. Keep the idea and suggest how to finish it: the lettering, the colours, and how it reads at a small size.",
    {
      directionLabel: directionLabel(index).toLowerCase(),
      businessName: businessName.trim(),
      concept: concept.trim(),
    },
  );
}

/** Whether a set was made for this client: the same name, trimmed, in any case. */
export function madeForClient(businessName: string, clientName: string): boolean {
  return businessName.trim().toLocaleLowerCase() === clientName.trim().toLocaleLowerCase();
}

/** Where "Take it further in Brief" goes: a new brief for the client, its composer filled in. */
export function logoBriefHref(
  clientId: string,
  businessName: string,
  concept: string,
  index: number,
): string {
  return newBriefHref(clientId, logoBriefText(businessName, concept, index));
}

/**
 * The business name the form starts with: the one the address gives (`?name=`), else the client's
 * in the client bar, else nothing. Once the person types, theirs wins (`typed`).
 */
export function startingName(
  typed: string | null,
  fromAddress: string | null,
  clientName: string | null,
): string {
  return typed ?? fromAddress ?? clientName ?? "";
}
