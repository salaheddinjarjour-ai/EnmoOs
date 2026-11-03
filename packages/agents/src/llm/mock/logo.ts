import type { LogoInput, LogoOutput } from "@enmo/shared";

/*
 * MockLlm's MANAGER.logo: three fixed shapes of idea around the name, so the suites run without a
 * key. The prompt's rules hold: the name character for character, one flat mark, no people.
 */

export function logoSubject(input: LogoInput): unknown {
  return [input.businessName, input.about, input.style];
}

export function mockLogo(input: LogoInput): LogoOutput {
  const name = input.businessName.trim();
  const style = input.style.trim() || "clean and simple";
  return {
    ideas: [
      {
        concept: `The first letter of ${name}, drawn as a bold shape`,
        prompt: `Flat logo for "${name}": one bold first letter as a mark, ${style}, plain background.`,
      },
      {
        concept: `A simple symbol of the work, with ${name} underneath`,
        prompt: `Flat logo for "${name}": one simple symbol of what the business does above the name, ${style}, plain background.`,
      },
      {
        concept: `${name} written out, with one clever detail`,
        prompt: `Flat wordmark logo for "${name}": the name set in one weight with one small clever detail, ${style}, plain background.`,
      },
    ],
  };
}

export function narrateLogo(input: LogoInput): string {
  return `Three ideas for ${input.businessName}: a letter, a symbol of the work and a wordmark.`;
}
