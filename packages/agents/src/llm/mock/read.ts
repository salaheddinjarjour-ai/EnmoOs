import {
  readByRules,
  type ImproveInput,
  type ImproveOutput,
  type ReadInput,
  type ReadOutput,
} from "@enmo/shared";

/*
 * MockLlm's MANAGER.read and MANAGER.improve, so the suites run without a key. Reading is the word
 * rules themselves, which is also what the app falls back on; improving tidies the spaces and asks
 * one fixed question. Neither adds a fact of its own.
 */

export function readSubject(input: ReadInput): unknown {
  return [input.message, input.chosen, input.changing, input.picture];
}

export function mockRead(input: ReadInput): ReadOutput {
  const reading = readByRules(input);
  return reading.intent === "image"
    ? { ...reading, understood: `A picture: ${input.message.trim()}`.slice(0, 200) }
    : reading;
}

export function narrateRead(input: ReadInput, output: object): string {
  return `Reading "${input.message}": ${(output as Partial<ReadOutput>).intent ?? "unclear"}.`;
}

export function improveSubject(input: ImproveInput): unknown {
  return [input.text, input.chosen];
}

export function mockImprove(input: ImproveInput): ImproveOutput {
  const said = input.text.replace(/[ \t]+/g, " ").trim();
  return { text: `Request: ${said}`.slice(0, 1500), missing: ["When should it go out?"] };
}

export function narrateImprove(input: ImproveInput): string {
  return `Making this clearer: "${input.text}".`;
}
