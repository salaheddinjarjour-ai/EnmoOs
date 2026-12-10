import { mkdir } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import {
  IdParams,
  TranscribeUploadBody,
  TranscriptDto,
  UPLOAD_TUS_PATH,
  UploadDetailQuery,
  UploadDto,
  UploadFileQuery,
  UploadListQuery,
  UploadListResponse,
  UploadNoteBody,
} from "@enmo/shared";
import { FileStore } from "@tus/file-store";
import { EVENTS, Server as TusServer } from "@tus/server";
import type { FastifyReply, FastifyRequest } from "fastify";
import { notFound } from "../lib/errors";
import { requireCap } from "../plugins/rbac";
import { rateLimitGuard } from "../plugins/security";
import { sendStoredFile } from "../lib/stored-file";
import type { ServiceUser } from "../services/actor";
import {
  archiveUpload,
  cancelTusUpload,
  createTusUpload,
  failAbandonedUploads,
  finalizeTusUpload,
  getTranscript,
  getUpload,
  getUploadFile,
  listUploads,
  requestTranscription,
  requireOwnTusUpload,
  UPLOAD_ABANDONED_AFTER_MS,
  UPLOAD_CREATE_RATE_LIMIT,
  updateUploadNote,
  uploadStagingDir,
} from "../services/uploads";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";
import type { ClientRule, ClientTouch } from "../plugins/client-access";
import { viewer } from "../plugins/client-access";

/*
 * Uploads, voice notes and transcripts (Phase 2, unit B):
 *   POST   /uploads/tus         uploads.write  tus: start a resumable upload. The client, kind, file
 *                                              name and type travel in Upload-Metadata; the row
 *                                              exists (UPLOADING) from here on. One user may have a
 *                                              limited number of unfinished uploads and bytes
 *                                              (429), and start them at a limited rate (429).
 *   HEAD|PATCH|DELETE
 *          /uploads/tus/:id     uploads.write  tus: where it stopped, send the next bytes, cancel.
 *                                              Only the user who started an upload may touch it.
 *   GET    /uploads             uploads.read   newest first; ?clientId&campaignId&kind&status
 *                                              &includeArchived&limit
 *   GET    /uploads/:id         uploads.read   ?clientId: an id from another client is a 404
 *   GET    /uploads/:id/file    uploads.read   the stored bytes, to a signed-in team member only:
 *                                              Range (206), ?download=1, ?clientId as above. An
 *                                              upload is private: this is the only way to read it.
 *   GET    /uploads/:id/transcript             text, language and timed segments
 *   PATCH  /uploads/:id         uploads.write  the uploader's note
 *   POST   /uploads/:id/archive uploads.write  hide it from lists
 *   POST   /uploads/:id/transcribe             202: ask again, optionally in a given language
 *
 * The tus server (@tus/server) writes each chunk straight from the request into a staging file
 * (@tus/file-store), so a body is never held in memory; when the last byte lands the file is
 * streamed into Storage (local disk or R2) in the background and the row becomes READY.
 */

/** Database ids are cuids; anything else can't be an upload and never reaches the tus server. */
const UPLOAD_ID = /^[A-Za-z0-9]{10,64}$/;

type NodeRequestLike = { runtime?: { node?: { req?: IncomingMessage } } };

export const uploadsRoutes: RouteModule = async (app) => {
  const { deps } = app;

  /* ── tus ── */

  const staging = uploadStagingDir(deps.config);
  await mkdir(staging, { recursive: true });
  const datastore = new FileStore({
    directory: staging,
    expirationPeriodInMilliseconds: UPLOAD_ABANDONED_AFTER_MS,
  });
  /** Who made each in-flight tus request: the naming function runs inside the tus server. */
  const callers = new WeakMap<IncomingMessage, ServiceUser>();
  /**
   * The upload id the route validated (and whose owner was checked) for each in-flight request.
   * tus must act on exactly this id: left alone it reads the id from the last "/" segment of the
   * whole URL, query string included, so `.../tus/<own id>?x=/<someone else's id>` would pass the
   * ownership check on one upload and operate on another.
   */
  const checkedIds = new WeakMap<IncomingMessage, string>();

  const tus = new TusServer({
    path: UPLOAD_TUS_PATH,
    datastore,
    maxSize: deps.config.UPLOAD_MAX_BYTES,
    relativeLocation: true,
    allowedOrigins: [...deps.config.APP_ORIGINS],
    allowedCredentials: true,
    getFileIdFromRequest: (req) => {
      const raw = (req as unknown as NodeRequestLike).runtime?.node?.req;
      return raw ? checkedIds.get(raw) : undefined;
    },
    // The upload's id is its row's id, made (and checked) before the first byte is accepted.
    namingFunction: (req, metadata) => {
      const raw = (req as unknown as NodeRequestLike).runtime?.node?.req;
      const user = raw ? callers.get(raw) : undefined;
      if (!user) throw notFound("Upload");
      return createTusUpload(deps, user, {
        metadata,
        uploadLength: req.headers.get("upload-length"),
      });
    },
  });

  // Moving a finished file into Storage can take a while (gigabytes to R2), so the last PATCH is
  // answered first. app.close() waits for what is still moving.
  const finishing = new Set<Promise<void>>();
  const track = (task: Promise<void>) => {
    const tracked = task.finally(() => finishing.delete(tracked));
    finishing.add(tracked);
  };
  tus.on(EVENTS.POST_FINISH, (_req, _res, upload) => {
    track(
      finalizeTusUpload(
        deps,
        upload.id,
        upload.size ?? upload.offset,
        path.join(staging, upload.id),
        () => datastore.remove(upload.id),
      ),
    );
  });
  tus.on(EVENTS.POST_TERMINATE, (_req, _res, id) => {
    track(cancelTusUpload(deps, id));
  });
  // An upload nobody finishes would sit in staging for ever: forget it after a few days, hourly.
  const sweep = async () => {
    await tus.cleanUpExpiredUploads();
    await failAbandonedUploads(
      deps,
      new Date(deps.clock.now().getTime() - UPLOAD_ABANDONED_AFTER_MS),
    );
  };
  const sweepAndLog = () =>
    track(sweep().catch((error: unknown) => app.log.warn({ err: error }, "upload sweep failed")));
  sweepAndLog();
  const sweeper = setInterval(sweepAndLog, 60 * 60 * 1000);
  sweeper.unref();
  app.addHook("onClose", async () => {
    clearInterval(sweeper);
    await Promise.allSettled([...finishing]);
  });

  // The chunks are read by the tus server itself, off the raw request: Fastify must not touch them.
  app.addContentTypeParser("application/offset+octet-stream", (_request, _payload, done) => {
    done(null);
  });

  async function handleTus(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const user = serviceUserOf(request);
    const { id } = request.params as { id?: string };
    if (id !== undefined) {
      if (!UPLOAD_ID.test(id)) throw notFound("Upload");
      await requireOwnTusUpload(deps, user, id);
      checkedIds.set(request.raw, id);
    }
    callers.set(request.raw, user);
    // What the hooks already decided (security headers, a refreshed session cookie) rides along.
    for (const [name, value] of Object.entries(reply.getHeaders())) {
      if (value !== undefined) reply.raw.setHeader(name, value);
    }
    void reply.hijack();
    try {
      await tus.handle(request.raw, reply.raw);
    } catch (error) {
      request.log.error({ err: error }, "tus request failed");
      if (!reply.raw.headersSent) reply.raw.statusCode = 500;
      reply.raw.end();
    }
  }

  // Starting an upload is what costs: a row now and staged bytes after. Counted per signed-in user,
  // refused starts included (the guard runs before the handler decides).
  const createRateLimit = rateLimitGuard(
    app,
    [
      {
        ...UPLOAD_CREATE_RATE_LIMIT,
        keyGenerator: (request) => `user:${request.user?.id ?? ""}`,
      },
    ],
    (seconds) => `You are starting uploads too fast. Try again in ${seconds}s.`,
  );

  const tusAccess = { onRequest: requireCap("uploads.write") } as const;
  app.route({
    method: "POST",
    url: "/uploads/tus",
    ...tusAccess,
    // The client project (and campaign) a new upload is for are in its Upload-Metadata header.
    config: { rawUploadBody: true, clients: tusTouches },
    preHandler: createRateLimit,
    handler: handleTus,
  });
  app.route({
    method: ["HEAD", "PATCH", "DELETE"],
    url: "/uploads/tus/:id",
    ...tusAccess,
    // Only the person who started an upload goes on with it (requireOwnTusUpload).
    config: { rawUploadBody: true, clients: "none" },
    handler: handleTus,
  });

  /* ── the Footage shelf and transcripts ── */

  app.get(
    "/uploads",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("uploads.read"),
      schema: { querystring: UploadListQuery, response: { 200: UploadListResponse } },
    },
    async (request) => listUploads(deps, request.query, await viewer(request)),
  );

  app.get(
    "/uploads/:id",
    {
      onRequest: requireCap("uploads.read"),
      schema: { params: IdParams, querystring: UploadDetailQuery, response: { 200: UploadDto } },
    },
    (request) => getUpload(deps, request.params.id, request.query.clientId),
  );

  app.get(
    "/uploads/:id/file",
    {
      onRequest: requireCap("uploads.read"),
      schema: { params: IdParams, querystring: UploadFileQuery },
    },
    async (request, reply) => {
      const file = await getUploadFile(deps, request.params.id, request.query.clientId);
      return sendStoredFile(deps.storage, request, reply, {
        key: file.key,
        fileName: file.fileName,
        fallbackName: "recording",
        download: request.query.download,
      });
    },
  );

  app.get(
    "/uploads/:id/transcript",
    {
      onRequest: requireCap("uploads.read"),
      schema: {
        params: IdParams,
        querystring: UploadDetailQuery,
        response: { 200: TranscriptDto },
      },
    },
    (request) => getTranscript(deps, request.params.id, request.query.clientId),
  );

  app.patch(
    "/uploads/:id",
    {
      onRequest: requireCap("uploads.write"),
      schema: {
        params: IdParams,
        querystring: UploadDetailQuery,
        body: UploadNoteBody,
        response: { 200: UploadDto },
      },
    },
    (request) =>
      updateUploadNote(deps, request.params.id, request.body.note, request.query.clientId),
  );

  app.post(
    "/uploads/:id/archive",
    {
      onRequest: requireCap("uploads.write"),
      schema: { params: IdParams, querystring: UploadDetailQuery, response: { 200: UploadDto } },
    },
    (request) => archiveUpload(deps, request.params.id, request.query.clientId),
  );

  app.post(
    "/uploads/:id/transcribe",
    {
      onRequest: requireCap("uploads.write"),
      // The language is optional, so the whole body may be too (a POST without one reads as null).
      schema: {
        params: IdParams,
        querystring: UploadDetailQuery,
        body: TranscribeUploadBody.nullish(),
        response: { 202: UploadDto },
      },
    },
    async (request, reply) => {
      const upload = await requestTranscription(
        deps,
        serviceUserOf(request),
        request.params.id,
        request.body ?? { language: null },
        request.query.clientId,
      );
      return reply.status(202).send(upload);
    },
  );
};

/** tus's Upload-Metadata: "key base64value,key base64value". */
function tusMetadata(header: string | string[] | undefined): Map<string, string> {
  const entries = [header ?? ""]
    .flat()
    .join(",")
    .split(",")
    .map((pair) => pair.trim().split(/\s+/))
    .filter(([key]) => key);
  return new Map(
    entries.map(([key, value]) => [
      key!,
      value ? Buffer.from(value, "base64").toString("utf8") : "",
    ]),
  );
}

/** The client project and campaign a new upload names, for plugins/client-access.ts. */
const tusTouches: ClientRule = async (request) => {
  const metadata = tusMetadata(request.headers["upload-metadata"]);
  const touches: ClientTouch[] = [];
  const clientId = metadata.get("clientId");
  if (clientId) touches.push({ clientId, what: "Client" });
  const campaignId = metadata.get("campaignId");
  if (campaignId) {
    const campaign = await request.server.deps.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { clientId: true, createdById: true },
    });
    if (campaign) {
      touches.push({
        clientId: campaign.clientId,
        people: [campaign.createdById],
        what: "Campaign",
      });
    }
  }
  return touches;
};
