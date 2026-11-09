import { z } from "zod";
import type { Role } from "./enums";

export const CAPABILITIES = [
  "users.manage",
  "invites.manage",
  "audit.read",
  "clients.read",
  "campaigns.read",
  "posts.read",
  "assets.read",
  "calendar.read",
  "dashboard.read",
  "budget.read",
  "clients.create",
  "design.use",
  "clients.write",
  "clients.archive",
  "socialAccounts.manage",
  "campaigns.create",
  "chat.post",
  "plan.requestChanges",
  "posts.editCopy",
  "assets.regenerate",
  "plan.approve",
  "tasks.resolveEscalation",
  "campaigns.archive",
  "approvals.decide",
  "approvals.approveAll",
  "publish.reschedule",
  "publish.cancel",
  "publish.retry",
  "analyst.run",
  // Phase 2 (docs/PHASE_2_PLAN.md)
  "uploads.read",
  "uploads.write",
  "clips.manage",
  "brainstorm.read",
  "brainstorm.write",
  "clientProfile.write",
  "clientProfile.setup",
  "shareLinks.manage",
  "clientReviews.handle",
  "reports.read",
  "reports.manage",
  "contracts.read",
  "contracts.manage",
  "mediaPlans.read",
  "mediaPlans.request",
  "mediaPlans.approve",
  "integrations.read",
  "design.manage",
  // Team tasks: the team's own board.
  "teamTasks.read",
  "teamTasks.write",
] as const;

export const Capability = z.enum(CAPABILITIES);
export type Capability = z.infer<typeof Capability>;

const EVERYONE = [
  "clients.read",
  "campaigns.read",
  "posts.read",
  "assets.read",
  "calendar.read",
  "dashboard.read",
  "budget.read",
  // Anyone on the team may start a client project: a name is enough. What a client's settings,
  // approval chain and accounts are stays with clients.write.
  "clients.create",
  "design.use",
  "campaigns.create",
  "chat.post",
  "plan.requestChanges",
  "posts.editCopy",
  "assets.regenerate",
  // Holding this only lets a user attempt a decision; the approval chain decides per step
  // (see canDecideStep in approval-chain.ts).
  "approvals.decide",
  // Phase 2: everyone works with the client's material and reads what goes to the client.
  "uploads.read",
  "uploads.write",
  "clips.manage",
  "brainstorm.read",
  "brainstorm.write",
  "clientReviews.handle",
  // Holding this only lets a user attempt to shape a client's profile; the service allows it for
  // clientProfile.write holders, and for the person who created the client while its setup is
  // still open (services/client-setup.ts).
  "clientProfile.setup",
  "reports.read",
  "contracts.read",
  "mediaPlans.read",
  "mediaPlans.request",
  // Everyone keeps the board: adds tasks, gives them to each other, moves and comments.
  "teamTasks.read",
  "teamTasks.write",
] as const satisfies readonly Capability[];

const MANAGER_AND_UP = [
  "clients.write",
  "plan.approve",
  "tasks.resolveEscalation",
  "campaigns.archive",
  // Still limited to the chain steps the user is eligible for.
  "approvals.approveAll",
  "publish.reschedule",
  "publish.cancel",
  "publish.retry",
  "analyst.run",
  // Phase 2: what reaches the client, binds the company or changes how agents see a client.
  "clientProfile.write",
  "shareLinks.manage",
  "reports.manage",
  "contracts.manage",
  "mediaPlans.approve",
  // Which outside services have their keys set (never the keys themselves).
  "integrations.read",
] as const satisfies readonly Capability[];

const ADMIN_ONLY = [
  "users.manage",
  "invites.manage",
  "audit.read",
  "clients.archive",
  "socialAccounts.manage",
  // The Design workspace's settings, agents, providers and installs are shared by every client.
  "design.manage",
] as const satisfies readonly Capability[];

/** The RBAC matrix from DESIGN §E. */
export const ROLE_CAPABILITIES: Readonly<Record<Role, readonly Capability[]>> = {
  ADMIN: [...EVERYONE, ...MANAGER_AND_UP, ...ADMIN_ONLY],
  MANAGER: [...EVERYONE, ...MANAGER_AND_UP],
  EDITOR: [...EVERYONE],
};

const ROLE_CAPABILITY_SETS: Readonly<Record<Role, ReadonlySet<Capability>>> = {
  ADMIN: new Set(ROLE_CAPABILITIES.ADMIN),
  MANAGER: new Set(ROLE_CAPABILITIES.MANAGER),
  EDITOR: new Set(ROLE_CAPABILITIES.EDITOR),
};

export function can(role: Role, capability: Capability): boolean {
  return ROLE_CAPABILITY_SETS[role].has(capability);
}

/** Capabilities in canonical CAPABILITIES order, for session payloads. */
export function capabilitiesFor(role: Role): Capability[] {
  return CAPABILITIES.filter((capability) => can(role, capability));
}
