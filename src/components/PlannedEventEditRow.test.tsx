import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { PlannedEventEditRow } from "@/components/PlannedEventEditRow";

describe("PlannedEventEditRow", () => {
  const event = {
    id: "e1",
    label: "University fees",
    year: 2031,
    amount: 40000,
    type: "outflow" as const,
  };

  it("opens filled in with what is saved, so nothing has to be retyped", () => {
    const out = renderToStaticMarkup(
      <PlannedEventEditRow
        event={event}
        currency="SGD"
        onCancel={() => {}}
        onSave={async () => {}}
      />,
    );
    expect(out).toContain('value="University fees"');
    expect(out).toContain('value="2031"');
    expect(out).toContain('value="40000"');
    expect(out).toContain("Cancel");
  });

  it("keeps Save greyed out until something is changed", () => {
    const out = renderToStaticMarkup(
      <PlannedEventEditRow
        event={event}
        currency="SGD"
        onCancel={() => {}}
        onSave={async () => {}}
      />,
    );
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/);
  });
});
