import { describe, it, expect } from "vitest";
import {
  expandPhasesToYearlyBars,
  buildDefaultPhases,
  withCumulative,
  hasCapital,
  capitalAtAge,
  allCapitalGuaranteed,
  withCapital,
  findBreakEvenAge,
  computeBreakEven,
  type ChartPhase,
} from "./policyChartMath";

describe("expandPhasesToYearlyBars", () => {
  it("returns [] for no phases", () => {
    expect(expandPhasesToYearlyBars([])).toEqual([]);
  });

  it("expands a simple 3-year annual premium phase into 3 bars", () => {
    const phases: ChartPhase[] = [
      {
        id: "1",
        label: "Premium",
        direction: "in",
        startAge: 30,
        endAge: 32,
        amount: 100000,
        frequency: "annual",
      },
    ];
    const bars = expandPhasesToYearlyBars(phases);
    expect(bars).toEqual([
      { age: 30, in: 100000, out: 0 },
      { age: 31, in: 100000, out: 0 },
      { age: 32, in: 100000, out: 0 },
    ]);
  });

  it("annualizes a monthly phase (amount * 12)", () => {
    const phases: ChartPhase[] = [
      {
        id: "1",
        label: "Income",
        direction: "out",
        startAge: 65,
        endAge: 66,
        amount: 500,
        frequency: "monthly",
      },
    ];
    const bars = expandPhasesToYearlyBars(phases);
    expect(bars).toEqual([
      { age: 65, in: 0, out: 6000 },
      { age: 66, in: 0, out: 6000 },
    ]);
  });

  it("places a lump-sum phase only at its startAge, ignoring endAge", () => {
    const phases: ChartPhase[] = [
      {
        id: "1",
        label: "Maturity",
        direction: "out",
        startAge: 40,
        endAge: 40,
        amount: 300000,
        frequency: "lump-sum",
      },
    ];
    const bars = expandPhasesToYearlyBars(phases);
    expect(bars).toEqual([{ age: 40, in: 0, out: 300000 }]);
  });

  it("sums overlapping phases at the same age", () => {
    const phases: ChartPhase[] = [
      {
        id: "1",
        label: "Base plan",
        direction: "out",
        startAge: 65,
        endAge: 70,
        amount: 1000,
        frequency: "annual",
      },
      {
        id: "2",
        label: "Rider",
        direction: "out",
        startAge: 65,
        endAge: 70,
        amount: 500,
        frequency: "annual",
      },
    ];
    const bars = expandPhasesToYearlyBars(phases);
    expect(bars[0]).toEqual({ age: 65, in: 0, out: 1500 });
  });

  it("matches the user's own worked example — 3 years pay 100k, then 6k/year payout starting the same year cover ends", () => {
    const phases: ChartPhase[] = [
      {
        id: "1",
        label: "Premium",
        direction: "in",
        startAge: 30,
        endAge: 32,
        amount: 100000,
        frequency: "annual",
      },
      {
        id: "2",
        label: "Payout",
        direction: "out",
        startAge: 33,
        endAge: 80,
        amount: 6000,
        frequency: "annual",
      },
    ];
    const bars = expandPhasesToYearlyBars(phases);
    expect(bars).toHaveLength(80 - 30 + 1);
    expect(bars.filter((b) => b.in > 0)).toHaveLength(3);
    expect(bars.filter((b) => b.out > 0)).toHaveLength(80 - 33 + 1);
    expect(bars.find((b) => b.age === 33)).toEqual({ age: 33, in: 0, out: 6000 });
  });

  it("keeps pay-in and pay-out separate even in the same age (no netting)", () => {
    const phases: ChartPhase[] = [
      {
        id: "1",
        label: "Top-up premium",
        direction: "in",
        startAge: 50,
        endAge: 50,
        amount: 10000,
        frequency: "lump-sum",
      },
      {
        id: "2",
        label: "Withdrawal",
        direction: "out",
        startAge: 50,
        endAge: 50,
        amount: 4000,
        frequency: "lump-sum",
      },
    ];
    const bars = expandPhasesToYearlyBars(phases);
    expect(bars).toEqual([{ age: 50, in: 10000, out: 4000 }]);
  });
});

describe("buildDefaultPhases", () => {
  const basePolicy = {
    premium: null as number | null,
    frequency: null as string | null,
    start_date: null as string | null,
    end_date: null as string | null,
    payout_amount: null as number | null,
    payout_frequency: null as string | null,
    payout_start_date: null as string | null,
    payout_end_date: null as string | null,
    surrender_value: null as number | null,
    surrender_value_date: null as string | null,
  };

  it("returns [] when birthYear is null, regardless of policy data", () => {
    expect(
      buildDefaultPhases({ ...basePolicy, premium: 5000, start_date: "2024-01-01" }, null),
    ).toEqual([]);
  });

  it("returns [] when there's a birth year but no premium/payout/surrender data at all", () => {
    expect(buildDefaultPhases(basePolicy, 1990)).toEqual([]);
  });

  it("builds only a premium phase when there's no payout or surrender value", () => {
    const phases = buildDefaultPhases(
      {
        ...basePolicy,
        premium: 5000,
        frequency: "annual",
        start_date: "2024-01-01",
        end_date: "2026-01-01",
      },
      1990,
    );
    expect(phases).toEqual([
      {
        id: "default-premium",
        label: "Premium",
        direction: "in",
        startAge: 34,
        endAge: 36,
        amount: 5000,
        frequency: "annual",
      },
    ]);
  });

  it("builds premium + recurring payout phases (the annuity/retirement-income shape)", () => {
    const phases = buildDefaultPhases(
      {
        ...basePolicy,
        premium: 100000,
        frequency: "annual",
        start_date: "2020-01-01",
        end_date: "2022-01-01",
        payout_amount: 6000,
        payout_frequency: "annual",
        payout_start_date: "2023-01-01",
        payout_end_date: "2073-01-01",
      },
      1990,
    );
    expect(phases).toHaveLength(2);
    expect(phases[0]).toMatchObject({ direction: "in", startAge: 30, endAge: 32, amount: 100000 });
    expect(phases[1]).toMatchObject({ direction: "out", startAge: 33, endAge: 83, amount: 6000 });
  });

  it("falls back to a lump-sum surrender-value phase when there's no recurring payout (the endowment shape)", () => {
    const phases = buildDefaultPhases(
      {
        ...basePolicy,
        premium: 5000,
        frequency: "annual",
        start_date: "2024-01-01",
        end_date: "2034-01-01",
        surrender_value: 60000,
        surrender_value_date: "2034-06-01",
      },
      1990,
    );
    expect(phases).toHaveLength(2);
    expect(phases[1]).toEqual({
      id: "default-surrender",
      label: "Surrender value",
      direction: "out",
      startAge: 44,
      endAge: 44,
      amount: 60000,
      frequency: "lump-sum",
    });
  });

  it("prefers recurring payout over surrender value when both are present (payout is the more specific signal)", () => {
    const phases = buildDefaultPhases(
      {
        ...basePolicy,
        payout_amount: 6000,
        payout_frequency: "annual",
        payout_start_date: "2030-01-01",
        payout_end_date: "2060-01-01",
        surrender_value: 60000,
        surrender_value_date: "2030-01-01",
      },
      1990,
    );
    expect(phases).toHaveLength(1);
    expect(phases[0].label).toBe("Payout");
  });

  it("clamps a wildly out-of-range end_date to 100 instead of producing an unsaveable phase (the user's own reported case: a policy end_date typo'd as year 2189)", () => {
    const phases = buildDefaultPhases(
      {
        ...basePolicy,
        premium: 5000,
        frequency: "annual",
        start_date: "2024-01-01",
        end_date: "2189-01-01",
      },
      1990,
    );
    expect(phases).toHaveLength(1);
    expect(phases[0].endAge).toBe(100);
    expect(phases[0].endAge).toBeLessThanOrEqual(100);
  });

  it("clamps a start_date before birth (bad data) to age 0 rather than a negative age", () => {
    const phases = buildDefaultPhases(
      { ...basePolicy, premium: 5000, frequency: "annual", start_date: "1985-01-01" },
      1990,
    );
    expect(phases[0].startAge).toBe(0);
  });
});

describe("withCumulative", () => {
  it("runs a cumulative total for the user's own worked example (100k x 3yr premium, then 6k/yr payout)", () => {
    const phases: ChartPhase[] = [
      {
        id: "p1",
        label: "Premium",
        direction: "in",
        startAge: 30,
        endAge: 32,
        amount: 100_000,
        frequency: "annual",
      },
      {
        id: "p2",
        label: "Payout",
        direction: "out",
        startAge: 33,
        endAge: 40,
        amount: 6_000,
        frequency: "annual",
      },
    ];
    const result = withCumulative(expandPhasesToYearlyBars(phases));
    expect(result.find((b) => b.age === 30)?.cumulativeIn).toBe(100_000);
    expect(result.find((b) => b.age === 32)?.cumulativeIn).toBe(300_000);
    expect(result.find((b) => b.age === 33)?.cumulativeOut).toBe(6_000);
    expect(result.find((b) => b.age === 35)?.cumulativeOut).toBe(18_000);
    // cumulativeIn never changes once premiums stop — it's a running total, not per-year
    expect(result.find((b) => b.age === 40)?.cumulativeIn).toBe(300_000);
  });

  it("a lump-sum capital-release event needs no special case — it's just a big 'out' value one year, picked up by the running total like any other", () => {
    const phases: ChartPhase[] = [
      {
        id: "p1",
        label: "Premium",
        direction: "in",
        startAge: 30,
        endAge: 32,
        amount: 100_000,
        frequency: "annual",
      },
      {
        id: "p2",
        label: "Payout",
        direction: "out",
        startAge: 33,
        endAge: 40,
        amount: 5_000,
        frequency: "annual",
      },
      // Year 3 of payout (age 35): the full 300k premium capital becomes withdrawable,
      // on top of that year's regular 5k payout — modeled as a second phase landing
      // on the same age, exactly like two riders paying out at once already do in
      // expandPhasesToYearlyBars.
      {
        id: "p3",
        label: "Capital release",
        direction: "out",
        startAge: 35,
        endAge: 35,
        amount: 300_000,
        frequency: "lump-sum",
      },
    ];
    const result = withCumulative(expandPhasesToYearlyBars(phases));
    // that year's bar: 5k regular + 300k capital = 305k out
    expect(result.find((b) => b.age === 35)?.out).toBe(305_000);
    // cumulative received by that point: 3 years x 5k (ages 33-35) + the 300k = 315k,
    // matching the user's own numbers exactly.
    expect(result.find((b) => b.age === 35)?.cumulativeOut).toBe(315_000);
  });

  it("returns [] for an empty bar list, matching expandPhasesToYearlyBars' own empty-case contract", () => {
    expect(withCumulative([])).toEqual([]);
  });

  it("preserves every existing YearlyBar field alongside the two new cumulative fields", () => {
    const phases: ChartPhase[] = [
      {
        id: "p1",
        label: "Premium",
        direction: "in",
        startAge: 30,
        endAge: 30,
        amount: 1000,
        frequency: "annual",
      },
    ];
    const result = withCumulative(expandPhasesToYearlyBars(phases));
    expect(result[0]).toEqual({ age: 30, in: 1000, out: 0, cumulativeIn: 1000, cumulativeOut: 0 });
  });
});

// ── Capital available ("cash value if cashed in") and break-even ──────────────

const premium3y: ChartPhase = {
  id: "p",
  label: "Premium",
  direction: "in",
  startAge: 30,
  endAge: 32,
  amount: 10000,
  frequency: "annual",
};
const payout: ChartPhase = {
  id: "o",
  label: "Payout",
  direction: "out",
  startAge: 33,
  endAge: 40,
  amount: 2000,
  frequency: "annual",
};
const capital33: ChartPhase = {
  id: "c",
  label: "Capital available",
  direction: "capital",
  startAge: 33,
  endAge: 100,
  amount: 30000,
  frequency: "lump-sum",
};

describe("capital phases in expandPhasesToYearlyBars", () => {
  it("never adds capital to the Pay in / Pay out bars", () => {
    const withoutCapital = expandPhasesToYearlyBars([premium3y, payout]);
    const withCap = expandPhasesToYearlyBars([premium3y, payout, capital33]);
    expect(withCap).toEqual(withoutCapital);
  });

  it("does not stretch the chart out to the capital's end age", () => {
    const bars = expandPhasesToYearlyBars([premium3y, payout, capital33]);
    expect(bars[bars.length - 1].age).toBe(40);
  });

  it("does extend the chart to the age capital starts at, if that is later than everything else", () => {
    const late = { ...capital33, startAge: 45 };
    const bars = expandPhasesToYearlyBars([premium3y, payout, late]);
    expect(bars[bars.length - 1].age).toBe(45);
  });

  it("leaves charts that have no capital exactly as before", () => {
    expect(hasCapital([premium3y, payout])).toBe(false);
    expect(hasCapital([premium3y, payout, capital33])).toBe(true);
  });
});

describe("capitalAtAge", () => {
  it("is 0 until the capital becomes available (a lock-in period)", () => {
    expect(capitalAtAge([capital33], 32)).toBe(0);
    expect(capitalAtAge([capital33], 33)).toBe(30000);
    expect(capitalAtAge([capital33], 80)).toBe(30000);
  });

  it("stops after the end age", () => {
    const ends = { ...capital33, endAge: 39 };
    expect(capitalAtAge([ends], 39)).toBe(30000);
    expect(capitalAtAge([ends], 40)).toBe(0);
  });

  it("steps up to a later entry instead of adding the two together", () => {
    const later = { ...capital33, id: "c2", startAge: 40, amount: 45000 };
    expect(capitalAtAge([capital33, later], 39)).toBe(30000);
    expect(capitalAtAge([capital33, later], 40)).toBe(45000);
    expect(capitalAtAge([later, capital33], 40)).toBe(45000); // list order does not matter
  });

  it("ignores pay in and pay out phases", () => {
    expect(capitalAtAge([premium3y, payout], 35)).toBe(0);
  });
});

describe("withCapital and break-even (the 3-year plan example)", () => {
  const phases = [premium3y, payout, capital33];
  const rows = withCapital(withCumulative(expandPhasesToYearlyBars(phases)), phases);

  it("total value = payouts received so far + capital available", () => {
    const at32 = rows.find((r) => r.age === 32)!;
    const at33 = rows.find((r) => r.age === 33)!;
    const at34 = rows.find((r) => r.age === 34)!;
    expect(at32.totalValue).toBe(0); // premiums still being paid, capital locked in
    expect(at33.totalValue).toBe(2000 + 30000);
    expect(at34.totalValue).toBe(4000 + 30000);
  });

  it("breaks even the year the capital becomes available, not decades later", () => {
    const be = computeBreakEven(rows);
    expect(be.withCapital).toBe(33);
    // Payouts alone (2,000 a year) only catch up with the 30,000 paid in at age 48, after the chart ends at 40.
    expect(be.payoutsOnly).toBeNull();
  });

  it("with no capital, total value equals payouts received and nothing changes", () => {
    const plain = withCapital(withCumulative(expandPhasesToYearlyBars([premium3y, payout])), [
      premium3y,
      payout,
    ]);
    for (const r of plain) {
      expect(r.capital).toBe(0);
      expect(r.totalValue).toBe(r.cumulativeOut);
    }
  });
});

describe("findBreakEvenAge", () => {
  it("returns the first age from which value stays at or above what was paid in", () => {
    const pts = [
      { age: 30, paidIn: 10, value: 0 },
      { age: 31, paidIn: 20, value: 5 },
      { age: 32, paidIn: 20, value: 20 },
      { age: 33, paidIn: 20, value: 25 },
    ];
    expect(findBreakEvenAge(pts)).toBe(32);
  });

  it("ignores an early crossing that is lost again (premiums still being paid)", () => {
    const pts = [
      { age: 30, paidIn: 10, value: 10 }, // equal here...
      { age: 31, paidIn: 20, value: 12 }, // ...but behind again
      { age: 32, paidIn: 20, value: 25 },
    ];
    expect(findBreakEvenAge(pts)).toBe(32);
  });

  it("is null when the last age shown is still below what was paid in", () => {
    expect(
      findBreakEvenAge([
        { age: 30, paidIn: 10, value: 4 },
        { age: 31, paidIn: 10, value: 9 },
      ]),
    ).toBeNull();
  });

  it("never counts ages before anything was paid in, or a chart with nothing paid in", () => {
    expect(findBreakEvenAge([{ age: 30, paidIn: 0, value: 50 }])).toBeNull();
    const pts = [
      { age: 20, paidIn: 0, value: 50 },
      { age: 30, paidIn: 10, value: 5 },
    ];
    expect(findBreakEvenAge(pts)).toBeNull();
    expect(findBreakEvenAge([])).toBeNull();
  });
});

describe("allCapitalGuaranteed", () => {
  it("is false with no cash value at all", () => {
    expect(allCapitalGuaranteed([premium3y, payout])).toBe(false);
  });
  it("is false by default, and while any cash value row is not ticked guaranteed", () => {
    expect(allCapitalGuaranteed([capital33])).toBe(false);
    expect(
      allCapitalGuaranteed([
        { ...capital33, guaranteed: true },
        { ...capital33, id: "c2", startAge: 40 },
      ]),
    ).toBe(false);
  });
  it("is true only when every cash value row is ticked guaranteed", () => {
    expect(
      allCapitalGuaranteed([
        { ...capital33, guaranteed: true },
        { ...capital33, id: "c2", startAge: 40, guaranteed: true },
      ]),
    ).toBe(true);
  });
});
