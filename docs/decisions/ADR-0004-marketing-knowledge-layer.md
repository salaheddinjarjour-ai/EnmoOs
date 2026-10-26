# ADR-0004: The marketing knowledge layer — a versioned source registry, three enforcement lanes, cited recommendations

**Status:** Proposed
**Date:** 2026-10-25
**Deciders:** Project owner (accepts). Drafted by Claude; Codex to review.

## Context

- ADR-0001 says how a proposal becomes an approved change, ADR-0002 what it runs on, ADR-0003 who the client is and what a PM sees. **None of them says where marketing expertise lives.** Today it would live in whatever prose happens to be in an agent's prompt, which is unversioned, unreviewable and invisible to a PM.
- Two research notes landed on 2026-10-25. `docs/research/2026-10-25-media-buyer-practitioner-playbook.md` describes how a working media buyer behaves. `docs/research/2026-10-25-marketing-knowledge-sources.md` surveys what the agents may treat as fact, and that survey turned up four properties of the sources that decide the design:
  1. **The authoritative sources are not machine-readable.** Neither Google Ads policies nor Meta's Advertising Standards publish policy identifiers, a version number or a JSON/XML export. Meta's standards say they change "at any time without notice"; Google's policy page carries no last-updated date. Freshness cannot be read off the page.
  2. **Some sources cannot be fetched at all.** `facebook.com/ads/library/api/` returns HTTP 403 to automated fetches, so Meta's human-facing documentation can never be part of an automated refresh.
  3. **Search is not a substitute.** On five of six queries, web search put trade blogs and scraper vendors above the primary source, and the secondary sources contradicted each other on versions, prices and exam lists. Every usable fact in the survey came from a direct fetch of a known official URL.
  4. **Much of the best evidence is licensed, not open.** Ehrenberg-Bass is sponsor-gated, the IPA Databank is login-gated, Baymard splits free articles from paid guidelines, and the Google Ads Transparency Center API carries its own terms of service.
- EnmoOS's whole safety story is that a PM checks the agent's work. A PM cannot check a recommendation whose basis is "the model knows marketing". With two PMs across many clients (ADR-0003), the evidence has to arrive with the proposal.
- Some marketing knowledge is a hard rule (a feed attribute is required or it isn't), some is a prior (reach usually beats narrow targeting), and some is live data (what a competitor is running this week). Treating all three the same way is how a prior ends up enforced as a rule and a rule ends up as a suggestion.

## Decision

### 1. Knowledge is a versioned registry in the repository, not prose in a prompt

`docs/knowledge/sources.yaml` holds one entry per source: `id`, `tier`, `publisher`, `url`, `retrieved_at`, `refresh`, `fetchable`, `license_note`, `applies_to` (service keys from ADR-0003's catalogue), `lane`, and `status`. It is reviewed like code, and it is the only list an agent may treat as authoritative.

### 2. Five trust tiers, and they are not interchangeable

| Tier     | Source kind                                                          | Permitted use                                   |
| -------- | -------------------------------------------------------------------- | ----------------------------------------------- |
| `client` | The client's or agency's own standing rule, confirmed by the owner   | Blocking constraint                             |
| `T1`     | The platform's own policy, spec or API reference                     | Blocking constraint                             |
| `T2`     | Standards body (IAB Tech Lab, MRC, W3C, IETF)                        | Vocabulary, taxonomies, interoperability        |
| `T3`     | Regulator (FTC, EDPB, national)                                      | Blocking constraint, per client market          |
| `T4`     | Research institute (Ehrenberg-Bass, IPA, Analytic Partners, Baymard) | Prior, always cited                             |
| `T5`     | Practitioner, trade press, vendor blog                               | A lead to verify. Never an input to a decision. |

A `T5` source may not be cited in a proposal. It may only justify opening a verification item.

### 3. Three lanes, because knowledge enforces differently

| Lane         | Contents                                                                            | Enforcement                                                                                                                                             |
| ------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `constraint` | Platform policies, creative and feed specs, sender requirements, client brand rules | Machine-readable YAML under `docs/knowledge/constraints/`, run as a preflight check. `enforce: block` stops the proposal; `enforce: warn` annotates it. |
| `prior`      | Summaries we write from `T4` evidence, and from the practitioner note               | Agent context. Must be cited by pack id in the output.                                                                                                  |
| `feed`       | Ad transparency repositories and platform reporting                                 | A connector, with its own rate and retention rules.                                                                                                     |

### 4. No recommendation without a citation

Every Media Buyer proposal and Monitor alert carries the pack ids it relied on. A proposal with no citation does not enter the approvals inbox — it fails preflight like any other invalid proposal. The ids land in ADR-0001's append-only audit, so "why did we do this in March" has an answer that isn't a transcript.

### 5. Constraints are code, not prose

A constraint file states thresholds and required fields in a form a test can read. The first four are written: Gmail sender requirements, the Google product feed spec, cross-platform KPI comparability, and EnmoOS's own visual brand rule. The backend validator that reads them is built with the first scaffold; until then the files are the specification for it.

### 6. The measurement spine is part of the schema, not the report

- `kpi_definitions`: metric key, source platform, attribution model, click and view window, and `summable_across_platforms` (default false). Google Ads now offers only last-click and data-driven, with four models retired; Meta's default is a 7-day click / 1-day view window. A column that adds those two together is a defect.
- `measurement_readiness` per client, filled during ADR-0003's onboarding checklist: Consent Mode v2 signals present, Conversions API dataset id, GA4 property, server-side or browser events. A client in the EEA without consent signals has broken measurement whatever the dashboard shows, and an engagement should not go `active` until this is recorded.

### 7. Drift is detected, not assumed

Each fetchable source stores a checksum of its retrieved text. A changed checksum on a `constraint` source raises a Monitor alert of kind `knowledge_drift` naming the affected packs, and a human re-reads the page. Drift does **not** silently block live engagements — a policy page reflow is not a reason to stop a client's ads — but a `constraint` pack past its refresh interval is shown as stale on the dashboard next to anything it gates. Sources marked `fetchable: false` carry a manual review date instead.

### 8. Cite and link; never mirror

We store the URL, the retrieval date, and our own summary. We do not copy gated or paywalled text into this repository, and we do not scrape a source whose terms forbid it. Where a feed has its own terms (the Ads Transparency Center API), the `license_note` records them and the connector honours them.

### 9. Evals come from certification objectives

ADR-0002 chooses each agent's model by evals and there are none yet. Three sets, all buildable before a provider account exists: **policy preflight** (copy and creatives that must be flagged against the categories in §1 of the survey), **metric literacy** (does the agent refuse to sum incompatible ROAS, does it state its attribution window), and **disclosure** (influencer and review scenarios against the FTC guides). Objectives are taken from the official Meta Blueprint and Google Skillshop pages only; the third-party guides found during the survey disagreed with each other on exam lists, prices and validity.

## Options Considered

### Option A: knowledge lives in the agents' system prompts

| Dimension        | Assessment                                               |
| ---------------- | -------------------------------------------------------- |
| Complexity       | Lowest: edit a prompt                                    |
| Cost             | Cheap now, and the cost arrives as a client incident     |
| Scalability      | Poor: no provenance, no freshness, no way to test a rule |
| Team familiarity | High                                                     |

**Pros:** nothing to build; immediately available to the model.
**Cons:** a PM cannot check a claim; a policy change is invisible; a hard rule and a prior read identically; the same fact drifts between two agents' prompts.

### Option B: a versioned registry with three enforcement lanes (**chosen**)

| Dimension        | Assessment                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------- |
| Complexity       | One directory, one YAML schema, one validator                                                |
| Cost             | Low, and most of it is writing things down once                                              |
| Scalability      | New services add rows and packs, not code paths — same shape as ADR-0003's service catalogue |
| Team familiarity | High: it is review-as-code                                                                   |

**Pros:** every recommendation is traceable; hard rules are tested rather than hoped for; drift is detectable; licensing is explicit; it works entirely inside Gates 0–2 with no provider account.
**Cons:** curation is manual work, and a stale pack is a new failure mode to watch.

### Option C: retrieval over the live web at decision time

| Dimension        | Assessment                                   |
| ---------------- | -------------------------------------------- |
| Complexity       | Medium: an index and a retrieval step        |
| Cost             | Per-query cost, plus the cost of being wrong |
| Scalability      | Looks best, behaves worst                    |
| Team familiarity | Medium                                       |

**Pros:** never stale in principle; no curation.
**Cons:** the survey measured this and it failed — search ranked trade blogs and scrapers above primary sources, and the secondary results contradicted each other. Meta's pages return 403, so the most important platform is partly unreachable. Nothing is reproducible: the same question returns different evidence next week, which destroys the audit trail ADR-0001 depends on.

## Trade-off Analysis

The decision rests on what a PM needs in order to approve something. A citation they can open beats a confident paragraph, and that requires the knowledge to be addressable — which Option A cannot offer and Option C cannot offer reproducibly. The curation cost of Option B is real but bounded: the sources that matter are a few dozen pages, and the survey has already read them. The lanes exist because the alternative is treating "ad copy must disclose a material connection" and "reach usually beats narrow targeting" as the same kind of statement.

Option C is not rejected forever. Once the registry exists, retrieval over _our own_ curated corpus is a sensible addition; retrieval over the open web at decision time is not.

## Consequences

- **Easier:** a PM can check a recommendation; a platform policy change becomes an alert instead of a rejected ad; feed and email failures are caught before a client sees them; the client's visual brand rule is enforced by the system rather than remembered by a person.
- **Harder:** someone must keep the registry current, and the first scaffold now owes a validator and a citation field on proposals.
- **Revisit:** retrieval over the curated corpus once it is large enough to be worth indexing; the IAB Tech Lab agentic standards (AAMP, ARTF, the Agent Registry) once their versions settle, since ARTF's "agent proposes a patch, host decides whether to apply it" is the same shape as ADR-0001 and may give us a vocabulary worth adopting.

## Action Items

1. [x] Survey written: `docs/research/2026-10-25-marketing-knowledge-sources.md`, 20+ sources fetched 2026-10-25 with tiers and licensing notes.
2. [x] Registry and conventions written: `docs/knowledge/README.md`, `docs/knowledge/sources.yaml`.
3. [x] First four constraint packs written: `constraints/email-sender-gmail.yaml`, `constraints/product-feed-google.yaml`, `constraints/kpi-attribution.yaml`, `constraints/brand-enmo-visuals.yaml`.
4. [ ] Codex review of this ADR, and of whether `docs/knowledge/**` belongs to Claude or to whoever builds the validator.
5. [ ] **Owner:** which markets bind us? FTC is US; the EU adds the DSA transparency requirements named in Meta's standards, Consent Mode v2 and the TCF; the UK adds the ASA/CAP codes; MENA markets have their own rules. The `T3` lane cannot be filled without this.
6. [ ] **Owner:** is the ad transparency feed in scope now? It is the only real marketing data source reachable before Gate 3, and it needs one provider application (TikTok, official email, reply in 2 working days), which the 2026-09-17 "no provider accounts yet" decision may or may not cover.
7. [ ] Seven verification items from the survey, chiefly Meta's attribution defaults (practitioner-sourced only) and the Google EEA transparency API application route.
8. [ ] With the first scaffold: the preflight validator reads `constraints/*.yaml`; proposals carry `cited_packs`; `kpi_definitions` and `measurement_readiness` enter the schema.
9. [ ] CI check that every `sources.yaml` entry has a `retrieved_at`, a `license_note` and a reachable URL; that every `source_id` referenced by a constraint pack exists in the registry; and that no constraint pack derives a **blocking** requirement from a `T5` source (a `T5` entry may appear only as an explicitly unverified placeholder, as Meta's attribution window does today). Codex owns CI; coordinate in `HANDOFF.md`.
