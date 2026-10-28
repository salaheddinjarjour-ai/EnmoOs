import type { ClientListItem } from "@enmo/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { labCount } from "@/components/lab/lab-model";
import { ClientRail } from "./ClientRail";

/*
 * The client column's numbers (live review item 25): in the Lab, Barada Pack showed 0 beside its
 * name with 20 files on its Footage shelf, because the column counted posts.
 */

const barada = {
  id: "client-1",
  name: "Barada Pack",
  counts: { socialAccounts: 0, campaigns: 0, posts: 0, takes: 0, uploads: 20 },
} as ClientListItem;

const rail = (props: Partial<Parameters<typeof ClientRail>[0]>) =>
  renderToStaticMarkup(
    createElement(ClientRail, {
      clients: [barada],
      loading: false,
      picked: null,
      onPick: () => {},
      ...props,
    }),
  );

describe("ClientRail", () => {
  it("counts what the Lab holds for each client, named on hover", () => {
    const html = rail({ countOf: (client) => labCount(client.counts) });
    expect(html).toContain('title="0 takes and 20 files on the Footage shelf">20</span>');
  });

  it("shows no number on a screen with nothing to count", () => {
    expect(rail({})).not.toMatch(/tabular-nums/);
  });
});
