import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const role = vi.hoisted(() => ({ canEdit: true }));
vi.mock("@/lib/useCurrentRole", () => ({ useCurrentRole: () => ({ canEdit: role.canEdit }) }));

import { EmptyAddTile } from "./EmptyAddTile";

describe("EmptyAddTile", () => {
  it("is a tappable button with the add text for people who can edit", () => {
    role.canEdit = true;
    const out = renderToStaticMarkup(
      <EmptyAddTile emptyText="No cards yet." buttonText="Add a card" />,
    );
    expect(out).toContain("<button");
    expect(out).toContain("Add a card");
    expect(out).toContain("No cards yet.");
  });

  it("is plain text, with no button and no mention of +, for view-only people", () => {
    role.canEdit = false;
    const out = renderToStaticMarkup(
      <EmptyAddTile emptyText="No cards yet." buttonText="Add a card" />,
    );
    expect(out).not.toContain("<button");
    expect(out).not.toContain("Add a card");
    expect(out).toContain("No cards yet.");
  });
});
