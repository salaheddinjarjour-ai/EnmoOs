# ADR-0001: Where control sits between the agents and client ad accounts

**Status:** Accepted for the Media Buyer half, which is already implemented in this repository. **Proposed** for the Monitor half and for the data the Monitor needs.
**Date:** originally drafted 2026-09-17 in `MoeHussein/enmo`; rewritten 2026-10-26 against this repository's schema at `69d3563`.
**Deciders:** project owner (accepts). Drafted by Claude.

> **Why this reads differently from an ordinary ADR.** It was written in the design repo `MoeHussein/enmo` as a decision to be taken. By the time it was moved here, EnmoOS had already taken most of it independently, in code. So the Decision section records what the repository does, with file and model references, and separates out the parts that remain genuinely open. Nothing below proposes rebuilding something that already exists.

## Context

EnmoOS touches client ad spend, so the decision that matters most is where control sits between the agents and the ad accounts. The answer this repository already implements is **advisory**: agents read and propose, a person approves, and a person applies the change by hand. No code path writes to an ad platform.

Research behind the surrounding constraints is in `docs/research/2026-10-25-media-buyer-practitioner-playbook.md` and `docs/research/2026-10-25-marketing-knowledge-sources.md`. The knowledge layer those notes produced is `ADR-0004` and `docs/knowledge/`.

External access constraints, which have not changed:

- **Meta.** Automating _client_ ad accounts through the Marketing API requires Business Verification and App Review, because Limited Access only covers assets you own or administer. This remains **unverified** against Meta's own documentation; plan for the review and test it early. The hosted Ads MCP server skips App Review but is tied to one user's OAuth login.
- **Google Ads.** Explorer access allows 2,880 production operations a day. Standard access review takes about 10 business days. Google's official MCP server is read-only.
- **TikTok.** The Marketing API needs a developer app, per-advertiser OAuth and app review.

## Decision

### 1. What this repository already does — advisory Media Buyer, human applies

| Concern                                  | Where it lives today                                                                                                                                                                                                                                                        |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The agent                                | `packages/agents/src/definitions/media-buyer.ts` — `mediaBuyerPlan`, agent `MEDIA_BUYER`, action `plan`. Its own docstring states the boundary: code checks the sums and dates, a manager approves, a person applies it by hand, and _"it never writes to an ad platform."_ |
| Output validated in code, not by prompt  | `validate: validateMediaPlan` from `@enmo/shared`, run on every output                                                                                                                                                                                                      |
| The proposal record                      | `MediaPlan` — `version`, `status`, `currency`, `totalBudgetMinor`, `plan Json`, `requestedById`, `approvedById`, `approvedAt`, `@@unique([campaignId, version])`                                                                                                            |
| Proposal lifecycle                       | `MediaPlanStatus`: `DRAFTING` to `PROPOSED` to `APPROVED`, with `SUPERSEDED` and `FAILED`                                                                                                                                                                                   |
| Versioning, enforced                     | `apps/api/src/services/media-plans.ts` — `reviseMediaPlan` accepts only a `PROPOSED` source and marks it `SUPERSEDED`; `approveMediaPlan` accepts only `PROPOSED` and supersedes any other `APPROVED` plan on the same campaign                                             |
| Draft staleness                          | `DRAFT_STALE_MS`, 15 minutes, in the same service                                                                                                                                                                                                                           |
| Request separated from approval          | distinct `requestedById` and `approvedById` columns                                                                                                                                                                                                                         |
| Campaign-level propose and approve       | `TaskGraph` — `version`, `TaskGraphStatus` (`PROPOSED`, `APPROVED`, `REJECTED`, `SUPERSEDED`, `COMPLETED`), `changeRequest`, `approvedById`                                                                                                                                 |
| Multi-step approval with drift detection | `ApprovalRequest` — `chain`, `currentStep`, `contentHash`, `@@unique([postId, round])`; decisions in `ApprovalDecision`, each linkable to an `AuditLog` row                                                                                                                 |
| Budget refusal as a task outcome         | `TaskStatus.BLOCKED_BUDGET`, alongside `ESCALATED`                                                                                                                                                                                                                          |
| Audit                                    | `AuditLog` — `actorId`, `action`, `entityType`, `entityId`, `data`, `ip`                                                                                                                                                                                                    |

**This ADR therefore accepts the advisory boundary as settled.** The original drafting called it Option B — our own gateway, agents propose, code executes — and chose it over letting a model hold write tools. EnmoOS arrived at the stricter version of the same answer: there is no write path at all yet, which is Option B with the executor deferred.

### 2. What remains open

Each of these is a schema or code change, not a restatement of something built.

**2.1 There is no Monitor.** `AgentName` has `ANALYST`, which serves organic content through `AnalystReport` and `AnalystFailure`. No role watches paid delivery. Until one exists, none of the detectors in section 3 can run.

**2.2 `PerformanceMetric` cannot express an ad.** It is keyed to `variantId`, a `PostVariant`, and carries `views`, `reach`, `likes`, `comments`, `shares`, `saves`, `engagements` and `engagementRate`. There is **no spend, impressions, clicks, conversions, CPA, ROAS or frequency**, and no row shape for an ad entity rather than a post variant. Every detector depends on fixing this, and it is the largest single blocker.

**2.3 `AccountBaseline` is organic-shaped.** One `engagementRate` over a `windowDays` default of 90. The drift detectors need a short-window, seven-day baseline for cost and return metrics.

**2.4 No ad-platform identity.** `Platform` is `INSTAGRAM`, `FACEBOOK`, `TIKTOK` — there is no `GOOGLE`. Provider credentials sit in `Client.connections Json`, untyped, added by migration `0012_client_connections`. There are no models for ad account, campaign, ad set or ad on the platform side.

**2.5 A `MediaPlan` cannot be reconciled after the fact.** It has no `contentHash`, so an approved plan can drift between approval and manual application with nothing detecting it; `ApprovalRequest` already solves exactly this for posts and is the pattern to copy. It has no expiry — the original ADR specified 24 hours. And it has a single `approvedById`, so the high-risk second sign-off in ADR-0003 cannot be expressed for a media plan even though `ApprovalRequest.chain` expresses it for a post.

**2.6 Append-only audit is not enforced.** `AuditLog` is an ordinary table. The original ADR required the application role to hold no `UPDATE` or `DELETE` grant, plus a trigger rejecting both. Enforcement in Prisma alone is not enforcement.

**2.7 Applied-and-verified is not modelled.** The original ADR separates approval, action and verification into three recorded steps: the PM approves, applies the change by hand, and marks the plan _applied (claimed)_; the next sync either confirms it or raises an alert. There is no applied state in `MediaPlanStatus` and no reconciliation job. The PM saying it is done is a claim, not evidence.

### 3. Monitor detectors, once 2.1 to 2.3 are met

The PM sets thresholds per client. Detection stays deterministic in code; the model adds diagnosis and wording, never the trigger.

- spend pacing off target
- CPA or ROAS drifting from the seven-day baseline
- spend with zero conversions
- disapproved or non-delivering ads, a disabled account, or a payment failure
- a tracking break — conversions near zero while clicks hold steady
- creative fatigue — frequency rising while CTR falls
- Higgsfield job failures or low credit
- **audience overlap** — two or more of a client's campaigns competing in the same auction. Without it this reads as ordinary CPA drift, so both the diagnosis and the proposed fix would be wrong.
- **creative pipeline starvation** — no new creative in an ad set for five to seven days while frequency climbs. This is the detector that should trigger the existing creative path, so the two halves connect.
- **campaign sprawl** — more than three or four core campaigns without exclusions between them. Deterministic, needs no new data, and is a finding in itself rather than a symptom.

### 4. Media Buyer proposal types

Today there is one: `action: "plan"`, a whole advisory media plan. The original ADR scoped finer-grained proposals, which remain unbuilt — pause or resume an ad or ad set, budget change within caps, new ads from approved creatives created paused, and a creative refresh brief — plus two that are not reducible to a budget change:

- **promote winner to campaign-level budget.** Meta's current name is _Advantage campaign budget_; practitioners still say CBO. Named here with Meta's term so a future enum does not carry retired vocabulary. A structural change, the highest-leverage routine action a buyer takes, and the most likely to warrant a second sign-off.
- **kill ad set inside the test window.** A time-boxed decision evidenced by hook rate, CTR and cost per result over two to three days. The window is what makes it reviewable, and that is what distinguishes it from an open-ended pause.

### 5. Guardrails

Per client, versioned, enforced in code: caps on each change plus daily and monthly spend caps; a minimum interval between edits to the same entity; an approval matrix mapping action type by risk to `pm_approval` or `forbidden`, with no `auto` in this phase; proposals expiring after 24 hours; execution blocked when the last sync is older than two hours; a kill switch; and agents never seeing platform tokens.

Of these, only budget refusal has a representation today, `TaskStatus.BLOCKED_BUDGET`. The rest are unbuilt. Note that `Client` already carries `bannedWords` and `visualStyle`, and `docs/knowledge/constraints/` now carries machine-readable policy packs under ADR-0004 — the guardrail matrix should read from that chain rather than start a second one.

### 6. Two data prerequisites this ADR does not meet

Both come from watching how a working Meta buyer reports, and both block detectors a PM would act on rather than dismiss.

1. **Funnel-stage metrics** — session, add-to-cart, reached checkout, purchase. Every detector in section 3 is ad-side, and the recurring practitioner argument is that the ad account is frequently not the problem. Without these, a Monitor can only ever tell a client their CPA rose. **This needs a new connection**, Shopify or GA4, which this phase does not scope. So it is a decision, not an oversight: either the funnel-leak detector is deferred, or the connection is brought in.
2. **Contribution margin** — per-client COGS, shipping, payment fees and returns, so metrics can carry profit and not only platform-reported revenue. A Monitor reporting Meta's ROAS is reporting precisely the number practitioners warn clients not to trust, and a cost per purchase sitting just above break-even is invisible to every ROAS-based alert above. The worked case a practitioner published was 230 to 300 EGP against a 250 EGP break-even; that illustrates the gap, it is not a benchmark. **This needs new per-client inputs**, which implies a line on the ADR-0003 onboarding checklist and an owner decision on who supplies them.

### 7. The client's approval, and what is already here

Observed practice: the buyer sends the client a Meta ads preview link, the client opens it without logging in, and approves by voice note. The original ADR had nowhere to record that. **This repository is further along than the ADR assumed:**

- `ShareLink` with `ShareKind.APPROVAL` is a login-free shareable artifact — the mechanism a preview link needs.
- `Client.requireClientApproval`, `ClientReview` and `ClientDecision` already model the client as an approver distinct from staff.
- `Contract` captures out-of-band acceptance with `acceptedName`, `acceptedIp` and `acceptedBodyHash` — the precedent for recording an approval that happened elsewhere, with evidence attached.

What is missing is the join. A `MediaPlan` has no `ShareLink`, so there is nothing for a PM to send, and no place to attach an out-of-band client approval to the plan being approved. Without it the audit log is confidently wrong about _why_ a plan was approved — the same failure as 2.7, one step earlier in the chain.

## Options Considered

### Option A: agents call the official ad MCP servers directly

Fastest to demo, no App Review, and Meta and TikTok already expose write tools. Rejected: the model would hold the write tools, so approval, spend caps and audit would rest on prompts or tool filtering; Google's server is read-only, so a gateway is needed anyway; beta surfaces change underneath us; and it is hard to test deterministically.

### Option B: our own gateway on the official APIs, agents propose and code executes (**chosen, and partly built**)

Guardrails, approvals, idempotency and audit enforced in code; testable against recorded fixtures; each new platform is one adapter. Costs build time and puts Meta's Business Verification and App Review on the critical path. EnmoOS implements the advisory subset today, with the executor deferred.

### Option C: buy an existing ad-automation tool and layer AI on top

Not researched in depth. Faster for rule-based alerts, but it gives up custom agent logic, data ownership and control over writes. Revisit only if Option B's build runs long.

## Trade-off Analysis

Option A trades control over client money for speed. Option B trades build time and a wait on Meta's review for control. The product promises supervised automation, so B wins — and because the advisory-only shape already shipped, the wait for App Review costs nothing today, since nothing depends on writing.

Keeping detection deterministic keeps it cheap, repeatable and unit-testable. A monitor that relied on the model for the trigger would cost more and behave less consistently.

## Consequences

- **Easier:** adding a platform is one adapter; adding a role is another agent on the same propose-and-approve pipeline; graduated autonomy later means flipping specific matrix entries per client once approval history supports it.
- **Harder:** more plumbing before paid ads do anything useful, and keeping adapters current with Meta and Google API versions.
- **Revisit:** the MCP servers once they reach GA with enforceable permissions; when any action may become `auto`; whether TikTok goes through its API or its MCP server.

## Action Items

1. [x] Advisory Media Buyer with code-validated output, versioned proposals and separated request and approval — shipped: `media-plans.ts`, `MediaPlan`, `mediaBuyerPlan`.
2. [ ] Owner: confirm the advisory boundary is the intended end state for this phase, not a staging post.
3. [ ] Extend the metric model so an ad can be expressed at all (2.2). Everything in section 3 waits on this.
4. [ ] Add a short-window baseline for cost and return metrics (2.3).
5. [ ] Give `MediaPlan` a content hash, an expiry and an applied-then-verified path (2.5, 2.7), copying `ApprovalRequest.contentHash`.
6. [ ] Enforce append-only `AuditLog` with grants and a trigger (2.6).
7. [ ] Join `MediaPlan` to `ShareLink`, and give an out-of-band client approval somewhere to live (section 7).
8. [ ] Owner decision: funnel metrics and contribution margin, in or out of this phase (section 6).
9. [ ] Introduce a Monitor role once 2.2 lands (2.1).
