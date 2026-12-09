import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The toggle only reads the server functions when its panel is open, so they
// are stubbed out here.
vi.mock("@/lib/advisorAccess", () => ({
  listAdvisorPolicyCharts: vi.fn(),
  getAdvisorPolicyChart: vi.fn(),
  upsertAdvisorPolicyChart: vi.fn(),
  deleteAdvisorPolicyChart: vi.fn(),
}));

import { PolicyChartToggle } from "./PolicyChart";

function html(charts: { id: string; recordId: string }[] | undefined, shown: string[]) {
  return renderToStaticMarkup(
    <PolicyChartToggle
      recordId="rec1"
      recordCategory="insurance"
      householdId="h1"
      memberId="m1"
      charts={charts as never}
      displayedIds={new Set(shown)}
      setDisplayedIds={() => {}}
    />,
  );
}

describe("PolicyChartToggle (closed)", () => {
  it("looks like a real button: bordered, with an icon and a chevron, and says it is collapsed", () => {
    const out = html(undefined, []);
    expect(out).toContain("<button");
    expect(out).toContain("Policy chart");
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain("border-primary/40");
    expect(out).toContain("<svg");
    // The editor panel (and its Close button) only exist when open.
    expect(out).not.toContain("Close");
  });

  it("still shows the chart count and the displayed marker", () => {
    expect(html([{ id: "c1", recordId: "rec1" }], [])).toContain("Policy chart (1)");
    expect(html([{ id: "c1", recordId: "rec1" }], ["c1"])).toContain(
      "Policy chart (1) · Displayed",
    );
  });

  it("ignores a chart that belongs to another record", () => {
    const out = html([{ id: "c9", recordId: "other" }], ["c9"]);
    expect(out).not.toContain("(1)");
  });
});
