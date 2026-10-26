# Research: authoritative marketing sources, and the knowledge layer ENMO is missing

Collected by Claude on 2026-10-25, in the main checkout (new file, nothing else touched). Every row below was fetched this session unless it says otherwise.

## How to read this

Each source gets a trust tier, because an agent that treats a vendor blog like a platform policy will eventually get a client's ad account restricted.

| Tier | What it means | How ENMO may use it |
|---|---|---|
| **T1 official** | The platform's own policy, spec or API reference. Binding on us. | Hard constraints enforced in code before a proposal reaches a PM. |
| **T2 standards body** | IAB Tech Lab, MRC, W3C, IETF. Industry-wide, not binding. | Shared vocabulary, taxonomies, interoperability. Track, adopt deliberately. |
| **T3 regulator** | FTC, EDPB, national regulators. Binding, jurisdiction-dependent. | Disclosure and consent rules per client market. |
| **T4 research institute** | Ehrenberg-Bass, IPA Databank, Analytic Partners, Baymard, NN/g. Evidence, often gated. | Priors and playbooks. Cite, never mirror. |
| **T5 practitioner** | Blogs, agency guides, trade press. | A lead to verify, never an input to a decision. |

The existing research log (`docs/research/2026-09-17-ad-platforms-and-higgsfield.md`) covers API *access*. This one covers *marketing knowledge*: what the agents need to know to be good at the job, and where that knowledge can be taken from authentically.

## 1. Platform rules and specs — the hard constraints

| Finding | Source |
|---|---|
| Google Ads policies have exactly four top-level categories: **Prohibited content** (counterfeit goods, dangerous products, enabling dishonest behavior, inappropriate content), **Prohibited practices** (abusing the ad network, data collection and use, misrepresentation), **Restricted content and features** (17 subsections incl. ad protections for children and teens, healthcare and medicines, financial products, crypto, prediction markets, gambling, political content, trademarks, limited ad serving), **Editorial and technical requirements** (editorial, destination, technical, ad format). No last-updated date on the page. | **T1**: [Google Ads policies](https://support.google.com/adspolicy/answer/6008942) |
| Meta's Advertising Standards are organised as Overview, policy principles, the ad review process, what to do when an ad is rejected, Community Standards (prohibited commercial practices, restricted goods and services, objectionable content, IP infringement, social issue/electoral/political ads, format-specific policies), policies affecting business assets, data use restrictions, and **transparency requirements under the EU Digital Services Act**. The page carries no effective date and states the policies "are subject to change at any time without notice." | **T1**: [Meta Advertising Standards](https://transparency.meta.com/policies/ad-standards/) |
| Neither platform publishes its policy set in a machine-readable form. Both are HTML with anchor links and no policy identifiers, no JSON/XML export, no version number. | **T1**, observed on both pages above |
| Google Merchant Center product data spec: always required are `id`, `title` or `structured_title`, `description` or `structured_description`, `link`, `image_link`, `availability`, `price` (plus `warranty` where local law requires it, e.g. Quebec). Conditionally required: `availability_date` (when availability is `preorder`), `brand` (new products except movies/books/music), `mpn` (only when no manufacturer GTIN), `condition` (used/refurbished), `adult`, and `size`/`color`/`age_group`/`gender`/`item_group_id` for apparel, variants and certain countries. `gtin` is "strongly recommended if available". An image-size enforcement date of **2027-01-31** is named. No machine-readable version of the spec is offered; attributes map to schema.org properties and a Google product taxonomy. | **T1**: [Product data specification](https://support.google.com/merchants/answer/7052112) |
| Gmail sender requirements, enforced since **2024-02-01**: SPF *or* DKIM for all senders; SPF **and** DKIM **and** DMARC for senders over 5,000 messages/day; DKIM key 1024-bit minimum (2048 recommended) for personal Gmail; spam rate in Postmaster Tools kept **below 0.30%**, with guidance to stay under **0.10%** and never reach 0.30%; one-click unsubscribe for marketing mail from bulk senders, via `List-Unsubscribe-Post: List-Unsubscribe=One-Click` plus a `List-Unsubscribe` HTTPS URL, and a visible unsubscribe link in the body; TLS for transmission (added Dec 2023); valid forward and reverse (PTR) DNS where the sending IP matches the PTR hostname. | **T1**: [Email sender guidelines](https://support.google.com/mail/answer/81126) |

These are the only items on this page precise enough to become tests. Everything else in this document is judgement.

## 2. The measurement spine — where cross-platform reporting goes wrong

| Finding | Source |
|---|---|
| Google Ads now supports **only two** attribution models: last click and data-driven. **First click, linear, time decay and position-based are no longer supported**, and conversion actions using them were migrated to data-driven. Data-driven is the default for most conversion actions. | **T1**: [About attribution models](https://support.google.com/google-ads/answer/6259715) |
| Meta's default attribution setting is reported as 7-day click / 1-day view (and 1-day engaged-view for video), with click-through configurable to 1 or 7 days and view-through to 1 day or none. **Unverified**: every source found was a practitioner blog; Meta's own help pages could not be fetched (see §9). | **T5**: [jonloomer.com](https://www.jonloomer.com/meta-ads-attribution-setting-a-complete-guide/). Verify in Ads Manager. |
| The GA4 Data API schema is the canonical naming layer for web-side metrics: dimensions carry API names such as `date`, `eventName`, `country`, `deviceCategory`, `pagePath`, `sessionCampaignName`. A `getMetadata` method exists on the Data API, which looks like the machine-readable route to the full list (not confirmed on the page itself). | **T1**: [Data API schema](https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema) |
| Consent Mode defines four signals, each `granted` or `denied`: `ad_storage`, `analytics_storage`, and — added in v2 (November 2023) — `ad_user_data` and `ad_personalization`. Consent Mode does **not** store the choice; the site must persist it. Advanced implementations add region-specific defaults, URL passthrough and ad-data redaction. Google says it is strengthening enforcement of its EU user consent policy; the page gives no deadline. | **T1**: [Consent Mode](https://developers.google.com/tag-platform/security/guides/consent) |
| Meta's Conversions API sends website, app, messaging and offline events from our server to Meta, linked to a **dataset ID**, processed like Pixel events for optimisation and reporting. The landing page defers tokens, payload schema, deduplication and event match quality to sub-pages; it is publicly fetchable. | **T1**: [Conversions API](https://developers.facebook.com/docs/marketing-api/conversions-api) |

**Why this matters for ENMO:** adding Meta ROAS to Google ROAS produces a number that means nothing, because one is a fixed 7-day/1-day window and the other is a fractional data-driven model. Monitor will raise false alarms and Media Buyer will justify budget shifts with it unless every stored metric carries its window and model.

## 3. Incrementality and MMM — the only honest answer to "did it work?"

| Finding | Source |
|---|---|
| **Meridian** is Google's open-source MMM (repo `github.com/google/meridian`; the page links it but names no license). It models marketing mix, video reach and frequency, and can add search query volume to control for organic demand. **Meridian GeoX** is now available for running geo experiments to calibrate the MMM, and experiment results can be fed in as **priors**. An "MMM Data Platform" supplies your own brands' Google Ads and Display & Video 360 data; the MMM Data team replies with access details within 3 business days. No version or date on the page. | **T1**: [developers.google.com/meridian](https://developers.google.com/meridian) |
| **Robyn** is Meta Marketing Science's open-source MMM, described by its own site as **experimental**: Nevergrad evolutionary hyperparameter tuning, ridge regression for multicollinearity, Prophet for trend/seasonality/holidays, a budget allocator, and model one-pagers. It calibrates against ground truth — geo tests, Facebook lift studies, MTA — and needs no PII or individual-level data. The page states no maintenance status and names no successor. | **T1**: [Robyn](https://facebookexperimental.github.io/Robyn/) |
| Analytic Partners' **ROI Genome** is a commercial evidence base: 25+ years, 1,000+ brands, 50+ countries, "hundreds of billions" in spend, with ~two dozen published reports. Gating and pricing are not stated on the page. | **T4**: [ROI Genome](https://analyticpartners.com/roi-genome/) |

**Recommendation:** do not build an MMM in the MVP. Do record, from the first campaign, the fields an MMM or a geo test will later need — spend by geo by week, impressions, reach/frequency where available, price and promotion flags, and holdout/treatment group labels. Those fields are cheap now and unrecoverable later. Both Meridian and Robyn treat experiments as the calibration input, which is the argument for storing experiment design as a first-class record rather than a note in a brief.

## 4. Ad transparency repositories — authentic competitor data that needs no client ad account

This is the find most relevant to our current gate position: these feeds are real, official, and reachable **before** Gate 3 opens, because they need no client ad account and no Marketing API tier.

| Finding | Source |
|---|---|
| **Google Ads Transparency Center** is a searchable repository of advertisers and their ads across Search, Display, Gmail and YouTube. Disclosures cover the advertiser's name and location, who paid, and the ads served over a period; both verified advertisers (legal/trademark name) and unverified ones (payment profile name) appear, each badged. Google states it **provides API access to data about ads served in the EEA**, subject to the Ads Transparency Center terms of service, with extra fields (targeting information, recipient totals, subject-matter labels) in certain regions. The help page documents no retention period and no application route for that API. | **T1**: [Ads transparency](https://support.google.com/adspolicy/answer/13733850) |
| **TikTok Commercial Content API** exposes ads, ad and advertiser metadata and targeting, searchable by advertiser name or keyword over the Commercial Content Library. Paid-ad fields include publish date, last-seen date, targeting information and the number of people who saw the ad, plus selected information on disapproved ads. Open to the public and researchers: create a TikTok for Developers account with an official email, complete the application form, and TikTok replies **within 2 working days** of a complete submission; approved applicants get a client key. Available globally, **EU data only in this phase**; the requester may be in any country. Retention: while the ad runs and until **one year after it was last shown**. | **T1**: [Commercial Content API](https://developers.tiktok.com/products/commercial-content-api) |
| **Meta Ad Library API** — could not be verified: `facebook.com/ads/library/api/` returned **HTTP 403** to an automated fetch. Practitioner sources contradict each other on whether App Review applies, and agree only that the archive's API focus is political and social-issue ads, with EU/UK-delivered ads retained about a year. Treat as unverified until someone opens the page in a browser. | **T5**, after a 403 on the official URL |
| **Meta Content Library** (the researcher tool that does cover broad public content) requires affiliation with an academic institution or a not-for-profit; since **2025-12-08** all applications go through Meta's Research Tools Manager and are reviewed independently by CASD. **ENMO is a commercial agency, so this route is closed to us.** | **T1** page found via search: [Meta Content Library](https://transparency.meta.com/en-gb/researchtools/meta-content-library/) |

## 5. Evidence-based marketing science

| Finding | Source |
|---|---|
| The **Ehrenberg-Bass Institute for Marketing Science** (part of Adelaide University) publishes *How Brands Grow*, *Building Distinctive Brand Assets* and *Better Brand Health*, plus podcasts, B2B reports and some open-access reports. Most research is "shared exclusively with our valuable Ehrenberg-Bass Sponsors" — so the primary evidence is **sponsor-gated**; the books are the buyable route in. | **T4**: [marketingscience.info](https://www.marketingscience.info/) |
| The **IPA Effectiveness Databank**, searchable through EASE, holds **over 1,600 detailed case studies** from Effectiveness Awards entries **since 1980**. The page shows Login/Register and does not state whether search is public or member-only. This is the dataset behind the Binet & Field effectiveness work (that attribution is from prior knowledge, not verified on the page). | **T4**: [IPA EASE](https://ipa.co.uk/ease-search) |
| **Baymard Institute** publishes e-commerce UX research: 200,000+ research hours, 18,000+ test users across 90+ US/European sites, 4,400+ think-aloud sessions, **700+ UX guidelines**, 450+ free research articles, 18,000+ annotated design examples, and benchmarks of 250–344 top sites (the page gives both figures). Articles and benchmark case studies are free; the guideline set, audits and tooling are paid. | **T4**: [Baymard research](https://baymard.com/research) |

**How to use T4 honestly:** these are priors that tell a Media Buyer what usually works (reach over narrow targeting, distinctive assets, brand plus activation balance, checkout patterns that cost conversions). They are not permission to copy text. Ehrenberg-Bass is sponsor-gated and IPA is login-gated, so ENMO stores *our own* summary plus a citation, never the source text.

## 6. Standards bodies — including one that is building exactly what we are

| Finding | Source |
|---|---|
| IAB Tech Lab's published standards span Supply Chain & Foundations (OpenRTB, AdCOM, ads.txt, sellers.json, SupplyChain object, Ad Management API, MRAID, CATS, SHARC…), Advanced TV (VAST, SIMID, ACIF, LEAP), **Privacy** (Global Privacy Platform, US State Signals, Data Transparency Standard, Data Deletion Request Framework, **DSA Transparency**, IAB Europe TCF), Addressability & PETs (PAIR, data clean room guidance, ID solutions guidance), **Taxonomies** (Ad Product, Audience, Content, Privacy), and software including the Open Measurement SDK and validators. Specs live partly on GitHub (`InteractiveAdvertisingBureau/openrtb`, `Global-Privacy-Platform`, `IABTechLab/Live-Event-Ad-Protocols`, `iabtechlab.github.io/fideslang`). Licensing is not stated per item; a compliance pricing page exists. | **T2**: [IAB Tech Lab standards](https://iabtechlab.com/standards/) |
| There is now an **Agentic & AI** pillar: **AAMP** (Agentic Ad Management Protocols) is the umbrella, with three pillars — a delivery/execution control plane holding **ARTF** (agent services running inside advertising systems, with an **MCP interface** built into the spec, claimed 90% latency reduction), a management layer (Agentic Direct, **Agentic Audiences**, Agentic Mobile, Agentic Ad Objects derived from the Advertising Common Object Model, plus buyer and seller reference agents and SDKs), and **Trust — an Agent Registry** for agent identity, verification and disclosure. | **T2**: [Framing AAMP](https://iabtechlab.com/framing-the-agentic-advertising-management-protocols-aamp-initiative/) |
| In ARTF, an agent returns an **OpenRTB Patch** — proposed mutations — and **the host platform decides whether to apply them**. Versions and dates conflict badly across trade press (ARTF v1.0 "finalised August 2026" vs "in public comment"; AAMP 2.3 vs v2.0), so none of it is citable in an ADR yet. | **T2** concept, **T5** version claims: [ppc.land/artf](https://ppc.land/artf/), [IAB Canada](https://iabcanada.com/iab-tech-lab-introducing-aamp-a-new-framework-for-agentic-advertising-standards/) |
| The **Media Rating Council** (not-for-profit, founded 1963 at the request of US Congress) audits and accredits measurement products across digital, OOH, print, radio, TV and cross-media, setting minimum disclosure and ethical criteria. It published **"Guidance on Existing Standards for AI Use in Media Measurement" on 2026-07-08**. Whether the standards documents themselves are public could not be confirmed; `/standards` 404s and the section was not reachable. | **T2**: [mediaratingcouncil.org](https://mediaratingcouncil.org/) |

**Why ARTF matters to us:** "the agent proposes a patch, the host decides whether to apply it" is the same shape as ADR-0001's propose → approve → apply model, arrived at independently by the industry body. That is external support for the architecture, and the Agent Registry (identity, verification, disclosure) maps onto ADR-0003's role registry. Worth tracking, not adopting: ARTF is a real-time bidding integration layer, which is nowhere near our scope.

## 7. Organic — SEO and deliverability

| Finding | Source |
|---|---|
| Google Search Central's SEO Starter Guide (**last updated 2025-12-10**) covers crawling and discovery, site organisation and duplicate content, useful original content, ad and interstitial placement, linking, title links, snippets, alt text and video pages, promotion, and explicitly **what to deprioritise**: meta keywords, keyword stuffing, and E-E-A-T as a ranking factor. It points to Search Essentials' spam policies, structured data docs, Search Console and the URL Inspection Tool. | **T1**: [SEO Starter Guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide) |
| Google documents its ranking systems by name (BERT, neural matching, RankBrain, passage ranking, freshness, link analysis/PageRank, original content, reviews system, site diversity, deduplication, spam detection, removal-based demotions, crisis and reliable-information systems; MUM explicitly **not** used for general ranking) and lists retired ones (helpful content system, Hummingbird, Panda, Penguin). Last updated 2025-12-10. | **T1**: [Ranking systems guide](https://developers.google.com/search/docs/appearance/ranking-systems-guide) |
| Email deliverability requirements: see the Gmail sender guidelines row in §1. Those numbers are the deliverability contract. | **T1** |

## 8. Disclosure and regulation

| Finding | Source |
|---|---|
| The FTC's Endorsement Guides (**revised 2023**) require: endorsements reflect honest opinion and actual use; disclosure of material connections (payment, free product, trips, employment, family ties, affiliate commissions) **in the content itself**, not in a bio, comment or hyperlinked legal page; a disclosure on **every** post; video disclosures made both visually and audibly; vague tags ("Gifted", "partner", "ambassador", "#endorsement", "sneak peek") are often inadequate while "This is an ad for BRAND" is clear; platform disclosure tools alone may not suffice; typical-results disclosure where results are exceptional. On reviews: disclose incentives, don't suppress or selectively solicit, don't condition incentives on positivity, don't sort to hide negatives. **Advertisers are responsible for what their networks and agents say** and should train, monitor and pre-approve paid posts. The Guides aren't binding law, but conflicting practices invite Section 5 enforcement, and recipients of a Notice of Penalty Offenses face civil penalties. | **T3**: [FTC Endorsement Guides FAQ](https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking) |

"Advertisers are responsible for what their agents say" is worth reading twice: an ENMO agent that drafts an influencer brief without a disclosure line creates the client's liability, not ours alone.

## 9. Operational findings about the sources themselves

These shaped the recommendation more than any single fact.

- **Fetchability.** Reachable by automated fetch: `transparency.meta.com`, `developers.facebook.com`, `support.google.com`, `developers.google.com`, `iabtechlab.com`, `developers.tiktok.com`, `ads.tiktok.com`, `ipa.co.uk`, `baymard.com`, `marketingscience.info`, `mediaratingcouncil.org`, `ftc.gov`, `analyticpartners.com`. **Blocked or missing:** `facebook.com/ads/library/api/` → 403; `mediaratingcouncil.org/standards` → 404; `ipa.co.uk/knowledge/databank` → 404; `www.ehrenberg-bass.com` → DNS failure (the institute is at `marketingscience.info`). So Meta's human-facing docs (Ads Guide, Business Help Center) cannot be part of an automated refresh; Meta knowledge has to come from the developer and transparency domains, or be captured by hand.
- **Page size.** Google help pages are large — the Merchant Center spec is ~136k characters, the GA4 schema ~142k, the FTC FAQ ~108k. Any ingestion has to chunk, and a naive single fetch silently truncates.
- **No dates, no versions.** Meta's ad standards state they can change "at any time without notice"; Google's policy page shows no last-updated date. Freshness cannot be read off the page, so drift has to be detected by checksumming the fetched text.
- **Licensing.** Ehrenberg-Bass is sponsor-gated, IPA EASE is login-gated, MRC standards are unconfirmed, Baymard splits free articles from paid guidelines, and the Google Ads Transparency Center API carries its own terms of service. Cite and link; store our own summaries; never mirror.
- **Web search was the weakest tool here.** On five of six queries it returned trade blogs and scraper vendors above the primary source, and on taxonomy and certification questions the secondary sources contradicted each other on versions, prices and exam lists. Direct fetches of known official URLs produced every usable fact in this document. That is an argument for a curated source registry over a search-at-runtime agent.

## What to add to ENMO

The gap is not data access — ADR-0001/0002/0003 cover that. The gap is that **nothing in the current design says where marketing expertise lives, how it is kept fresh, or how a recommendation gets traced back to a source.** Four additions, in the order I would build them.

### A. A source registry, versioned in the repo

`docs/knowledge/sources.yaml`, one entry per source, carrying: `id`, `tier` (T1–T5 above), `publisher`, `url`, `retrieved_at`, `refresh` interval, `fetchable` (true/false/403), `license_note`, `applies_to` (service keys from ADR-0003's catalogue), and `produces` (which lane below it feeds). A `checksum` of the fetched text turns "the policy changed" into an alert instead of a surprise. This is also what makes the §9 findings durable rather than a one-off note.

### B. Three lanes, because knowledge enforces differently

1. **Hard constraints → validators, not prompts.** Platform policy categories, Merchant Center required attributes, Gmail sender thresholds, creative specs. These run as a preflight check before any proposal enters the approvals inbox, and a failure blocks rather than warns. The client's own brand rules belong in the same chain at the same severity — including ENMO's standing **modest-visuals rule** (no uncovered hair, no short or revealing clothing in any footage or image), which today lives in operator memory and nowhere in the product. A guardrail that only exists in a person's head is the one that gets missed at 2am.
2. **Priors and playbooks → agent context, each citing a pack id.** Ehrenberg-Bass/IPA/ROI Genome/Baymard-derived summaries, written by us. Rule: every Media Buyer recommendation carries the pack ids it leaned on, which drops straight into ADR-0001's append-only audit and gives a PM something to check rather than a confident paragraph.
3. **Live feeds → connectors.** The transparency repositories in §4. TikTok's Commercial Content API is the cheapest first one: an official email address, a form, a reply in two working days, no client ad account, no Gate 3 dependency. Google's EEA API is next, access route unclear. Meta's is unverified.

### C. A measurement spine in the schema

Two small tables that prevent a class of silent error:

- `kpi_definitions` — metric key, the platform it came from, its attribution model, its click and view windows, and whether it may be summed across platforms. Google's model list is now just last-click and data-driven, with four models retired; Meta's default is a 7-day/1-day window. A ROAS column that mixes them is a bug, not a number.
- `measurement_readiness` per client, filled during ADR-0003's onboarding checklist: Consent Mode v2 signals present (`ad_storage`, `analytics_storage`, `ad_user_data`, `ad_personalization`), Conversions API dataset ID, GA4 property, server-side vs browser events. A client missing consent signals in the EEA has broken measurement whatever the dashboard shows, and the checklist is the natural place to catch it.

Also: store spend-by-geo-by-week, reach/frequency, price and promo flags, and any holdout labels from day one, so Meridian or Robyn is a later analysis rather than a later data-collection project.

### D. Evals built from certification objectives

ADR-0002 says each agent's model is chosen by evals, and there is no eval set yet. Three cheap sets: a **policy preflight** set (ad copy and creatives that should be flagged against the §1 categories), a **metric literacy** set (does the agent refuse to sum incompatible ROAS, does it name its attribution window), and a **disclosure** set (influencer and review scenarios against the FTC guides). Meta Blueprint and Google Skillshop exam objectives are the obvious skeleton for the first — but pull the objectives from the official certification pages, because the third-party guides found this session disagreed with each other on exam lists, prices and validity periods.

### Suggested files

| File | Purpose | Owner |
|---|---|---|
| `docs/research/2026-10-25-marketing-knowledge-sources.md` | This document | Claude (created) |
| `docs/knowledge/README.md` | Trust tiers, refresh policy, licensing rules | proposed |
| `docs/knowledge/sources.yaml` | The registry in A | proposed |
| `docs/decisions/ADR-0004-marketing-knowledge-layer.md` | The decision: lanes, schema additions, phasing | proposed, needs owner's go-ahead |
| `docs/verification-plan.md` | Add a knowledge-freshness check to a gate | Codex owns CI; coordinate |

Nothing here needs a provider account, so all of it fits inside Gates 0–2.

## Open verification items

1. **Meta Ad Library API** — open `facebook.com/ads/library/api/` in a browser and record what access actually requires. The automated route is 403.
2. **Google Ads Transparency Center API (EEA)** — the help page says API access exists; no application route was found. Read the Ads Transparency Center terms of service and find the request path.
3. **Meta's own attribution defaults** — confirm the 7-day click / 1-day view default in Ads Manager or Meta's help centre. Every source found was a practitioner blog.
4. **IAB Tech Lab AAMP/ARTF status** — current version and whether v1.0 is final. Trade press contradicts itself; use iabtechlab.com only.
5. **MRC standards availability** — whether the standards documents are public, and what the 2026-07-08 AI-in-measurement guidance says, since ENMO is an AI system producing measurement claims.
6. **IPA EASE access** — whether search is public or membership-only, and what membership costs.
7. **Certification objectives** — pull the Meta Blueprint and Google Skillshop exam objectives from the official pages for the eval sets in D.

## Questions for the owner

1. **Which markets bind us?** The FTC guides are US. The EU brings the DSA transparency requirements named in Meta's standards, Consent Mode v2 and the TCF; the UK adds the ASA/CAP codes; MENA markets have their own advertising rules. The client list (ENMO itself, Barada Pack, OPERA) suggests MENA and possibly Europe, but the disclosure and consent lane cannot be built without knowing which rulebooks apply.
2. **Is the transparency-repository feed in scope now?** It is the one real marketing data source reachable before Gate 3, and it would give the dashboard something true to show on day one. It also means applying to TikTok with an official ENMO email — a provider application, which the 2026-09-17 "no provider accounts yet" decision may or may not cover.
3. **Does ADR-0004 get written now**, or does the knowledge layer wait until the first scaffold exists?
