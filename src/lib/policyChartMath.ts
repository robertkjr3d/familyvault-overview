// Pure math for the FA policy-chart tool (client-illustration feature).
// Deliberately product-agnostic: every SG insurance product type (term,
// whole life, endowment, ILP, annuity/retirement income) reduces to an
// ordered list of pay-in/pay-out "phases" over the insured's age — see
// areas/advisor-dashboard.md for the research this is based on. Nothing
// here special-cases a product type; the FA can represent any of them
// with the same phase shape.

export type ChartPhaseFrequency = "monthly" | "annual" | "lump-sum";
// "in" and "out" are money flows (premiums paid, payouts received).
// "capital" is NOT a flow: it is an amount the client could withdraw (cash in
// hand if they cashed the policy in) from `startAge` up to and including
// `endAge`. It is what Singapore illustrations call the (guaranteed or
// projected) surrender / cash value. It never appears in the yearly Pay in /
// Pay out bars; it only lifts the "Total value" line (see withCapital).
export type ChartPhaseDirection = "in" | "out" | "capital";

export type ChartPhase = {
  /** Only for "capital" (cash value) rows: true when the insurer guarantees that value. Unset = not guaranteed. */
  guaranteed?: boolean;
  id: string;
  label: string;
  direction: ChartPhaseDirection;
  startAge: number;
  endAge: number; // equal to startAge for a lump-sum point
  amount: number; // per-occurrence — annualized inside expandPhasesToYearlyBars for "monthly"
  frequency: ChartPhaseFrequency;
};

export type YearlyBar = { age: number; in: number; out: number };

// Expands phases into one bar per age, from the earliest startAge to the
// latest relevant age across all phases (inclusive). A lump-sum phase
// contributes its full amount at startAge only, ignoring endAge. A
// monthly phase's per-year total is amount * 12. Phases that overlap the
// same age and direction sum together (e.g. two riders both paying out
// at the same age). Returns [] for an empty phase list — callers should
// treat that as "nothing to chart yet", not an error.
export function expandPhasesToYearlyBars(phases: ChartPhase[]): YearlyBar[] {
  if (phases.length === 0) return [];
  const minAge = Math.min(...phases.map((p) => p.startAge));
  // A "capital" phase only extends the age range to the age it starts at: its end age
  // means "available until", and must not stretch the chart out to age 100.
  const maxAge = Math.max(
    ...phases.map((p) =>
      p.direction === "capital" || p.frequency === "lump-sum" ? p.startAge : p.endAge,
    ),
  );
  const bars: YearlyBar[] = [];
  for (let age = minAge; age <= maxAge; age++) {
    let inAmt = 0;
    let outAmt = 0;
    for (const p of phases) {
      if (p.direction === "capital") continue; // a value, not a flow: never in the bars
      const perYear = p.frequency === "monthly" ? p.amount * 12 : p.amount;
      const applies =
        p.frequency === "lump-sum" ? age === p.startAge : age >= p.startAge && age <= p.endAge;
      if (!applies) continue;
      if (p.direction === "in") inAmt += perYear;
      else if (p.direction === "out") outAmt += perYear;
    }
    bars.push({ age, in: inAmt, out: outAmt });
  }
  return bars;
}

// Builds a starting set of phases from a policy's existing fields plus
// the insured member's birth_year, so the FA isn't starting from a blank
// slate for the already-modeled two-phase case (premium period +
// recurring payout, or premium period + single surrender-value maturity
// point when there's no recurring payout). Returns [] when there isn't
// enough data (no birth year, or neither a premium nor a payout/
// surrender figure) — the FA then starts from a blank chart, which is a
// fine fallback, not an error state.
export function buildDefaultPhases(
  policy: {
    premium: number | null;
    frequency: string | null;
    start_date: string | null;
    end_date: string | null;
    payout_amount: number | null;
    payout_frequency: string | null;
    payout_start_date: string | null;
    payout_end_date: string | null;
    surrender_value: number | null;
    surrender_value_date: string | null;
  },
  birthYear: number | null,
): ChartPhase[] {
  if (birthYear == null) return [];
  const ageOf = (dateStr: string | null): number | null => {
    if (!dateStr) return null;
    const year = new Date(dateStr).getFullYear();
    if (Number.isNaN(year)) return null;
    const age = year - birthYear;
    // Defensively clamp — a bad upstream date (e.g. a policy's end_date
    // typo'd as a far-future year) must never silently produce an
    // out-of-range default the chart schema then rejects at save time
    // with a cryptic raw validation error. The FA can still edit the
    // clamped value if 100 genuinely isn't right for their case.
    if (age < 0) return 0;
    if (age > 100) return 100;
    return age;
  };
  const phases: ChartPhase[] = [];

  const premiumStartAge = ageOf(policy.start_date);
  if (policy.premium != null && premiumStartAge != null) {
    phases.push({
      id: "default-premium",
      label: "Premium",
      direction: "in",
      startAge: premiumStartAge,
      endAge: ageOf(policy.end_date) ?? premiumStartAge,
      amount: policy.premium,
      frequency: policy.frequency === "monthly" ? "monthly" : "annual",
    });
  }

  const payoutStartAge = ageOf(policy.payout_start_date);
  if (policy.payout_amount != null && payoutStartAge != null) {
    phases.push({
      id: "default-payout",
      label: "Payout",
      direction: "out",
      startAge: payoutStartAge,
      endAge: ageOf(policy.payout_end_date) ?? payoutStartAge,
      amount: policy.payout_amount,
      frequency: policy.payout_frequency === "monthly" ? "monthly" : "annual",
    });
  } else {
    // No recurring payout modeled on this policy — fall back to the
    // surrender value as a single lump-sum maturity point, when there's
    // a vesting date to place it at.
    const surrenderAge = ageOf(policy.surrender_value_date);
    if (policy.surrender_value != null && surrenderAge != null) {
      phases.push({
        id: "default-surrender",
        label: "Surrender value",
        direction: "out",
        startAge: surrenderAge,
        endAge: surrenderAge,
        amount: policy.surrender_value,
        frequency: "lump-sum",
      });
    }
  }

  return phases;
}

export type YearlyBarWithCumulative = YearlyBar & {
  cumulativeIn: number;
  cumulativeOut: number;
};

// Adds a running total to each yearly bar — how much has been paid in, and
// how much has been received back, as of that age (inclusive). Pure and
// order-preserving: assumes `bars` is already sorted by age ascending,
// which is how expandPhasesToYearlyBars always returns it. This is what
// answers "how much of what I paid have I gotten back, and when" — the
// per-year bars alone only show one year's flow at a time, not the
// running picture. A lump-sum capital-release event (e.g. "full premium
// becomes withdrawable at year 3 of payout") needs no special case here:
// it's just a large `out` value on one bar, and the cumulative sum picks
// it up like any other year's payout.
export function withCumulative(bars: YearlyBar[]): YearlyBarWithCumulative[] {
  let runningIn = 0;
  let runningOut = 0;
  return bars.map((b) => {
    runningIn += b.in;
    runningOut += b.out;
    return { ...b, cumulativeIn: runningIn, cumulativeOut: runningOut };
  });
}

// ============================================================
// Capital available ("cash value if cashed in") and break-even
// ============================================================

/** True when the chart has at least one "capital available" entry. */
export function hasCapital(phases: ChartPhase[]): boolean {
  return phases.some((p) => p.direction === "capital");
}

// The capital the client could withdraw at a given age: the amount of the
// capital entry that covers that age (startAge <= age <= endAge). If entries
// overlap, the one that started latest wins, and on a tie the lower one in the
// list wins - so the adviser can enter "110,000 from age 33" and later "150,000
// from age 40" and the chart steps up, instead of the two adding together.
// Returns 0 when no entry covers the age (e.g. before a lock-in period ends).
export function capitalAtAge(phases: ChartPhase[], age: number): number {
  let best: ChartPhase | null = null;
  for (const p of phases) {
    if (p.direction !== "capital") continue;
    if (age < p.startAge || age > p.endAge) continue;
    if (best === null || p.startAge >= best.startAge) best = p;
  }
  return best ? best.amount : 0;
}

export type YearlyBarWithValue = YearlyBarWithCumulative & {
  /** Capital the client could withdraw at this age (0 before it becomes available). */
  capital: number;
  /** What the client would hold if they cashed in at this age: payouts received so far + capital. */
  totalValue: number;
};

// Adds the capital and the "total value" (cumulative payouts received +
// capital available) to each bar. With no capital entries, capital is 0 and
// totalValue equals cumulativeOut, so charts without capital look the same as
// before.
export function withCapital(
  bars: YearlyBarWithCumulative[],
  phases: ChartPhase[],
): YearlyBarWithValue[] {
  return bars.map((b) => {
    const capital = capitalAtAge(phases, b.age);
    return { ...b, capital, totalValue: b.cumulativeOut + capital };
  });
}

// The break-even age: the age from which what the client holds (`value`) is at
// least what they have paid in (`paidIn`) and stays that way to the end of the
// chart. "Stays" matters: if premiums are still being paid after a value
// first catches up, an early crossing that is lost again would be a
// misleading thing to show a client. Ages before any premium was paid never
// count. Returns null when the value is still below what was paid at the last
// age shown (or when nothing was paid in).
export function findBreakEvenAge(
  points: { age: number; paidIn: number; value: number }[],
): number | null {
  let result: number | null = null;
  for (let i = points.length - 1; i >= 0; i--) {
    const pt = points[i];
    if (pt.paidIn > 0 && pt.value >= pt.paidIn) result = pt.age;
    else break;
  }
  return result;
}

export type BreakEven = {
  /** Break-even counting payouts received AND capital available (null: not reached in the chart). */
  withCapital: number | null;
  /** Break-even counting payouts received only (null: not reached in the chart). */
  payoutsOnly: number | null;
};

export function computeBreakEven(
  bars: { age: number; cumulativeIn: number; cumulativeOut: number; totalValue: number }[],
): BreakEven {
  return {
    withCapital: findBreakEvenAge(
      bars.map((b) => ({ age: b.age, paidIn: b.cumulativeIn, value: b.totalValue })),
    ),
    payoutsOnly: findBreakEvenAge(
      bars.map((b) => ({ age: b.age, paidIn: b.cumulativeIn, value: b.cumulativeOut })),
    ),
  };
}

/**
 * True only when there is at least one cash-value ("capital") entry and every one of them is marked
 * guaranteed. Anything else is shown to the client as "illustrated, not guaranteed": the safe default.
 */
export function allCapitalGuaranteed(phases: ChartPhase[]): boolean {
  const cap = phases.filter((p) => p.direction === "capital");
  return cap.length > 0 && cap.every((p) => p.guaranteed === true);
}
