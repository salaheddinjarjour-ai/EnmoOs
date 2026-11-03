import type { FeedbackTarget, SteerInput, SteerOutput } from "@enmo/shared";

/*
 * MockLlm's MANAGER.steer: the prompt's rules made mechanical, so the suites run without a key. A
 * message with a change word changes the posts it names, or the only post; anything else is
 * answered with where the posts stand.
 */

const CHANGE_WORDS =
  /\b(change|make|shorter|longer|rewrite|replace|remove|add|fix|use|swap|brighter|darker|instead)\b/i;
const VISUAL_WORDS = /\b(image|visual|photo|picture|shot|video|colou?r|brighter|darker)\b/i;

export function steerSubject(input: SteerInput): unknown {
  return [input.message, input.posts.map((post) => [post.ref, post.state])];
}

export function mockSteer(input: SteerInput): SteerOutput {
  if (!CHANGE_WORDS.test(input.message)) {
    const inReview = input.posts.filter((post) => post.state === "waiting for approval").length;
    return {
      reply: `${inReview} of ${input.posts.length} posts are waiting for approval.`,
      changes: [],
    };
  }
  const named = input.posts.filter((post) =>
    new RegExp(`\\b${post.ref}\\b`, "i").test(input.message),
  );
  const posts = named.length > 0 || input.posts.length !== 1 ? named : input.posts;
  if (posts.length === 0) {
    return { reply: "Which post should change? Name it, like p1.", changes: [] };
  }
  const target: FeedbackTarget = VISUAL_WORDS.test(input.message) ? "VISUAL" : "COPY";
  return {
    reply: "",
    changes: posts.map((post) => ({ postRef: post.ref, target, feedback: input.message })),
  };
}

export function narrateSteer(input: SteerInput, output: object): string {
  const changes = (output as Partial<SteerOutput>).changes ?? [];
  return changes.length === 0
    ? `Reading "${input.message}": nothing here changes a post.`
    : `Reading "${input.message}": it changes ${changes.map((change) => change.postRef).join(", ")}.`;
}
