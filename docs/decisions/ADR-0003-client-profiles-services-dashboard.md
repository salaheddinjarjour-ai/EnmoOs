# ADR-0003: Client profiles, services and the portfolio view

**Status:** Proposed. The client record and the approval machinery exist; the service catalogue and engagements do not.
**Date:** originally drafted 2026-09-17 in `MoeHussein/enmo`; rewritten 2026-10-26 against this repository's schema at `69d3563`.
**Deciders:** project owner (accepts). Drafted by Claude.

> **Why this reads differently from an ordinary ADR.** It was written in the design repo `MoeHussein/enmo` against a schema that did not exist yet. EnmoOS has since built a substantial client model. So each decision below says what the repository already has before it says what to add, and three of the practitioner-driven amendments turned out to be **already satisfied** here. Nothing below proposes rebuilding something that exists.

## Context

EnmoOS runs a digital marketing and advertising company end to end: many client companies, each buying a different mix of services, checked by one or two PMs. With only two PMs watching many clients, the main view has to answer one question on sight: **what needs a human right now, and for which client?**

Practitioner evidence is in `docs/research/2026-10-25-media-buyer-practitioner-playbook.md`.

## Decision

### 1. What this repository already has

| Concern                                    | Where it lives today                                                                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Client identity and brand                  | `Client` — `name`, `slug`, `timezone`, `brandVoice`, `visualStyle Json`, `bannedWords String[]`, `website`, `logoUrl`, `archivedAt`       |
| Per-client approval chain                  | `Client.approvalChain Json`, read by `ApprovalRequest.chain` and `currentStep`                                                            |
| Client as an approver, distinct from staff | `Client.requireClientApproval`, `ClientReview`, `ClientDecision`                                                                          |
| Login-free shareable artifact              | `ShareLink`, with `ShareKind` of `APPROVAL`, `REPORT` or `CONTRACT`                                                                       |
| Client-facing report                       | `ClientReport`, with `ReportStatus` of `DRAFT`, `READY`, `SENT`                                                                           |
| Commercial terms per client                | `Contract` — `currency`, `amountMinor`, `startsOn`, `endsOn`, plus acceptance capture in `acceptedName`, `acceptedIp`, `acceptedBodyHash` |
| Per-client agent expertise                 | `ClientSkill` with `SkillSource` of `ONBOARDING`, `MANUAL`, `ANALYST`, `BRAND_KIT`; `BrandKitProposal`                                    |
| Onboarding intake                          | `Client.discovery Json?`, migration `0010_client_discovery`                                                                               |
| Provider credentials                       | `Client.connections Json`, migration `0012_client_connections`                                                                            |
| Enabled channels                           | `Client.enabledPlatforms Platform[]`                                                                                                      |
| Staff roles                                | `Role` — `ADMIN`, `MANAGER`, `EDITOR`                                                                                                     |

### 2. Services are data, not code paths

**Not built.** There is no service catalogue and no notion of which services a client buys. A catalogue row should declare: key, name, what it delivers, the agent roles it activates, the connections it requires, its KPIs and its default guardrails.

The nearest existing thing is `Contract`, which joins a client to a campaign with a currency, an amount and dates. It is a legal document, not a service subscription, and it should not be overloaded into one — a client can buy monitoring for a year under no contract row at all, and one contract can cover three services.

Seed `paid_ads_meta` and `monitoring` as active and the rest as planned, so onboarding and the portfolio view already know they exist. Note that `Platform` has no `GOOGLE` member, so a `paid_ads_google` row would need that enum extended before it could mean anything.

### 3. Engagements are the join that makes this work

**Not built.** An engagement is one client by one service, with status (`planned`, `active`, `paused`, `ended`), scope (budget, cadence, deliverables), dates, its own guardrails and KPI targets, and an owning PM. Every alert, proposal, asset and report should point at an engagement, so any view can filter by client, by service, or by both.

This is the single largest gap in this ADR. Without it there is nowhere to hang a per-service budget, which is what the portfolio view in section 6 needs in order to exist at all.

### 4. Fields the client record still lacks

`Client` has no `currency`, `languages`, `industry`, `markets`, KPI targets, per-service budgets, primary or backup PM, guardrail policy version, or onboarding checklist status. Some of this may be sitting unstructured in `discovery Json?`, which is not something a query or a dashboard can rely on.

Currency is worth calling out precisely: it exists on `MediaPlan` and on `Contract`, both defaulting to `USD`, but **not on the client**. So today the same client can carry plans in different currencies with nothing declaring which is correct.

`connections Json` is untyped. A typed platform-connection record is what section 2's "the connections it requires" has to check against.

### 5. Role registry and the second sign-off

Agent roles are already enumerated in `AgentName` (`MEDIA_BUYER`, `ANALYST`, and others), which is the right place for them — agents are not users and should not appear in `Role`.

The staff side is where the gap is. `Role` is `ADMIN`, `MANAGER`, `EDITOR`. The decision this ADR asks for is:

- Two PM accounts, with each client having a primary and a backup.
- Either PM approves routine items.
- **High-risk actions need a second, different PM, and the requester can never be the approver.** High risk means launching a campaign, raising a budget past its cap, connecting a new platform account, and any change to guardrails or spend limits.
- No client logins for staff workflows in this phase; client-facing output goes out through `ShareLink` and `ClientReport`, both of which exist.

**Half of this is already expressible and half is not.** `ApprovalRequest.chain` with `currentStep`, plus `ApprovalDecision` keyed `@@unique([requestId, step, userId])`, can express a two-person chain and can prevent the same user signing twice. But `ApprovalRequest` is bound to `postId`, so it covers content only. `MediaPlan` has a single `approvedById` and no chain, so **a high-risk media plan cannot require a second sign-off today**, and nothing stops `requestedById` and `approvedById` being the same person. That last point is a one-line check and should not wait for the rest.

### 6. Portfolio view

**Not built in the form this ADR asks for.** The intended default view is one row per client: health, month-to-date spend against budget and pace, KPI against target, active services as chips, open approvals, unresolved alerts, last activity, sorted by what needs attention.

Every money column in that row depends on section 3 (a budget to compare against) and on ADR-0001 section 2.2 (a spend figure to compare with). Until both land, the portfolio view can show approvals, alerts and activity, but not money.

The approvals inbox, alerts feed, per-client view and activity log are all expressible against what exists today.

### 7. Onboarding checklist per client

**Not built as a gate.** The checklist should be generated from the services the client buys — account access, tracking verification, brand assets, goals and budget, approval thresholds, service-specific inputs — and a client should stay "not ready" until it passes, with an engagement unable to go active before then. `Client.discovery` captures intake but gates nothing.

Two lines belong on this checklist from ADR-0001 section 6: per-client contribution-margin inputs, and whether a funnel-analytics connection exists.

### 8. What practitioner evidence adds, and what is already covered

**8.1 Currency and languages are load-bearing.** A working Egyptian buyer's dashboards are entirely in EGP and his creatives carry Arabic, right-to-left, burned into the image.

- **Currency.** The portfolio row in section 6 compares month-to-date spend against budget. Across clients in different currencies that row is meaningless without a stated conversion policy and an as-of rate recorded with the figure; otherwise the product's default view silently compares EGP with USD. This is not free, and the cost is on record: the ECB feed does not carry Gulf currencies, and an earlier review classed an exchange-rate service as conditional rather than core. So this is a request for a supplier nobody has chosen, not a field anyone forgot — and EGP is exactly the case the obvious free feed does not cover. It is made worse by section 4: currency is not even on the client record yet.
- **Languages.** Creative briefs, Higgsfield prompts and any evaluation of generated creative have to handle Arabic and right-to-left **text inside the image**, a known weak spot of current image models. This is a capability constraint on the creative path, not a localisation preference, and it should be tested before a creative service is promised to an Arabic-language client. There is no `languages` field to drive it from.

**8.2 The monthly client report — already built.** The original amendment asked for an itemised monthly spend report as a named deliverable rather than a vague export. `ClientReport` with `ReportStatus` and `ShareLink` with `ShareKind.REPORT` already provide the mechanism. What remains is content, not plumbing: the itemised spend lines depend on section 3 and on ADR-0001 section 2.2.

The amendment also argued that responsiveness is a product requirement, since testimonials praise availability rather than any dashboard. Stated honestly, that is **a principle, not a measurable**, and principles without numbers do not get built. To bind, it needs a target on the engagement in section 3 — a candidate is time from alert raised to client informed, since that is the interval a PM controls and the one the testimonials are really praising. Until someone sets that number, treat it as design intent, not a requirement anything can be tested against.

**8.3 The do-not-use list should cover client identity in outbound material.** `bannedWords` covers words in generated copy. It does not cover what may leave a client workspace. The evidence showed the same practitioner redacting client names in testimonials one week and posting order notifications with the store name, order numbers, timestamps and amounts legible the next; inconsistent judgement under time pressure is the normal case.

**This has become more urgent, not less, since the original drafting.** `ShareLink` means outbound artifacts are now a real surface in this repository, and `ShareKind.APPROVAL` links are login-free by design. The rule for what may leave a client workspace, and in what form, belongs in code and in the client policy — and `docs/knowledge/constraints/` under ADR-0004 is now the natural place for it, alongside the brand visuals pack that already lives there.

**8.4 Two candidate catalogue entries, with one KPI definition that matters.**

- **Conversion-rate optimisation.** It sits between web and landing pages and paid ads, and is named as neither. It is the service a funnel-leak detector would feed.
- **Lead generation.** A different integration, not a different goal setting: a messaging funnel into an inbox, with qualification happening in the conversation. Its catalogue KPI must be **qualified leads, not leads** — a definition settled in data, because the volume number is the one practitioners warn is empty.

## Options Considered

### Option A: service flags on the client record

Lowest complexity at first and fastest for two services. Rejected: the dashboard hardcodes each service, and per-service budgets, KPIs and guardrails have nowhere natural to live. Every new service becomes a schema change. Worth noting that `Client.enabledPlatforms` is already a mild version of this shape, which is fine for channels but would not survive being stretched to carry services.

### Option B: service catalogue plus engagements (**chosen**)

One extra table and one join. Per-service budgets, KPIs, guardrails and roles come free; cross-client views filter by service; onboarding checklists derive from the service mix. Costs a little more in the first slice because every read carries an engagement scope.

### Option C: one app instance per client

Hardest possible data isolation, highest operational cost, and no single place for two PMs to look — which defeats the point of the product.

## Trade-off Analysis

The catalogue-plus-engagement shape costs one join and buys what the business model needs: different services per client, per-service money and targets, and one portfolio view. Option A would be faster this month and would have to be unpicked as soon as a third service arrives, which the owner has already said is coming.

Two PMs with a second sign-off trades a little speed for protection where money moves. It only works if the rule is enforced in the database and the API rather than hidden in the UI. The existing `@@unique([requestId, step, userId])` constraint on `ApprovalDecision` is a good precedent for enforcing it in the schema instead of in a handler.

## Consequences

- **Easier:** adding a service, reporting per service, and giving each client different guardrails and budgets.
- **Harder:** every read becomes scoped by engagement, and seed data has to exist before any screen looks real.
- **Revisit:** client-facing read-only logins, a per-client service marketplace, and whether more than two PMs need a role between viewer and approver.

## Action Items

1. [ ] Add `currency` to `Client`, and decide the conversion policy and rate source before the portfolio view shows money (section 4, 8.1).
2. [ ] Enforce that `MediaPlan.requestedById` cannot equal `approvedById`. One check, no new tables (section 5).
3. [ ] Build the service catalogue and seed it, with `paid_ads_meta` and `monitoring` active (section 2).
4. [ ] Build engagements as the client-by-service join (section 3). Most of the rest waits on this.
5. [ ] Give `MediaPlan` an approval chain so high-risk plans can require a second, different PM (section 5).
6. [ ] Type the platform connections now in `Client.connections Json` (section 4).
7. [ ] Add `languages` and test Arabic right-to-left text inside generated images before promising creative to an Arabic-language client (section 8.1).
8. [ ] Put the outbound-disclosure rule in `docs/knowledge/constraints/` rather than in an agent's discretion, given that `ShareLink` artifacts are login-free (section 8.3).
9. [ ] Make the onboarding checklist a gate on engagement activation, including the two ADR-0001 lines (section 7).
10. [ ] Owner: confirm `Role` stays at three staff roles, or gains a PM role distinct from `MANAGER` (section 5).
