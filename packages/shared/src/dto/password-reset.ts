import { z } from "zod";
import { NewPassword, SubmittedPassword } from "./auth";
import { Email, Id, IsoDateTime, listResponse } from "./common";

/*
 * Forgotten passwords. ENMO sends no email, so a person asks from the sign-in page, an admin makes a
 * one-time link for them and passes it on (WhatsApp, in person), and the link lets them set a new
 * password. The link's secret sits after the "#", the part of an address a browser never sends:
 * it reaches the API only in a request body, so it is in no server's or proxy's log, and a chat
 * app that fetches the address for a preview can't use it up.
 */

/** Long enough to pass on by hand, short enough that a forgotten message is worth nothing. */
export const PASSWORD_RESET_TTL_MINUTES = 60;

const RESET_PAGE = "/reset-password";

/** Web address of the page that sets the new password, with the one-time secret. */
export function passwordResetPath(token: string): string {
  return `${RESET_PAGE}#${token}`;
}

/** POST /v1/auth/password/forgot (public) → 204, whether or not the email has an account. */
export const ForgotPasswordRequest = z.object({ email: Email });
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequest>;

/** Any string is accepted: a malformed token gets the same answer as an unknown one. */
const ResetToken = z.string().min(1).max(256);

/** POST /v1/auth/password/reset/preview (public): whose account a link is for. */
export const PasswordResetPreviewRequest = z.object({ token: ResetToken });
export type PasswordResetPreviewRequest = z.infer<typeof PasswordResetPreviewRequest>;

export const PasswordResetPreviewResponse = z.object({
  name: z.string(),
  email: Email,
  expiresAt: IsoDateTime,
});
export type PasswordResetPreviewResponse = z.infer<typeof PasswordResetPreviewResponse>;

/** POST /v1/auth/password/reset (public) → 204; the person then signs in with the new password. */
export const ResetPasswordRequest = z.object({ token: ResetToken, password: NewPassword });
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequest>;

/**
 * POST /v1/users/:id/password-reset (users.manage): `currentPassword` is the admin's own. Making a
 * link hands over an account, so a signed-in browser alone is not enough.
 */
export const CreatePasswordResetRequest = z.object({ currentPassword: SubmittedPassword });
export type CreatePasswordResetRequest = z.infer<typeof CreatePasswordResetRequest>;

/** The link is only ever returned here; the database keeps its sha256. */
export const CreatePasswordResetResponse = z.object({
  userId: Id,
  resetPath: z.string().startsWith(`${RESET_PAGE}#`),
  expiresAt: IsoDateTime,
});
export type CreatePasswordResetResponse = z.infer<typeof CreatePasswordResetResponse>;

/** Where one person's reset stands; people with nothing open are not listed. */
export const PasswordResetState = z.object({
  userId: Id,
  name: z.string(),
  /** When they asked from the sign-in page; null once answered, dismissed or signed in since. */
  requestedAt: IsoDateTime.nullable(),
  /** The link that still works, if there is one. Never the link itself. */
  link: z.object({ expiresAt: IsoDateTime, createdBy: z.string().nullable() }).nullable(),
});
export type PasswordResetState = z.infer<typeof PasswordResetState>;

/** GET /v1/users/password-resets (users.manage) */
export const PasswordResetListResponse = listResponse(PasswordResetState);
export type PasswordResetListResponse = z.infer<typeof PasswordResetListResponse>;
