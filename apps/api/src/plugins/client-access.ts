import type { DbClient } from "@enmo/db";
import { can, seesEveryClient, type Capability } from "@enmo/shared";
import type { FastifyRequest, RouteOptions } from "fastify";
import { notFound } from "../lib/errors";
import { clientScopeOf, type ClientScope, type Viewer } from "../services/client-access";
import { currentUser } from "./auth";

/*
 * Client projects per person (services/client-access.ts), checked on every request in one place.
 * An Editor limited to their own client projects gets "not found" for anything of another project,
 * whichever route it is asked through.
 *
 * Every route an Editor can reach says what it touches, and the app refuses to boot when one says
 * nothing (as rbac.ts does for access rules), so a new route can't leak a project by being
 * forgotten. A route touches:
 *   - the row in its address, read from ENTITIES by the path before `/:id` (`/campaigns/:id/…`);
 *   - the rows its query and body name, read from FIELDS (`?clientId=`, `{ campaignId }`, …);
 *   - and, by its `config.clients`, nothing else ("none": not a client's data), lists the service
 *     narrows to the person's projects ("scoped": it reads clientScope(request)), only its fields
 *     ("fields"), or rows a function names.
 * Routes only managers and admins can call need nothing: they see every project.
 */

/**
 * A row a request touches: its client project, and for a row with none (a campaign before its
 * brief names one, a task about no client) the people it belongs to.
 */
export interface ClientTouch {
  clientId: string | null;
  people?: readonly (string | null)[];
  /** What the 404 calls it. */
  what: string;
}

type TouchResolver = (request: FastifyRequest) => Promise<readonly (ClientTouch | null)[]>;

export type ClientRule = "none" | "scoped" | "fields" | TouchResolver;

declare module "fastify" {
  interface FastifyContextConfig {
    /** What the route touches beyond its address and fields (see the top of plugins/client-access.ts). */
    clients?: ClientRule;
  }
}

type RowResolver = (db: DbClient, id: string) => Promise<ClientTouch | null>;

const campaignTouch = (
  campaign: { clientId: string | null; createdById: string } | null,
  what = "Campaign",
): ClientTouch | null =>
  campaign && { clientId: campaign.clientId, people: [campaign.createdById], what };

const OWNED_CAMPAIGN = { select: { clientId: true, createdById: true } } as const;

const threadTouch: RowResolver = async (db, id) => {
  const thread = await db.chatThread.findUnique({
    where: { id },
    select: { clientId: true, createdById: true, campaign: OWNED_CAMPAIGN },
  });
  if (!thread) return null;
  if (thread.campaign) return campaignTouch(thread.campaign, "Thread");
  return { clientId: thread.clientId, people: [thread.createdById], what: "Thread" };
};

const clientOf =
  (what: string, find: (db: DbClient, id: string) => Promise<{ clientId: string } | null>) =>
  async (db: DbClient, id: string): Promise<ClientTouch | null> => {
    const row = await find(db, id);
    return row && { clientId: row.clientId, what };
  };

const CLIENT_ID = { clientId: true } as const;

/** The row named in an address, by the path before its `/:id`. */
const ENTITIES: Readonly<Record<string, RowResolver>> = {
  "/clients": (_db, id) => Promise.resolve({ clientId: id, what: "Client" }),
  "/campaigns": async (db, id) =>
    campaignTouch(await db.campaign.findUnique({ where: { id }, ...OWNED_CAMPAIGN })),
  "/task-graphs": async (db, id) => {
    const graph = await db.taskGraph.findUnique({
      where: { id },
      select: { campaign: OWNED_CAMPAIGN },
    });
    return graph && campaignTouch(graph.campaign, "Plan");
  },
  "/agent-runs": async (db, id) => {
    const run = await db.agentRun.findUnique({
      where: { id },
      select: { clientId: true, campaign: OWNED_CAMPAIGN },
    });
    if (!run) return null;
    if (run.clientId) return { clientId: run.clientId, what: "Agent run" };
    // A run of no client and no campaign (the reader of a new conversation's first message).
    return run.campaign ? campaignTouch(run.campaign, "Agent run") : { clientId: null, what: "" };
  },
  "/threads": threadTouch,
  "/conversations": threadTouch,
  "/posts": clientOf("Post", (db, id) => db.post.findUnique({ where: { id }, select: CLIENT_ID })),
  "/assets": clientOf("Asset", (db, id) =>
    db.asset.findUnique({ where: { id }, select: CLIENT_ID }),
  ),
  "/approvals": async (db, id) => {
    const approval = await db.approvalRequest.findUnique({
      where: { id },
      select: { post: { select: CLIENT_ID } },
    });
    return approval && { clientId: approval.post.clientId, what: "Approval" };
  },
  "/client-reviews": async (db, id) => {
    const review = await db.clientReview.findUnique({
      where: { id },
      select: { post: { select: CLIENT_ID } },
    });
    return review && { clientId: review.post.clientId, what: "Review" };
  },
  "/brainstorm": clientOf("Idea", (db, id) =>
    db.brainstormItem.findUnique({ where: { id }, select: CLIENT_ID }),
  ),
  "/clips": clientOf("Clip", (db, id) =>
    db.clipCandidate.findUnique({ where: { id }, select: CLIENT_ID }),
  ),
  "/uploads": clientOf("Upload", (db, id) =>
    db.upload.findUnique({ where: { id }, select: CLIENT_ID }),
  ),
  "/contracts": clientOf("Contract", (db, id) =>
    db.contract.findUnique({ where: { id }, select: CLIENT_ID }),
  ),
  "/reports": clientOf("Report", (db, id) =>
    db.clientReport.findUnique({ where: { id }, select: CLIENT_ID }),
  ),
  "/media-plans": clientOf("Media plan", (db, id) =>
    db.mediaPlan.findUnique({ where: { id }, select: CLIENT_ID }),
  ),
  "/design/artifacts": clientOf("Design", (db, id) =>
    db.designArtifact.findUnique({ where: { id }, select: CLIENT_ID }),
  ),
  "/schedule-proposals": clientOf("Suggested time", (db, id) =>
    db.scheduleProposal.findUnique({ where: { id }, select: CLIENT_ID }),
  ),
  "/team-tasks": async (db, id) => {
    const task = await db.teamTask.findUnique({
      where: { id },
      select: {
        clientId: true,
        createdById: true,
        assigneeId: true,
        assignees: { select: { userId: true } },
      },
    });
    return (
      task && {
        clientId: task.clientId,
        people: [task.createdById, task.assigneeId, ...task.assignees.map((one) => one.userId)],
        what: "Task",
      }
    );
  },
  "/projects": async (db, id) => {
    const project = await db.project.findUnique({
      where: { id },
      select: { clientId: true, ownerId: true, createdById: true },
    });
    return (
      project && {
        clientId: project.clientId,
        people: [project.ownerId, project.createdById],
        what: "Project",
      }
    );
  },
};

/** The rows a request's query and body name, by field. */
const FIELDS: Readonly<Record<string, RowResolver>> = {
  clientId: ENTITIES["/clients"]!,
  campaignId: ENTITIES["/campaigns"]!,
  threadId: threadTouch,
  postId: ENTITIES["/posts"]!,
  assetId: ENTITIES["/assets"]!,
  uploadId: ENTITIES["/uploads"]!,
  contractId: ENTITIES["/contracts"]!,
  reportId: ENTITIES["/reports"]!,
  projectId: ENTITIES["/projects"]!,
};

const ADDRESS = /^(?:\/v1)?((?:\/[a-z-]+){1,2}?)\/:id(?:\/|$)/;

/** The resolver for the row in a route's address, when its path names one. */
function addressResolver(url: string): RowResolver | null {
  const path = ADDRESS.exec(url)?.[1];
  return (path && ENTITIES[path]) || null;
}

/** The fields of a query or body that name rows. */
function namedRows(source: unknown): [RowResolver, string][] {
  if (!source || typeof source !== "object") return [];
  return Object.entries(source as Record<string, unknown>).flatMap(([field, value]) => {
    const resolve = FIELDS[field];
    return resolve && typeof value === "string" && value !== "" ? [[resolve, value]] : [];
  });
}

const scopes = new WeakMap<FastifyRequest, Promise<ClientScope>>();

/** The client projects the signed-in person sees, read once per request. */
export function clientScope(request: FastifyRequest): Promise<ClientScope> {
  let scope = scopes.get(request);
  if (!scope) {
    scope = clientScopeOf(request.server.deps.prisma, currentUser(request));
    scopes.set(request, scope);
  }
  return scope;
}

/** Whether a person with this scope sees the row. */
export function seesTouch(scope: ClientScope, touch: ClientTouch, userId: string): boolean {
  if (touch.clientId !== null && (scope.all || scope.ids.has(touch.clientId))) return true;
  return touch.people?.includes(userId) ?? false;
}

/** Only routes an Editor can call are checked: everyone else sees every client project. */
function editorCanCall(access: "public" | "session" | Capability): boolean {
  return access === "session" || (access !== "public" && can("EDITOR", access));
}

export interface ClientAccessDeclaration {
  method: string;
  url: string;
  /** "missing": the route says nothing, and the app refuses to start (rbac.ts). */
  rule: "address" | "none" | "scoped" | "fields" | "custom" | "missing";
}

declare module "fastify" {
  interface FastifyInstance {
    /** What each route an Editor can call touches, in registration order. */
    readonly clientAccessRules: readonly ClientAccessDeclaration[];
  }
}

/**
 * Called by the RBAC plugin for every route it accepts, once its access is known: declares the
 * route's rule and adds the check.
 */
export function guardClients(
  route: RouteOptions,
  access: "public" | "session" | Capability,
  declarations: ClientAccessDeclaration[],
): void {
  if (!editorCanCall(access)) return;
  const methods = [route.method]
    .flat()
    .filter((method) => method !== "OPTIONS" && method !== "HEAD");
  const address = addressResolver(route.url);
  const rule = route.config?.clients;
  const declared =
    address !== null
      ? "address"
      : rule === undefined
        ? "missing"
        : typeof rule === "function"
          ? "custom"
          : rule;
  for (const method of methods) declarations.push({ method, url: route.url, rule: declared });

  const check = async (request: FastifyRequest): Promise<void> => {
    const user = request.user;
    if (!user || seesEveryClient(user)) return;
    const db = request.server.deps.prisma;
    const params = request.params as { id?: unknown } | undefined;
    const pending: Promise<ClientTouch | null>[] = [];
    if (address && typeof params?.id === "string") pending.push(address(db, params.id));
    for (const [resolve, id] of [...namedRows(request.query), ...namedRows(request.body)]) {
      pending.push(resolve(db, id));
    }
    if (typeof rule === "function") {
      pending.push(...(await rule(request)).map((touch) => Promise.resolve(touch)));
    }
    const touches = (await Promise.all(pending)).filter((touch) => touch !== null);
    if (touches.length === 0) return;
    const scope = await clientScope(request);
    // A row nobody may see is answered like a row that doesn't exist; a missing row is left to the
    // route, which says what is missing.
    const hidden = touches.find((touch) => !seesTouch(scope, touch, user.id));
    if (hidden) throw notFound(hidden.what || "Resource");
  };
  route.preHandler = [...[route.preHandler ?? []].flat(), check];
}

/** Who is asking and the client projects they see, for a list to narrow itself with. */
export async function viewer(request: FastifyRequest): Promise<Viewer> {
  return { userId: currentUser(request).id, scope: await clientScope(request) };
}
