# Who sees which client projects

Admins and managers see every client project. An Editor sees every one too (`User.clientAccess`
ALL), or only their own (CHOSEN): the client projects they started and the ones an admin gave them,
one `ClientMember` row each. A project someone starts is always theirs (a row is written with it).

## Setting it

- **Inviting someone** (Admin, "Invite teammate"): for an Editor, choose "All client projects" or
  "Only their own" and tick the projects they start with. Stored on the `Invite`, applied when they
  accept.
- **Someone on the team** (Admin, Members, the "Client projects" column):
  `PUT /v1/users/:id/clients {clientAccess, clientIds}`. With ALL the list is kept, so switching back
  restores it. Every change is in the audit log (`user.client_access`).

## How it is enforced

`apps/api/src/plugins/client-access.ts` checks every request of a limited Editor in one place, after
the body is parsed. A request touches:

- the row in its address, by the path before `/:id` (`ENTITIES`: `/campaigns/:id/…`, `/posts/:id`…);
- the rows its query and body name (`FIELDS`: `clientId`, `campaignId`, `postId`, `uploadId`…);
- and what its route declares in `config.clients`: `"none"` (not a client's data), `"scoped"` (a
  list the service narrows with `viewer(request)` and `withinScope`), `"fields"` (only its fields)
  or a function naming more rows.

A row of another project answers 404 with the row's name, as if it didn't exist. A row of no client
(a brief that names none yet, a task about no client) is seen by the people it belongs to: whoever
started the brief, whoever made or was given the task, whoever owns the project.

The server refuses to start when a route an Editor can call declares nothing
(`plugins/rbac.ts` onReady), and `src/plugins/client-access.test.ts` builds the app to say which.
Routes only managers and admins can call need nothing.

Live updates (`GET /v1/events`) send a limited person only events of their projects, agency-wide
ones that name no one else's work, and the thread they were let into
(`services/client-access.ts` `eventVisible`). The stream re-reads their projects with each session
check, about once a minute.
