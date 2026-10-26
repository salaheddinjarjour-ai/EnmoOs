# Part 1 review: public share links (ENMO OS Phase 2, commit 0ac569c)

Status: complete for the scope listed in the brief (see "Not covered" at the end). Read-only review; nothing in the repo was changed.

Totals: 0 HIGH, 2 MEDIUM, 3 LOW. No stored XSS, no token/kind/scope confusion, no token leak found.

## Findings

### [MEDIUM] Late report.build can overwrite the summary and numbers of a READY report that already has a live link — CONFIRMED

- Where: apps/api/src/services/report-build.ts:151-163 (write guard is only `status: { not: "SENT" }`); apps/api/src/services/reports.ts:183-193 (a second build is queued as `again-<ts>` while one may already be queued/running); reports.ts:214-218 (READY only requires `state === "BUILT"`)
- What is wrong: the build's final write lands on a READY report as readily as on a DRAFT. Re-requesting a report resets `state` to QUEUED, but a build that was already in flight finishes first and flips `state` back to BUILT, which lets a person mark the report READY while the second build is still running.
- Failure scenario: POST /reports twice for one period (or the daily tick.reports draft plus a manual build) → build 1 finishes → a teammate edits the summary, marks READY and sends a REPORT link → build 2 (slow Analyst call) finishes and replaces `summary` and `data` with new, unreviewed model text and numbers. The report stays READY, so `GET /public/report/:token` now serves text nobody approved. The same overwrite also silently discards a teammate's edit made during a build.
- Suggested fix: make the build write conditional on `status: "DRAFT"` (and on a build id stored in `data` matching the one this job started with), so READY and SENT reports are never rewritten.

### [MEDIUM] The "client approval required" gate is evaluated once; a later "changes wanted" (or switching the requirement on) does not stop a post going out — CONFIRMED (code path); how often it bites depends on how the team watches the bell

- Where: apps/api/src/jobs/processors/publisher-schedule.ts:21 (the only gate on the automatic path); apps/api/src/publishing/schedule.ts:668-690 (`schedulePost` makes an LLM call in `pickSlots` between preparing and committing, with no re-check); apps/api/src/services/client-reviews.ts:195-202 (`awaitingClientApproval` returns false unless the post is still APPROVED); apps/api/src/publishing/publish-service.ts (no reference to client reviews anywhere, so nothing is checked when a job is claimed for publishing)
- What is wrong: (a) the gate is read, then seconds of LLM time pass, then jobs are committed: an answer that arrives in between is ignored. (b) Once the post is SCHEDULED the gate always returns false, and the review page still lists SCHEDULED posts and offers "Change my answer", but a CHANGES_REQUESTED answer cancels nothing. (c) Setting `requireClientApproval` on later does not hold posts that are already scheduled.
- Failure scenario: client approves p3 → scheduled for Friday → on Thursday the client reopens the link, clicks "Ask for changes" → the team's "send on" (`handleClientReview` REQUEST_CHANGES) returns 409 because no approval round is open → unless someone notices and edits the post, it publishes on Friday exactly as the client rejected it.
- Suggested fix: re-run `awaitingClientApproval` inside `commitSchedule`'s transaction and again when a PublishJob is claimed; and either cancel/hold jobs of a post whose newest client answer is CHANGES_REQUESTED, or stop offering "changes" on SCHEDULED posts.

### [LOW] A client's approval can be stored but never acted on if the post-commit enqueue fails — CONFIRMED path (needs Redis/queue failure)

- Where: apps/api/src/services/client-reviews.ts:180-184 (`afterCommit` logs and swallows the failure) and 209-235; apps/api/src/publishing/publish-service.ts:785-793 (`scheduleFate` treats the held, completed publisher.schedule job as "handled", so tick.publish never re-drives it)
- What is wrong: the held job already finished (it returned without scheduling), so the sweep considers the round handled. If enqueueing the release fails once, nothing retries.
- Failure scenario: team approves; the job is held; the client approves while Redis is briefly unavailable → the review row exists, the page says "Approved", the post's `waiting` flag turns false, yet the post stays APPROVED and unscheduled forever and no alert is raised. Same for `releaseHeldPosts` when the switch is turned off (routes/clients.ts:87-92).
- Suggested fix: have the redrive sweep also pick up APPROVED posts whose gate is now open and whose last schedule job is the held one (or record a "held" marker and let tick.publish clear it), and surface a failed release as an alert.

### [LOW] Every public GET/POST writes rows, and the only limit is per IP per process — CONFIRMED

- Where: apps/api/src/services/share-links.ts:264-270 (`openCount`/`lastOpenedAt` updated on every review, report and contract GET); apps/api/src/services/contracts.ts:547-554 (a `contract.view` audit row per GET); apps/api/src/services/client-reviews.ts:145-178 (ClientReview row + audit row + global `entity.updated` event per POST, duplicates allowed); apps/api/src/routes/public-links.ts:13 (120/min/IP/module, in memory); apps/web/src/hooks/useClientReviews.ts:71-72, useResults.ts:78-79, useContracts.ts:83-84 (`refetchOnWindowFocus: true`)
- What is wrong: "opened" is really "fetched": every tab focus by an ordinary client adds to `openCount` and (for contracts) an audit row, so the figure the team reads is meaningless. There is no per-link limit and no de-duplication, and the limiter multiplies with the number of API instances and is easy to spread across addresses.
- Failure scenario: anyone holding one review link loops POSTs of the same answer: up to 120 ClientReview + AuditLog rows a minute per address, each pushing an `entity.updated` event to every open team screen (refetch storm). The audit trail for a contract fills with `contract.view` rows from window focus alone.
- Suggested fix: add a per-link key to `rateLimitGuard`; count an "open" at most once per N minutes per link; skip the `contract.view` audit row for repeats; ignore an answer identical to the newest one for that post and version.

### [LOW] Review answer accepted without `version` lands on whatever the post is now — CONFIRMED (API level only; the shipped page always sends it)

- Where: packages/shared/src/dto/client-review.ts:95 (`version` optional); apps/api/src/services/client-reviews.ts:143-152
- What is wrong: omitting `version` defeats "the answer belongs to the version the client saw", and that answer is what the scheduling gate trusts.
- Failure scenario: a script, or a stale integration, POSTs `{decision:"APPROVED", reviewerName}` after the team changed the caption → recorded as approval of the new caption, and `awaitingClientApproval` lets the post be scheduled.
- Suggested fix: make `version` required on the public submit (the "or the current one" fallback is the hole).

## Checked and sound

- Token: 32 random bytes (`randomBytes`, base64url), only `sha256(token)` stored (unique), looked up by hash; no raw token in the DB, audit rows or DTOs; shown once in the create response. Unknown, expired, revoked, wrong-kind, archived-client, draft/void/other-client-target all return the identical 404 body (`invalidShareLink`); malformed tokens only differ by a 400 for >256 chars, which says nothing about validity.
- Kind and scope: every public service passes its own `ShareKind` to `resolveShareLink`; review posts are read and written with `campaignId = link.campaignId AND clientId = link.clientId`, and `campaignOf`, the report and the contract each re-check `clientId === link.clientId`. A report link on the contract routes (or the reverse) is a 404. Link creation derives `clientId` from the target, and the DTO refine enforces exactly one target per kind.
- Contract state: accept/decline are `updateMany` guarded by `status: SENT` and the exact body; `version` (sha256 of body) is required for accept; withdraw and void revoke all links in the same transaction; accepted contracts have no edit/withdraw/void path; accept is audited with name, IP and hash in the same transaction. Contract text, reviewer names, comments, declined reasons and accepted names are all rendered as React text (the contract markdown parser emits plain runs; no `dangerouslySetInnerHTML`, no link syntax) in the public pages, the team editor, the bell and the client-answers list.
- Response contents: the public review/report/contract DTOs are built by explicit mapping (no internal ids beyond post id and version hash, no costs, agent names, teammates or other clients); report numbers carry no spend; the zod response schemas strip anything extra.
- Logging: `redactUrl` replaces the segment after `review`/`report`/`contract` (so `/public/review/<t>`, `/public/review/<t>/posts/<id>`, `/public/report/<t>`, `/public/contract/<t>/accept`) and drops every query value; it is the pino `req` serializer and is used in the rate-limit warning; no other code logs `request.url`; the 404 handler logs nothing.
- Headers and indexing: API sends `no-store`, `no-referrer`, a `default-src 'none'` CSP and nosniff on every response; Next sends `Referrer-Policy: no-referrer`, frame-ancestors none; the three public pages set `robots: noindex, nofollow`; the one outbound link (a post's live URL) is `rel="noreferrer"`; logo URL is validated `HttpsUrl`.
- CSRF/CORS/body: public POSTs need an Origin in APP_ORIGINS and a JSON content type; CORS only for APP_ORIGINS; default 1 MiB body limit, comment/reason 4000 chars, reviewer name 80, signer name 120. Client-IP resolution (edge secret, Cloudflare ranges) fails closed.
- Management routes: create/list/revoke all need `shareLinks.manage` (MANAGER+); the RBAC plugin refuses to boot a route with no declared access, so the public flag cannot be forgotten; the DTO never contains the token. Revoking is effective immediately for an open page because every public request re-resolves the link (the only gap is a request already inside its transaction).
- Review state: the post version is a hash of per-platform caption, hashtags and visual ids; a stale `version` gets 409; answers are append-only and newest wins by (createdAt, id); an out-of-date approval does not satisfy the gate; the manual `POST /publish-jobs` path also calls the gate; no other code creates PublishJobs besides `schedulePost` and that route; switching the requirement off releases held posts.
- Rate limiting: per-module, per-IP (IPv6 by /64), runs before any DB work; unknown tokens cost one indexed lookup.

## Not covered / only skimmed

- `plugins/auth.ts`, `routes/events.ts` (SSE) beyond `realtime/entity.ts`, and the contents of `jobs/queues.ts`.
- The team-side contract and report routes (`routes/contracts.ts`, `routes/reports.ts`) beyond the services they call; `contract-template.ts` rendering (client name is interpolated into contract text; only matters for placeholder detection).
- `/files/*` (public storage URLs of review visuals): intentionally unauthenticated, so a revoked link does not revoke URLs the client already saw.
- Passing a client's verbatim comment to agents as feedback (`handleClientReview` → `decide`) was not traced into the agent prompts; a teammate has to click first.
- Anything in infrastructure (Render/Cloudflare access logs keep `/v1/public/<kind>/<token>` paths).
