import type { ChainActor, ClientAccess, Role } from "@enmo/shared";

/**
 * The signed-in teammate a service acts for. `id` and `role` decide approval-chain eligibility
 * (ChainActor), `name` labels what they wrote, `ip` goes on AuditLog rows; it also satisfies the
 * `Actor` that services/clients.ts auditChange() takes. Routes build it with serviceUserOf().
 */
export interface ServiceUser extends ChainActor {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
  readonly ip: string | null;
  /**
   * Which client projects they see (services/client-access.ts). Left out for someone the app acts
   * for outside a request (a plan started by itself), who is held to nothing by it.
   */
  readonly clientAccess?: ClientAccess;
}

export function toServiceUser(
  user: { id: string; name: string; role: Role; clientAccess?: ClientAccess },
  ip: string | null,
): ServiceUser {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    ip,
    ...(user.clientAccess ? { clientAccess: user.clientAccess } : {}),
  };
}
