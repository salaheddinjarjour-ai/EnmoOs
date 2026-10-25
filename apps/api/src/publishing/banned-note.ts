import type { BannedWordHit, Platform } from "@enmo/shared";
import { PLATFORM_LABEL } from "@enmo/shared";

/*
 * The note the Copywriter gets when a publish is held back for the client's banned words: written
 * for a person who reads the thread (and for the real Copywriter), not as JSON paths. It names
 * each banned word and where in the post it was used.
 */

/** "the caption", "scene 2's voiceover", "slide 1's headline", "the Instagram caption" … */
export function describeCopyField(path: string, platforms: readonly Platform[] = []): string {
  const scene = /^script\.scenes\[(\d+)\]\.(voiceover|overlayText|visualNote)$/.exec(path);
  if (scene) {
    const part = {
      voiceover: "voiceover",
      overlayText: "on-screen text",
      visualNote: "visual note",
    }[scene[2] as "voiceover" | "overlayText" | "visualNote"];
    return `scene ${Number(scene[1]) + 1}'s ${part}`;
  }
  const slide = /^slides\[(\d+)\]\.(headline|body)$/.exec(path);
  if (slide) return `slide ${Number(slide[1]) + 1}'s ${slide[2]}`;
  const platform = /^platformCaptions\[(\d+)\]\.caption$/.exec(path);
  if (platform) {
    const name = platforms[Number(platform[1])];
    return name
      ? `the ${PLATFORM_LABEL[name]} caption`
      : `platform caption ${Number(platform[1]) + 1}`;
  }
  const hashtag = /^hashtags\[(\d+)\]$/.exec(path);
  if (hashtag) return `hashtag ${Number(hashtag[1]) + 1}`;
  switch (path) {
    case "caption":
      return "the caption";
    case "script.hookText":
      return "the hook";
    case "onScreenText":
      return "the on-screen text";
    case "cta":
      return "the call to action";
    case "altText":
      return "the alt text";
    case "":
      return "the copy";
    default:
      return path;
  }
}

/** "the caption and scene 1's voiceover" */
function joinPlaces(places: readonly string[]): string {
  if (places.length <= 1) return places[0] ?? "the copy";
  return `${places.slice(0, -1).join(", ")} and ${places[places.length - 1]}`;
}

/**
 * The revision note for a set of banned-word hits. One word: `The client has banned "regulars",
 * and the post uses it in the caption and scene 1's voiceover. Rewrite those without it.` Several
 * words: one clause per word. Empty when there are no hits (the caller has nothing to say).
 */
export function bannedWordsNote(
  hits: readonly BannedWordHit[],
  platforms: readonly Platform[] = [],
): string {
  const byTerm = new Map<string, string[]>();
  for (const hit of hits) {
    const places = byTerm.get(hit.term) ?? [];
    const place = describeCopyField(hit.path, platforms);
    if (!places.includes(place)) places.push(place);
    byTerm.set(hit.term, places);
  }
  const terms = [...byTerm.keys()];
  if (terms.length === 0) return "";
  if (terms.length === 1) {
    const [term] = terms;
    return `The client has banned "${term}", and the post uses it in ${joinPlaces(byTerm.get(term!)!)}. Rewrite ${byTerm.get(term!)!.length === 1 ? "that" : "those"} without it; the whole post is checked again before it goes out.`;
  }
  const clauses = terms.map((term) => `"${term}" is used in ${joinPlaces(byTerm.get(term)!)}`);
  return `The client has banned ${joinPlaces(terms.map((term) => `"${term}"`))}: ${clauses.join("; ")}. Rewrite those without them; the whole post is checked again before it goes out.`;
}
