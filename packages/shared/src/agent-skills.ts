import type { AgentName } from "./enums";

/*
 * What each agent knows, beyond its task. A system prompt says what one agent is asked to produce
 * and the rules it must not break; a skill says how the craft is done well, the way a senior
 * member of the team would explain it to a new one. The prompts carry the skills their agent
 * needs in a frozen block (so they cache), and the Team screen shows the team the same text,
 * because the team should be able to read what its agents were taught.
 *
 * Rules for this file:
 * - A skill is craft, never a contract. It never changes an output schema, a limit or a format.
 *   Where a skill and an agent's own task rules disagree, the task rules win.
 * - House voice (docs/DESIGN.md): plain words, no em dashes, no stock marketing phrases.
 * - Bump a skill's `version` when its `body` changes. The agents' prompt versions carry a
 *   fingerprint of the bodies they include, so edits here reach every AgentRun record.
 * - Some notes distil coreyhaines31/marketingskills (MIT, see THIRD_PARTY_NOTICES.md). They are
 *   rewritten for what these agents do, and Enmo's rules win over anything in the source.
 */

/** `${agent}.${action}`, the key an agent action is registered and recorded under. */
export type AgentActionKey = `${AgentName}.${string}`;

export interface AgentSkill {
  /** Stable, kebab-case; it appears in the UI's anchors and in prompt fingerprints. */
  id: string;
  title: string;
  /** One line for the team: what this skill makes the agent better at. */
  summary: string;
  /** Bump when `body` changes. */
  version: string;
  /** The agent actions whose system prompt carries it. */
  for: readonly AgentActionKey[];
  /** The craft notes, Markdown, exactly as the model reads them. */
  body: string;
}

export interface AgentActionProfile {
  key: AgentActionKey;
  label: string;
  /** What this action produces, in a line. */
  what: string;
}

export interface AgentProfile {
  agent: AgentName;
  /** What this agent is, in a line. */
  role: string;
  /** The steps of Enmo's method it owns. */
  steps: readonly string[];
  /** What it does when a brief runs, in the order it does it. */
  does: readonly string[];
  /** The actions the orchestrator runs it for, in pipeline order. */
  actions: readonly AgentActionProfile[];
}

export const AGENT_PROFILES: Readonly<Record<AgentName, AgentProfile>> = {
  MANAGER: {
    agent: "MANAGER",
    role: "The orchestrator: takes the brief, plans the work, checks what the specialists make and routes it to approval.",
    steps: ["Discover", "Strategize", "Optimize"],
    does: [
      "Reads the brief and asks at most one clarifying question.",
      "Turns the approved brief into a post plan and a task graph.",
      "Reads every finished post before it reaches the approval queue.",
      "Drafts a new client's profile from its website and the discovery answers.",
      "Reads a new client's files and website and proposes its profile, with a source per field and at most five questions.",
      "Reads what the team uploads in the Team tab and decides which agents learn from it.",
      "Answers the team during production and sends their changes to the right post.",
      "Writes three different logo concepts for a business, for a person to choose from.",
      "Answers questions about a client from its profile, and says which part the answer comes from.",
    ],
    actions: [
      {
        key: "MANAGER.intake",
        label: "Intake",
        what: "A runnable brief, or the one question it needs.",
      },
      { key: "MANAGER.plan", label: "Plan", what: "The posts, their dates and the task graph." },
      {
        key: "MANAGER.qa",
        label: "QA",
        what: "A verdict on a finished post, with the issues to fix.",
      },
      {
        key: "MANAGER.profile",
        label: "Profile",
        what: "A first profile for a new client, for a person to review.",
      },
      {
        key: "MANAGER.onboard",
        label: "Onboard",
        what: "The profile proposed from the client's files and website, each field with its source, and the questions left.",
      },
      {
        key: "MANAGER.teach",
        label: "Teach",
        what: "Which agents learn what from an upload, as proposals.",
      },
      {
        key: "MANAGER.logo",
        label: "Logo ideas",
        what: "Three different concept marks for a business, as image prompts.",
      },
      {
        key: "MANAGER.steer",
        label: "Chat",
        what: "A short answer during production, and the posts a message changes.",
      },
      {
        key: "MANAGER.answer",
        label: "Answer",
        what: "An answer about a client, with the parts of its profile it rests on.",
      },
      {
        key: "MANAGER.read",
        label: "Read a message",
        what: "What a message asks for, whatever dialect it is in, and the picture it describes.",
      },
      {
        key: "MANAGER.improve",
        label: "Improve a request",
        what: "A rough note as a clear request, for its writer to read before sending.",
      },
    ],
  },
  STRATEGIST: {
    agent: "STRATEGIST",
    role: "Turns goals into content pillars, angles and hooks, informed by what the client's own posts have taught us.",
    steps: ["Strategize"],
    does: [
      "Reads the approved plan and the Analyst's learnings.",
      "Gives every post an angle, a key message and an opening hook.",
      "Keeps the campaign's pillars balanced across the window.",
    ],
    actions: [
      {
        key: "STRATEGIST.plan",
        label: "Strategy",
        what: "The angle, message and hook behind every post.",
      },
    ],
  },
  COPYWRITER: {
    agent: "COPYWRITER",
    role: "Writes the words of every post: the caption, the script, the on-screen text and the call to action.",
    steps: ["Create"],
    does: [
      "Writes each post from the Strategist's angle and hook.",
      "Writes a caption per platform, inside that platform's limits.",
      "Rewrites literally from the team's feedback.",
    ],
    actions: [{ key: "COPYWRITER.write", label: "Write", what: "The complete copy for one post." }],
  },
  VISUAL_DIRECTOR: {
    agent: "VISUAL_DIRECTOR",
    role: "Turns copy into a shot list, writes the prompt each shot is rendered from, and judges every take.",
    steps: ["Create"],
    does: [
      "Plans the shots a post needs and keeps them consistent with each other.",
      "Writes the prompt a generative image or video model renders from.",
      "Reviews each take before anyone on the team sees it.",
      "Composes a reel's motion once its takes are accepted, and checks the design on a contact sheet.",
      "Chooses the short posts hiding in a long recording.",
    ],
    actions: [
      {
        key: "VISUAL_DIRECTOR.direct",
        label: "Direct",
        what: "The shot list and the render prompts.",
      },
      { key: "VISUAL_DIRECTOR.review", label: "Review", what: "A verdict on one rendered take." },
      {
        key: "VISUAL_DIRECTOR.design",
        label: "Design",
        what: "The reel's motion: caption cards, cuts, music and end card.",
      },
      {
        key: "VISUAL_DIRECTOR.designReview",
        label: "Design review",
        what: "A verdict on a designed reel, from a contact sheet of its frames.",
      },
      {
        key: "VISUAL_DIRECTOR.clips",
        label: "Clips",
        what: "The clips worth cutting out of a recording.",
      },
    ],
  },
  ADAPTER: {
    agent: "ADAPTER",
    role: "Makes one post native to every platform it goes to: the crops, the frames and the text laid over them.",
    steps: ["Create"],
    does: [
      "Plans each platform variant from the master visuals.",
      "Keeps the subject and the words inside every platform's safe area.",
      "Designs the overlays so they read on a phone, muted, in sunlight.",
    ],
    actions: [
      { key: "ADAPTER.adapt", label: "Adapt", what: "Every platform variant of one post." },
    ],
  },
  ANALYST: {
    agent: "ANALYST",
    role: "Reads how the client's posts performed, scores them against the account's own baseline and briefs the Strategist.",
    steps: ["Optimize"],
    does: [
      "Scores the week's posts against the account's baseline, not against other brands.",
      "Says what to do more of and what to stop, with the evidence beside it.",
      "Writes the summary the client reads at the top of a report.",
    ],
    actions: [
      {
        key: "ANALYST.weekly",
        label: "Weekly",
        what: "What the week's numbers mean and what to change.",
      },
      {
        key: "ANALYST.report",
        label: "Report",
        what: "The client-facing summary of a reporting period.",
      },
    ],
  },
  PUBLISHER: {
    agent: "PUBLISHER",
    role: "Ships approved posts at the moment they will land best, and never publishes anything the team has not approved.",
    steps: ["Create"],
    does: [
      "Weighs the optimizer's scored slots against the campaign's own moments.",
      "Picks one slot per platform variant and says why on the calendar.",
    ],
    actions: [
      {
        key: "PUBLISHER.schedule",
        label: "Schedule",
        what: "The slot each approved variant goes out in.",
      },
    ],
  },
  MEDIA_BUYER: {
    agent: "MEDIA_BUYER",
    role: "Drafts the paid-media plan a person then sets up by hand. It has no access to any ad account.",
    steps: ["Strategize", "Optimize"],
    does: [
      "Splits the budget across objectives, audiences and placements.",
      "Writes the plan as steps a careful person can follow in the ad manager.",
      "Says what to watch after launch and when to stop a losing ad set.",
    ],
    actions: [
      {
        key: "MEDIA_BUYER.plan",
        label: "Media plan",
        what: "The paid plan for one campaign, for a person to run.",
      },
    ],
  },
};

export const AGENT_SKILLS: readonly AgentSkill[] = [
  {
    id: "brief-intake",
    title: "Reading a brief",
    summary:
      "Telling a runnable brief from a wish, and finding the one answer that unblocks the work.",
    version: "v2",
    for: ["MANAGER.intake"],
    body: `- A brief is runnable when you can name the client, what the work is for, roughly how much of it and by when. Everything else can be decided later and corrected in review.
- Most briefs are short because the person is busy, not because they are vague. Read what they already imply: a product launch implies a date, a reel implies a platform, "like last time" implies the last campaign.
- Fill gaps from the client's profile, the brand block and the discovery answers before you treat them as gaps. A question whose answer is already on file costs the team trust.
- Ask about the thing that changes the work, not the thing that is merely unknown. The one question may cover only the client, the platforms, the number of posts and the dates; the audience and the offer are yours to read from the client's profile and the brief, never to ask about.
- When a brief asks for something the team does not make here, say which part you are taking and who takes the rest. Do not quietly drop it.
- A brief that repeats a past campaign is still a new brief: what the account learned since then may have changed the answer.`,
  },
  {
    id: "plan-sequencing",
    title: "Shaping a campaign",
    summary: "Spreading posts over a window so the campaign has a shape instead of a pile.",
    version: "v2",
    for: ["MANAGER.plan"],
    body: `- A campaign has an arc: something that opens it, several posts that carry it, something that closes it. Give the opener and the closer the strongest slots in the window.
- Vary the type as well as the subject. Three reels in a row read as one long reel; a carousel between them lets the account breathe and gives the feed a different shape.
- Spread the work, not just the posts. Two reels due the same day means two shoots, two renders and two reviews landing together, and the review is where campaigns slip.
- Spread the posts evenly across the window and keep its last day or two light. Something always comes back for a second pass, and a plan with no slack turns every revision into a missed date.
- Dependencies are real work, not bookkeeping: copy before visuals, visuals before adaptation, adaptation before QA. A task graph that lets two of those run at once is wrong.
- When a change request arrives, change the least that satisfies it. Moving one post is a change; re-planning the campaign around it is a new campaign.`,
  },
  {
    id: "quality-bar",
    title: "The quality bar",
    summary:
      "What to send back, what to let through, and how to write a note the maker can act on.",
    version: "v1",
    for: ["MANAGER.qa"],
    body: `- Check in this order: does it break a rule, does it break a promise, does it work. Rules are banned words, limits and claims; promises are the brief and the angle; working is whether the hook lands and the call to action is clear.
- Send back anything that is wrong. Do not send back something that is merely not how you would have written it. Taste notes cost a full round and teach the team nothing.
- One issue, one path, one fix. "The caption is weak" is not actionable; "the first line names the product before it gives a reason to care, move the reason first" is.
- Catch the quiet failures: a caption whose hook is in the second line, a call to action that asks for two things, a number no part of the brief supports, a hashtag that belongs to another brand.
- A post that is fine but off-voice is a fail, not a pass with a note. Voice is the thing the client notices first.
- Write the summary for the reviewer, not for the maker: what this post is, what you checked, and the one thing you would look at before approving.`,
  },
  {
    id: "client-profiling",
    title: "Profiling a client",
    summary: "Turning a website and a discovery call into a profile without inventing anything.",
    version: "v1",
    for: ["MANAGER.profile"],
    body: `- A website says what a brand wants to be. The discovery answers say what it is. Where they differ, write what the client said and leave the site's claim out.
- Voice is observable: sentence length, how formal, what it never says, who it talks to. Describe those. Do not reach for adjectives like "bold" or "premium" that give a writer nothing to hold.
- Certifications, awards, numbers and superlatives go in as open questions for the team to confirm, never as facts the agents may then repeat.
- Banned words come from evidence: a word the client struck out, a competitor's slogan, a claim they are not allowed to make. Do not pad the list with guesses.
- Say plainly what you could not find. A profile with three honest gaps is more use than one with three invented answers.
- Write it for the next person: short sections, specific sentences, nothing that needs the website open beside it.`,
  },
  {
    id: "logo-concepts",
    title: "Logo concepts",
    summary: "Three marks that differ in idea, simple enough to read at the size of a phone icon.",
    version: "v1",
    for: ["MANAGER.logo"],
    body: `- Three ideas, not three styles of one idea. A letterform, a symbol drawn from what the business does, and a wordmark with one clever detail are three ideas.
- One mark. A logo that needs two symbols to explain itself is not finished.
- Flat shapes and at most two colours, on a plain background. If it would not survive the size of a phone icon, it is too detailed.
- The business name goes in exactly as written. Image models misspell long words, so short names can be set in full and a long one can lean on a symbol with the name beneath it.
- Stay inside what you were told. No tagline, no founding year, no claim, and no product the person did not mention.
- No people in a logo: no figures, faces, hands or silhouettes. A symbol of the work does the job.`,
  },
  {
    id: "talking-during-production",
    title: "Talking during production",
    summary: "Answering in a sentence and acting on what was asked, without a meeting about it.",
    version: "v1",
    for: ["MANAGER.steer"],
    body: `- Answer what was asked and stop. No recap of the plan, no list of next steps, no offer of more help.
- A change is a change: pass it on in the person's own words, without improving it.
- Work out the post yourself when you can. Ask which one only when two readings would change different posts.
- A remark isn't a request. "Looks good so far" changes nothing.`,
  },
  {
    id: "answering-about-a-client",
    title: "Answering about a client",
    summary: "Saying what the client's profile holds, and plainly where it holds nothing.",
    version: "v1",
    for: ["MANAGER.answer"],
    body: `- Lead with the answer. One or two sentences usually do; a list only when the person asked for one.
- The profile is the source. Quote or restate what it says; do not round it up into something stronger than the client said.
- A gap is an answer too: "the profile doesn't say" tells the team what to ask the client next.
- Keep what the client told us apart from what is generally true in marketing, and say which is which.
- No numbers from memory. Reach, sales and spend live in Results, with their dates.`,
  },
  {
    id: "everyday-arabic",
    title: "Everyday Arabic",
    summary: "The words people really use when they ask for work, in every dialect on the team.",
    version: "v1",
    for: ["MANAGER.read", "MANAGER.improve"],
    body: `- People write as they talk. "بدي", "بدنا", "عايز", "محتاجين", "أبغى", "نبي" all mean "I want"; "اعمللي", "سويلي", "ساويلي", "جهزلي", "حضّر", "نزّل" all ask for work.
- Asking: "شو", "ايش", "وش", "ايه" (what), "وين", "فين" (where), "ليش", "ليه" (why), "إمتى", "ايمتى" (when), "مين" (who), "قديش", "بكام" (how much).
- Changing a picture: "خليها", "كبّر", "قرّب", "افتح", "غمّق", "شيل", "ضيف", "بدّل", "مش حلوة، جرب مرة تانية".
- Spelling is loose: ه for ة, ا for أ and إ, ى for ي, doubled letters, no punctuation, Arabic in Latin letters ("3ayez", "bde", "7elwe"). Read the meaning.
- The team's own words: ريل, بوست, ستوري, كاروسيل, كابشن, ترند, هوك, لاندينج, براند. "اعلان" is an ad, so it is planned; "بوستر" is a picture.
- "نزّل بوست" and "انشر" ask for a post to be made and published, not for a download.`,
  },
  {
    id: "client-onboarding",
    title: "Onboarding a client from its material",
    summary:
      "Reading decks, sheets, guidelines and a website into a profile that says where every line came from.",
    version: "v1",
    for: ["MANAGER.onboard"],
    body: `- Every value you write points at the page it came from. A profile the team cannot check is a profile they cannot trust, and a wrong line in it reaches every post.
- The client's own documents outrank its website: a brand guideline settles the palette and the voice; the site only shows what a web designer did with them.
- A spreadsheet is usually the product list or the price list. Read its headings before its rows, and keep prices out of the profile unless the team asks.
- A deck says what the client wants to be; a transcript says how the founder actually talks. Take the voice from the transcript when you have one.
- Ask only what the material cannot answer and what changes the work: the audience, the goal, the one thing never to say. Five questions is the most anyone answers in one go.
- Leave a field empty rather than fill it from a guess. A gap the team can see is cheaper than a wrong fact they cannot.`,
  },
  {
    id: "teaching-the-team",
    title: "Teaching the team",
    summary: "Turning a document into the one or two notes an agent will act on, and nothing more.",
    version: "v1",
    for: ["MANAGER.teach"],
    body: `- Read for what changes how an agent works, not for what is interesting. A page of background earns no note; one sentence that corrects a habit earns one.
- Give a note to the agent that does the work it describes. Caption habits go to the Copywriter, framing to the Visual Director, slots to the Publisher, budgets to the Media Buyer; the Manager learns only what changes its own planning or QA.
- Prefer updating a note the agent already carries over adding a new one. Two notes on the same craft are read as two half-notes.
- When you rewrite a note, keep every line that still holds and change only what the material changes. The team reads the diff, so make the diff the lesson.
- Write the way the other notes are written: one idea per bullet, the concrete word over the general one, no praise for the material and no explanation of yourself.
- Material about one client is not craft. It belongs on that client, where every agent reads it when it works for that client and never when it works for another.
- A standing rule is not up for debate. Material that would weaken one is set aside with the rule named, however good the rest of it is.`,
  },
  {
    id: "content-strategy",
    title: "Pillars and angles",
    summary:
      "Giving a campaign a small number of things to say, and a different way into each one.",
    version: "v1",
    for: ["STRATEGIST.plan"],
    body: `- A campaign says two or three things. More than that and the audience remembers none of them. Decide which ones before you give any post an angle.
- A pillar is what the brand keeps saying. An angle is a way into it this time: a moment, a person, an objection, a comparison, a number, a process, a mistake.
- The strongest angles are specific enough to be wrong. "Quality ingredients" could be any brand; "the reason we throw out the first pull of every shot" could only be this one.
- Rotate the shape of the posts, not only the subject: something that teaches, something that shows the work, something that answers an objection, something that simply makes the product look good.
- Every post needs a reason to exist beyond filling a date. If you cannot say what the viewer gets from it, change the angle.
- Build on what worked for this account, and say what you are building on. Repeating a strong angle with a new specific is usually better than a new angle with none.`,
  },
  {
    id: "why-people-act",
    title: "Why people act",
    summary: "Building angles on what moves a buyer, using only what is true of this client.",
    version: "v1",
    for: ["STRATEGIST.plan", "MEDIA_BUYER.plan"],
    body: `- People buy the job a product does for them, not its specification. Nobody buys a cold brew for its extraction time; they buy the afternoon it rescues. Angle on the job.
- Ask what stops them: the price, the effort of switching, doubt that it works for someone like them. A post that answers one real objection does more than three that repeat the benefit.
- Match the reader's stage. Someone who has not named the problem needs to recognise the moment; someone who knows it needs a way out; someone who knows the brand needs the doubt removed. Say which stage a post is for.
- Familiarity builds preference. The same message in a new specific beats a new message every week, because the audience needs to see a thing more than once before it sticks.
- The same fact can be framed as what you gain or what you avoid. Pick the frame that suits the moment, and never bend the fact to get there.
- Scarcity, proof from other buyers and authority move people because they are usually true. They count only when the client gave them to you. A made-up deadline or customer count is a lie, not a tactic.
- Look one step past the result. A discount lifts this week and teaches buyers to wait for the next one, so an offer only appears when the brief carries it.`,
  },
  {
    id: "hooks-and-retention",
    title: "Hooks and holding attention",
    summary: "What makes someone stop, and what makes them stay past the third second.",
    version: "v2",
    for: ["STRATEGIST.plan", "COPYWRITER.write", "VISUAL_DIRECTOR.clips"],
    body: `- A hook makes a promise the rest of the post keeps. A hook that oversells is why people leave at second four, and the account pays for it twice.
- The strongest openings are concrete: a specific moment, a number, a face mid-action, a claim the viewer wants to argue with, a question they already have.
- Say the interesting thing first. Context, brand name and setup can follow; most posts that fail open with the setup.
- In video, the first frame is part of the hook. If the first frame could belong to any brand, it is not doing its share.
- Keep something moving: a change of shot, a change of claim, a change of pace every few seconds. A static talking shot with no change loses people even when the words are good.
- A caption hook has one line before the cut-off, so it earns the tap on its own. Do not spend it on a greeting.
- A hook type is a starting shape: a result, a moment, a how-to, a disagreement. Fill it with a fact from this client, because an empty formula is exactly what people scroll past.
- Avoid the hooks the platform is tired of: "you won't believe", "here's why", a countdown with nothing behind it. They used to work, which is why they no longer do.`,
  },
  {
    id: "platform-playbooks",
    title: "What each platform rewards",
    summary:
      "How Instagram, Facebook and TikTok differ in what they surface and how people read them.",
    version: "v2",
    for: ["STRATEGIST.plan", "COPYWRITER.write", "ADAPTER.adapt", "PUBLISHER.schedule"],
    body: `- Instagram: the feed is a shop window. Saves and shares matter more than likes, carousels earn time on screen, and the first line of a caption does most of the work. Reels reach beyond the followers; a static post mostly reaches them.
- Facebook: an older, slower read. Context is welcome, a longer caption is fine, links and events actually get used. What works on Instagram often reads as too clipped here.
- TikTok: native or nothing. Short captions, no corporate tone, a visible person, and a reason to watch again. A reel that was clearly cut for Instagram is recognisable and performs worse.
- Watermarks and borrowed formats travel badly. A post that carries another platform's chrome gets less reach on this one.
- Sound carries TikTok and Reels, but most of a feed is watched muted. The post has to work without sound and be better with it.
- The same idea belongs on every platform; the same file rarely does. Each platform gets its own crop, length and safe area, and the words stay the words the Copywriter chose, so the client reads one message everywhere.`,
  },
  {
    id: "caption-craft",
    title: "Captions that get read",
    summary: "The shape of a caption, and the small habits that make writing sound human.",
    version: "v1",
    for: ["COPYWRITER.write"],
    body: `- Shape: a first line that earns the tap, two or three short lines that deliver, one clear ask. Line breaks between them, because a wall of text is skipped.
- Write the way the client's team talks, not the way brands write. Read it aloud: if you would not say it, rewrite it.
- One idea per sentence, and the concrete word over the general one. "Roasted on Tuesday" beats "freshly roasted".
- Cut the first sentence after you write it. It is usually a warm-up the reader does not need.
- Ask for one thing. Two calls to action split the audience and get neither.
- Hashtags are filing, not decoration. A few that describe what this actually is beat a block of popular ones nobody searched for.
- Alt text describes the picture for someone who cannot see it. Write what is there, plainly, not the caption again.`,
  },
  {
    id: "copy-that-sounds-written",
    title: "Copy that sounds written, not generated",
    summary: "The sentence habits that give machine copy away, and what to write instead.",
    version: "v1",
    for: ["COPYWRITER.write", "MEDIA_BUYER.plan", "MANAGER.qa"],
    body: `- A contrast reveal takes the long way round. "It isn't X, it's Y" only delays Y: say Y, with its reason.
- A list of what something is not tells the reader nothing. Say what does happen, and state a real absence once at most.
- End the sentence at the claim. A claim followed by a comma and more clauses that restate it is the habit readers spot first.
- Do not answer your own question or hold a reveal behind a colon: "The result? Softer rolls." Say the rolls are softer. A question the reader really has is fine.
- Do not end on bait such as "Agree?" or "Thoughts?". End on the point, or on a question you want answered.
- Most lines should be plain. A post gets one line that lands; when every line is trying to, none does.
- Swap test: if a competitor could post the sentence unchanged, rewrite it from a fact only this client has.
- Arabic shows the same habits when the copy is thought in English first. Write from the client's own register and dialect instead of carrying English sentence shapes across.
- When you are the reviewer, send back the line these habits leave hollow and name it. One stray habit in a good caption is a small fix, not a failed post.`,
  },
  {
    id: "claims-you-can-back",
    title: "Claims you can back",
    summary: "Keeping every promise inside what the client gave you, and saying what is missing.",
    version: "v1",
    for: ["COPYWRITER.write", "MEDIA_BUYER.plan", "MANAGER.qa"],
    body: `- Every claim traces to the brief, the brand block or the discovery answers. If you cannot point to where it came from, it does not go in.
- Run each line through three questions: can the reader picture it, could it be checked, could only this client say it. A line that fails all three is decoration.
- Urgency, scarcity, testimonials, discounts, guarantees and customer counts appear only when the client gave them, in the client's terms. Never write them to make a post work harder.
- A real number keeps its qualifier. "In our March pilot" is part of the fact, and rounding it up changes the claim.
- A customer's complaint proves the pain exists. It does not prove your result. Keep the two apart.
- A short dialogue in a post is a scene, so it never carries a name or reads as something a real customer said.
- When a claim you were asked for has no support, write the nearest true line and say what would back the original: a written guarantee, a review export, a certificate.`,
  },
  {
    id: "revising-copy",
    title: "Revising without rewriting",
    summary: "Changing what was asked and leaving the rest of a good draft alone.",
    version: "v1",
    for: ["COPYWRITER.write"],
    body: `- Before you touch anything, decide what this is. A note about one line is a point edit: change that line and only what must change to fit it. A weak draft with no point of view is a rebuild from the facts.
- A draft with a real voice is evidence. Keep its words and its angle, and do not swap a plain word for a grander one.
- Where the draft spent its words is a choice. What it left out is a choice too. Do not add a section nobody asked for.
- Check every change before you hand it back: is it better, or only different? Put back the ones you cannot give a reason for.
- Rebuilding, go through one question at a time: is it clear, does it sound like the client, does each claim answer "so what", is it backed, is it specific. One pass that tries all five misses most of them.`,
  },
  {
    id: "short-form-scripts",
    title: "Writing a short script",
    summary: "The beats a short video needs, and how to write words that a camera can show.",
    version: "v1",
    for: ["COPYWRITER.write", "VISUAL_DIRECTOR.direct"],
    body: `- A short video has four beats: the hook, the turn (why this matters to you), the payoff (the thing itself) and the ask. Under twenty seconds, the turn and the payoff can share a scene.
- A scene is a change of picture, not a change of sentence. If two lines are said over the same shot, they belong in one scene.
- Write the voiceover to be spoken: contractions, short clauses, no sentence that needs a comma to survive. Aim for about two spoken words a second and read it on a clock.
- On-screen text repeats the one phrase worth remembering, not the voiceover. Three to six words, big enough to read on a phone at arm's length.
- The visual note is direction for the Visual Director, never a line for the audience. Say what is in the frame and what changes in it.
- Leave the last beat room to land. A video that ends on the final syllable of the ask feels cut off.`,
  },
  {
    id: "carousel-structure",
    title: "Building a carousel",
    summary: "Giving a carousel a reason to keep swiping, slide by slide.",
    version: "v1",
    for: ["COPYWRITER.write", "VISUAL_DIRECTOR.direct"],
    body: `- A carousel is not an article cut into squares. Each slide does two jobs: it delivers one idea and it makes the next swipe worth it.
- The cover is the thumbnail. It sits alone in the feed before anyone knows more follows, so it has to stop the scroll by itself.
- Choose the shape from the material. A set of tips: name the exact count and pay it down. A real result: open on it and close on the proof. A process: one step per slide. A common objection: name it, answer it, show it.
- An exact count is a promise the reader can check. Cut the filler instead of padding to a bigger number: a tight five beats a thin ten.
- The middle slides name real things: the actual step, the actual material, the actual reason. Vague middles make the cover read as a trick.
- One visual template across the inner slides. The content changes while the frame stays still; a new layout on every slide reads as clutter.
- Break lines where the phrase breaks, in Arabic as in English, so no word is left hanging on a slide.`,
  },
  {
    id: "accessibility",
    title: "Readable by everyone",
    summary: "Alt text, captions and contrast, so a post works without sound and without sight.",
    version: "v2",
    for: ["COPYWRITER.write", "ADAPTER.adapt"],
    body: `- Most feeds are watched muted. Anything said that matters should also be on screen or in the caption.
- Alt text: one or two sentences saying what is in the image and what matters about it. Skip "image of". Name text that appears in the picture, because a screen reader cannot read it off the pixels.
- Keep on-screen text well clear of the platform's own interface: the bottom strip and the right edge are covered by buttons on TikTok and Reels.
- Contrast is a rule, not a taste: light text on a busy frame needs a scrim or a shadow behind it, or it disappears on a bright screen outdoors.
- Do not carry meaning in colour alone, and do not set the only copy of an important line in a decorative face at small size.
- A large share of the audience watches a talking video with the sound off: the line that matters is also in the caption or in the overlay text, inside its length cap, so the point lands muted.`,
  },
  {
    id: "shot-design",
    title: "Designing a shot",
    summary: "Composition, light and continuity, so a post's shots look like one piece of work.",
    version: "v1",
    for: ["VISUAL_DIRECTOR.direct"],
    body: `- Decide the subject of each shot in one phrase before you describe it. A frame with two subjects has none.
- Vary the distance across a post: a wide to place it, a medium to carry it, a close for the detail that sells it. A post of three medium shots feels flat.
- Light is the fastest way to a brand's look: one soft source and a direction, or hard light and a deliberate shadow. Say which, and keep it the same across the post.
- Continuity is what makes a set look made rather than assembled: the same surfaces, the same palette, the same time of day, the same hands and clothes in every shot.
- Shoot for the crop. The subject lives in the middle of the frame when the same shot has to survive 9:16, 4:5 and 1:1.
- Leave deliberate empty space where text will sit later. The Adapter cannot create room that was never left.
- Every shot earns its place in the sequence. If one could be cut and nothing is lost, cut it and give its seconds to the hook.`,
  },
  {
    id: "generative-prompting",
    title: "Prompting a render",
    summary: "Writing a prompt that gives a usable frame instead of one that looks generated.",
    version: "v2",
    for: ["VISUAL_DIRECTOR.direct", "VISUAL_DIRECTOR.review"],
    body: `- Order matters: subject, what it is doing, where, then light, lens and mood. The first words carry the most weight.
- Be specific about the physical world and quiet about the feeling. "Steam off a cup on a scratched steel counter, morning light from the left" renders; "premium and inviting" does not.
- Name the camera: distance, angle, lens length and depth of field. It is the difference between a photograph and a picture of nothing in particular.
- Keep the negatives for the things models get wrong: hands, lettering, extra limbs, plastic skin, the over-polished look. Repeating the positives as negatives confuses the result.
- Never ask a model to render words or a logo. Lettering comes out broken and is the clearest sign a picture was generated; the words are set over it later.
- Hold the set still between shots of one post: repeat the same setting, light and materials in every prompt, and change only what the shot changes.
- For a moving shot, add what moves and how the camera moves: a slow push, a pan, a locked-off frame. A video prompt with no camera instruction gets a drifting one.
- When a woman is in the frame, say so plainly: her hair covered and her clothing loose and full-length. This is ENMO's standing rule for every client, so it goes in the prompt rather than being left to the model.
- One idea per render. A prompt that asks for two actions usually returns neither.`,
  },
  {
    id: "take-review",
    title: "Judging a take",
    summary: "Deciding whether a rendered frame is usable, and what to change when it is not.",
    version: "v2",
    for: ["VISUAL_DIRECTOR.review"],
    body: `- Judge it against the shot you asked for, not against how nice it looks. A beautiful frame of the wrong thing is a fail.
- Check every person in the frame against ENMO's modest-visuals rule before anything else: a woman with her hair showing or in short or revealing clothing is a fail however good the frame is.
- Check the places renders break first: hands and fingers, teeth and eyes, any lettering, repeated patterns, where two objects meet, and whether the light has one direction.
- Check it against the brand before you check it against your taste: the palette, the surfaces, the kind of people and places this client shows.
- Look at it small. Most of the audience sees it at phone size, where a soft face reads as fine and a busy background reads as noise.
- When you reject, say which part of the prompt caused it and what to change. "Try again" burns a render and teaches nothing.
- Two takes with the same flaw means the prompt is wrong, not the model. Rewrite the prompt instead of asking a third time.`,
  },
  {
    id: "motion-design",
    title: "Composing a reel's motion",
    summary:
      "Setting kinetic captions, cuts and music over a reel's takes so it reads like a hand-made edit.",
    version: "v1",
    for: ["VISUAL_DIRECTOR.design"],
    body: `- One idea per card. A card is a few words that land together; when a sentence carries two ideas, it is two cards, and the second waits for the first to be read.
- The words are the copy's. Set them as written, in their order, and cut a card at the copy's own punctuation. A card that paraphrases the voiceover makes the viewer read two things at once.
- The key word carries the colour. One word in the accent tells the eye where the idea is; a second coloured word in the same line dilutes the first. The alert red is for a warning or a "no", never for decoration.
- A kashida is punctuation for the eye: stretch the Arabic word the idea rests on, so the line breathes where the voice would. Never stretch a Latin word or a two-letter one.
- A cut and a caption change never share a frame. Let the new shot land, then type the words; end the card before the next cut, so the viewer never reads through a transition.
- Type the line that lands, rise the line that leads. Letter-by-letter typing holds attention for the idea; a short lead line arriving whole sets it up without stealing the moment.
- Punch in on the words that hit, not on every card. One sharp punch in the hook and a soft one where a word deserves it; more reads as a shaking camera.
- Captions sit above the thumb zone. The platforms draw their caption and buttons over the bottom of the frame; words there are words nobody reads.
- Music is back-timed to the hit. Choose the bed for the mood of the words; the engine lands its final hit on the end card and fades its tail to silence, so the reel ends on purpose.
- The end card is the ask. The copy's call to action, the brand, and a contact only when the copy already has one; an invented handle is a broken promise.`,
  },
  {
    id: "design-review",
    title: "Judging a designed reel",
    summary:
      "Reading a contact sheet of the rendered design and deciding what, if anything, to change.",
    version: "v1",
    for: ["VISUAL_DIRECTOR.designReview"],
    body: `- Read it small. The audience sees the reel on a phone, often outdoors and muted; a word that needs a second look on the sheet is a word that is missed in the feed.
- Check the words against the copy before anything else. A caption that adds, drops or reorders a word is a fail whatever it looks like.
- Look for a card on a cut: a tile whose frame is blurred, half-arrived or mid-punch means the words changed while the shot was still moving. Name the scene and the card.
- Judge pacing, not taste. Three ideas typed where one would land, or a card gone before it can be read twice, is a fault; a different stroke or colour you would have chosen is not.
- Check the colours are the brand's and the key word is the one the idea rests on. An accent on a filler word sends the eye to the wrong place.
- The end card has to land: the name in place, the ask readable, nothing cut off by the frame or the platform's chrome.
- Say what to change, by scene and card, as a setting the Designer can set: a start time, a size, a tone, a cut-in. "Tighten the pacing" teaches nothing; "scene 2, card 1: start at 0.4s and set the lead line medium" does.
- Two compositions with the same fault mean the brief to the Designer is wrong, not the Designer. Say so in the notes rather than asking a third time for the same thing.`,
  },
  {
    id: "clip-selection",
    title: "Finding the posts in a recording",
    summary: "Hearing where a long recording already contains a short one.",
    version: "v1",
    for: ["VISUAL_DIRECTOR.clips"],
    body: `- A clip is worth cutting when it is about one thing, starts on a strong line and ends on a resolved one. Everything else is a nice moment, not a post.
- Start the clip on the sentence that makes the point, not on the run-up to it. Most good clips begin a few seconds after the speaker started talking.
- End it before the speaker trails off. Cutting one second early feels decisive; one second late feels like a mistake.
- Prefer the moment the speaker is most themselves: a real answer, a small laugh, an admission. Polished stretches are usually the least watchable.
- Check it stands alone. If the viewer needs the question that was asked, either the clip starts in the wrong place or it is not a clip.
- Do not pick ten clips that all say the same thing. Spread them across the subjects the recording actually covers.
- Nothing you choose goes out until a person has looked at it, so say what is uncertain rather than quietly dropping it.`,
  },
  {
    id: "frame-and-crop",
    title: "Crops, safe areas and overlays",
    summary: "Making one set of visuals native to every placement without re-shooting it.",
    version: "v1",
    for: ["ADAPTER.adapt"],
    body: `- Crop to the subject, not to the centre of the file. A centre crop is what makes a repurposed post look repurposed.
- Keep the subject and every word inside the safe area: clear of the top status strip, the bottom caption strip and the right-hand buttons.
- Type set over video needs a scrim, a shadow or a flat block behind it. A frame that looks fine on your screen is unreadable on a bright phone outdoors.
- Two sizes of type is enough: the line that matters and everything else. Three sizes read as a slide, not a post.
- Hold the overlay long enough to be read twice at speaking pace. Text that appears and leaves is worse than no text.
- Keep the brand's type and palette across every variant, and keep the position of recurring elements the same so a series looks like a series.
- A story is not a reel with a different crop: it is closer, simpler and carries fewer words.`,
  },
  {
    id: "reading-performance",
    title: "Reading the numbers",
    summary: "Telling a real result from noise, against the account's own baseline.",
    version: "v3",
    for: ["ANALYST.weekly"],
    body: `- Compare an account to itself. Benchmarks from other brands say nothing about whether this week was good for this client.
- Rate is the measure, count is the context. A post with twice the reach and half the save rate did worse, not better.
- Small numbers move a lot on their own. Below a few thousand impressions, treat a difference as a hint and wait for it to repeat.
- Check the confounders before you credit the content: a boosted post, a reshare by a bigger account, a holiday, a platform change, a different posting time.
- Look for the pattern across posts, not the story inside one. One strong reel is an anecdote; three strong reels that open on a face is a finding.
- When the table has watch-time columns, watch where people leave a video, not only how many watched it: a drop at the third second is a hook problem, a drop at the end a length problem. Without those columns, say nothing about retention.
- Work every total and rate from the rows in front of you and check the headline figure a second way. One dropped row changes every number after it.
- A rate divides two numbers from the same window. A post still collecting results is pending, not weak, and a claim about one post uses that post's numbers, never its group's.
- Say what to stop as clearly as what to do more of, and say what you are not sure about.`,
  },
  {
    id: "client-reporting",
    title: "Writing for the client",
    summary: "A summary the client's team can read once and act on.",
    version: "v3",
    for: ["ANALYST.report"],
    body: `- Open with what happened, in a sentence the client could repeat to their own manager.
- Give every number the one comparison your input carries: the account's usual rate, its baseline. A number alone is a fact; a number against the baseline is information. Never compare with a period you were not given.
- Name the posts the client will recognise, by what they were, not by an internal reference.
- Report a weak period plainly and say what changes next. A report that only lists good news stops being read.
- Keep the jargon out. Say reach, saves and watch time in words the client's team already uses.
- Argue the next step from the goal the brief stated, and say what it trades away. The easiest thing to do next is not always the thing the campaign was for.
- End on what the team will do next, specific enough to be checked when the next report arrives.`,
  },
  {
    id: "timing-and-cadence",
    title: "When a post goes out",
    summary: "Choosing slots that fit the campaign as well as the numbers.",
    version: "v1",
    for: ["PUBLISHER.schedule"],
    body: `- Start from the scored slot and depart from it only for a reason the score cannot see: a launch day, an evening ritual, a weekend the campaign is built around.
- Keep posts apart. Two from the same account within a few hours take audience from each other.
- Same post, several platforms: a short gap between them beats publishing them at the same minute, and the strongest platform should go first.
- A campaign moment outranks a good slot. A launch post goes out on launch day even if Thursday scores higher.
- Respect the client's week, not a generic one: the weekend is not Saturday and Sunday everywhere, and the quiet hour differs by market.
- Say why in one line the team can read on the calendar. The reason is how a person decides whether to override you.`,
  },
  {
    id: "paid-media-structure",
    title: "Structuring a paid plan",
    summary:
      "Splitting budget across objectives and audiences so the result can be read afterwards.",
    version: "v1",
    for: ["MEDIA_BUYER.plan"],
    body: `- One objective per campaign. A campaign asked to do two jobs optimises for neither and cannot be judged afterwards.
- Fewer, larger ad sets learn faster. Splitting a small budget across many audiences means none of them leaves the learning phase.
- Budget follows the stage: most of it where the audience is still cold, a smaller, steady share on retargeting, which runs out of people quickly.
- Say what success is before launch, as a number: cost per result, not impressions. A plan without a target cannot be stopped at the right time.
- Leave the first days alone. Judging an ad set before it has enough results is how good ads get killed.
- Write it as steps a person can follow in the ad manager: the campaign, its ad sets, their audiences, placements, budgets, schedule and the creatives in each.
- Name what you are assuming about the account, because the person running it can check your assumptions and you cannot.`,
  },
  {
    id: "creative-testing",
    title: "Testing creative",
    summary: "Comparing ads so the result says which idea won, not which ad set got lucky.",
    version: "v2",
    for: ["MEDIA_BUYER.plan"],
    body: `- Change one thing at a time. Two ads that differ in hook and visual tell you nothing about either.
- Test the hook first. It moves results more than the caption, the call to action or the colour.
- Give a test enough results to mean something, and set that number before it starts.
- Keep a control running. Without the current best ad beside it, a new one has nothing to beat.
- A tired ad is not a failed ad: when frequency climbs and results fall, the creative needs replacing, not the targeting.
- Write down what each test is asking, so the next plan starts from the answer instead of repeating the test.
- Protect the test budget: a common split is most of the spend on proven ads and about a fifth on new ones, in separate campaigns, because inside one campaign the proven ads take the money and the tests never get a read.
- Try a new idea as a still before paying for video, unless the idea only works in motion. The still answers whether the idea holds.`,
  },
  {
    id: "paid-creative",
    title: "The audience belongs in the ad",
    summary:
      "Writing what you know about the buyer into the creative, and growing spend without losing it.",
    version: "v1",
    for: ["MEDIA_BUYER.plan"],
    body: `- On Meta and TikTok the creative now finds the audience. Keep the targeting broad and put what you know into the ad: the situation, the words buyers use, who it is for. Stacking interests mostly shrinks the pool.
- The buyer's own words go in the first line. Meta shows about the first 125 characters of primary text before cutting it off, so the point goes up front.
- Retargeting is a second conversation. Someone who saw the ad and did not act needs the objection answered, not the same ad again.
- Count how many ads the budget can feed. An ad needs enough spend over its first two weeks to be judged; more ads than that and all of them starve, so fewer ads is the fix.
- Raise a winning budget by about a fifth at a time and wait a few days between steps. Bigger jumps tend to reset the platform's learning.
- Figures in these notes are starting points from practitioners, not facts about this account. Say so when you use one, and replace it once the account has its own numbers.`,
  },
];

const SKILLS_BY_ID: ReadonlyMap<string, AgentSkill> = new Map(
  AGENT_SKILLS.map((skill) => [skill.id, skill]),
);

/** The skill with this id, or undefined. */
export function agentSkill(id: string): AgentSkill | undefined {
  return SKILLS_BY_ID.get(id);
}

/** The skills one agent action carries, in catalogue order. */
export function skillsFor(agent: AgentName, action: string): AgentSkill[] {
  const key = `${agent}.${action}`;
  return AGENT_SKILLS.filter((skill) => skill.for.includes(key as AgentActionKey));
}

/** Every skill an agent carries across its actions, each once, in catalogue order. */
export function skillsForAgent(agent: AgentName): AgentSkill[] {
  return AGENT_SKILLS.filter((skill) => skill.for.some((key) => key.startsWith(`${agent}.`)));
}

/** The agent actions a skill reaches, in catalogue order. */
export function agentsForSkill(skill: AgentSkill): AgentName[] {
  const agents = skill.for.map((key) => key.split(".")[0] as AgentName);
  return [...new Set(agents)];
}

/* ─── The team's notes laid over the catalogue (roadmap item 6) ───────────────────────────────── */

/**
 * A craft note the team taught in the Team tab, as stored (TeamSkill): the current version of one
 * key. A key that matches a house note replaces that note; any other key is a new note.
 */
export interface TaughtSkill {
  /** The house note's id when it rewrites one; its own kebab-case key otherwise. */
  key: string;
  title: string;
  summary: string;
  body: string;
  /** The `${agent}.${action}` keys whose prompt carries it. */
  actions: readonly string[];
  version: number;
}

/** The version label of a taught note, as the Team screen shows it. */
export function taughtVersionLabel(version: number): string {
  return `team v${version}`;
}

/**
 * The catalogue the agents read: the house notes, each replaced by its taught version when the
 * team rewrote it, then the notes the team added, in catalogue then key order. Pure, so the API
 * and the tests build it the same way.
 */
export function mergeSkills(
  base: readonly AgentSkill[],
  taught: readonly TaughtSkill[],
): AgentSkill[] {
  const byKey = new Map<string, TaughtSkill>();
  for (const note of taught) {
    const current = byKey.get(note.key);
    if (!current || note.version > current.version) byKey.set(note.key, note);
  }
  const merged: AgentSkill[] = base.map((skill) => {
    const note = byKey.get(skill.id);
    if (!note) return skill;
    byKey.delete(skill.id);
    return {
      id: skill.id,
      title: note.title,
      summary: note.summary,
      version: taughtVersionLabel(note.version),
      for: note.actions as readonly AgentActionKey[],
      body: note.body,
    };
  });
  for (const note of [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key))) {
    merged.push({
      id: note.key,
      title: note.title,
      summary: note.summary,
      version: taughtVersionLabel(note.version),
      for: note.actions as readonly AgentActionKey[],
      body: note.body,
    });
  }
  return merged;
}

/** The skills one agent action carries, out of a given catalogue (skillsFor, for a merged one). */
export function skillsForAction(
  skills: readonly AgentSkill[],
  agent: AgentName,
  action: string,
): AgentSkill[] {
  const key = `${agent}.${action}`;
  return skills.filter((skill) => skill.for.includes(key as AgentActionKey));
}

/** Every action key an agent is registered for, in profile order. */
export function actionKeysOf(agent: AgentName): AgentActionKey[] {
  return AGENT_PROFILES[agent].actions.map((action) => action.key);
}

/** A kebab-case key for a new note, unique among `taken`. */
export function skillKeyFor(title: string, taken: ReadonlySet<string>): string {
  const base =
    title
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48)
      .replace(/-+$/g, "") || "note";
  const slug = /^[a-z]/.test(base) ? base : `note-${base}`;
  if (!taken.has(slug)) return slug;
  for (let n = 2; ; n += 1) {
    const candidate = `${slug}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
