import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { createPrisma } from "@enmo/db";
import { createStorage } from "@enmo/providers";
import { loadConfig } from "../config";
import { storageConfigFrom } from "../deps";
import { importClient } from "./import-client/import";
import { ffTools } from "./import-client/media";
import { parseManifest } from "./import-client/manifest";

/*
 * Imports one client, and the work already made for it, from a manifest file:
 *
 *   pnpm --filter @enmo/api import-client <manifest.json> [--dry-run] [--existing] [--actor <admin email>]
 *
 * The manifest (see import-client/manifest.ts) names the client by slug, its profile, logo and skill
 * file, its campaigns with their posts (caption, date, platforms and the delivered files), and the
 * files that can't be assets (PDFs) as private uploads. Paths are relative to the manifest's folder.
 * It reads the same environment as the server (DATABASE_URL, STORAGE_DRIVER and its settings), so
 * it writes through the same Prisma client and storage driver as the API.
 *
 * --existing says the client is already there (a re-run, or updating ENMO): without it a taken slug is
 * refused, and with it an unknown slug is. A re-run never overwrites what a person changed in the app
 * (see import-client/import.ts); it lists what it left alone.
 *
 * Run it twice and nothing is duplicated: the client is found by slug, a campaign by name, a post by
 * its manifest ref, an asset or upload by its file path; changed fields are updated, new manifest
 * items are added. Posts come in as APPROVED with no publish job, so nothing is published.
 * --dry-run validates the manifest, reads the files and the database, and prints what it would do.
 *
 * On the live system: run it where DATABASE_URL, STORAGE_DRIVER=r2 and the R2_* settings (and
 * R2_PUBLIC_BASE_URL, which becomes the public address of every asset) are those of production, with
 * ffmpeg and ffprobe installed (FFMPEG_PATH, FFPROBE_PATH), after a database backup. The actor is
 * the first ADMIN unless --actor names one.
 */

const USAGE =
  "Usage: pnpm --filter @enmo/api import-client <manifest.json> [--dry-run] [--existing] [--actor <email>]";

class UsageError extends Error {}

async function main(): Promise<void> {
  let parsed;
  try {
    parsed = parseArgs({
      args: process.argv.slice(2).filter((arg) => arg !== "--"),
      options: {
        "dry-run": { type: "boolean" },
        existing: { type: "boolean" },
        actor: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  if (parsed.values.help) {
    console.log(USAGE);
    return;
  }
  const [manifestArg, ...extra] = parsed.positionals;
  if (!manifestArg || extra.length > 0) throw new UsageError("Give exactly one manifest file");
  const manifestPath = path.resolve(manifestArg);
  const manifest = parseManifest(await readFile(manifestPath, "utf8"));

  const config = loadConfig();
  const prisma = createPrisma(config.DATABASE_URL);
  try {
    const actorRow = parsed.values.actor
      ? await prisma.user.findUnique({ where: { email: parsed.values.actor.trim().toLowerCase() } })
      : await prisma.user.findFirst({
          where: { role: "ADMIN", isActive: true },
          orderBy: { createdAt: "asc" },
        });
    if (!actorRow)
      throw new Error("No user to act as: pass --actor <email> or create an admin first");

    const report = await importClient(
      {
        prisma,
        storage: createStorage(storageConfigFrom(config)),
        actor: { id: actorRow.id, ip: null },
        tools: ffTools(config),
        uploadMaxBytes: config.UPLOAD_MAX_BYTES,
        now: () => new Date(),
        log: (line) => console.log(line),
      },
      manifest,
      {
        dryRun: parsed.values["dry-run"] === true,
        existing: parsed.values.existing === true,
        manifestDir: path.dirname(manifestPath),
      },
    );
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof UsageError
      ? `${error.message}\n\n${USAGE}`
      : error instanceof Error
        ? error.message
        : error,
  );
  process.exitCode = 1;
});
