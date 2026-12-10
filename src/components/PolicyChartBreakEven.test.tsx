import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/advisorAccess", () => ({
  listAdvisorPolicyCharts: vi.fn(),
  getAdvisorPolicyChart: vi.fn(),
  upsertAdvisorPolicyChart: vi.fn(),
  deleteAdvisorPolicyChart: vi.fn(),
}));

import { BreakEvenNote } from "./PolicyChart";

const html = (props: Partial<Parameters<typeof BreakEvenNote>[0]>) =>
  renderToStaticMarkup(
    <BreakEvenNote
      breakEven={{ withCapital: null, payoutsOnly: null }}
      capitalUsed={false}
      paidAnything={true}
      receivedAnything={true}
      {...props}
    />,
  );

describe("BreakEvenNote", () => {
  it("says when capital plus payouts break even", () => {
    const out = html({ capitalUsed: true, breakEven: { withCapital: 33, payoutsOnly: null } });
    expect(out).toContain("Break-even at age 33");
    expect(out).toContain("capital available plus payouts received");
  });

  it("adds the payouts-alone age when it is later than the capital one", () => {
    const out = html({ capitalUsed: true, breakEven: { withCapital: 33, payoutsOnly: 62 } });
    expect(out).toContain("On payouts alone: age 62.");
  });

  it("does not repeat the payouts-alone line when both are the same age", () => {
    const out = html({ capitalUsed: true, breakEven: { withCapital: 62, payoutsOnly: 62 } });
    expect(out).not.toContain("On payouts alone");
  });

  it("says plainly when capital is entered but still not enough within the chart", () => {
    const out = html({ capitalUsed: true });
    expect(out).toContain("stay below the total paid in");
  });

  it("without capital: shows a positive break-even only, and never a new negative sentence", () => {
    expect(html({ breakEven: { withCapital: null, payoutsOnly: 60 } })).toContain(
      "Break-even at age 60: payouts received reach the total paid in.",
    );
    expect(html({})).toBe(""); // payouts never catch up: nothing is added to an old chart
  });

  it("shows nothing when nothing was paid in, or nothing comes back", () => {
    expect(html({ capitalUsed: true, paidAnything: false })).toBe("");
    expect(
      html({ receivedAnything: false, breakEven: { withCapital: null, payoutsOnly: 5 } }),
    ).toBe("");
  });
});
