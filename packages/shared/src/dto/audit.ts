import { z } from "zod";
import { Id, IsoDateTime, UserRef } from "./common";

/** Well-known AuditLog.action values; the column is free text so later phases can add more. */
export const AUDIT_ACTIONS = {
  authLogin: "auth.login",
  authLoginFailed: "auth.login_failed",
  authLogout: "auth.logout",
  authPasswordChange: "auth.password_change",
  /** Someone asked for a reset link from the sign-in page (data: the email as typed). */
  authPasswordResetRequest: "auth.password_reset_request",
  /** A reset link was used: the password changed and every session ended. */
  authPasswordReset: "auth.password_reset",
  /** An admin (or, with no actor, the server's reset-link command) made a reset link. */
  userPasswordResetLink: "user.password_reset_link",
  /** Making a link was refused: the admin's own password was wrong. */
  userPasswordResetRefused: "user.password_reset_refused",
  /** An admin cancelled a link or put a request aside. */
  userPasswordResetCancel: "user.password_reset_cancel",
  /** An account created outside the invite flow: the create-admin CLI or the SEED_ADMIN_* boot. */
  userCreate: "user.create",
  userInvite: "user.invite",
  userUpdate: "user.update",
  /**
   * Someone deleted their own account: its personal data erased and every session ended. The row
   * says only what was stopped (counts, stalled approval chains), never who they were.
   */
  userDeletedSelf: "user.deleted_self",
  /** Which client projects an Editor sees (data: clientAccess, the projects given and taken). */
  userClientAccess: "user.client_access",
  inviteRevoke: "invite.revoke",
  inviteAccept: "invite.accept",
  clientCreate: "client.create",
  clientUpdate: "client.update",
  clientApprovalChain: "client.approval_chain",
  clientArchive: "client.archive",
  clientSetupComplete: "client.setup_complete",
  /**
   * How many scheduled posts were taken off the schedule when a client's approval was switched on
   * (data: heldPosts). Its own row, after the client.update it follows: the holds happen once
   * that change has committed, and an audit row is never changed after it is written.
   */
  clientPostsHeld: "client.posts_held",
  socialAccountConnect: "social_account.connect",
  socialAccountDisconnect: "social_account.disconnect",
  socialAccountCheck: "social_account.check",
  /** The account a client's posts on its platform publish through (SocialAccount.isPrimary). */
  socialAccountPrimary: "social_account.primary",
  planApprove: "plan.approve",
  /**
   * A change to a proposed plan was asked for (entityType TaskGraph; data: the chat message that
   * carries the request, the version it asks for). The sweep that picks up a lost Manager reply
   * tells a change request from ordinary conversation by this row.
   */
  planRequestChanges: "plan.request_changes",
  approvalApproveAll: "approval.approve_all",
  publishSchedule: "publish.schedule",
  publishReschedule: "publish.reschedule",
  publishCancel: "publish.cancel",
  publishRetry: "publish.retry",
  /** A suggested publishing time approved, or changed to another, in the publishing plan. */
  publishScheduleApprove: "publish.schedule_approve",
  publishScheduleChange: "publish.schedule_change",
  // Phase 2
  shareLinkCreate: "share_link.create",
  shareLinkRevoke: "share_link.revoke",
  clientReview: "client_review.submit",
  clientReviewHandle: "client_review.handle",
  reportSend: "report.send",
  contractSend: "contract.send",
  contractAccept: "contract.accept",
  contractDecline: "contract.decline",
  contractVoid: "contract.void",
  mediaPlanApprove: "media_plan.approve",
  /** A finished clip was made a post (entityType ClipCandidate; data names the post). */
  clipPost: "clip.post",
  /** A new version of a campaign's media plan was asked for. */
  mediaPlanRequest: "media_plan.request",
  /** The team taught the agents from an upload in the Team tab (entityType TeamUpload). */
  teamTeach: "team.teach",
  /** An upload's changes were taken back as a whole. */
  teamTeachUndo: "team.teach_undo",
  /** A manager sent a plan back with feedback; the next version answers it. */
  mediaPlanRevise: "media_plan.revise",
  clientSkillWrite: "client_skill.write",
  brandKitApply: "brand_kit.apply",
  /** A person accepted (parts of) an onboarding proposal; the client and its skill file changed. */
  onboardingAccept: "onboarding.accept",
  /** A save of the client's per-service ids (Client.connections). */
  clientConnections: "client.connections",
  /**
   * A Manager campaign step (intake, plan) that couldn't finish: it escalated, or its job ran out
   * of retries (no actor; entityType Campaign; data: step, kind, reason, message). The Command
   * Center lists it as an alert until the Manager answers the thread again.
   */
  managerFailed: "manager.failed",
  /**
   * A person pressed Retry on a stopped step (entityType AgentTask). The data keeps what the
   * retry replaced: the status it stopped in, the stored error and the attempts it had made.
   */
  taskRetry: "task.retry",
  /** A person kept the best takes of a stopped visuals step (entityType AgentTask). */
  taskAcceptBest: "task.accept_best",
  /** A health item set aside, or brought back (entityType HealthItem; data: fingerprint). */
  healthAcknowledge: "health.acknowledge",
  healthUnacknowledge: "health.unacknowledge",
} as const;
export type KnownAuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export const AuditLogDto = z.object({
  id: Id,
  actor: UserRef.nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string().nullable(),
  data: z.unknown().nullable(),
  ip: z.string().nullable(),
  createdAt: IsoDateTime,
});
export type AuditLogDto = z.infer<typeof AuditLogDto>;

/** GET /v1/audit — newest first, keyset-paginated by id. */
export const AuditListQuery = z.object({
  action: z.string().max(100).optional(),
  entityType: z.string().max(100).optional(),
  entityId: z.string().max(100).optional(),
  actorId: Id.optional(),
  cursor: Id.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type AuditListQuery = z.infer<typeof AuditListQuery>;

export const AuditListResponse = z.object({
  items: z.array(AuditLogDto),
  nextCursor: Id.nullable(),
});
export type AuditListResponse = z.infer<typeof AuditListResponse>;
