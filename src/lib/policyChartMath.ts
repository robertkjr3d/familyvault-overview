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
// slate: a premium period, a recurring payout, and a Cash value row from
// the client's own surrender value (from the age it takes effect, or today's
// age when the client left the date blank, to age 100). The Cash value row is
// independent of the payout, so a policy with both shows both. Returns []
// when there isn't enough data (no birth year, or no premium, payout or
// surrender figure) — the FA then starts from a blank chart, which is a
// fine fallback, not an error state. `now` is only for tests.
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
  now: Date = new Date(),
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
  }

  // The client's own surrender value, shown as a Cash value row (a value the
  // client could withdraw, not a payout). The client form says to leave the
  // date blank when the value is already accessible, so a blank date means
  // today's age. The row runs to age 100, the same as a Cash value row the adviser
  // adds by hand ("effective from" means the value applies from then on); the chart is
  // a simplified illustration and the adviser can shorten or change the row.
  if (policy.surrender_value != null) {
    const cashAge = policy.surrender_value_date
      ? ageOf(policy.surrender_value_date)
      : Math.min(100, Math.max(0, now.getFullYear() - birthYear));
    if (cashAge != null) {
      phases.push({
        id: "default-cash-value",
        label: "Cash value",
        direction: "capital",
        startAge: cashAge,
        endAge: 100,
        amount: policy.surrender_value,
        frequency: "lump-sum",
      });
    }
  }

  return phases;
}

// Rows that were filled in from the client's policy have ids starting with
// "default-". When the client later changes the policy, a saved chart keeps its
// own copy. This lists the freshly built rows that differ from the saved ones
// (same id, different figures), plus the cash value row when the saved chart
// has none at all. Rows the adviser added are never touched.
export function findPolicyChanges(saved: ChartPhase[], fresh: ChartPhase[]): ChartPhase[] {
  const hasSavedCash = saved.some((p) => p.direction === "capital");
  return fresh.filter((f) => {
    const old = saved.find((p) => p.id === f.id);
    if (!old) return f.direction === "capital" && !hasSavedCash;
    return (
      old.amount !== f.amount ||
      old.startAge !== f.startAge ||
      old.endAge !== f.endAge ||
      old.frequency !== f.frequency ||
      old.direction !== f.direction
    );
  });
}

// Replaces the policy-derived rows with fresh ones and keeps every row the adviser
// added. A row the adviser had renamed keeps its name, and a cash value row keeps its
// "guaranteed" tick.
export function applyPolicyRows(current: ChartPhase[], fresh: ChartPhase[]): ChartPhase[] {
  const rebuilt = fresh.map((f) => {
    const old = current.find((p) => p.id === f.id);
    if (!old) return f;
    return {
      ...f,
      label: old.label,
      ...(f.direction === "capital" && old.guaranteed !== undefined
        ? { guaranteed: old.guaranteed }
        : {}),
    };
  });
  return [...rebuilt, ...current.filter((p) => !p.id.startsWith("default-"))];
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
  /** Average return per year if cashed in at this age (see annualisedReturnAt); null when none can be given. */
  annualReturn: number | null;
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
  const rows = bars.map((b) => {
    const capital = capitalAtAge(phases, b.age);
    return {
      ...b,
      capital,
      totalValue: b.cumulativeOut + capital,
      annualReturn: null as number | null,
    };
  });
  const returns = annualisedReturns(rows);
  return rows.map((r, i) => ({ ...r, annualReturn: returns[i] }));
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

// ============================================================
// Average return per year ("IRR") if the client cashed in at a given age
// ============================================================
//
// What it answers: "if the client had put in what they paid and then, at this age, taken the
// payouts received so far plus the cash value, what steady yearly rate would that have earned?"
// That is the internal rate of return (IRR) of the cash flows, the same idea as the "illustrated
// investment rate of return" in Singapore policy illustrations. It is NOT total gain divided by
// years: premiums and payouts happen in different years, so only an IRR counts each dollar for the
// time it was actually in or out.
//
// Timing used (kept on the cautious side on purpose, so the rate is never flattered):
//   - a premium is paid at the START of its age-year          (time = age - firstAge)
//   - a payout is received at the END of its age-year          (time = age - firstAge + 1)
//   - the cash value shown for an age is what would be received at the END of that age-year
// Premiums paid monthly are treated as paid at the start of the year (earlier than in real life),
// and monthly payouts as received at the end of it (later than in real life); both lower the rate.

export type ReturnRow = {
  age: number;
  /** Premiums paid in this age-year. */
  in: number;
  /** Payouts received in this age-year. */
  out: number;
  /** Cash value the client could withdraw at this age (0 if none). */
  capital: number;
};

type TimedFlow = { t: number; c: number };

function npv(flows: TimedFlow[], rate: number): number {
  let total = 0;
  for (const f of flows) total += f.c / Math.pow(1 + rate, f.t);
  return total;
}

/**
 * The yearly rate (0.031 = 3.1% a year) for cashing in at rows[index].age, or null when it cannot
 * be given honestly: nothing paid in, the client would still be behind (rate below 0), the cash
 * flows change direction more than once (then more than one rate can fit, so none is shown), or
 * the rate is not a believable number.
 */
export function annualisedReturnAt(rows: ReturnRow[], index: number): number | null {
  if (index < 0 || index >= rows.length) return null;
  const firstAge = rows[0].age;
  const flows = new Map<number, number>();
  const add = (t: number, c: number) => flows.set(t, (flows.get(t) ?? 0) + c);

  let paidIn = 0;
  for (let j = 0; j <= index; j++) {
    const r = rows[j];
    if (r.in > 0) {
      add(r.age - firstAge, -r.in);
      paidIn += r.in;
    }
    if (r.out > 0) add(r.age - firstAge + 1, r.out);
  }
  if (paidIn <= 0) return null;
  const last = rows[index];
  if (last.capital > 0) add(last.age - firstAge + 1, last.capital);

  const timed: TimedFlow[] = [...flows.entries()]
    .map(([t, c]) => ({ t, c }))
    .sort((a, b) => a.t - b.t);

  const sum = timed.reduce((acc, f) => acc + f.c, 0);
  // Still behind what was paid in: no (positive) return to show. Equal to the cent = exactly 0%.
  if (sum < -0.005) return null;
  if (sum <= 0.005) return 0;

  // One rate only fits when the running total of cash flows changes sign exactly once (Norstrom's
  // rule). Otherwise (for example premiums resuming after payouts began) show nothing.
  let running = 0;
  let signChanges = 0;
  let prevSign = 0;
  for (const f of timed) {
    running += f.c;
    const sign = Math.abs(running) < 1e-9 ? 0 : running > 0 ? 1 : -1;
    if (sign !== 0) {
      if (prevSign !== 0 && sign !== prevSign) signChanges++;
      prevSign = sign;
    }
  }
  if (signChanges !== 1 || timed[0].c >= 0) return null;

  // NPV falls as the rate rises, and is positive at 0% (sum > 0), so there is exactly one rate
  // above 0 where it reaches zero. Find it by bisection (slow but cannot miss or jump).
  let lo = 0;
  let hi = 1;
  while (npv(timed, hi) > 0) {
    hi *= 2;
    if (hi > 64) return null; // 6,400% a year: not a believable result, show nothing
  }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (npv(timed, mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The return for every row (index = row). See annualisedReturnAt. */
export function annualisedReturns(rows: ReturnRow[]): (number | null)[] {
  return rows.map((_, i) => annualisedReturnAt(rows, i));
}

/** 0.0312 -> "3.1%". Whole-number tidy: never shows "-0.0%". */
export function formatReturn(rate: number): string {
  const pct = Math.round(rate * 1000) / 10;
  return `${(pct === 0 ? 0 : pct).toFixed(1)}%`;
}
