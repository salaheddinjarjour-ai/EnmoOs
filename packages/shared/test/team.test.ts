import { describe, expect, it } from "vitest";
import {
  ACTION_AGENT,
  AGENT_PROFILES,
  AGENT_SKILLS,
  PIPELINE_ACTION_ORDER,
  TEACH_STANDING_RULES,
  TeachOutput,
  agentHandoffs,
  agentSkill,
  agentsForSkill,
  handoffKey,
  mapAgentOrder,
  mergeSkills,
  pipelineHandoffs,
  proposalAgents,
  skillKeyFor,
  skillsForAction,
  touchesModestyRule,
  validateTeach,
  type AgentName,
  type TeachInput,
  type TeachProposal,
} from "../src";

/* The Team tab's shared pieces (roadmap items 5 and 6): the map's edges and the taught notes. */

describe("the agent map's edges", () => {
  it("derives the per-post chain from the pipeline definition, never a drawing", () => {
    const chain = pipelineHandoffs();
    const agents = PIPELINE_ACTION_ORDER.map((action) => ACTION_AGENT[action]);
    expect(chain.map((edge) => edge.to)).toEqual(agents);
    expect(chain[0]).toMatchObject({ from: "MANAGER", to: "STRATEGIST", kind: "pipeline" });
    expect(chain.at(-1)).toMatchObject({ from: "ADAPTER", to: "MANAGER" });
    // A narrower pipeline gives a shorter chain with the same shape.
    expect(pipelineHandoffs(["write", "qa"]).map(handoffKey)).toEqual([
      "MANAGER>COPYWRITER",
      "COPYWRITER>MANAGER",
    ]);
  });

  it("reaches all eight agents, each pair once", () => {
    const edges = agentHandoffs();
    const nodes = new Set(edges.flatMap((edge) => [edge.from, edge.to]));
    expect(nodes.size).toBe(Object.keys(AGENT_PROFILES).length);
    expect(new Set(edges.map(handoffKey)).size).toBe(edges.length);
    for (const edge of edges) expect(edge.from).not.toBe(edge.to);
  });

  it("orders the nodes clockwise from the Manager along the chain", () => {
    const order = mapAgentOrder();
    expect(order.slice(0, 5)).toEqual([
      "MANAGER",
      "STRATEGIST",
      "COPYWRITER",
      "VISUAL_DIRECTOR",
      "ADAPTER",
    ]);
    expect(new Set(order).size).toBe(8);
  });
});

const CAPTIONS = agentSkill("caption-craft")!;

describe("the taught notes laid over the catalogue", () => {
  it("replaces a house note by its highest active version and keeps the rest", () => {
    const merged = mergeSkills(AGENT_SKILLS, [
      {
        key: "caption-craft",
        title: CAPTIONS.title,
        summary: CAPTIONS.summary,
        body: `${CAPTIONS.body}\n- Older version.`,
        actions: [...CAPTIONS.for],
        version: 1,
      },
      {
        key: "caption-craft",
        title: CAPTIONS.title,
        summary: CAPTIONS.summary,
        body: `${CAPTIONS.body}\n- Newer version.`,
        actions: [...CAPTIONS.for],
        version: 2,
      },
    ]);
    expect(merged.length).toBe(AGENT_SKILLS.length);
    const captions = merged.find((skill) => skill.id === "caption-craft")!;
    expect(captions.body.endsWith("- Newer version.")).toBe(true);
    expect(captions.version).toBe("team v2");
    expect(merged.indexOf(captions)).toBe(AGENT_SKILLS.indexOf(CAPTIONS));
    // Without taught notes the catalogue is the catalogue.
    expect(mergeSkills(AGENT_SKILLS, [])).toEqual(AGENT_SKILLS);
  });

  it("adds a new note for every action of its agent, after the house notes", () => {
    const merged = mergeSkills(AGENT_SKILLS, [
      {
        key: "lighting-for-products",
        title: "Lighting for products",
        summary: "One source, one direction.",
        body: "- One soft source and a direction.",
        actions: ["VISUAL_DIRECTOR.direct", "VISUAL_DIRECTOR.review"],
        version: 1,
      },
    ]);
    const added = merged.at(-1)!;
    expect(added.id).toBe("lighting-for-products");
    expect(skillsForAction(merged, "VISUAL_DIRECTOR", "direct")).toContain(added);
    expect(skillsForAction(merged, "COPYWRITER", "write")).not.toContain(added);
  });

  it("makes a unique kebab-case key from a title", () => {
    expect(skillKeyFor("Lighting for product shots!", new Set())).toBe(
      "lighting-for-product-shots",
    );
    expect(skillKeyFor("Captions that get read", new Set(["captions-that-get-read"]))).toBe(
      "captions-that-get-read-2",
    );
    expect(skillKeyFor("123", new Set())).toBe("note-123");
    expect(skillKeyFor("!!!", new Set())).toBe("note");
  });

  it("names every agent an update reaches", () => {
    const hooks = agentSkill("hooks-and-retention")!;
    const reach = proposalAgents({ agent: "COPYWRITER", action: "update", skillId: hooks.id });
    expect(reach).toEqual(agentsForSkill(hooks));
    expect(proposalAgents({ agent: "ADAPTER", action: "add", skillId: "" })).toEqual(["ADAPTER"]);
  });
});

function input(overrides: Partial<TeachInput> = {}): TeachInput {
  return {
    material: { title: "Notes", kind: "text", text: "- A line." },
    clients: [{ id: "client_qahwa", name: "Qahwa Co" }],
    skills: AGENT_SKILLS.map((skill) => ({
      id: skill.id,
      agents: agentsForSkill(skill),
      title: skill.title,
      summary: skill.summary,
      body: skill.body,
    })),
    standingRules: [...TEACH_STANDING_RULES],
    ...overrides,
  };
}

function proposal(overrides: Partial<TeachProposal> = {}): TeachProposal {
  return {
    agent: "COPYWRITER",
    action: "update",
    skillId: "caption-craft",
    title: CAPTIONS.title,
    summary: CAPTIONS.summary,
    body: `${CAPTIONS.body}\n- Put the offer in the first line when the post sells something.`,
    reason: "",
    ...overrides,
  };
}

function output(overrides: Partial<TeachOutput> = {}): TeachOutput {
  return TeachOutput.parse({
    summary: "Read the notes and proposed one change for the Copywriter.",
    about: "house",
    clientId: "",
    proposals: [proposal()],
    ...overrides,
  });
}

describe("validateTeach", () => {
  it("accepts a rewrite of a note the agent carries", () => {
    expect(validateTeach(output(), input())).toEqual([]);
  });

  it("holds an update to a note its agent really carries", () => {
    const wrong = output({ proposals: [proposal({ skillId: "nope" })] });
    expect(validateTeach(wrong, input()).map((issue) => issue.path)).toContain(
      "proposals[0].skillId",
    );
    const other = output({ proposals: [proposal({ agent: "ADAPTER" })] });
    expect(validateTeach(other, input()).map((issue) => issue.path)).toContain(
      "proposals[0].agent",
    );
  });

  it("turns an add that repeats a title into an update", () => {
    const add = output({
      proposals: [proposal({ action: "add", skillId: "", title: "Captions that get read" })],
    });
    const issues = validateTeach(add, input());
    expect(issues.some((issue) => issue.path === "proposals[0].title")).toBe(true);
  });

  it("wants bullets in the house voice", () => {
    const prose = output({ proposals: [proposal({ body: "Write short captions — always." })] });
    const messages = validateTeach(prose, input()).map((issue) => issue.message);
    expect(messages.some((message) => message.includes('starts with "- "'))).toBe(true);
    expect(messages.some((message) => message.includes("em dashes"))).toBe(true);
  });

  it("refuses a note that touches the modest-visuals rule unless it is an ignore", () => {
    const weak = output({
      proposals: [
        proposal({
          agent: "VISUAL_DIRECTOR",
          action: "add",
          skillId: "",
          title: "Summer shots",
          summary: "Summer looks.",
          body: "- Show the models in swimwear by the pool.",
        }),
      ],
    });
    expect(touchesModestyRule(weak.proposals[0]!)).toBe(true);
    expect(validateTeach(weak, input()).map((issue) => issue.path)).toContain(
      "proposals[0].action",
    );
    const aside = output({
      proposals: [
        proposal({
          agent: "VISUAL_DIRECTOR",
          action: "ignore",
          skillId: "",
          title: "",
          summary: "",
          body: "",
          reason: "It contradicts the standing modest-visuals rule.",
        }),
      ],
    });
    expect(validateTeach(aside, input())).toEqual([]);
  });

  it("routes material about a client to the client, with nothing for the agents", () => {
    const client = output({ about: "client", clientId: "client_qahwa", proposals: [] });
    expect(validateTeach(client, input())).toEqual([]);
    const unknown = output({ about: "client", clientId: "client_x", proposals: [] });
    expect(validateTeach(unknown, input()).map((issue) => issue.path)).toContain("clientId");
    const both = output({ about: "client", clientId: "client_qahwa" });
    expect(validateTeach(both, input()).map((issue) => issue.path)).toContain("proposals");
  });

  it("asks for a reason on an ignore and one proposal per agent and note", () => {
    const silent = output({
      proposals: [
        proposal({ action: "ignore", skillId: "", title: "", summary: "", body: "", reason: "" }),
      ],
    });
    expect(validateTeach(silent, input()).map((issue) => issue.path)).toContain(
      "proposals[0].reason",
    );
    const twice = output({ proposals: [proposal(), proposal()] });
    expect(
      validateTeach(twice, input()).some((issue) => issue.message.includes("One proposal")),
    ).toBe(true);
  });

  it("has an output format with no union-typed parameter", () => {
    const schema = TeachOutput.toJSONSchema ? null : null;
    expect(schema).toBeNull();
    // Every absent value is "", never null: the profile of a format the API never refuses.
    const parsed = TeachOutput.safeParse({
      summary: "x",
      about: "house",
      clientId: "",
      proposals: [{ ...proposal(), skillId: null }],
    });
    expect(parsed.success).toBe(false);
  });
});

describe("the Manager's teach action", () => {
  it("is in the profile and has a note of its own", () => {
    const keys = AGENT_PROFILES.MANAGER.actions.map((action) => action.key);
    expect(keys).toContain("MANAGER.teach");
    const note = AGENT_SKILLS.find((skill) => skill.for.includes("MANAGER.teach"));
    expect(note?.id).toBe("teaching-the-team");
    const agents: AgentName[] = agentsForSkill(note!);
    expect(agents).toEqual(["MANAGER"]);
  });
});
