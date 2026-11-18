import { providerErrorCode, RULE_CODE, type Issue } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { MINUTE_MS } from "../../lib/clock";
import { diagnoseStop, type StepNow, type StopEvidence, type StopRun } from "./playbooks";

/* The playbooks: what a stopped step's records mean and whether Retry can work. */

const DESIGN = { agent: "VISUAL_DIRECTOR", action: "design" };
const BASE = "visual-director.design.v2";
const NOW_VERSION = `${BASE}.s1a2b3c4`;
const NOW = new Date("2026-11-15T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

function run(overrides: Partial<StopRun> = {}): StopRun {
  return {
    ...DESIGN,
    attempt: 1,
    outcome: "INVALID_OUTPUT",
    promptVersion: NOW_VERSION,
    issues: [],
    createdAt: ago(5 * MINUTE_MS),
    ...overrides,
  };
}

const step = (overrides: Partial<StepNow> = {}): StepNow => ({
  version: NOW_VERSION,
  base: BASE,
  ...overrides,
});

function evidence(overrides: Partial<StopEvidence> = {}): StopEvidence {
  return {
    task: { agent: "ADAPTER", action: "adapt" },
    reason: "INVALID_OUTPUT",
    runs: [],
    earlier: [],
    step: step(),
    providerAnsweredAt: null,
    providerFailedAt: null,
    stoppedAt: ago(5 * MINUTE_MS),
    now: NOW,
    ...overrides,
  };
}

const TOO_BRIEF: Issue = {
  path: "scenes[1].cards[0].endSec",
  code: RULE_CODE.designCardTooBrief,
  message: "The card stays 0.60s; it needs at least 1.05s to type and be read.",
};

/** Three attempts of one round, newest first. */
function round(issues: Issue[], promptVersion = NOW_VERSION): StopRun[] {
  return [3, 2, 1].map((attempt) => run({ attempt, issues, promptVersion }));
}

/** A provider error as the runner stores it: its words, and its status as a code. */
function providerError(status: number | null, words: string): Issue {
  return {
    path: "",
    message: `The model call failed: ${words}`,
    ...(status === null ? {} : { code: providerErrorCode(status) }),
  };
}

describe("a step whose rules changed since it stopped", () => {
  const OLD = "visual-director.design.v1.s1a2b3c4";

  it("is a maybe: this stop has not been tried on what the step runs on now", () => {
    // 13 November on today's code: attempts on the old rules, the rules since replaced.
    const found = diagnoseStop(evidence({ runs: round([TOO_BRIEF], OLD) }));
    expect(found).toMatchObject({
      playbook: "step.rules-changed",
      cause: "work",
      retry: "may_pass",
    });
    expect(found?.explanation).toContain("The motion design changed after it failed");
    expect(found?.explanation).toContain("a release changed its rules or instructions");
    expect(found?.explanation).toContain("has not been tried on what the step runs on now");
  });

  it("stays a maybe even after two rounds of the same failure: the step is not what failed", () => {
    const found = diagnoseStop(
      evidence({ runs: round([TOO_BRIEF], OLD), earlier: round([TOO_BRIEF], OLD) }),
    );
    expect(found).toMatchObject({ playbook: "step.rules-changed", retry: "may_pass" });
  });

  it("tells the team's notes changing from a release, and never promises on notes alone", () => {
    // Same registered prompt, another fingerprint: someone edited a note in the Team tab.
    const found = diagnoseStop(evidence({ runs: round([TOO_BRIEF], `${BASE}.sffffffff`) }));
    expect(found).toMatchObject({ playbook: "step.notes-changed", retry: "may_pass" });
    expect(found?.explanation).toContain("its craft notes changed");
  });

  it("does not claim a change when the step still runs on the version that failed", () => {
    expect(diagnoseStop(evidence({ runs: round([TOO_BRIEF]) }))?.playbook).toBe(
      "rules.same-failure",
    );
  });

  it("says nothing about versions for a step this build no longer has", () => {
    const found = diagnoseStop(evidence({ runs: round([TOO_BRIEF], OLD), step: null }));
    expect(found?.playbook).toBe("rules.same-failure");
  });
});

describe("only the round that stopped says why it stopped", () => {
  it("judges a retry that died on a bad request by that, not by the attempts before it", () => {
    // It stopped on its rules, a release changed them, a person retried, and the retry never
    // reached the model: the app built a request the step rejects.
    const found = diagnoseStop(
      evidence({
        reason: "INVALID_INPUT",
        runs: [],
        earlier: round([TOO_BRIEF], "visual-director.design.v1.s1a2b3c4"),
      }),
    );
    expect(found).toMatchObject({ playbook: "input.rejected", cause: "code", retry: "cannot" });
    expect(found?.explanation).toContain("Retry rebuilds the same request");
  });

  it("does not read an old provider error into a stop that made no attempt", () => {
    const found = diagnoseStop(
      evidence({
        reason: "NO_MASTERS",
        runs: [],
        earlier: [run({ outcome: "API_ERROR", issues: [providerError(529, "529 overloaded")] })],
      }),
    );
    expect(found?.playbook).toBe("variants.no-masters");
  });

  it("lets a hand-off the orchestrator named decide, whatever the round's attempts did", () => {
    const found = diagnoseStop(evidence({ reason: "STUCK", runs: round([TOO_BRIEF]) }));
    expect(found?.playbook).toBe("step.stalled");
  });

  it("counts earlier rounds only for how often it has failed the same way", () => {
    const found = diagnoseStop(evidence({ runs: round([TOO_BRIEF]), earlier: round([TOO_BRIEF]) }));
    expect(found).toMatchObject({
      playbook: "rules.same-failure-again",
      cause: "code",
      retry: "unlikely",
    });
    expect(found?.explanation).toContain("failed the same way 6 times over 2 rounds");
  });
});

describe("rules", () => {
  it("calls one round of the same broken rule a maybe, and quotes the rule", () => {
    const found = diagnoseStop(evidence({ runs: round([TOO_BRIEF]) }));
    expect(found).toMatchObject({ cause: "work", retry: "may_pass" });
    expect(found?.explanation).toContain("the same rule on all 3 attempts");
    expect(found?.explanation).toContain("The card stays 0.60s");
  });

  it("tells the same rule from a reworded one by its code, not its sentence", () => {
    const reworded: Issue = { ...TOO_BRIEF, message: "Keep the card on screen for longer." };
    const runs = [run({ attempt: 3, issues: [reworded] }), ...round([TOO_BRIEF]).slice(1)];
    expect(diagnoseStop(evidence({ runs }))?.playbook).toBe("rules.same-failure");
  });

  it("counts a rule about the whole answer as one rule (three answers that were not JSON)", () => {
    const notJson: Issue = { path: "", message: "The reply is not valid JSON." };
    expect(diagnoseStop(evidence({ runs: round([notJson]) }))?.playbook).toBe("rules.same-failure");
  });

  it("calls rules broken differently each time a maybe", () => {
    const other: Issue = { path: "endCard.headline", message: "The end card needs its headline." };
    const runs = [run({ attempt: 3, issues: [other] }), ...round([TOO_BRIEF]).slice(1)];
    expect(diagnoseStop(evidence({ runs }))).toMatchObject({
      playbook: "rules.broken",
      retry: "may_pass",
    });
  });
});

describe("the model provider", () => {
  const failed = (status: number | null, words: string) =>
    evidence({
      reason: "FAILED",
      runs: [run({ outcome: "API_ERROR", issues: [providerError(status, words)] })],
    });

  it("names the key when the provider refuses it, and says Retry cannot work", () => {
    // A wrong key throws on every attempt: the task ends FAILED, its attempts API_ERROR.
    expect(diagnoseStop(failed(401, '401 {"type":"error"}'))).toMatchObject({
      playbook: "provider.key-refused",
      cause: "setting",
      setting: "ANTHROPIC_API_KEY",
      retry: "cannot",
    });
  });

  it("names the model setting when the provider does not know the model", () => {
    expect(diagnoseStop(failed(404, "404 not_found_error"))).toMatchObject({
      playbook: "provider.model-unknown",
      setting: "ANTHROPIC_MODEL",
      retry: "cannot",
    });
  });

  it("calls a request the provider rejected unlikely, without guessing whose fault it is", () => {
    const found = diagnoseStop(failed(400, "400 Your credit balance is too low"));
    expect(found).toMatchObject({
      playbook: "provider.request-rejected",
      cause: "unknown",
      retry: "unlikely",
    });
    expect(found?.explanation).toContain("account");
  });

  it("reads the status from the code the runner set, never from the words", () => {
    // The same words without a code are an error nothing is known about.
    expect(diagnoseStop(failed(null, "401 looks like a status"))?.playbook).toBe(
      "provider.was-down",
    );
  });

  it("reads a stop from before codes were kept, escalated as a rejected request, as that", () => {
    // The runner escalates with API_ERROR only when the provider rejected the request itself.
    // Such a row from before this release has no code; it must not read as an outage that is
    // over just because other work has run since.
    const old = evidence({
      reason: "API_ERROR",
      runs: [run({ outcome: "API_ERROR", issues: [providerError(null, "prompt is too long")] })],
      providerAnsweredAt: NOW,
    });
    expect(diagnoseStop(old)).toMatchObject({
      playbook: "provider.request-rejected",
      retry: "unlikely",
    });
  });

  it("says should pass only once the provider has answered since", () => {
    const outage = failed(529, "529 overloaded_error");
    expect(diagnoseStop(outage)).toMatchObject({
      playbook: "provider.was-down",
      retry: "may_pass",
    });
    expect(diagnoseStop({ ...outage, providerAnsweredAt: ago(6 * MINUTE_MS) })).toMatchObject({
      playbook: "provider.was-down",
    });
    expect(diagnoseStop({ ...outage, providerAnsweredAt: ago(MINUTE_MS) })).toMatchObject({
      playbook: "provider.back",
      retry: "should_pass",
    });
  });

  it("says to wait while the provider failed within the last few minutes", () => {
    expect(
      diagnoseStop({ ...failed(529, "529"), providerFailedAt: ago(2 * MINUTE_MS) }),
    ).toMatchObject({
      playbook: "provider.down-now",
      retry: "may_pass",
    });
    expect(
      diagnoseStop({ ...failed(529, "529"), providerFailedAt: ago(30 * MINUTE_MS) }),
    ).toMatchObject({
      playbook: "provider.was-down",
    });
  });

  it("calls a refusal and a cut-off answer unlikely", () => {
    expect(
      diagnoseStop(evidence({ reason: "REFUSED", runs: [run({ outcome: "REFUSED" })] })),
    ).toMatchObject({ playbook: "model.refused", cause: "work", retry: "unlikely" });
    expect(
      diagnoseStop(evidence({ reason: "TRUNCATED", runs: [run({ outcome: "TRUNCATED" })] })),
    ).toMatchObject({ playbook: "model.cut-off", cause: "code", retry: "unlikely" });
  });
});

describe("hand-offs the orchestrator names", () => {
  it("never promises after a stall, whatever has run since", () => {
    // Two stalls in a row are not a one-off, and work running elsewhere says little about it.
    expect(diagnoseStop(evidence({ reason: "STUCK" }))).toMatchObject({
      playbook: "step.stalled",
      cause: "work",
      retry: "may_pass",
    });
    expect(
      diagnoseStop(evidence({ reason: "STUCK", providerAnsweredAt: ago(MINUTE_MS) })),
    ).toMatchObject({ playbook: "step.stalled", retry: "may_pass" });
  });

  it("says what Retry repeats for a stopped visuals step", () => {
    const found = diagnoseStop(
      evidence({ task: { agent: "VISUAL_DIRECTOR", action: "direct" }, reason: "WEAK_TAKES" }),
    );
    expect(found).toMatchObject({ playbook: "visuals.weak-takes", retry: "may_pass" });
    expect(found?.retryNote).toContain("every shot of this post made again");
  });

  it("calls a job that ended in an error unknown, whatever the error was", () => {
    // FAILED also covers stops like "has no copy to adapt": the step's own message says which.
    expect(diagnoseStop(evidence({ reason: "FAILED" }))).toMatchObject({
      playbook: "step.job-failed",
      cause: "unknown",
      retry: "may_pass",
    });
  });

  it("has no playbook for a failure it does not know", () => {
    expect(diagnoseStop(evidence({ reason: "SOMETHING_NEW" }))).toBeNull();
    expect(diagnoseStop(evidence({ reason: null }))).toBeNull();
  });

  it("never repeats the verdict in the explanation", () => {
    const all = [
      evidence({ reason: "STUCK" }),
      evidence({ reason: "INVALID_INPUT" }),
      evidence({
        runs: round([TOO_BRIEF], "visual-director.design.v1.s1"),
      }),
      evidence({
        reason: "FAILED",
        runs: [run({ outcome: "API_ERROR" })],
        providerAnsweredAt: NOW,
      }),
    ];
    for (const one of all) {
      expect(diagnoseStop(one)?.explanation).not.toMatch(
        /Retry (should pass|may pass|cannot work|is unlikely to pass)/,
      );
    }
  });
});
