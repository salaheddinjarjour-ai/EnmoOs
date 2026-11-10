import { defaultVisualStyle, validateAnswer, type AnswerInput } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { mockAnswer } from "../src/llm/mock/answer";
import { MANAGER_ANSWER_SYSTEM_PROMPT } from "../src/prompts/index";

function input(question: string, overrides: Partial<AnswerInput["brand"]> = {}): AnswerInput {
  return {
    question,
    thread: [],
    brand: {
      clientId: "c1",
      name: "Layla Bakery",
      timezone: "Africa/Cairo",
      brandVoice: "Warm and plain. Never salesy.",
      bannedWords: ["cheap"],
      visualStyle: defaultVisualStyle(),
      platforms: ["INSTAGRAM"],
      ...overrides,
    },
  };
}

describe("answering a question about a client", () => {
  it("tells the Manager to answer from the profile and never to guess", () => {
    expect(MANAGER_ANSWER_SYSTEM_PROMPT).toContain("Never fill a gap with a guess");
    expect(MANAGER_ANSWER_SYSTEM_PROMPT).toContain("You make and change nothing");
    expect(MANAGER_ANSWER_SYSTEM_PROMPT).not.toContain("${");
  });

  it("has a mock that keeps the contract, whatever is asked", () => {
    for (const question of [
      "What is their tone?",
      "Which colours do they use?",
      "What words should we avoid?",
      "Which platforms are they on?",
      "ما هي ألوان العميل؟",
    ]) {
      const asked = input(question);
      expect(validateAnswer(mockAnswer(asked), asked)).toEqual([]);
    }
  });

  it("has a mock that says so when the profile is empty, and adds nothing of its own", () => {
    const empty = input("What is their tone?", { brandVoice: "", bannedWords: [] });
    const answer = mockAnswer(empty);
    expect(answer.basis).toEqual([]);
    expect(answer.reply).toContain("no voice guide yet");
    expect(validateAnswer(answer, empty)).toEqual([]);
    const noWords = mockAnswer(input("What should we avoid?", { bannedWords: [] }));
    expect(noWords.basis).toEqual([]);
  });
});
