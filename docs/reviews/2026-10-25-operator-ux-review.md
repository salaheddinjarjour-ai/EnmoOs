# EnmoOS — review from the seat of a daily multi-client operator

Live app: https://app.enmo.marketing, 25 Oct 2026, signed in as Moe (Admin), Chrome, 1536px desktop.
Walked: Command Center, The Brief (+ a brief thread), Calendar, Approvals, ENMO Lab (Assets + Footage),
Brainstorm, Results, Clients (+ all 10 client tabs, New client modal), Developer (Status/Integrations/Usage/Updates),
Team, the bell, the account menu.

This is a usability review, not a bug hunt — the bug list from the same day lives in `~/live-review/notes.md`
and in the team notes doc. Where the two overlap it is marked _(known)_.

---

## Everything, on every page

**Add — a Ctrl+K switcher.** This is the single highest-value thing missing. Running many clients means
switching context 50 times a day. Today there is no global search and no jump-to. The keyboard chords do
exist (`g h`, `g v`, `g c` work) but nothing tells you so: no `?` help, no Ctrl+K palette. I want
`Ctrl+K → "bar"` → Barada, and then a page.

**Adjust — the header is full at nine tabs, and more are coming.** Command Center, The Brief, Calendar,
Approvals, ENMO Lab, Brainstorm, Results, Developer, Clients fill the row already, and the next surface
(Reports wants its own tab, §7) either wraps it or shrinks the labels. Horizontal nav is the one part of a
layout that cannot grow. The fix is a hybrid, not a hamburger: keep five tabs in the header — Command
Center, The Brief, Approvals, Calendar, ENMO Lab — and put _every_ section, those five included, in one
overlay, grouped (Work / Insight / Setup), opened by a button in the header and by Ctrl+K. Brainstorm and
Results are weekly, so they live in the overlay only; Clients also sits behind the persistent client picker
above; Developer and Team belong in the account menu (§9, §10). I would start with those five and move one
if the mornings say otherwise — the rule is that the header stops growing and the overlay absorbs what comes
next. Built as the Ctrl+K palette above, it is one piece of work and not two: the palette finds clients and
sections, the button serves people who do not know the shortcut. Two cautions. Do not let the hybrid decay
into hiding everything, because the visible current tab is also the "where am I" marker and an operator
switching context 50 times a day pays a click each time. And keep the overlay keyboard-first — type to
filter, arrows, Enter, Esc; one you have to aim a mouse at is slower than the row it replaced.

**Add — one client context, shared by every page.** Each page owns its own client control: a sidebar list on
Brief / Lab / Brainstorm, a dropdown on Calendar / Results / Approvals, a card grid on Clients. Picking Barada
in the Lab does not carry to the Calendar. One persistent client picker in the header, with "All clients",
that every page respects.

**Fix — URL params disagree.** Lab uses `?clientId=`, Calendar uses `?client=`. Bookmarks and shared links
break between pages. _(known)_

**Adjust — the page header eats the screen.** Every page opens with "Sunday, October 25" on one line and a
large title on the next, ~140px before any content. On a 1536×700 laptop that is a fifth of the window, on
every page, every time. One line is enough.

**Adjust — use the width.** Content is capped around 1150px, so a wide monitor shows ~400px of empty gutter
while the lists inside are cramped. Let tables and grids breathe.

**Fix — Arabic names break the sentences they sit in.** The Lab header reads
"Barada Pack - 2 · بردى باك campaigns · 0 posts". Same in empty states and in every page title. Wrap
user-entered names in `<bdi>` / `dir="auto"` everywhere. It is visible on nearly every screen. _(known)_

**Performance.** A cold `/lab` sat on "Opening ENMO OS…" for 14+ seconds on one attempt and loaded in ~6 on
the next. Once the whole tab wedged on `/approvals`: nav clicks showed the shortcut hint but nothing
navigated for about two minutes, and two JavaScript evaluations timed out at 45s each. It cleared after
reopening the tab, and `/approvals` behaved normally afterwards — so it is intermittent, not a dead page.
Worth hunting, because it costs a morning when it happens.

---

## 1. Command Center

**Move — the hierarchy is upside down.** The biggest tile is "Active clients 4 / 3 campaigns" with a token
meter under it. Those are vanity and infrastructure. The three numbers I open the app for — Waiting for you,
Scheduled · 7 days, Rendering now — are small, right-aligned and stacked. Swap them.

**Remove — the token meter.** "Tokens today 11.2K / 2M · resets 00:00 UTC" belongs on Developer. Here, show
nothing until usage passes ~80%, then one amber line.

**Fix — "0 need attention" is false.** Barada has two briefs that failed, one 29 minutes ago, and the row
says "All quiet". A failed or stuck brief must count as attention. _(known)_

**Fix — the page contradicts itself.** The header says "3 campaigns"; the panel below says "No campaigns
yet." Both on one screen. _(known)_

**Remove — the client chip row.** "All clients / Barada / ENMO / OPERA / Test Café" sits directly below a
list of the same four clients, and will wrap into three lines at 15 clients. Make the rows themselves the
filter.

**Improve — "Clients at a glance" needs operational columns.** Today every row is identical: name, "All
quiet", "0 posts". With 20 clients that is 20 identical rows. Each row should carry: next thing due, last
published, approvals waiting, who owns the client — and the list should sort by "needs attention" first.

**Add — a Today column.** Nothing on this page is time-based. What goes out today, what is late, what is
waiting on the client. That is the morning question.

**Keep —** the per-row Brief / Lab / Calendar shortcuts. Add Approvals to them.

---

## 2. The Brief

**Keep —** composer first, with the voice note and file inputs right there. Correct.

**Fix — the client default.** It defaults to "Let the Manager work it out". For an agency that is the wrong
default and it invites exactly the failure below. Default to the client I last touched, or require a choice.

**Add — status filter and an age badge.** Three briefs sit here in "Briefing": 29 minutes, 6 hours, 6 days.
Nothing is flagged, nothing is sorted, there is no search. I want "Stuck / Failed" as a filter and an age
that turns amber then red.

**Fix — one chip for two states.** "Briefing" means both "being worked on" and "it died". They must look
different.

**Remove — the boilerplate under the composer.** "Websites aren't built here…" and "Have raw footage?…" are
useful on day one and noise on day 30. Put them behind a "?".

### 2b. Inside a brief thread

**Keep — "Team at work".** The six-stage strip (Brief → Plan → Create → Approve → Publish → Learn) is the
best thing in the product. It is the one screen I could show a client to explain where their work is.

**Fix — it lies about state.** It reads "Waiting for your brief" after I sent a brief and the Manager
answered. Stage 1 should say "Couldn't start — retry".

**Edit — spell out the agents.** MG, ST, CW, VD, AD, PB, AN mean nothing without a legend. Names or tooltips.

**Fix — the failure message blames me.** "I couldn't turn this into a brief. Tell me the client, the
platforms, how many posts and the dates" — my brief named all four, and the run actually errored in under a
second. Say the system failed, and offer Retry. _(known)_

**Add — Retry.** There is no retry anywhere in the thread. The only move is to write the brief again.

**Add — run detail.** No error text, no run link, no timestamps beyond "20:15". When a brief fails I need to
be able to hand the developer one link.

**Add —** attachments view, "turn this into a plan", and assign-to-teammate.

---

## 3. Calendar

**Add — week and agenda views.** Month grid only. With 20 clients and 60 posts a month, the month grid
cannot show the day's work. A week view and a plain list ("everything due, in order") are what I would
actually live in.

**Fix — the client filter is single-select.** I need multi-select, or at least "my clients".

**Add — a colour per client.** Without it a populated month is unreadable.

**Improve — drag moves days only.** The subtitle says "Drag a scheduled post to another day to move it". I
need to move the time too; posting time is the whole game.

**Add — create from the calendar.** Clicking an empty day should offer to schedule something. Right now the
calendar is read-only.

**Adjust — the "Up next" panel.** It takes the top-right corner and is usually empty. Make it a slim rail or
fold it into the header.

**Add — say which time zone a cell is in.** Clients run on Cairo, Riyadh, Dubai and UTC. The subtitle
promises "each client's own time zone" but the grid never says which one you are looking at.

**Add —** holidays, blackout dates, and the client's approval deadline as markers.

---

## 4. Approvals

**Keep —** the filter set (Client / Platform / Campaign) and the honest empty states.

**Add — the filter that matters: who is it waiting on.** "Waiting on me" vs "waiting on a second sign-off"
vs "waiting on the client". And sort by scheduled time, not just newest — what posts first should be
approved first.

**Add — counts on the tabs.** Posts and Plans carry no numbers, so I cannot tell from here whether there is
work on the Plans side.

**Fix — the copy does not follow the tab.** On Plans the description still reads "Posts waiting for
sign-off… Approve them one at a time", and the three filters disappear entirely. Keep the client filter on
both tabs and write a line per tab.

**Edit — the Campaign dropdown.** It lists whole brief sentences truncated mid-word
("Short campaign for Instagram and Facebook, 1 to 15 November 2026: PET rolls for…"). Use a campaign name.

**Add — keyboard approval.** j/k to move, a to approve, r to request a change. This is the one screen where
that pays for itself.

**Remove — the universal "Start a brief" button.** It is the call to action on Command Center, Approvals
(both tabs), Lab and Results. By the fifth time it stops reading as an action.

---

## 5. ENMO Lab

**Fix — the sidebar counts are wrong.** Barada shows 0 in the client list while its Footage tab says 20. The
count only counts renders. Count everything, or label what the number means. _(known)_

**Move — Assets and Footage are two different jobs.** Footage is what the client sent me and is where I live
daily; Assets is what the agents made and is where I check work. Split them, or at least remember which tab
I was on, per client.

**Improve — the Footage shelf is a wall of text.** No thumbnails, no grid, no sort, no filter, no
multi-select, no tags, no folders. Twenty items already take six screens of scrolling; a real client will
have two hundred. I want a thumbnail grid, filters by kind (video / image / PDF / voice note), a date sort,
and bulk select → tag, download, remove.

**Edit — collapse the transcripts.** Every row prints the whole transcript paragraph inline, which is what
makes the list so long. Two lines with "more".

**Fix — mock transcripts are labelled "Transcribed", in green.** Two different Arabic videos came back with
the same invented English text. The card must say "Sample transcript — no transcription service". Someone
will cut a post from an invented transcript. _(known)_

**Fix — durations are wrong.** A 27.6s clip shows 0:28, a 31.3s clip shows 0:21. _(known)_

**Edit — the upload copy undersells it.** "Upload a long video or a voice note" — it also takes PDFs and
images, and tags them "brand". Say so, so the team keeps decks, reports and finished posts here. _(known)_

**Keep — "Download all (.zip)".** Excellent. It is how a client asks for their files.

**Fix — Home / End / PageDown do not scroll the list.**

**Edit — "Scene 1…12 / Slide 1…10" is developer-speak** in a dropdown an editor has to use. Name them after
what the post is.

**Adjust —** the whole Assets filter row stays on screen over an empty Footage shelf.

---

## 6. Brainstorm

**Keep — almost all of it.** Notes, links, images and voice notes per client, with Comment / Pin / Edit /
Put away, and a tick to turn cards into a brief. This is how ideas actually arrive.

**Fix — I cannot capture without choosing a client first.** With "All clients" selected the composer is
disabled: "Pick a client on the left…". Ideas arrive before the client is decided. Let me type first and
pick the client on save.

**Adjust — clamp the cards.** Full note bodies mean three long notes fill the screen. Four lines and "more".

**Add — search, tags, date filter.** With twenty notebooks, search is the minimum.

**Remove — the client chip on every card** when I have already filtered to one client.

**Add — attach a card to an existing campaign**, not only to a new brief.

---

## 7. Results

**Add — an all-clients view. This is the main gap on this page.** The client dropdown forces one client and
defaults to the first one. Every Monday my first question is "how did all clients do last week", and this
page cannot answer it. A roll-up table — client, posts out, reach, engagement, change vs the period before —
is what this screen should open with.

**Add — comparison with the previous period**, and a platform split.

**Adjust — the date presets.** Last 7 / 30 / 90 plus From/To is fine, but reports are monthly: add "This
month" and "Last month", and make "Make a report for…" snap to calendar months rather than to whatever
rolling window happens to be set.

**Keep — the empty states.** "Barada Pack had no posts go out 26 Sep to 25 Oct 2026 (Africa/Cairo time).
Pick other days, or wait for the next post." Honest, specific, names the time zone. More of this.

**Move — Reports deserves its own tab.** Right now it is a block below the fold on a page whose top half is
usually empty.

---

## 8. Clients

**Edit — the three numbers on each card are the wrong three.** Accounts, Banned, Steps are setup facts I
look at once. Replace with: posts this month, approvals waiting, next post, last published, and the owner.

**Add — sort, grouping, segments, owner.** Search is name-or-slug only. At 20+ clients I want sort by
"needs attention", tags (retainer / project / paused), and a saved "my clients" view.

**Add — a compact table view.** Three-across cards with heavy padding show four clients per screen. A table
would show twenty.

**Improve — the New client modal.** The CSV import and the website read are genuinely good. But it is a
narrow modal with its own inner scrollbar inside a 1536px window — make it wider, or a page. And it has no
field for owner, services, retainer or start date, which is what a new client actually needs.

**Add — intake beyond CSV.** What clients actually send is a PDF, a Word file, a WhatsApp message or a Drive
link. CSV-only is the biggest intake gap. _(known, items 22–25)_

**Fix — after "Create client" it drops me back on the list** with no toast and no link into the client I just
made. Open the client. _(known)_

### 8b. The client page (10 tabs)

**Move — the tab order is backwards for daily use.** Discovery (a one-time import) is first; Profile (name,
time zone, platforms) is seventh. I would order it: Profile, Brand voice, Visual style, Banned words,
Approval chain, Accounts, Client access, Contracts, Discovery, Connections.

**Adjust — the ten tabs hit the same ceiling as the top nav** (§Everything, on every page). That strip is
already the widest row on the page, and a client model built for many services adds tabs over time, never
removes them. An overlay is the wrong shape here, though: these are settings you browse, not destinations
you jump to. Group them into a left-hand sub-nav inside the page — Setup (Profile, Accounts, Connections),
Rules (Brand voice, Visual style, Banned words, Approval chain), Client (Client access, Contracts,
Discovery) — where vertical space is cheap and the list can keep growing. It also keeps the ordering fix
above working as tabs are added.

**Fix — Brand voice contains the whole Profile block**, and the save button says "Save brand voice". As it
stands I can change a client's time zone from a tab called Brand voice and save it under a button that says
brand voice. Move those fields to the Profile tab, or rename the button.

**Keep — Approval chain.** Draft → Manager review → Approved, with step reorder, approvals-needed, roles and
named approvers. The best-built screen in the app. One fix: a teammate is literally named "Admin", so the
approver list reads "Admin / Admin". _(known)_

**Remove — the "Live accounts" block on Connections.** Its entire content is a button that sends you to the
Accounts tab. _(known)_

**Move — ad accounts and publishing accounts are the same idea in two tabs.** Meta ad account id and TikTok
advertiser id live on Connections; the Meta/TikTok publishing connections live on Accounts. Merge them.

**Keep — Client access.** "Wait for the client's approval before scheduling", with the consequence spelled
out underneath. Clear.

**Keep — Contracts' amber "starting template, not legal advice".**

**Add — a per-client activity log.** The last ten things that happened to this client, on the Profile tab.

**Adjust — the time zone select lists ~420 zones with no search.**

---

## 9. Developer

**Keep — the Status cards, exactly as they are.** Placeholder images / Dry run / First clip only / TikTok
private, with "Test mode: what you see here doesn't reach a real client account." Honest about what the
system is and is not doing. This is the page I would point a nervous client's IT person at.

**Add — transcription to the Runtime card.** Runtime lists Model, Images, Publishing, File storage,
Recordings private — but not that transcription is mock, which is the setting most likely to put invented
words into a client's post. _(known)_

**Fix — the double header on Integrations.** The date line and an "Integrations" title render again inside
the Developer page, so you get two stacked headers. _(known)_

**Add — cost per client on Usage.** "$0.08 · 8 runs · 7.3K in / 3.8K out" and "Transcripts mock · Test" are
clean and useful. What an agency needs on top is which client spent what, because that is what gets billed.

**Keep — the Updates tab.** A real changelog with New / Security / Improved chips and dates.

**Move — this whole page out of the main nav.** It is admin content sitting between Results and Clients for
every user. Put it beside Team in the account menu.

---

## 10. Team (`/admin/users`)

**Move — it is hidden.** Account menu → System → Admin. A page used weekly should not be two unlabelled
clicks deep. Put "Team" in the account menu directly.

**Add — client ownership. This is the structural gap.** All four members are Admin and there is no notion of
who owns which client — the central fact of running many clients at once. Assign clients to people, then let
every list filter by "mine".

**Fix — rename the member called "Admin"** (salaheddin.jarjour@). It leaks into approval chains elsewhere as
"Admin / Admin". _(known)_

**Keep —** the one-line role explanation at the top, and "Deactivating someone ends their sessions at once."

**Consider —** invite links that show once and expire in 7 days mean chasing people. "ENMO doesn't send
email" is honest, but email invites are worth having.

---

## 11. Notifications (the bell)

**Fix — "All clear" while things are broken.** Barada's brief failed twice today and the bell says nothing
needs me. The copy promises "Failed renders, questions from the agents, posts waiting for your approval,
changes a client asked for and agreements a client declined show up here" — failures do not arrive. This is
the most dangerous gap on the site: the system can be down all day and the bell stays green. _(known)_

**Add —** history, read/unread, per-type settings, and a daily digest plus a push for anything that failed or
that a client answered. Running many clients, I will not be looking at this tab when it matters.

---

## 12. Account menu

**Add —** Team directly, notification preferences, theme, and "my clients". Today it is Moe / email / Admin
badge / System → Admin / Change password / Sign out.

---

## If only ten things get done

1. Fix the Manager intake so a brief can start at all — nothing else on this list matters until then — and
   put the real error plus a Retry button on the thread.
2. Make failures reach the bell and the Command Center's "needs attention" count.
3. Ctrl+K switcher — doubling as the section overlay the header needs — and one client context shared
   across pages.
4. Command Center: lead with Waiting for you / Late / Today; drop the token meter.
5. Results: an all-clients roll-up.
6. Lab Footage: thumbnails, filters, bulk select, collapsed transcripts — and label the mock ones.
7. Clients list: operational numbers, owner, sort, a table view.
8. Calendar: week and agenda views, colour per client.
9. Client page: fix the tab order and get the Profile fields out of Brand voice.
10. Intake beyond CSV — PDF, DOC, TXT, Drive link.
