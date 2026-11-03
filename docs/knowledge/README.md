# The marketing knowledge layer

This directory is what EnmoOS's agents are allowed to treat as fact, and the rules for keeping it honest. The decision behind it is `docs/decisions/ADR-0004-marketing-knowledge-layer.md`; the evidence is `docs/research/2026-10-25-marketing-knowledge-sources.md`.

One rule before anything else: **an agent may not cite a source that is not in `sources.yaml`.** If a decision needs something new, the source goes in the registry first, with a retrieval date and a licence note.

## Layout

| Path                 | What it holds                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| `sources.yaml`       | The registry: one entry per source, with tier, retrieval date, refresh interval and licence note. |
| `constraints/*.yaml` | Hard rules in machine-readable form. The preflight validator reads these.                         |
| `priors/*.md`        | Our own summaries of `T4` research. One file per pack, cited by id. _(none yet)_                  |

## Trust tiers

A source's tier decides what it may be used for. They are not interchangeable, and the most common way to get a client's ad account restricted is to treat a practitioner blog like a platform policy.

| Tier     | Source kind                                                               | Permitted use                                                                                                                                                                                                          |
| -------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client` | The client's or the agency's own standing rule, confirmed by the owner    | Blocking constraint                                                                                                                                                                                                    |
| `T1`     | The platform's own policy, spec or API reference                          | Blocking constraint                                                                                                                                                                                                    |
| `T2`     | Standards body: IAB Tech Lab, MRC, W3C, IETF                              | Vocabulary, taxonomies, interoperability                                                                                                                                                                               |
| `T3`     | Regulator: FTC, EDPB, national bodies                                     | Blocking constraint, per client market                                                                                                                                                                                 |
| `T4`     | Research institute: Ehrenberg-Bass, IPA, Analytic Partners, Baymard, NN/g | Prior, always cited                                                                                                                                                                                                    |
| `T5`     | Practitioner, trade press, vendor blog                                    | A lead to verify. **Never** the basis of a blocking requirement. A `T5` entry may appear in a constraint pack only as an explicitly unverified placeholder value, carried so the gap is visible rather than forgotten. |

## Lanes

Each source feeds exactly one lane, because knowledge enforces differently.

- **`constraint`** — a rule that is either met or not. Lives in `constraints/`, read by the preflight validator before a proposal can reach the approvals inbox. `enforce: block` stops the proposal; `enforce: warn` annotates it for the PM.
- **`prior`** — evidence about what usually works. Lives in `priors/` as our own summary, goes into agent context, and must be cited by pack id in any output that leans on it.
- **`feed`** — live data pulled by a connector, with its own rate limits, retention window and terms of service.

## Entry fields

```yaml
- id: google_ads.policies # stable, dot-namespaced, never reused
  tier: T1
  publisher: Google
  title: Google Ads policies
  url: https://support.google.com/adspolicy/answer/6008942
  retrieved_at: 2026-10-25 # the day a human or an agent actually read it
  refresh: 30d # how often it must be re-read
  fetchable: true # false when automated fetch is blocked
  lane: constraint
  applies_to: [paid_ads_google] # service keys from ADR-0003's catalogue; [all] is allowed
  license_note: cite-and-link; do not mirror
  status: verified # verified | unverified | closed_to_us
  notes: >
    Anything a reader needs that the fields don't carry.
```

- `retrieved_at` is a fact, not an intention. If nobody read the page, it does not get today's date.
- `status: unverified` means the claim is in the registry so it isn't lost, but nothing may depend on it. `closed_to_us` means the source exists and we are not eligible — keep it so nobody re-litigates it.
- `refresh` is a judgement: platform policy pages change without notice, research institutes do not.

## Freshness and drift

Neither Google's nor Meta's policy pages carry a reliable last-updated date, and Meta's standards state outright that they change "at any time without notice". So freshness cannot be read off the page:

1. Each fetchable source stores a checksum of its retrieved text.
2. A changed checksum on a `constraint` source raises a `knowledge_drift` alert naming the affected packs, and a human re-reads the page.
3. Drift does **not** silently block live engagements — a policy page reflow is not a reason to stop a client's ads — but a `constraint` pack past its `refresh` interval shows as stale on the dashboard next to anything it gates.
4. `fetchable: false` sources carry a manual review date instead. Meta's human-facing documentation is the main one: `facebook.com` returns HTTP 403 to automated fetches.

## Licensing

Store the URL, the retrieval date, and our own summary. Never copy gated or paywalled text into this repository, and never scrape a source whose terms forbid it.

- Sponsor-gated: Ehrenberg-Bass. Login-gated: the IPA Databank. Mixed: Baymard (free articles, paid guidelines).
- Feeds can carry their own terms — the Google Ads Transparency Center API data is subject to its own terms of service, recorded in that entry's `license_note`.

## Adding a source

1. Fetch the primary URL directly. Do not start from a search result: on five of six queries during the survey, search ranked trade blogs and scraper vendors above the primary source, and the secondary sources contradicted each other on versions, prices and exam lists.
2. Add the entry with an honest `retrieved_at`, `tier` and `license_note`.
3. If it is `constraint`, write or extend a pack in `constraints/` and make the rule testable — a threshold, a required field, an enumerated category. If it cannot be expressed that way, it is a prior, not a constraint.
4. If a claim could not be confirmed on a primary source, record it as `status: unverified` and open a verification item in the research note. Do not promote it by writing it more confidently.

## Craft notes from outside sources

Some agent craft notes in `packages/shared/src/agent-skills.ts` distil `coreyhaines31/marketingskills` (MIT), read at commit `88c79f6`. The licence and the list of skills read are in `THIRD_PARTY_NOTICES.md`. Tactics that rely on invented scarcity, fake proof or pressure were dropped; the modest-visuals rule, the client's facts and the banned words always win. Its figures are practitioner starting points, not verified facts.
