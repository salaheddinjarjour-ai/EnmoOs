# The Fixer, phase 0: the health list (no AI)

Approved by the owner on 15 November 2026 ("Yes, build phase 0"). The whole design, with phases 1 to 3, is in the ENMO docs repository under `artifacts/enmoos-fixer-agent-2026-11-14/design.md`. This file is the record for phase 0 alone: what it had to do, what it changes, what two independent reviews changed, and how to take it back.

Risk: **high** by the delivery rules (a database migration, and a change to how Retry is stored). It adds no AI, no automatic repair and no new permission.

## What it does

1. **Developer → Health.** Everything that is stopped or wrong, in plain words. Each item says what kind of cause it has:
   - stuck work, which something in the app moves;
   - a setting or an account, which a person changes outside the work;
   - a code fault, which needs a release;
   - not known yet, when no playbook recognises the failure.
2. **Whether Retry can work.** A stopped step carries a playbook's words and one of four verdicts: should pass, may pass, unlikely, cannot. The same words show on the campaign page, for every role.
3. **Which build is live.** Packaging stamps both uploads; the API reports the stamp and marks every server event with it.
4. **What the server went through.** Starts, starts that failed before the API came up, the ffmpeg check, server errors and jobs that failed for good are kept for 30 days (Admin only). Until now they were lines in the host's log.
5. **Every setting, as it applies.** Set, default, or a stand-in. Values show only for modes, model names and limits.
6. **Retry is recorded.** One audit entry per Retry, keeping the status, the error and the attempt count that the Retry clears. The task, the entry and the post's flag change in one transaction; the job is queued after it commits. Keeping the best takes is recorded too, and so is a change asked of a proposed plan (`plan.request_changes`).
7. **The audit log is append-only at the database.** A trigger refuses every change and deletion, except the actor being cleared once their account is really gone.
   - One place used to change an audit row after writing it: switching a client's approval on wrote the row, then added how many posts it had taken off the schedule. It now writes that count as a second row (`client.posts_held`). The whole suite found this; a search for single-line calls had missed it.
   - `TRUNCATE` is not covered. It needs the table's owner, the app never runs it, and the tests empty their database with it.
8. **Two faults fixed in code** (they were never going to be buttons):
   - a brief or plan whose Manager job was lost in a restart is queued again by the sweeper, once; lost twice, the Manager says so in the chat. It needs proof that a job was lost (the job on record as failed, Redis found without its timed jobs, or the record a plan change leaves): a chat that merely looks unanswered is not proof, since imported or seeded rows look the same;
   - the timed jobs are checked every five minutes and the ones Redis has lost are registered again.
9. **Developer → Status no longer contradicts the plan** when no video model is set.

## How a verdict is reached

A playbook never reads a failure's sentence: sentences are written for the model and get reworded. It reads the outcome of each attempt, the reason on the escalation, codes, and the version of the step's instructions each attempt ran on.

- **Codes.** `Issue` gains an optional `code`. Rules that playbooks may need to tell apart carry one (`RULE_CODE`), and the runner puts a model provider's HTTP status on the attempt's error as `provider.http_<status>`.
- **Only the round that stopped says why it stopped.** Attempts and escalations from before the step was last queued are used to count how often it failed the same way, and for nothing else.
- **"Should pass" is said for one thing only:** the model provider failed, and has answered other work since. A step that changed, a step that passed somewhere else, workers that are up again: none of those says anything about this stop, so they read "may pass" and the words say what is not known.
- **"The step changed"** is read from the attempt's stored prompt version against the step's version now. A release that changed the prompt and a change to the step's craft notes are told apart. A rule changed without its prompt version being bumped is not seen: bump the version with the rule, as the short-video fix did.
- **"Cannot work"** is said for three things only: a request the app itself built wrongly, a key the provider refuses, and a model name the provider does not know.

## Done when (each is a test)

All in `apps/api/test/integration/system-health.test.ts` unless another file is named.

| Requirement                                                                                  | Test                                                                                                                      |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| A stop whose attempts ran on older rules says the step changed, as a maybe                   | "says the step changed since it failed, and never promises on that alone"                                                 |
| Retry runs the step on today's version and the stop leaves the list                          | "Retry on a step whose rules changed" (real workers; the stand-in model always passes)                                    |
| A stop no retry can pass reads "cannot", with the reason                                     | "says Retry cannot work, and why"; "names the key…"                                                                       |
| An older round never decides a newer stop                                                    | "does not read a reason, or attempts, from before the round that stopped"                                                 |
| A missing video model shows as a setting, naming `HIGGSFIELD_VIDEO_MODEL`                    | "a missing video model > shows as a setting"                                                                              |
| Legitimate waits are not flagged: approval, renders, budget, the team's answer, an old brief | the five tests under "what the health list does not flag"                                                                 |
| A brief whose reply was lost is queued again by one sweep, once                              | "a Manager reply that was lost" (five tests)                                                                              |
| A chat message under a proposed plan is not taken for a change to it                         | "leaves a message alone while a plan is on the table"                                                                     |
| A change to a plan is picked up again even when Redis lost its job                           | "queues a change to the plan again, even when Redis has lost every trace of its job"                                      |
| A fault that has ended, or a setting that was fixed, stops showing                           | "stops showing the ffmpeg check once a later start passed it"; "keeps a set-aside mark while the setting is still wrong…" |
| A clean system shows an empty list                                                           | "is empty on a clean system"                                                                                              |
| Retry writes an audit entry that keeps the old error, or changes nothing                     | "Retry > writes an audit entry…"; "leaves the step stopped when its audit entry cannot…"                                  |
| The audit log refuses changes and deletions; a deleted user's name is cleared                | "the audit log > refuses a change or a deletion at the database"                                                          |
| Lost timed jobs come back; the others are not disturbed                                      | "the queues > reports each queue and the timed jobs…"                                                                     |
| A job that failed for good is kept by name, never by its words                               | "the queues > keeps a job that failed for good by its name…" (real worker)                                                |
| No key, token or address leaves through the settings report                                  | `apps/api/src/config-report.test.ts`                                                                                      |
| A server error is kept by route and name, never by its text                                  | "keeps a server error by its route and name"                                                                              |
| The start file's report is what the API reads                                                | `apps/api/src/deploy-boot-report.test.ts`                                                                                 |

## Who sees what

| What                                           | Who                                        |
| ---------------------------------------------- | ------------------------------------------ |
| Items about work, and their playbook words     | Everyone (`dashboard.read`)                |
| Settings items and the settings report         | Manager, Admin (`integrations.read`)       |
| Set an item aside, or bring it back            | Manager, Admin (`tasks.resolveEscalation`) |
| The server's own faults, queues, recent events | Admin (`audit.read`)                       |

No capability is new. A web app from before this change refuses a session that lists a capability it does not know, so adding one would have locked Managers and Admins out for the length of a deploy.

## What the reviews changed

Two independent reviews of the API and one of the web app. The first found two blockers:

1. The lost-reply sweep would have drafted a new plan from an ordinary chat message ("Looks good to me") while a plan was waiting for approval, paying for a model call and replacing the plan under review. A change to a plan now leaves its own record when it is asked for, and only a message with that record is owed a plan.
2. The playbooks for a refused key, an unknown model and a rejected request never matched what the runner stores, so a wrong key read as "Retry should pass". The status now travels as a code.

It also found that an older round's attempts could decide a newer stop, that "should pass" was claimed without evidence, that new capabilities would break an older web app, that the audit trigger let any row's actor be cleared, and that free text was kept where the comments said it was not. All are fixed and tested.

The second review confirmed those fixes and found smaller things, also fixed: a rejected request stored before this release could read as an outage that was over; "should pass" after a step changed or after a stall rested on nothing about the stop itself; a change request whose job was gone from Redis entirely was not picked up; a set-aside setting stayed aside for good; the ffmpeg item outlived a later start that passed; scrubbing cut a tail before cleaning it. In the web app: a stopped step's explanation could show on an older stop of the same step, a Manager's empty list spoke of faults only an Admin is sent, and the changelog claimed more than the change does.

## Limits

- A failed start is recorded only if the next start is from the same upload: `boot-report.json` sits beside the start file, and a host that replaces the whole directory takes it away. Not verified on Hostinger.
- A failed job's own words are not stored. They are in the host's log and, for agent and media jobs, in the queue report for as long as BullMQ keeps the job (7 days).
- Scrubbing removes what is shaped like a credential or an address. It cannot remove meaning, so scrubbed text (a failed job's reason, what a migration printed) is shown to Admins only.
- A timed job whose registration survives in Redis but whose next run is gone is not restored.
- When a second message arrives while a plan is still being drafted, and that draft is then lost, the plan is drafted again from the second message.
- A Redis that is emptied and whose server restarts before the next five-minute check leaves no proof, so a brief or first plan lost in it is not picked up.
- A change to a plan asked for before this release has no record, so a lost one from then is not picked up.
- Nothing here was run with the real model or on live.

## Rollback

- **The release.** Deploy the previous build. It runs on the schema as this phase leaves it: migration `0022_system_health` adds two tables and one trigger and changes no existing table. One difference: the previous build completed a `client.update` audit row after writing it, which the trigger refuses. That build logs the refusal and carries on, and the held count is missing from that one audit row. Drop the trigger (next line) if the previous build has to run for long.
- **The audit-log trigger alone:** `DROP TRIGGER "AuditLog_append_only" ON "AuditLog";` (the function can stay).
- **The whole migration.** Its header carries the statements, newest first. After them, also run `DELETE FROM "_prisma_migrations" WHERE "migration_name" = '0022_system_health';`, or the next deploy of this build will think the migration is applied and fail on the missing tables. Checked on a throwaway database: after the header's statements the schema is identical to the one before `0022`. `scripts/release/rollback-drill.sh` includes `0022`.
- **Data.** Rolling back loses the server events and the set-aside marks. Audit entries written by Retry stay; they are ordinary rows.
- **Order of the two uploads.** Either order works. A new web app on the old API shows "The API doesn't know this request" on the Health tab and nothing extra on a campaign page.

## After release, on live

1. Developer → Health shows the build id of the upload, for the web app and the API.
2. The stopped Barada post reads "may pass", with the reason that the motion design changed in a release after it failed and has not been tried on the new rules. Press Retry.
3. The missing video model shows as a setting.
4. Recent events has one "The API started" row for the start.

## Not in this phase

The Fixer chat (phase 1), approved repairs (phases 2 and 3), a view of browser errors, and changing a setting from inside the app.
