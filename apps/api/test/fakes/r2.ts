import { Readable } from "node:stream";
import {
  type DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
  S3ServiceException,
  type GetObjectCommandOutput,
} from "@aws-sdk/client-s3";
import type { R2Client } from "@enmo/providers";

/*
 * Cloudflare R2 in memory, behind the R2Client the R2Storage uses: several buckets, byte ranges
 * like S3's (an end past the object's is cut, a start past it is 416 InvalidRange), the stored
 * content type and cache header, and every command it was sent.
 */

type Command = PutObjectCommand | GetObjectCommand | HeadObjectCommand | DeleteObjectCommand;

export interface FakeR2Object {
  body: Buffer;
  contentType: string | undefined;
  cacheControl: string | undefined;
}

export function fakeR2() {
  /** "bucket/key" → the object. */
  const objects = new Map<string, FakeR2Object>();
  const commands: Command[] = [];
  const missing = (Error: typeof NoSuchKey | typeof NotFound) =>
    new Error({ message: "missing", $metadata: { httpStatusCode: 404 } });

  const send = async (command: Command): Promise<unknown> => {
    commands.push(command);
    const id = `${command.input.Bucket}/${command.input.Key}`;
    if (command instanceof PutObjectCommand) {
      const input = command.input.Body as Readable | Uint8Array;
      const chunks: Buffer[] = [];
      if (input instanceof Readable) {
        for await (const chunk of input) chunks.push(Buffer.from(chunk as Uint8Array));
      } else {
        chunks.push(Buffer.from(input));
      }
      objects.set(id, {
        body: Buffer.concat(chunks),
        contentType: command.input.ContentType,
        cacheControl: command.input.CacheControl,
      });
      return { $metadata: {} };
    }
    const object = objects.get(id);
    if (command instanceof HeadObjectCommand) {
      if (!object) throw missing(NotFound);
      return { $metadata: {}, ContentLength: object.body.length, ContentType: object.contentType };
    }
    if (command instanceof GetObjectCommand) {
      if (!object) throw missing(NoSuchKey);
      const total = object.body.length;
      const asked = /^bytes=(\d+)-(\d+)$/.exec(command.input.Range ?? "");
      if (asked && Number(asked[1]) >= total) {
        throw new S3ServiceException({
          name: "InvalidRange",
          $fault: "client",
          $metadata: { httpStatusCode: 416 },
          message: "The requested range is not satisfiable",
        });
      }
      const start = asked ? Number(asked[1]) : 0;
      const end = asked ? Math.min(Number(asked[2]), total - 1) : total - 1;
      const slice = object.body.subarray(start, end + 1);
      return {
        $metadata: {},
        ContentType: object.contentType,
        ContentLength: slice.length,
        ...(asked ? { ContentRange: `bytes ${start}-${end}/${total}` } : {}),
        Body: Readable.from([slice]) as unknown as GetObjectCommandOutput["Body"],
      };
    }
    objects.delete(id);
    return { $metadata: {} };
  };

  return { client: { send } as unknown as R2Client, objects, commands };
}
