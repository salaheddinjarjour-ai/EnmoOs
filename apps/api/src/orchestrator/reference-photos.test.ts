import type { Shot, VisualDirectInput, VisualDirectOutput } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { withPhotoNames } from "./reference-photos";

// Three files uploaded in one go: their ids share a start and most of an end.
const ROLLS = "cmx4go6k2000v28l4r9jsp9oh";
const CLEAR = "cmx4go6j0000u28l4hhbtq9xh";
const BOX = "cmx4go6ht000t28l4cn4lrz17";

const shot = (shotId: string, referenceIds: string[]) => ({ shotId, referenceIds }) as Shot;

const input = (previousShots: Shot[] | null = null) =>
  ({
    references: [
      { id: ROLLS, label: "Rolls in four finishes" },
      { id: CLEAR, label: "Clear roll" },
      { id: BOX, label: "Hinged clamshell box" },
    ],
    previousShots,
  }) as VisualDirectInput;

describe("withPhotoNames", () => {
  it("offers the photos by short names, with what each shows", () => {
    expect(withPhotoNames(input()).input.references).toEqual([
      { id: "photo1", label: "Rolls in four finishes" },
      { id: "photo2", label: "Clear roll" },
      { id: "photo3", label: "Hinged clamshell box" },
    ]);
    expect(withPhotoNames(input()).input.previousShots).toBeNull();
  });

  it("gives the shots it returns the photos' own ids back", () => {
    const output = {
      shots: [shot("s1", ["photo3", "photo1"]), shot("s2", [])],
    } as VisualDirectOutput;
    expect(withPhotoNames(input()).restore(output).shots).toEqual([
      shot("s1", [BOX, ROLLS]),
      shot("s2", []),
    ]);
  });

  it("names them in the earlier shots too, and drops a photo no longer on file", () => {
    const earlier = [shot("s1", [CLEAR, "a-photo-since-removed"]), shot("s2", [BOX])];
    const given = input(earlier);
    expect(withPhotoNames(given).input.previousShots).toEqual([
      shot("s1", ["photo2"]),
      shot("s2", ["photo3"]),
    ]);
    // What is stored on the task stays as it was.
    expect(given.previousShots).toEqual([
      shot("s1", [CLEAR, "a-photo-since-removed"]),
      shot("s2", [BOX]),
    ]);
    expect(given.references[0]!.id).toBe(ROLLS);
  });
});
