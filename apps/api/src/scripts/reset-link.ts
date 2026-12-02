import { parseArgs } from "node:util";
import { createPrisma } from "@enmo/db";
import { Email, PASSWORD_RESET_TTL_MINUTES } from "@enmo/shared";
import { loadConfig } from "../config";
import { systemClock } from "../lib/clock";
import { isAppError } from "../lib/errors";
import { createServerPasswordReset } from "../services/password-resets";

/*
 * `reset-link --email <email>` on the server (/srv/enmo/bin/reset-link, docs/VPS.md): prints a
 * one-time link that sets a new password for that account, for when no other admin can make one in
 * the app. The link alone goes to stdout, everything else to stderr, so it can be piped somewhere
 * without being shown. Recorded in the audit log as made by the server.
 */

const USAGE = "Usage: reset-link --email <email>";

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { email: { type: "string" } }, strict: true });
  const email = Email.safeParse(values.email);
  if (!email.success) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const config = loadConfig();
  const origin = config.APP_ORIGINS[0];
  if (!origin) throw new Error("APP_ORIGINS is empty: there is no address to make a link for");
  const prisma = createPrisma(config.DATABASE_URL);
  try {
    const reset = await createServerPasswordReset({ prisma, clock: systemClock }, email.data);
    console.error(
      `One-time link for ${email.data}, works for ${PASSWORD_RESET_TTL_MINUTES} minutes:`,
    );
    console.log(new URL(reset.resetPath, origin).toString());
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    isAppError(error)
      ? error.message
      : `reset-link failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
