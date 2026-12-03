import type { DbClient, DbTransaction } from "@enmo/db";
import { openFootage } from "@enmo/providers";
import {
  REFERENCE_PHOTOS_OFFERED_MAX,
  type ReferencePhoto,
  type Shot,
  type VisualDirectInput,
  type VisualDirectOutput,
} from "@enmo/shared";
import sharp from "sharp";
import type { Deps } from "../deps";

type Db = DbClient | DbTransaction;

/*
 * The client's own photos as references for the image model (30 Nov 2026): the pictures the team
 * dropped into the client's files (brand files and references) AND described in the upload's note,
 * newest first. The note is the opt-in: a client's files are mostly finished designs (covers,
 * slides with words on them), which an image model would copy, so a picture is offered only once
 * someone has said what it shows (the Footage shelf's note). The Visual Director
 * sees what each shows and passes up to three to a shot (Shot.referenceIds); at render time their
 * bytes go to the provider, which uploads them to its own temporary storage, so our files stay
 * private. A photo that can't be read is left out of the render, never failing it.
 */

const PHOTO_KINDS = ["BRAND_FILE", "REFERENCE"] as const;
/** Larger files are skipped: a reference doesn't need a 40 MB original. */
const PHOTO_MAX_BYTES = 25 * 1024 * 1024;
/** The long edge a reference is sent at: enough for the model to read the product. */
const PHOTO_MAX_EDGE = 2048;

/** The photos the Visual Director may use for a client, newest first. */
export async function clientReferencePhotos(db: Db, clientId: string): Promise<ReferencePhoto[]> {
  const rows = await db.upload.findMany({
    where: {
      clientId,
      kind: { in: [...PHOTO_KINDS] },
      status: "READY",
      archivedAt: null,
      mimeType: { startsWith: "image/" },
      storageKey: { not: null },
      NOT: { note: "" },
    },
    orderBy: { createdAt: "desc" },
    take: REFERENCE_PHOTOS_OFFERED_MAX,
    select: { id: true, fileName: true, note: true },
  });
  return rows.map((row) => ({
    id: row.id,
    label: `${row.note.trim()} (${row.fileName})`.replace(/\s+/g, " ").slice(0, 300),
  }));
}

/**
 * The input as the Visual Director reads it, with the photos called photo1, photo2, … instead of by
 * their upload ids, and the way back for the shots it returns. Files uploaded together have ids that
 * differ in a few characters, and on 3 Dec 2026 a reel stopped because the model put the start of one
 * id on the end of another, three attempts running. Stored inputs, outputs and shots keep the ids.
 */
export function withPhotoNames(input: VisualDirectInput): {
  input: VisualDirectInput;
  restore(output: VisualDirectOutput): VisualDirectOutput;
} {
  const nameOf = new Map(input.references.map((photo, i) => [photo.id, `photo${i + 1}`]));
  const idOf = new Map([...nameOf].map(([id, name]) => [name, id]));
  // A photo no longer on file has no name; the shot that used it is planned without it.
  const through = (shot: Shot, names: ReadonlyMap<string, string>): Shot => ({
    ...shot,
    referenceIds: shot.referenceIds.flatMap((id) => names.get(id) ?? []),
  });
  return {
    input: {
      ...input,
      references: input.references.map((photo) => ({ ...photo, id: nameOf.get(photo.id)! })),
      previousShots: input.previousShots?.map((shot) => through(shot, nameOf)) ?? null,
    },
    restore: (output) => ({ ...output, shots: output.shots.map((shot) => through(shot, idOf)) }),
  };
}

/** The chosen photos as JPEG bytes, in order; ids of other clients or unreadable files drop out. */
export async function referenceImagesFor(
  deps: Pick<Deps, "prisma" | "storage" | "logger">,
  clientId: string,
  ids: readonly string[],
): Promise<{ bytes: Uint8Array; mimeType: string }[]> {
  if (ids.length === 0) return [];
  const rows = await deps.prisma.upload.findMany({
    where: { id: { in: [...ids] }, clientId, status: "READY", mimeType: { startsWith: "image/" } },
    select: { id: true, storageKey: true, bytes: true },
  });
  const images: { bytes: Uint8Array; mimeType: string }[] = [];
  for (const id of ids) {
    const row = rows.find((candidate) => candidate.id === id);
    if (!row?.storageKey || Number(row.bytes) > PHOTO_MAX_BYTES) continue;
    try {
      const object = await openFootage(deps.storage, row.storageKey);
      if (!object) continue;
      const chunks: Buffer[] = [];
      for await (const chunk of object.body as AsyncIterable<Buffer>) chunks.push(chunk);
      const jpeg = await sharp(Buffer.concat(chunks), { failOn: "error" })
        .rotate()
        .resize({
          width: PHOTO_MAX_EDGE,
          height: PHOTO_MAX_EDGE,
          fit: "inside",
          withoutEnlargement: true,
        })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 90 })
        .toBuffer();
      images.push({ bytes: new Uint8Array(jpeg), mimeType: "image/jpeg" });
    } catch (error) {
      deps.logger.warn({ err: error, uploadId: id }, "a reference photo was left out of a render");
    }
  }
  return images;
}
