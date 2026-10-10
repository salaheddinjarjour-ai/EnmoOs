import type { ClientDto } from "@enmo/shared";

/* Phase 2 stub (docs/PHASE_2_PLAN.md): the client's contracts. A tab of the client page (Step A); unit F builds it. */
export function ContractsTab(_props: {
  client: ClientDto;
  /** Why the viewer can't change this client (their role, or the client is archived); null if they can. */
  readOnlyReason: string | null;
}) {
  return <p className="text-sm text-steel">This part of the client page is being built.</p>;
}
