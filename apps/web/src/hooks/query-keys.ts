import type {
  ApprovalListQuery,
  TeamActivityQuery,
  AssetListQuery,
  CalendarQuery,
  CampaignListQuery,
  DashboardQuery,
  HealthQuery,
  Phase2Entity,
  PostListQuery,
} from "@enmo/shared";

/*
 * TanStack Query keys, in one place so invalidation stays consistent. Client lists are invalidated
 * whenever a client or one of its accounts changes, because list rows carry counts. Each resource's
 * first element is its root, so `{ queryKey: queryKeys.posts.all }` refreshes every post query (a
 * realtime `post.updated`), and `resync` can simply invalidate everything.
 */
export const queryKeys = {
  logos: ["logos"],
  clients: {
    lists: () => ["clients", "list"] as const,
    list: (includeArchived: boolean) => ["clients", "list", { includeArchived }] as const,
    detail: (clientId: string) => ["clients", "detail", clientId] as const,
    socialAccounts: (clientId: string) =>
      ["clients", "detail", clientId, "social-accounts"] as const,
  },
  /** A Meta sign-in's pick list (GET /oauth/meta/selections/:id). */
  oauthSelection: (selectionId: string) => ["oauth-selection", selectionId] as const,
  users: ["users"] as const,
  teamDirectory: ["users", "directory"] as const,
  /**
   * The Team tab (roadmap items 5 and 6): the notes the agents carry and the uploads that taught
   * them (GET /team/skills), and the live activity the map draws (GET /team/activity, polled).
   */
  team: {
    all: ["team"] as const,
    skills: ["team", "skills"] as const,
    activities: () => ["team", "activity"] as const,
    activity: (query: TeamActivityQuery = {}) => ["team", "activity", query] as const,
  },
  invites: ["invites"] as const,
  passwordResets: ["password-resets"] as const,
  invitePreview: (token: string) => ["invite-preview", token] as const,

  campaigns: {
    all: ["campaigns"] as const,
    lists: () => ["campaigns", "list"] as const,
    list: (filters: CampaignListQuery = {}) => ["campaigns", "list", filters] as const,
    detail: (campaignId: string) => ["campaigns", "detail", campaignId] as const,
    /** GET /campaigns/:id/tasks */
    tasks: (campaignId: string) => ["campaigns", "detail", campaignId, "tasks"] as const,
    /**
     * What the health list says about the campaign's stopped steps (GET
     * /system/health?campaignId). It sits under the tasks' key on purpose: whatever reads the
     * tasks again (a step's transition, a Retry, an alert) reads this again with them.
     */
    health: (campaignId: string) => ["campaigns", "detail", campaignId, "tasks", "health"] as const,
    /**
     * The campaign's record: what each agent produced (GET /campaigns/:id/results) and what
     * happened (GET /campaigns/:id/activity). Both sit under one root, so the realtime events that
     * move a campaign along refresh them with one invalidation.
     */
    record: (campaignId: string) => ["campaigns", "detail", campaignId, "record"] as const,
    results: (campaignId: string) =>
      ["campaigns", "detail", campaignId, "record", "results"] as const,
    activity: (campaignId: string) =>
      ["campaigns", "detail", campaignId, "record", "activity"] as const,
  },
  /**
   * The activity drawer: a campaign's stored attempts (GET /campaigns/:id/agent-runs), the
   * attempts being written now (GET /campaigns/:id/agent-streams, kept current by agent.stream
   * frames), and one attempt in full (GET /agent-runs/:id).
   */
  agentActivity: {
    all: ["agent-activity"] as const,
    runs: (campaignId: string) => ["agent-activity", campaignId, "runs"] as const,
    live: (campaignId: string) => ["agent-activity", campaignId, "live"] as const,
    run: (runId: string) => ["agent-activity", "run", runId] as const,
  },
  threads: {
    all: ["threads"] as const,
    /** GET /threads/:id/messages, the whole thread (the `after` cursor only fetches the tail). */
    messages: (threadId: string) => ["threads", threadId, "messages"] as const,
  },
  /** A client's conversations (GET /conversations?clientId=), and one by its thread id. */
  conversations: {
    all: ["conversations"] as const,
    lists: () => ["conversations", "list"] as const,
    list: (clientId: string) => ["conversations", "list", clientId] as const,
    detail: (threadId: string) => ["conversations", "detail", threadId] as const,
  },
  taskGraphs: {
    all: ["task-graphs"] as const,
    detail: (graphId: string) => ["task-graphs", graphId] as const,
  },
  posts: {
    all: ["posts"] as const,
    lists: () => ["posts", "list"] as const,
    list: (filters: PostListQuery = {}) => ["posts", "list", filters] as const,
    detail: (postId: string) => ["posts", "detail", postId] as const,
  },
  /** The Vault: GET /assets (searchable, paginated) and GET /assets/:id (with lineage). */
  assets: {
    all: ["assets"] as const,
    lists: () => ["assets", "list"] as const,
    /** Filters without the cursor: an infinite query pages through them. */
    list: (filters: Partial<Omit<AssetListQuery, "cursor">> = {}) =>
      ["assets", "list", filters] as const,
    detail: (assetId: string) => ["assets", "detail", assetId] as const,
  },
  /**
   * Designs brought back from a client's OpenDesign project (milestone 6): the project's files as
   * the daemon lists them now (GET /clients/:id/design/files) and what ENMO holds of them (GET
   * /clients/:id/design/artifacts).
   */
  design: {
    all: ["design"] as const,
    files: (clientId: string) => ["design", "files", clientId] as const,
    artifacts: (clientId: string) => ["design", "artifacts", clientId] as const,
  },
  approvals: {
    all: ["approvals"] as const,
    lists: () => ["approvals", "list"] as const,
    list: (filters: ApprovalListQuery = {}) => ["approvals", "list", filters] as const,
  },
  budget: ["budget"] as const,
  /** GET /calendar: publish jobs and ghost slots over a range of client-local days. */
  calendar: {
    all: ["calendar"] as const,
    range: (query: CalendarQuery) => ["calendar", "range", query] as const,
  },
  /**
   * PATCH /publish-jobs/:id and its retry/cancel: no GET of its own (jobs reach the web on
   * calendar items and PostDto.publishing), so this root is the reschedule, retry and cancel
   * mutations' `mutationKey`, letting the calendar hold refetches while a drag is in flight.
   */
  publishJobs: {
    all: ["publish-jobs"] as const,
    detail: (jobId: string) => ["publish-jobs", jobId] as const,
  },
  /**
   * The Overview (GET /dashboard/{pipeline,alerts,learnings,growth}?clientId), one query per
   * client filter. Each read's second element is its root, which realtime events invalidate.
   */
  dashboard: {
    all: ["dashboard"] as const,
    pipelines: () => ["dashboard", "pipeline"] as const,
    pipeline: (query: DashboardQuery = {}) => ["dashboard", "pipeline", query] as const,
    alertLists: () => ["dashboard", "alerts"] as const,
    alerts: (query: DashboardQuery = {}) => ["dashboard", "alerts", query] as const,
    learningLists: () => ["dashboard", "learnings"] as const,
    /** The client filter without the cursor: an infinite query pages through the feed. */
    learnings: (query: DashboardQuery = {}) => ["dashboard", "learnings", query] as const,
    growths: () => ["dashboard", "growth"] as const,
    growth: (query: DashboardQuery = {}) => ["dashboard", "growth", query] as const,
  },
  /**
   * Developer, Health: the health list (GET /system/health, one query per filter) and how the
   * server itself is doing (GET /system/overview, /system/queues and /system/events).
   */
  system: {
    all: ["system"] as const,
    healths: () => ["system", "health"] as const,
    health: (query: HealthQuery = {}) => ["system", "health", query] as const,
    overview: ["system", "overview"] as const,
    queues: ["system", "queues"] as const,
    events: (limit: number) => ["system", "events", { limit }] as const,
  },
};

/**
 * Phase 2 (docs/PHASE_2_PLAN.md): every query about one of these entities starts with its root,
 * so the realtime `entity.updated` event can refetch them without knowing the feature. A unit
 * keeps its own keys in its hooks file: `[...PHASE2_ROOT.upload, "list", filters]`.
 */
export const PHASE2_ROOT = {
  upload: ["uploads"],
  clip: ["clips"],
  brainstorm: ["brainstorm"],
  clientProfile: ["client-profile"],
  shareLink: ["share-links"],
  clientReview: ["client-reviews"],
  report: ["reports"],
  contract: ["contracts"],
  mediaPlan: ["media-plans"],
  teamTask: ["team-tasks"],
  project: ["projects"],
  // The publishing plan (milestone 7): the Publisher's suggested times and what stands before them.
  scheduleProposal: ["schedule-proposals"],
} as const satisfies Record<Phase2Entity, readonly [string]>;
