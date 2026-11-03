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

/** The queue's description: "across all clients", or the one client the filter picked. */
export function approvalsScope(clientName: string | null): string {
  return clientName ? `for ${clientName}` : "across all clients";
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

function stepName(request: ApprovalRequestDto): string | null {
  return request.chain.steps[request.currentStep]?.name ?? null;
}

/** "Round 2 · step 1 of 2: Manager review" (the step count only for longer chains). */
export function roundLine(request: ApprovalRequestDto): string {
  const name = stepName(request);
  const steps = request.chain.steps.length;
  const step =
    steps > 1
      ? ` · step ${request.currentStep + 1} of ${steps}${name ? `: ${name}` : ""}`
      : name
        ? ` · ${name}`
        : "";
  return `Version ${request.round}${step}`;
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
  if (isSelectable(request)) return "Waiting for your OK";
  const progress = stepProgress(request, viewerId);
  if (progress.signed && progress.required > 1) {
    const left = progress.required - progress.approvals;
    return `You signed · ${progress.approvals} of ${progress.required} · ${left === 1 ? "one more approver" : `${left} more approvers`} needed`;
  }
  return `Waiting on ${stepName(request) ?? "someone else"}`;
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
  const posts = `${count} ${count === 1 ? "post" : "posts"}`;
  const finishes = selected.every(
    (request) =>
      isLastStep(request) &&
      stepProgress(request, null).approvals + 1 >= stepProgress(request, null).required,
  );
  return finishes ? `Approve ${posts}?` : `Approve your step on ${posts}?`;
}

/** The toast after approve-all: what was approved outright, what moved on, what was skipped. */
export function approveAllNotice(result: {
  approvedCount: number;
  pendingCount: number;
  skippedCount: number;
}): { title: string; detail: string } {
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  const skipped = result.skippedCount > 0 ? ` ${plural(result.skippedCount, "post")} skipped.` : "";
  if (result.approvedCount === 0 && result.pendingCount > 0) {
    return {
      title: `Your step approved on ${plural(result.pendingCount, "post")}`,
      detail: `${result.pendingCount === 1 ? "It waits" : "They wait"} on the next signature of the chain.${skipped}`,
    };
  }
  const moved =
    result.pendingCount > 0
      ? ` ${plural(result.pendingCount, "post")} moved on to the next step of the chain.`
      : "";
  return {
    title: `${plural(result.approvedCount, "post")} approved`,
    detail: `${moved}${skipped}`.trim(),
  };
}
