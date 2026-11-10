import { describe, expect, it } from "vitest";
import {
  directionLabel,
  directionsHeading,
  LOGO_RIGHTS_NOTE,
  madeForClient,
  logoBriefHref,
  logoBriefText,
  startingName,
} from "./logo-model";

describe("logo ideas' words", () => {
  it("calls a set's ideas directions, and says they are not a brand", () => {
    expect(directionLabel(0)).toBe("Direction 1");
    expect(directionsHeading(3)).toBe("Three directions");
    expect(directionsHeading(1)).toBe("One direction");
    expect(directionsHeading(2)).toBe("Directions");
    expect(LOGO_RIGHTS_NOTE).toBe(
      "Illustrative marks only. Final brand use needs a proper design and rights review.",
    );
  });

  it("takes one direction to the client's Brief as a filled-in request, naming the concept", () => {
    expect(logoBriefText(" Qahwa Co ", "A coffee cup that forms the letter Q ", 1)).toBe(
      "Take logo direction 2 for Qahwa Co further: “A coffee cup that forms the letter Q”. Keep the idea and suggest how to finish it: the lettering, the colours, and how it reads at a small size.",
    );
    const href = logoBriefHref("c 1", "Qahwa Co", "A cup", 0);
    const url = new URL(href, "https://enmo.test");
    expect(url.pathname).toBe("/brief");
    expect(url.searchParams.get("client")).toBe("c 1");
    expect(url.searchParams.get("text")).toBe(logoBriefText("Qahwa Co", "A cup", 0));
  });

  it("takes a set to a client's Brief only when the set was made for that client", () => {
    expect(madeForClient(" qahwa co ", "Qahwa Co")).toBe(true);
    expect(madeForClient("Layali Tea", "Qahwa Co")).toBe(false);
  });

  it("starts the form with the address's name, else the client's, until the person types", () => {
    expect(startingName(null, null, "Qahwa Co")).toBe("Qahwa Co");
    expect(startingName(null, "Layali Tea", "Qahwa Co")).toBe("Layali Tea");
    expect(startingName("", null, "Qahwa Co")).toBe("");
    expect(startingName("Bakery", null, "Qahwa Co")).toBe("Bakery");
    expect(startingName(null, null, null)).toBe("");
  });
});
