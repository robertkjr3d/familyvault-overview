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
      capitalGuaranteed={false}
      paidAnything={true}
      receivedAnything={true}
      {...props}
    />,
  );

describe("BreakEvenNote", () => {
  it("says when capital plus payouts break even", () => {
    const out = html({ capitalUsed: true, breakEven: { withCapital: 33, payoutsOnly: null } });
    expect(out).toContain("Break-even at about age 33");
    expect(out).toContain("Based on illustrated cash value (not guaranteed).");
  });

  it("says guaranteed only when every cash value is ticked guaranteed", () => {
    const out = html({
      capitalUsed: true,
      capitalGuaranteed: true,
      breakEven: { withCapital: 33, payoutsOnly: null },
    });
    expect(out).toContain("Based on guaranteed cash value.");
    expect(out).not.toContain("illustrated cash value");
  });

  it("always carries the plain warning under a cash value chart, and never calls it capital", () => {
    const out = html({ capitalUsed: true, breakEven: { withCapital: 33, payoutsOnly: null } });
    expect(out).toContain("Surrendering early may return less than you paid");
    expect(out).toContain("official source");
    expect(out.toLowerCase()).not.toContain("capital");
  });

  it("adds the payouts-alone age when it is later than the capital one", () => {
    const out = html({ capitalUsed: true, breakEven: { withCapital: 33, payoutsOnly: 62 } });
    expect(out).toContain("On payouts alone: about age 62.");
  });

  it("does not repeat the payouts-alone line when both are the same age", () => {
    const out = html({ capitalUsed: true, breakEven: { withCapital: 62, payoutsOnly: 62 } });
    expect(out).not.toContain("On payouts alone");
  });

  it("says plainly when capital is entered but still not enough within the chart", () => {
    const out = html({ capitalUsed: true });
    expect(out).toContain("Break-even not reached within this chart");
    expect(out.toLowerCase()).not.toContain("capital");
  });

  it("without capital: shows a positive break-even only, and never a new negative sentence", () => {
    expect(html({ breakEven: { withCapital: null, payoutsOnly: 60 } })).toContain(
      "Payouts catch up with the total paid in at about age 60.",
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
