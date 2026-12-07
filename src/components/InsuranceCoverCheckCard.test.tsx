import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { computeCoverCheck, type CoverMember, type CoverPolicy } from "@/lib/coverCheck";
import { InsuranceCoverCheckCard } from "./InsuranceCoverCheckCard";

// The router's Link needs a router context; a plain anchor is enough to test
// what the card says.
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, className }: { to: string; children: unknown; className?: string }) => (
    <a href={to} className={className}>
      {children as never}
    </a>
  ),
}));

const YEAR = 2026;
function html(members: CoverMember[], policies: CoverPolicy[]) {
  const result = computeCoverCheck({ members, policies, fx: null, currentYear: YEAR });
  return renderToStaticMarkup(<InsuranceCoverCheckCard result={result} fx={null} />);
}

describe("InsuranceCoverCheckCard", () => {
  it("shows both bars, the figures and the guide for each person", () => {
    const out = html(
      [{ id: "dan", name: "Daniel", emoji: "👨", birth_year: 1984, monthly_income: 8000 }],
      [
        { member_id: "dan", category: "Life", sum_assured: 500000 },
        { member_id: "dan", category: "Critical Illness", sum_assured: 200000 },
      ],
    );
    expect(out).toContain("Insurance Cover Check");
    expect(out).toContain("👨 Daniel");
    expect(out).toContain("Death &amp; TPD");
    expect(out).toContain("Critical illness");
    expect(out).toContain("Below guide · 57%");
    expect(out).toContain("Below guide · 52%");
    expect(out).toContain("500,000");
    expect(out).toContain("864,000");
    expect(out).toContain("384,000");
    expect(out).toContain("9 × yearly income");
    expect(out).toContain("Estimate only, not advice");
  });

  it("shows 'No cover recorded' with no percentage when there is no cover", () => {
    const out = html([{ id: "a", name: "Amy", birth_year: 1990, monthly_income: 4000 }], []);
    expect(out).toContain("No cover recorded");
    expect(out).not.toContain("No cover recorded ·");
  });

  it("shows 'Meets guide' and caps the bar width at 100%", () => {
    const out = html(
      [{ id: "a", name: "Amy", birth_year: 1990, monthly_income: 1000 }],
      [{ member_id: "a", category: "Life", sum_assured: 5000000 }],
    );
    expect(out).toContain("Meets guide");
    expect(out).toContain("width:100%");
    const widths = [...out.matchAll(/width:([\d.]+)%/g)].map((m) => Number(m[1]));
    expect(widths.length).toBeGreaterThan(0);
    expect(Math.max(...widths)).toBeLessThanOrEqual(100);
    // A huge cover shows just "Meets guide", never an absurd percentage.
    expect(out).not.toMatch(/Meets guide ·/);
  });

  it("asks for income when nobody has one, and names who needs it", () => {
    const out = html(
      [{ id: "a", name: "Amy", birth_year: 1990 }],
      [{ member_id: "a", category: "Life", sum_assured: 100000 }],
    );
    expect(out).toContain("Add each person");
    expect(out).toContain('href="/members"');
    expect(out).toContain("Needed for: Amy");
    expect(out).not.toContain("Death &amp; TPD");
  });

  it("explains skipped people and uncounted policies", () => {
    const out = html(
      [
        { id: "a", name: "Amy", birth_year: 1990, monthly_income: 4000 },
        { id: "g", name: "Grandpa", birth_year: 1950, monthly_income: 1000 },
        { id: "b", name: "Ben", birth_year: 1990 },
      ],
      [
        { member_id: "b", category: "Life", sum_assured: 100000 },
        { member_id: null, category: "Life", sum_assured: 100000 },
        { member_id: "a", category: "Life", sum_assured: 0 },
        { member_id: "a", category: "Life", sum_assured: 100000, currency: "EUR" },
      ],
    );
    expect(out).toContain("Add monthly income in Members to include Ben");
    expect(out).toContain("Grandpa: guide not shown (65 and over)");
    expect(out).toContain("1 policy is not linked to a person");
    expect(out).toContain("1 policy is missing a sum assured");
    expect(out).toContain("1 foreign-currency policy is not counted");
  });

  it("never prints NaN, undefined or null", () => {
    const out = html(
      [
        { id: "a", name: "Amy", birth_year: null, monthly_income: "5000" },
        { id: "b", name: "Ben", monthly_income: undefined },
      ],
      [{ member_id: "a", category: "Life", sum_assured: "abc" }],
    );
    expect(out).not.toMatch(/NaN|undefined|null/);
  });
});
