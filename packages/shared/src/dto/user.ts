import { z } from "zod";
import { ClientAccess, Role } from "../enums";
import { Email, Id, IsoDateTime, listResponse } from "./common";

export const PersonName = z.string().trim().min(1).max(120);

/** Digits a phone number may have, country code included (E.164 allows 15). */
const PHONE_DIGITS = { min: 8, max: 15 } as const;

/**
 * A WhatsApp number as the person types it ("+20 100 123 4567", "00971 50 123 4567"), with its
 * country code; "" clears it. Stored as typed, trimmed; whatsappHref() keeps only the digits.
 */
export const WhatsAppNumber = z
  .string()
  .trim()
  .max(32)
  .refine(
    (value) => {
      if (value === "") return true;
      if (!/^\+?[\d\s().-]+$/.test(value)) return false;
      const digits = value.replace(/\D/g, "").replace(/^00/, "").length;
      return digits >= PHONE_DIGITS.min && digits <= PHONE_DIGITS.max;
    },
    { message: "Write the number with its country code, like +20 100 123 4567" },
  );

/** The languages of the app itself (a client's content has its own). */
export const AppLanguage = z.enum(["en", "ar"]);
export type AppLanguage = z.infer<typeof AppLanguage>;

export const UserDto = z.object({
  id: Id,
  email: Email,
  name: z.string(),
  role: Role,
  isActive: z.boolean(),
  lastLoginAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  /** WhatsApp number, "" when not given; optional so a session from an older API still parses. */
  phone: z.string().default(""),
  /** The language they chose for the app; null until they choose, or from an older API. */
  language: AppLanguage.nullable().default(null),
  /** Which client projects they see (seesEveryClient); ALL from an older API. */
  clientAccess: ClientAccess.default("ALL"),
  /** Their own client projects when clientAccess is CHOSEN, by id; else []. */
  clientIds: z.array(Id).default([]),
});
export type UserDto = z.infer<typeof UserDto>;

/** GET /v1/users */
export const UserListResponse = listResponse(UserDto);
export type UserListResponse = z.infer<typeof UserListResponse>;

/**
 * A teammate as the rest of the team sees them: no email, no sign-in history; their WhatsApp
 * number, so a teammate can send them a task.
 */
export const TeamMember = z.object({
  id: Id,
  name: z.string(),
  role: Role,
  isActive: z.boolean(),
  /** "" when not given; optional so a directory from an older API still parses. */
  phone: z.string().default(""),
});
export type TeamMember = z.infer<typeof TeamMember>;

/**
 * GET /v1/users/directory (clients.read): every account, deactivated ones included so approval
 * chains that still name them show a name rather than an id. Approval chains are edited by
 * clients.write holders, not only by admins, so they need the team without users.manage.
 */
export const TeamDirectoryResponse = listResponse(TeamMember);
export type TeamDirectoryResponse = z.infer<typeof TeamDirectoryResponse>;

/**
 * PATCH /v1/users/:id → UserDto. The API refuses to demote or deactivate the last active ADMIN,
 * or the caller themself.
 */
export const UpdateUserRequest = z
  .object({
    role: Role.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => body.role !== undefined || body.isActive !== undefined, {
    message: "Provide role and/or isActive",
  });
export type UpdateUserRequest = z.infer<typeof UpdateUserRequest>;

/** How many client projects one person can be given at once; more is every project. */
export const CLIENT_ACCESS_MAX = 200;

/**
 * PUT /v1/users/:id/clients → UserDto (users.manage): which client projects an Editor sees. With
 * CHOSEN, `clientIds` is the whole list of their projects; with ALL it is ignored and kept, so
 * switching back restores it.
 */
export const SetClientAccessRequest = z.object({
  clientAccess: ClientAccess,
  clientIds: z.array(Id).max(CLIENT_ACCESS_MAX).default([]),
});
export type SetClientAccessRequest = z.infer<typeof SetClientAccessRequest>;

/**
 * PUT /v1/users/:id/whatsapp → UserDto. The person sets their own number; an admin
 * (users.manage) sets anyone's.
 */
export const SetWhatsAppRequest = z.object({ phone: WhatsAppNumber });
export type SetWhatsAppRequest = z.infer<typeof SetWhatsAppRequest>;

/** PUT /v1/auth/language → SessionResponse: the signed-in person's own. */
export const SetLanguageRequest = z.object({ language: AppLanguage });
export type SetLanguageRequest = z.infer<typeof SetLanguageRequest>;
