# Research: how a working Meta media buyer actually operates

> **Where this came from.** Written on 2026-10-25 against the EnmoOS control-plane documents
> in the private repo `MoeHussein/enmo`. Its references to ADR-0001 and ADR-0003 originally
> pointed there. **Both ADRs now exist in this repository**, under `docs/decisions/`,
> rewritten against this repository's own schema — so §2 and §7 read as input to those
> decisions rather than as commentary on documents kept somewhere else. Where this note and
> an ADR disagree, the ADR is the decision and this is the evidence behind it. Everything
> else — the operating loop, the detector thresholds, the client-approval loop, the KPI
> definitions — stands on its own.
>
> The subject is a third party's public Instagram account. Every figure he publishes is
> self-reported marketing and is marked **claimed** throughout. Nothing here has been checked
> against a platform API.

Collected by Claude on 2026-10-25 from the public Instagram account
[@omarsaad_marketing](https://www.instagram.com/omarsaad_marketing/) (Omar Saad, "digital marketing expert | media buyer",
2,753 followers, 26 posts, Egypt). Read all 26 grid posts and the full slides of the five carousels that carry a
framework. All eight story highlights (FAQ's, Qatar project, Happy clients, Client winz, Consultations, Results#2,
RESULTS, 15 million+egp) were opened on 2026-10-25 with the owner's go-ahead — Instagram gates them behind a prompt that
tells the account owner who watched, so the view is attributable to the `reinlro` account. They turned out to carry the
most operationally interesting material on the whole profile, and it is in §10.

**What this source is and isn't.** This is one practitioner's public marketing content, not a vendor document and not a
controlled study. It is useful as _evidence of what an experienced Meta buyer watches, decides and sells_ — which is
exactly the behaviour the Media Buyer and Monitor roles in ADR-0001 have to reproduce. Every number he publishes is a
self-reported marketing claim and is marked **claimed** below. Nothing here should drive a decision on its own; it should
tell us which decisions we have not yet made.

## 1. His operating loop (the clearest find)

A complete budget-constrained testing and scaling loop, published as a 4-slide carousel
([post](https://www.instagram.com/omarsaad_marketing/p/DduE6pygG58/)):

| Step       | Rule as stated                                                                                                                                      |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framing    | With a limited budget, don't spread spend across everything. Test fast, then move budget to the winner. "Every pound has to go to a strong signal." |
| 1. Test    | Test with **ABO**, short. 2–3 days so each ad set gets a clear chance.                                                                              |
|            | Watch **Hook Rate, CTR, CPA / Cost per Result**.                                                                                                    |
|            | Any creative that fails early: kill it. Don't let it burn budget.                                                                                   |
| 2. Promote | Move **winners to CBO**. Take the best creatives, put them in **2 clear ad sets**.                                                                  |
|            | Run CBO at the highest budget you can sustain _daily_.                                                                                              |
|            | Let Meta push spend to the better ad set. **Watch, and don't interfere quickly.**                                                                   |
| 3. Scale   | Raise spend **gradually**.                                                                                                                          |
| Caveat     | "Not every account is a copy of another."                                                                                                           |

A second carousel ([post](https://www.instagram.com/omarsaad_marketing/p/Dc851kyAEis/)) answers "why do campaigns work at
first and then stall?" with three causes and three remedies:

| Cause                                                                                                   | Remedy he applies                                                                                    |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Creative fatigue** — the same video or image in front of the same people until it stops working       | Refresh creative **every 5–7 days** at a frequency-driven rate, first in first out                   |
| **Audience overlap** — several campaigns competing for the same people, so the auction charges you more | Build **3–4 core campaigns only**, with **explicit exclusions**, so there is no internal competition |
| **No creative-refresh system** — depending on one winning ad instead of a continuous pipeline           | Use **Broad + Advantage+** deliberately; he argues it lowers CPL over the long run                   |

## 2. What this changes for ADR-0001

### Detectors we already have, now corroborated

`creative fatigue (frequency rising while CTR falls)` and `CPA or ROAS drifting from the 7-day baseline` are both
central to how he works. The fatigue detector also gains a **default threshold candidate**: alert when no new creative
has entered an ad set in 5–7 days while frequency is climbing.

The guardrail "a minimum interval between edits to the same entity" is corroborated independently — "watch, and don't
interfere quickly" is his stated reason, and it is the single most common way a buyer destroys a CBO's learning.

### Detectors missing from the Phase 1 list

| Proposed detector                                   | Why it matters                                                                                                                                                                                                                                              | What it needs                                                              |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **Audience overlap / internal auction competition** | His #2 cause of stalled campaigns. Our list has nothing for it. A client paying more to outbid themselves looks like ordinary CPA drift on our current detectors, so we would diagnose it wrong.                                                            | Account structure + Meta's overlap reporting                               |
| **Creative pipeline starvation**                    | "Depending on one winning ad instead of a pipeline." Measurable as days since a new creative entered the account, against frequency. This is the detector that should _trigger_ the Higgsfield creative path in ADR-0001, closing the loop between the two. | Data we already sync                                                       |
| **Campaign sprawl**                                 | More than ~3–4 core campaigns without clear exclusions is itself the finding, not a symptom. Cheap, deterministic, no new data.                                                                                                                             | Data we already sync                                                       |
| **Funnel-stage CVR leak**                           | See §3. All seven of our detectors are ad-side; he argues the ad account is frequently not the problem.                                                                                                                                                     | **New**: a site-analytics connection (Shopify / GA4), not currently scoped |
| **Revenue without profit**                          | See §4. ROAS drift does not catch a client whose margin is being eaten.                                                                                                                                                                                     | **New**: per-client COGS, shipping and fee inputs                          |

### Proposal types missing by name

ADR-0001 lists: campaign plan (draft), pause/resume, budget change within caps, new ads from approved creatives, creative
refresh brief. His loop needs two more that are not reducible to "budget change":

- **Promote winner to CBO** — a structural change (new ad set grouping, new campaign type), the highest-leverage action
  he takes, and the one most likely to need a second PM sign-off.
- **Kill underperforming ad set during test window** — a time-boxed decision with its own evidence shape (hook rate, CTR
  and CPA over a 2–3 day window), distinct from an open-ended pause.

## 3. Conversion-rate work is a separate service, and we have not scoped it

A 5-slide carousel ([post](https://www.instagram.com/omarsaad_marketing/p/DeUQX1vgAcx/)) makes the argument that "your
ads aren't the problem. Your website is."

His funnel illustration: **100 visitors → 98% leave → 6 add to cart → 4 reach checkout → 2 buy.** "You're paying for
traffic that never converts."

Four causes he names: slow mobile speed (3+ seconds load = visitors gone); weak product page (no reviews, no proof, no
trust); messy checkout (too many steps and fields); unclear CTA and offer. "Small leaks. Big losses."

His fix, a 4-step CRO system: **audit the funnel → fix speed and mobile UX → build trust and a clear offer → simplify
checkout and test.** The arithmetic he leans on: **1% → 2% conversion = 2× revenue, on the same ad spend.**

**claimed** before/after on one store, screenshotted from Shopify's conversion-rate breakdown: CVR **1.83% → 4.8%**,
sessions 109 → 208, add-to-cart 6.42% → 14.42%, reached checkout 4.58% → 13.46%, completed 1.83% → 4.8%. "Same store.
Same traffic. Only the website changed."

For EnmoOS this is a **planned service** in ADR-0003's catalog that we have not named — it sits between "web and landing
pages" and "paid ads", and it is the service a Monitor funnel-leak detector would feed. It also means the Monitor's data
model needs funnel-stage metrics (session → add-to-cart → checkout → purchase) alongside the ad-side ones, or we can only
ever tell a client that their CPA rose.

## 4. Profit, not revenue, is his reporting unit

Two posts carry the same argument: _"You can profit more from 1M in sales than from 3M with random costs and no plan —
don't be fooled by the dashboard"_
([reel](https://www.instagram.com/omarsaad_marketing/reel/DeUd9qEAb36/)), and _"selling at high numbers but not
profitable enough"_ ([pinned reel](https://www.instagram.com/omarsaad_marketing/reel/Dew0H7jgnSH/)). A third is framed as
"how to know precisely whether you are profiting or losing, and how to fix it"
([reel](https://www.instagram.com/omarsaad_marketing/reel/DcWVSSZto3f/)).

This is a direct challenge to the shape of `metric_snapshots` as currently implied — platform-reported metrics only. A
Monitor that reports ROAS from Meta is reporting the number he spends his content warning people not to trust. Carrying
contribution margin means per-client inputs (COGS, shipping, payment fees, returns) that nothing in ADR-0001 or ADR-0003
currently collects, and it is the difference between an alert a PM acts on and one they ignore.

## 5. Lead generation is a distinct playbook, not paid ads with a different goal

A 5-slide carousel ([post](https://www.instagram.com/omarsaad_marketing/p/DdJ6V8PANxO/)) documents his lead-gen system.

**claimed**: 711 qualified leads for an aesthetic clinic and 832 for a real-estate company, in one month, from Messages
and Lead Form campaigns only — "no Boost and no luck." Screenshots show Meta's "You had 711 leads in the last 28 days"
inbox insight.

His funnel: **Ad → Message → Qualified Lead.** Stated rules:

- Messages campaigns pointed **straight at the inbox**.
- Lead Form with the **fewest possible steps**.
- **Precise targeting by service type**, not random Broad. (Note: this contradicts his Broad + Advantage+ advice for
  e-commerce — he treats the two services as needing opposite targeting, which is itself the finding.)
- Qualifying questions **inside the chat** — budget, location, real interest — before the lead is treated as real.
- **Instant Qualified / Not-Qualified classification**; manual follow-up only on the serious ones.
- _"Volume without qualification is an empty number."_

For ADR-0003 this says the service catalog KPI for a lead-gen service must be **qualified leads**, not leads — a KPI
definition, settled in data, not a dashboard label. It also puts an **inbox/conversation surface** in scope for a service
we have listed as planned, which is a materially different integration from campaign reads.

## 6. Creative: video is not automatically the answer

From the same carousel: he runs **video ads against static design creatives** side by side. His finding — video brought
**higher volume**, static designs brought **better CTR and lower cost per lead**, so he runs both rather than betting on
one. He states a **weekly A/B testing cycle: test → analyse → optimise → repeat.**

EnmoOS's creative path in ADR-0001 starts at the Higgsfield API, which is video-and-image generation with video as the
headline. This is a practitioner data point that the creative path should not be video-only, and that whatever we
generate has to enter a _comparison_, not a queue.

## 7. Market and locale evidence for the client profile

| Observation                                                                                                                                                                                         | Bearing on ADR-0003                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every dashboard screenshot is in **EGP**. The "15M+ revenue generated" in his bio corresponds to a highlight titled "15 million+egp" — so EGP, roughly USD 300K at current rates, not USD millions. | `currency` on the client record is load-bearing, not cosmetic. Any cross-client portfolio view needs a conversion policy and a stated as-of rate.                                                  |
| All content is **Egyptian-dialect Arabic with English technical terms mixed in** (ABO, CBO, CVR, CPL, Advantage+). Creative in-image text is Arabic, RTL.                                           | `languages` on the client record is load-bearing. Creative briefs, Higgsfield prompts and any LLM evaluation must handle Arabic and RTL text-in-image, which is a known weak spot of image models. |
| Verticals served: **e-commerce** (apparel, home goods), **aesthetic clinics**, **real estate**. A "Qatar project" highlight indicates GCC work.                                                     | Confirms ADR-0003's "market expansion" planned service, and that the first vertical slice should not assume e-commerce purchases are the only conversion type.                                     |
| His stated ICP: brands **stuck at 200–600K EGP/month**, with "struggling at 300K per month" as the hook.                                                                                            | A crisp, externally-validated ICP statement for EnmoOS's own positioning.                                                                                                                            |

## 8. How he packages and sells the work

Relevant because EnmoOS is itself an agency and ADR-0003 models engagements and deliverables.

- Offer ladder: **free audit → free consultation → paid engagement.** Every carousel ends with "DM SCALE for a free
  audit" or a Google Form in bio (`forms.gle/KFzeBV53QLzh9Xn16`).
- Lead capture is a **comment keyword → DM** mechanic (`Learn`, `scale`, `timeline`, `send`), which is the same messaging
  funnel he sells. The roadmap post pulled 43 comments, nearly all the keyword.
- Deliverables he names: website audit, funnel diagnosis template, CRO system, testing strategy, timeline plan, "board
  summary", pricing strategy.
- He labels his own carousels **"AI content"** (Instagram's disclosure), and one reel is a Claude prompt for product
  research — he is already an AI-assisted operator, which makes him a credible design-partner or reviewer candidate for
  the Media Buyer role rather than only a subject.

## 9. Claimed results, collected in one place

All **claimed**, all self-reported, none verified. Recorded so that nobody later treats a screenshot as a benchmark.

| Claim                                                                     | Where                                    |
| ------------------------------------------------------------------------- | ---------------------------------------- |
| Scaled 50+ e-commerce brands and businesses; 15M+ (EGP) revenue generated | Bio                                      |
| EGP 799,181 total sales, 1,076 orders, 2.6% conversion                    | Dashboard screenshot in a reel thumbnail |
| EGP 517,453 total sales over time                                         | Carousel slide                           |
| EGP 16K spend → 230K sales on one ad, +60% profit margin on every sale    | Pinned reel                              |
| CVR 1.83% → 4.8%, same store and traffic                                  | CRO carousel                             |
| 711 leads (aesthetic clinic) and 832 (real estate) in one month           | Lead-gen carousel                        |

## 10. What the story highlights add

The eight highlights are where he keeps his evidence, his client relationships and his inbound questions. The grid posts
are the pitch; these are the working record, and three of them change how we should think about Phase 1.

### 10.1 The approval loop he actually runs (the most important find on the profile)

The "Qatar project" highlight is a WhatsApp thread with a client. In it he:

1. sends a **Meta ads preview link** (`fb.me/adspreview/facebook/...`) straight into the chat,
2. adds one line of context (the segment being targeted — here a women's group),
3. receives approval back as a short text ("yes, thank God") and a **voice note**.

ADR-0001 models approval as a PM opening a proposal in our approvals inbox and clicking approve. In this market, as
practised by someone doing it full time, the approval artifact is **a platform preview link the client opens without any
login**, and the approval itself arrives **out of band, as a voice note in a chat thread**. Two consequences worth a
decision:

- A Media Buyer proposal probably needs to carry a **shareable preview** (ad preview URL, or a rendered creative) as part
  of its evidence, not only metric references. Without it, a PM cannot get a client's sign-off, and the client is the one
  whose brand is on the ad.
- The approvals record needs somewhere to put an **out-of-band approval captured as evidence** — "the client approved in
  WhatsApp, here is the artifact" — or PMs will approve in our inbox on the strength of something we never recorded, and
  our audit log will be confidently wrong about why. ADR-0001 already insists a PM's "applied" claim is a claim and not
  evidence; this is the same problem one step earlier in the chain.

### 10.2 What his clients actually praise, and what he actually ships monthly

A public testimonial in "Consultations" says he "knows how to deal with clients, makes strong ads at a really low cost,
and **at the end of every month makes you a PDF file detailing everything that was spent**." The "Happy clients"
highlight is a long WhatsApp testimonial that praises **availability and responsiveness** — being reachable, answering
needs — and never mentions a dashboard or a ROAS figure.

So the incumbent client experience we would be displacing is: real-time order notifications forwarded as screenshots,
voice notes at 1 AM, and **one itemised monthly PDF of spend**. That is a reporting deliverable ADR-0003 does not name,
and it is apparently the thing clients value enough to cite. Worth deciding whether the dashboard generates it.

### 10.3 Confidentiality practice is inconsistent, which is a warning for us

In "Happy clients" and "Qatar project" he scribbles out client names and message text before posting. In "RESULTS" and
"Client winz" he posts Shopify order notifications with the store name **vyrox wear** legible, along with order numbers,
timestamps and amounts. Same operator, same week, opposite standards.

This is the concrete version of the data-boundary question Codex's PR template already asks about. If EnmoOS's agents
assemble evidence bundles and PMs forward them, we need the rule in code — what may leave a client workspace, and in
what form — rather than in an agent's judgement. It also bears on ADR-0003's brand "do-not-use list", which currently
reads as a creative constraint and may need to cover client identity in outbound material.

### 10.4 The FAQ highlight is a free sample of what practitioners get stuck on

It is an "ask me anything" sticker with follower questions overlaid. The three readable ones:

- _"I have a brand, I can't get CPP below 230–300 and the brand's break-even is 250 EGP."_ This is §4's argument as a
  worked example: a cost per purchase straddling break-even, which no ROAS-based alert would flag as urgent. It is a good
  acceptance-test case for a contribution-margin detector.
- _"I'm a media buyer, I make content and do outreach, but I have no clients."_
- _"I can't close a deal — I hook the client and then they stop replying."_

Separately, a "Consultations" frame shows a client happy about resolving a **Meta pixel** problem. ADR-0001 already has a
tracking-break detector; this is independent evidence that tracking is a top-three recurring pain, not an edge case.

### 10.5 Numbers from the highlights

Still **claimed** and still self-reported, but these are screenshots of live dashboards rather than designed slides, and
they give usable benchmarks for an Egyptian apparel e-commerce client.

| Figure                                                                                                                                                | Source highlight     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Gross sales **EGP 15,565,000 (+103.76%)**, purchase ROAS **12.11**, labelled "ANAZEL case study"                                                      | 15 million+egp       |
| **vyrox wear**: order values EGP 650–1,400, 1–3 items each; "90+ orders in one day"; five orders inside 49 minutes                                    | RESULTS, Client winz |
| "Only in 3 days, only 1K EGP spent" against a run of EGP 691–1,400 orders                                                                             | RESULTS              |
| Clothing brand, total sales **EGP 239,110**                                                                                                           | Results#2            |
| Brand scaling, total sales **EGP 517,453** (the same figure used in the §1 carousel)                                                                  | Results#2            |
| Startup, 14–20 Jul 2026: gross sales **EGP 126,400**, **111 orders**, 58 fulfilled, returning-customer rate **7.61%** — "6 days, new drop, no offers" | Results#2            |
| **ROAS 35×, 11 purchases from a custom audience "in only 30 minutes"**                                                                                | Results#2            |

The EGP reading in §7 is now confirmed rather than inferred: the "15M+ revenue generated" in his bio is the EGP
15,565,000 gross-sales screenshot. The returning-customer rate of 7.61% on a new store is the more useful of these
numbers — it is a plausible baseline for a first-year Egyptian apparel brand, and it is the kind of figure a Monitor
would need before it could call a drop in repeat purchase an anomaly.

## 11. Open questions this raises

1. Does the Phase 1 Monitor carry **profit**, or only platform-reported metrics? If profit, who supplies COGS and fees,
   and does that belong in the onboarding checklist?
2. Is **conversion-rate optimisation** a named service in the ADR-0003 catalog, and does the Monitor get a site-analytics
   connection in Phase 1 or later?
3. Do we add **audience overlap** and **creative pipeline starvation** to the Monitor v1 detector list, or hold them for
   v2? Both are cheap and need no new data source; overlap is the one we would otherwise misdiagnose.
4. Is **lead generation** (messaging funnel, qualified-lead KPI, inbox surface) a Phase 1 service or explicitly deferred?
   It is a different integration, not a different goal setting.
5. Worth approaching him as a **design partner or reviewer** for the Media Buyer role? He is an AI-assisted operator in
   our first vertical, our first market and our first language, and he sells free consultations.
6. Does a Media Buyer proposal carry a **shareable ad preview** the client can open without a login, and does the
   approvals record have a place for an **approval that happened out of band** (§10.1)? This is the one finding that
   touches the approval path ADR-0001 is built around.
7. Is the **monthly itemised spend report** a named deliverable the dashboard generates (§10.2)? It is what his clients
   cite as the thing they value, and ADR-0003 does not list it.
8. What leaves a client workspace, in what form, enforced where? (§10.3.) Does ADR-0003's brand "do-not-use list" cover
   **client identity in outbound material**, or only creative content?
