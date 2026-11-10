# Full experience: rolling a release back

How to undo a release of `moe/full-experience` (milestone 8, acceptance criterion 11). Written
from a drill on throwaway databases, not from a real rollback: nothing here has been run against
production.

## What a release changes in the database

Seven migrations that production doesn't have, applied in this order:

| Migration                 | Adds                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------- |
| `0015_logo_ideas`         | `LogoSet`, `LogoIdea`                                                                                   |
| `0016_client_onboarding`  | `OnboardingProposal`, enum `OnboardingStatus`                                                           |
| `0017_client_setup`       | `Client.createdById`, `Client.inSetup`, `User.welcomedAt`                                               |
| `0018_conversations`      | quick conversations: `ChatThread` client, kind and title; `ImageRequest`; `Asset.threadId`; enum values |
| `0019_design_workspaces`  | `DesignWorkspace`, `DesignSession`                                                                      |
| `0020_design_artifacts`   | `DesignArtifact` and two enums                                                                          |
| `0021_schedule_proposals` | `ScheduleProposal`, its enum, `Client.scheduleApproval` (on by default)                                 |

`0016_team_tasks` is the partner's and is in production already; it is not part of this rollback.
The live branch's `0013_clip_transcript_provider` is not in this branch yet (the live merge is
still owed) and is not touched either.

## Roll back the app first

1. Redeploy the previous build (both zips, API and web) the way a release is deployed.
2. Leave the database as it is unless the new schema itself is the problem.

Not verified: whether the previous build runs correctly on the new schema. The new columns have
defaults or may be left empty, and an older build never reads the new tables, but it may misread
rows it never expected, such as a quick conversation, which has no campaign. No test has run an
older build against the new schema.

## Roll back the database, only if needed

Everything the new tables hold is lost: suggested publishing times, Design files brought into
EnmoLab, quick conversations and their pictures, onboarding proposals, logo ideas, and which
clients are in setup. Pictures' and designs' files stay in storage and can be removed by hand.

1. Stop the API and the workers, so no job runs against a dropped table.
2. Back up the database (`pg_dump`), and keep the backup until the rollback is confirmed.
3. Run each migration's "Rollback" statements, newest first: they are in the comment header of its
   `migration.sql`. `0015_logo_ideas` has no header; its statements are
   `DROP TABLE "LogoIdea"; DROP TABLE "LogoSet";`.
4. Delete those seven rows from `_prisma_migrations` (`DELETE FROM "_prisma_migrations" WHERE
migration_name IN (…)`), so a later release applies them again.
5. Start the previous build.

PostgreSQL can't drop a value from an enum, so five values stay after step 3: `AssetRole`
`STANDALONE`, and `MessageKind` `IMAGE`, `INTENT`, `MOVED` and `ANSWER`. Nothing older uses them.

## The drill

`scripts/release/rollback-drill.sh <postgres URL without a database>` builds the trunk's schema
(plus production's Tasks board) in one throwaway database. It builds the same schema in a second one,
applies the seven migrations there, rolls them back by their own headers newest first, and compares
the two schemas with `pg_dump`. Both databases are dropped at the end.

It accepts no difference but those five enum values, exactly.

Result on 2026-11-10 (this machine, PostgreSQL in WSL): every migration rolled back; the schemas
match except the five enum values above. The databases were empty, so the statements that act on
rows (0018's two `DELETE`s) ran on nothing: a rollback of a database with data is not drilled.
