import { z } from "zod";
import { Capability } from "../rbac";
import { Email } from "./common";
import { UserDto } from "./user";

export const SESSION_COOKIE_NAME = "enmo_session";
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 256;

/** A password being set (invite accept, password change). */
export const NewPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH);

/** A password being checked; no length policy so old or wrong passwords still get a generic 401. */
export const SubmittedPassword = z.string().min(1).max(PASSWORD_MAX_LENGTH);

/** POST /v1/auth/login */
export const LoginRequest = z.object({
  email: Email,
  password: SubmittedPassword,
});
export type LoginRequest = z.infer<typeof LoginRequest>;

/** Returned by POST /auth/login, GET /auth/me and POST /invites/:token/accept. */
export const SessionResponse = z.object({
  user: UserDto,
  capabilities: z.array(Capability),
  /**
   * True until the person has been through the first sign-in prompt (create a client, open an
   * existing project, or skip): the app sends them to it once.
   */
  welcome: z.boolean(),
  /**
   * The newest realtime event id when the session was read ("0" before the first one). The page's
   * first stream replays from it (GET /events?lastEventId=), which covers whatever the page's first
   * reads missed, so it needn't read them again. Optional so a web app deployed before its API
   * still reads the session; without it the stream refetches the live queries when it opens.
   */
  lastEventId: z
    .string()
    .regex(/^\d{1,19}$/)
    .optional(),
});
export type SessionResponse = z.infer<typeof SessionResponse>;

/** POST /v1/auth/password → 204 */
export const ChangePasswordRequest = z
  .object({
    currentPassword: SubmittedPassword,
    newPassword: NewPassword,
  })
  .refine((body) => body.newPassword !== body.currentPassword, {
    message: "The new password must differ from the current one",
    path: ["newPassword"],
  });
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;

/**
 * POST /v1/auth/delete-account → 204: the signed-in person deletes their own account. Their
 * password confirms it is them; a wrong one is a field error on `password`, as for a change.
 */
export const DeleteAccountRequest = z.object({ password: SubmittedPassword });
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequest>;
