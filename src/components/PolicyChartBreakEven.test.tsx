import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/advisorAccess", () => ({
  listAdvisorPolicyCharts: vi.fn(),
  getAdvisorPolicyChart: vi.fn(),
  upsertAdvisorPolicyChart: vi.fn(),
  deleteAdvisorPolicyChart: vi.fn(),
}));

import { BreakEvenNote, ChartTooltip } from "./PolicyChart";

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

describe("ChartTooltip: average return per year", () => {
  const base = {
    age: 92,
    in: 0,
    out: 4246,
    cumulativeIn: 330000,
    cumulativeOut: 233530,
    capital: 330000,
    totalValue: 563530,
  };
  const html = (row: Record<string, number | null>, capitalUsed = true) =>
    renderToStaticMarkup(
      <ChartTooltip
        active
        capitalUsed={capitalUsed}
        payload={[{ payload: row as Record<string, number> }]}
      />,
    );

  it("shows the return under the bold total when there is one", () => {
    const out = html({ ...base, annualReturn: 0.0122469665 });
    expect(out).toContain("Average return per year (IRR)");
    expect(out).toContain("1.2%");
    expect(out.indexOf("Total if surrendered")).toBeLessThan(out.indexOf("Average return"));
  });

  it("shows nothing for the return before break-even (no rate available)", () => {
    expect(html({ ...base, annualReturn: null })).not.toContain("Average return");
    expect(html({ ...base, annualReturn: Number.NaN })).not.toContain("Average return");
  });

  it("shows 0.0% exactly at break-even", () => {
    expect(html({ ...base, annualReturn: 0 })).toContain("0.0%");
  });

  it("shows no cash value block, and no return, when no cash value was entered", () => {
    const out = html({ ...base, annualReturn: 0.05 }, false);
    expect(out).not.toContain("Total if surrendered");
    expect(out).not.toContain("Average return");
  });
});
