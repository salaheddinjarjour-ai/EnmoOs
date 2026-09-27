# ENMO OS — Notion hub (seed)

This is the layout for the shared Notion workspace, plus the facts to put in it. Once Notion is connected, a Claude session builds these pages from this file, `HANDOFF.md`, `docs/DESIGN.md` and `docs/MASTER_PLAN.md`. No secrets go into Notion: no passwords, tokens or database URLs.

## Pages

1. **ENMO OS — Home** (top-level page, shared with both partners)
   - One paragraph on what ENMO OS is: seven Claude agents that take a chat brief, draft copy and visuals, send them through approval, publish to Instagram, Facebook and TikTok, then learn from the results.
   - Links:
     - GitHub repo: salaheddinjarjour-ai/EnmoOs
     - Current PR: https://github.com/salaheddinjarjour-ai/EnmoOs/pull/1
     - Live preview: https://enmo-web.salaheddin-jarjour.workers.dev
     - Render API service: `enmo-api-preview`
     - Cloudflare Worker: `enmo-web`
   - How to work with Claude on it: the branches (see "Branches" in HANDOFF.md) and how PRs land.
2. **Roadmap & status**: a database with one row per phase. Fields: Phase, Goal, Status, Landed in (commit or PR), Notes.

   | Phase            | Status                           |
   | ---------------- | -------------------------------- |
   | 1 Foundation     | Live                             |
   | 2 First words    | Live                             |
   | 3 Eyes           | Live                             |
   | 4 Go live (Meta) | Live                             |
   | 5 Everywhere     | Live                             |
   | 6 The loop       | In PR #1                         |
   | Remotion engine  | Built; joins PR #1 after Phase 6 |
   | Sidebar redesign | Live                             |

3. **Decisions log**: a database with one row per decision. Fields: Date, Decision, Why, Who.

   | Date       | Decision                                                                                                       | Why                                                              |
   | ---------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
   | 2026-09-24 | Next 16 + OpenNext on Cloudflare Workers                                                                       | Fits the hosting plan                                            |
   | 2026-09-24 | Email + password auth, with admin invites                                                                      | Keeps sign-in simple and under our control                       |
   | 2026-09-24 | Meta, TikTok and Higgsfield coded against their real APIs, run in dry-run or mock mode until credentials exist | Real integrations without needing live accounts yet              |
   | 2026-09-25 | Preview hosting: Render free (API + Key Value), shared Postgres schema `enmo`, Cloudflare workers.dev          | Free tier for the preview                                        |
   | 2026-09-25 | Same-origin API proxy in the Worker                                                                            | First-party cookies without a custom domain                      |
   | 2026-09-27 | Phases land through PR #1 from now on                                                                          | A PR now exists for the work branch                              |
   | 2026-09-27 | Remotion added as a third video engine                                                                         | Default stays as it is; set `VIDEO_ASSEMBLER=remotion` to render |

4. **Setup checklist** (what we still need to provide):
   - Anthropic API key. Switches the agents from the mock LLM to Claude.
   - Meta app ID and secret, plus App Review for `instagram_content_publish` and `pages_manage_posts`.
   - TikTok client key and secret, plus the app audit. Until then, posts are SELF_ONLY.
   - Higgsfield credentials and model IDs.
   - Cloudflare R2 bucket and a public assets domain. Needed for real publishing, because Render's disk is wiped on every deploy.
   - Upstash (or paid Render) Redis for production.
   - A Remotion company licence, if the company has more than 3 people.
   - GitHub: fix Actions billing or minutes. CI fails in about 2 seconds before any step runs.
   - Cloudflare: Preview command set to `pnpm --filter @enmo/web exec wrangler versions upload`. Done 2026-09-27.
   - Change the preview admin password. Protect the deploy branch so changes need a PR.
   - Invite the partner: GitHub collaborator (mo.hussein217@gmail.com), and create an app account via Admin → Invite teammate.
5. **Known issues & follow-ups**: a database. Fields: Issue, Area, Severity, Status.
   - Mock placeholders print the headline, so previews show it twice. Low. To do after Phase 6.
   - The live-update race when a new brief opens. Being fixed in Phase 6.
   - Rendering MP4s with Remotion needs 1–2 GB RAM plus Chrome libraries, which the free Render tier can't provide.
6. **Meeting notes**: a database using a template with Date, Attendees, Decisions, Action items (owner, due) and Links.
7. **Tasks**: a board. Columns: Backlog → This week → Doing → Review → Done. Fields: Owner, Due, Link (PR or issue).

## GitHub ↔ Notion

Set this up in Notion itself, under Settings → Connections → GitHub. After that:

- A PR or issue link pasted into any page shows as a live preview.
- A synced database can list the repo's pull requests and issues.

Claude can't set this up; one of the partners has to.
