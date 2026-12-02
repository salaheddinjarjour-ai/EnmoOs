import { t, tMessage, tPlural, apart } from "@/i18n";
import { Platform, type ApprovalListQuery, type ApprovalRequestDto } from "@enmo/shared";
import { CLIENT_PARAM, clientIdFromParams } from "@/lib/client-param";

/*
 * The Approvals Queue's view model (MASTER_PLAN §03 "Approvals Queue", DESIGN §E "approvals"):
 * its filters as GET /approvals reads them and as the address carries them, which rounds the
 * viewer may put in a batch (only the ones whose current step they can decide), and how a round
 * reads on its tile. Pure, so it is unit-tested.
 */

export interface ApprovalFilters {
  clientId: string | null;
  platform: Platform | null;
  campaignId: string | null;
}

export const NO_FILTERS: ApprovalFilters = { clientId: null, platform: null, campaignId: null };

/**
 * Filters from `/approvals?client=…&platform=…&campaignId=…` (the older `?clientId=` still names
 * the client, lib/client-param.ts); anything unknown is dropped.
 */
export function filtersFromSearchParams(params: {
  get(name: string): string | null;
}): ApprovalFilters {
  const platform = Platform.safeParse(params.get("platform"));
  return {
    clientId: clientIdFromParams(params),
    platform: platform.success ? platform.data : null,
    campaignId: params.get("campaignId") || null,
  };
}

export function toApprovalListQuery(filters: ApprovalFilters): ApprovalListQuery {
  return {
    ...(filters.clientId && { clientId: filters.clientId }),
    ...(filters.platform && { platform: filters.platform }),
    ...(filters.campaignId && { campaignId: filters.campaignId }),
  };
}

export function hasFilters(filters: ApprovalFilters): boolean {
  return Object.keys(toApprovalListQuery(filters)).length > 0;
}

/** The address for a set of filters ("" when there are none). */
/**
 * The filters as the address carries them: the client under `?client=`, the name every screen
 * reads (lib/client-param.ts), so moving on from Approvals keeps it. The API is still asked with
 * `clientId` (toApprovalListQuery).
 */
export function approvalsSearch(filters: ApprovalFilters): string {
  const search = new URLSearchParams({
    ...(filters.clientId && { [CLIENT_PARAM]: filters.clientId }),
    ...(filters.platform && { platform: filters.platform }),
    ...(filters.campaignId && { campaignId: filters.campaignId }),
  }).toString();
  return search ? `?${search}` : "";
}

/** The page's description for a tab, naming the client when the filter picked one. */
export function approvalsDescription(tab: "posts" | "plans", client: string | null): string {
  if (tab === "plans") {
    return client
      ? t(
          "Campaign plans waiting for approval, for {client}, and running ones you can ask more of. Nothing is generated until a plan is approved.",
          { client },
        )
      : t(
          "Campaign plans waiting for approval, across all clients, and running ones you can ask more of. Nothing is generated until a plan is approved.",
        );
  }
  return client
    ? t(
        "Posts waiting for sign-off, for {client}, newest first. Approve them one at a time, or select several and approve them together.",
        { client },
      )
    : t(
        "Posts waiting for sign-off, across all clients, newest first. Approve them one at a time, or select several and approve them together.",
      );
}

/** Whether the viewer may approve this round's current step now (so it may join a batch). */
export function isSelectable(request: ApprovalRequestDto): boolean {
  return request.status === "PENDING" && request.canDecide;
}

export function selectableIds(requests: readonly ApprovalRequestDto[]): string[] {
  return requests.filter(isSelectable).map((request) => request.id);
}

/**
 * The selection, less anything that left the queue or stopped waiting on the viewer (decided by
 * someone else, filtered out, moved to a step they can't decide). Returns the same set when
 * nothing changed, so it can feed a state setter without a render loop.
 */
export function keepSelectable(
  selection: ReadonlySet<string>,
  requests: readonly ApprovalRequestDto[],
): ReadonlySet<string> {
  const allowed = new Set(selectableIds(requests));
  const kept = [...selection].filter((id) => allowed.has(id));
  return kept.length === selection.size ? selection : new Set(kept);
}

/** The current step's name, as the team typed it or as the chain every client starts with has it. */
function stepName(request: ApprovalRequestDto): string | null {
  const name = request.chain.steps[request.currentStep]?.name;
  return name ? tMessage(name) : null;
}

/** "Round 2 · step 1 of 2: Manager review" (the step count only for longer chains). */
export function roundLine(request: ApprovalRequestDto): string {
  const name = stepName(request);
  const steps = request.chain.steps.length;
  const step = request.currentStep + 1;
  const place =
    steps > 1
      ? name
        ? t("step {step} of {steps}: {name}", { step, steps, name })
        : t("step {step} of {steps}", { step, steps })
      : name;
  return [t("Version {version}", { version: request.round }), place]
    .filter(Boolean)
    .map(apart)
    .join(" · ");
}

/** How far the round's current step has come: distinct approvals given, and how many it needs. */
export interface StepProgress {
  approvals: number;
  required: number;
  /** The viewer is one of the approvers who signed this step. */
  signed: boolean;
}

export function stepProgress(request: ApprovalRequestDto, viewerId: string | null): StepProgress {
  const step = request.chain.steps[request.currentStep];
  const approvers = new Set(
    request.decisions
      .filter(
        (decision) => decision.step === request.currentStep && decision.decision === "APPROVE",
      )
      .map((decision) => decision.user.id),
  );
  return {
    approvals: approvers.size,
    required: step?.minApprovals ?? 1,
    signed: viewerId !== null && approvers.has(viewerId),
  };
}

/**
 * Whose move it is: the viewer's, the step that holds the round or, when the viewer already
 * signed a step that needs more signatures, how many more ("You signed · 1 of 2 · one more
 * approver needed").
 */
export function waitingOn(request: ApprovalRequestDto, viewerId: string | null = null): string {
  if (isSelectable(request)) return t("Waiting for your OK");
  const progress = stepProgress(request, viewerId);
  if (progress.signed && progress.required > 1) {
    const left = progress.required - progress.approvals;
    return tPlural(
      left,
      {
        one: "You signed · {approvals} of {required} · one more approver needed",
        other: "You signed · {approvals} of {required} · {count} more approvers needed",
      },
      { approvals: progress.approvals, required: progress.required },
    );
  }
  const name = stepName(request);
  return name ? t("Waiting on {stepName}", { stepName: name }) : t("Waiting on someone else");
}

/** Whether a round's current step is its chain's last: approving it approves the post. */
export function isLastStep(request: Pick<ApprovalRequestDto, "chain" | "currentStep">): boolean {
  return request.currentStep >= request.chain.steps.length - 1;
}

/**
 * The approve-all confirmation, by what the selection would do: "Approve 2 posts?" when every
 * selected round is at its last step with one signature to give, "Approve your step on 2 posts?"
 * when any of them moves on to another step or needs another signature.
 */
export function batchTitle(selected: readonly ApprovalRequestDto[]): string {
  const count = selected.length;
  const finishes = selected.every(
    (request) =>
      isLastStep(request) &&
      stepProgress(request, null).approvals + 1 >= stepProgress(request, null).required,
  );
  return finishes
    ? tPlural(count, { one: "Approve {count} post?", other: "Approve {count} posts?" })
    : tPlural(count, {
        one: "Approve your step on {count} post?",
        other: "Approve your step on {count} posts?",
      });
}

/** "3 posts approved" */
export function approvedTitle(count: number): string {
  return tPlural(count, { one: "{count} post approved", other: "{count} posts approved" });
}

/** What an approve-all moved to the chain's next step; "" when nothing did. */
export function movedNote(count: number): string {
  if (count === 0) return "";
  return tPlural(count, {
    one: "{count} post moved on to the next step of the chain.",
    other: "{count} posts moved on to the next step of the chain.",
  });
}

/** What an approve-all left alone; "" when nothing was. */
export function skippedNote(count: number): string {
  if (count === 0) return "";
  return tPlural(count, { one: "{count} post skipped.", other: "{count} posts skipped." });
}

/** The toast after approve-all: what was approved outright, what moved on, what was skipped. */
export function approveAllNotice(result: {
  approvedCount: number;
  pendingCount: number;
  skippedCount: number;
}): { title: string; detail: string } {
  const skipped = skippedNote(result.skippedCount);
  if (result.approvedCount === 0 && result.pendingCount > 0) {
    const waits = tPlural(result.pendingCount, {
      one: "It waits on the next signature of the chain.",
      other: "They wait on the next signature of the chain.",
    });
    return {
      title: tPlural(result.pendingCount, {
        one: "Your step approved on {count} post",
        other: "Your step approved on {count} posts",
      }),
      detail: [waits, skipped].filter(Boolean).join(" "),
    };
  }
  return {
    title: approvedTitle(result.approvedCount),
    detail: [movedNote(result.pendingCount), skipped].filter(Boolean).join(" "),
  };
}
