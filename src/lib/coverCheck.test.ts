import { describe, it, expect } from "vitest";
import type { FxRates } from "@/lib/format";
import {
  computeCoverCheck,
  scopeMembers,
  parseMonthlyIncome,
  DEATH_TPD_MULTIPLE,
  CRITICAL_ILLNESS_MULTIPLE,
  type CoverMember,
  type CoverPolicy,
} from "./coverCheck";

const YEAR = 2026;
const FX = { rates: { USD: 0.75 } } as unknown as FxRates; // 1 SGD = 0.75 USD

function run(members: CoverMember[], policies: CoverPolicy[], fx: FxRates | null = FX) {
  return computeCoverCheck({ members, policies, fx, currentYear: YEAR });
}

const dan: CoverMember = {
  id: "dan",
  name: "Dan",
  emoji: "👨",
  birth_year: 1984,
  monthly_income: 8000,
};
const mei: CoverMember = {
  id: "mei",
  name: "Mei",
  emoji: "👩",
  birth_year: 1986,
  monthly_income: 3800,
};

describe("constants", () => {
  it("uses the Singapore guidance multiples", () => {
    expect(DEATH_TPD_MULTIPLE).toBe(9);
    expect(CRITICAL_ILLNESS_MULTIPLE).toBe(4);
  });
});

describe("computeCoverCheck: targets and bars", () => {
  it("matches the hand-checked sample family numbers", () => {
    const r = run(
      [dan, mei],
      [
        { member_id: "dan", category: "Life", sum_assured: 500000 },
        { member_id: "dan", category: "Critical Illness", sum_assured: 200000 },
        { member_id: "mei", category: "Life", sum_assured: 400000 },
      ],
    );
    expect(r.people).toHaveLength(2);
    const d = r.people[0];
    expect(d.annualIncome).toBe(96000);
    expect(d.death.target).toBe(864000);
    expect(d.death.held).toBe(500000);
    expect(d.death.status).toBe("below");
    expect(d.death.pct).toBe(57);
    expect(d.ci.target).toBe(384000);
    expect(d.ci.pct).toBe(52);
    const m = r.people[1];
    expect(m.death.target).toBe(410400);
    expect(m.death.pct).toBe(97);
    expect(m.death.status).toBe("below");
    expect(m.ci.status).toBe("none");
    expect(m.ci.pct).toBe(0);
    expect(r.overall).toBe("warning");
    expect(r.meetingCount).toBe(0);
  });

  it("meets the guide at exactly 100% and above, and never shows 100 while below", () => {
    const exact = run(
      [{ id: "a", name: "A", monthly_income: 1000, birth_year: 1990 }],
      [
        { member_id: "a", category: "Life", sum_assured: 108000 },
        { member_id: "a", category: "Critical Illness", sum_assured: 48000 },
      ],
    );
    expect(exact.people[0].death.status).toBe("meets");
    expect(exact.people[0].ci.status).toBe("meets");
    expect(exact.overall).toBe("pass");
    expect(exact.meetingCount).toBe(1);

    const almost = run(
      [{ id: "a", name: "A", monthly_income: 1000, birth_year: 1990 }],
      [{ member_id: "a", category: "Life", sum_assured: 107999 }],
    );
    expect(almost.people[0].death.status).toBe("below");
    expect(almost.people[0].death.pct).toBe(99);

    const tiny = run(
      [{ id: "a", name: "A", monthly_income: 100000, birth_year: 1990 }],
      [{ member_id: "a", category: "Life", sum_assured: 1 }],
    );
    expect(tiny.people[0].death.status).toBe("below");
    expect(tiny.people[0].death.pct).toBe(1);

    const over = run(
      [{ id: "a", name: "A", monthly_income: 1000, birth_year: 1990 }],
      [{ member_id: "a", category: "Life", sum_assured: 5000000 }],
    );
    expect(over.people[0].death.status).toBe("meets");
    expect(over.people[0].death.pct).toBeGreaterThan(100);
  });

  it("adds Life and Mortgage policies for death and TPD, and sums several policies", () => {
    const r = run(
      [dan],
      [
        { member_id: "dan", category: "Life", sum_assured: 300000 },
        { member_id: "dan", category: "Life", sum_assured: 200000 },
        { member_id: "dan", category: "Mortgage", sum_assured: 100000 },
      ],
    );
    expect(r.people[0].death.held).toBe(600000);
    expect(r.people[0].ci.held).toBe(0);
  });
});

describe("computeCoverCheck: what is NOT counted", () => {
  it("ignores Health, Personal Accident, Disability, Car, Home, Travel and Other", () => {
    const cats = ["Health", "Personal Accident", "Disability", "Car", "Home", "Travel", "Other"];
    const r = run(
      [dan],
      cats.map((category) => ({ member_id: "dan", category, sum_assured: 1000000 })),
    );
    expect(r.people[0].death.held).toBe(0);
    expect(r.people[0].ci.held).toBe(0);
    expect(r.people[0].death.status).toBe("none");
    expect(r.unassignedPolicies).toBe(0);
    expect(r.missingSumAssured).toBe(0);
  });

  it("ignores inactive policies", () => {
    const r = run(
      [dan],
      [
        { member_id: "dan", category: "Life", sum_assured: 500000, status: "inactive" },
        { member_id: "dan", category: "Life", sum_assured: 100000, status: "settled" },
        { member_id: "dan", category: "Life", sum_assured: 50000, status: "review" },
      ],
    );
    expect(r.people[0].death.held).toBe(150000);
  });

  it("does not count a person's cover towards someone else", () => {
    const r = run([dan, mei], [{ member_id: "mei", category: "Life", sum_assured: 400000 }]);
    expect(r.people[0].death.held).toBe(0); // Dan
    expect(r.people[1].death.held).toBe(400000); // Mei
  });

  it("counts policies with no insured person separately and never towards anyone", () => {
    const r = run(
      [dan],
      [
        { member_id: null, category: "Life", sum_assured: 900000 },
        { category: "Critical Illness", sum_assured: 900000 },
        { member_id: null, category: "Car", sum_assured: 900000 }, // not a counted category
      ],
    );
    expect(r.unassignedPolicies).toBe(2);
    expect(r.people[0].death.held).toBe(0);
    expect(r.people[0].ci.held).toBe(0);
  });

  it("counts counted-category policies with no sum assured as missing (zero, null, blank)", () => {
    const r = run(
      [dan],
      [
        { member_id: "dan", category: "Life", sum_assured: null },
        { member_id: "dan", category: "Life", sum_assured: 0 },
        { member_id: "dan", category: "Critical Illness", sum_assured: "" },
        { member_id: "dan", category: "Health", sum_assured: null }, // not counted category
      ],
    );
    expect(r.missingSumAssured).toBe(3);
    expect(r.people[0].death.status).toBe("none");
  });

  it("treats a numeric string sum assured as a number", () => {
    const r = run([dan], [{ member_id: "dan", category: "Life", sum_assured: "250000" }]);
    expect(r.people[0].death.held).toBe(250000);
  });
});

describe("computeCoverCheck: income and age rules", () => {
  it("shows nobody and reports 'unset' when no income is entered anywhere", () => {
    const r = run(
      [
        { id: "a", name: "A", birth_year: 1985 },
        { id: "b", name: "B", birth_year: 1985, monthly_income: 0 },
        { id: "c", name: "C", birth_year: 1985, monthly_income: null },
      ],
      [{ member_id: "a", category: "Life", sum_assured: 100000 }],
    );
    expect(r.people).toHaveLength(0);
    expect(r.overall).toBe("unset");
    expect(r.needIncome).toEqual([{ id: "a", name: "A" }]); // only people who hold a counted policy
  });

  it("does not ask for income from someone with no counted policy", () => {
    const r = run(
      [{ id: "a", name: "A", birth_year: 1985 }],
      [{ member_id: "a", category: "Health", sum_assured: 0 }],
    );
    expect(r.needIncome).toHaveLength(0);
  });

  it("ignores negative or non-numeric income", () => {
    const r = run(
      [
        { id: "a", name: "A", birth_year: 1985, monthly_income: -500 },
        { id: "b", name: "B", birth_year: 1985, monthly_income: "abc" },
      ],
      [],
    );
    expect(r.people).toHaveLength(0);
  });

  it("accepts income given as a string (database numeric)", () => {
    const r = run([{ id: "a", name: "A", birth_year: 1985, monthly_income: "5000.50" }], []);
    expect(r.people[0].monthlyIncome).toBe(5000.5);
    expect(r.people[0].annualIncome).toBeCloseTo(60006);
  });

  it("age window: 19 excluded, 20 included, 64 included, 65 retired, no birth year included", () => {
    const mk = (id: string, birth_year: number | null) => ({
      id,
      name: id,
      birth_year,
      monthly_income: 4000,
    });
    const r = run(
      [
        mk("age19", YEAR - 19),
        mk("age20", YEAR - 20),
        mk("age64", YEAR - 64),
        mk("age65", YEAR - 65),
        mk("noyear", null),
      ],
      [{ member_id: "age19", category: "Life", sum_assured: 1 }],
    );
    const ids = r.people.map((p) => p.memberId);
    expect(ids).toEqual(["age20", "age64", "noyear"]);
    expect(r.retired).toEqual([{ id: "age65", name: "age65" }]);
    expect(r.needIncome).toHaveLength(0); // age19 is a child: never prompted
  });

  it("a retired person without income is not listed anywhere", () => {
    const r = run(
      [{ id: "ama", name: "Ah Ma", birth_year: YEAR - 73 }],
      [{ member_id: "ama", category: "Life", sum_assured: 100000 }],
    );
    expect(r.retired).toHaveLength(0);
    expect(r.needIncome).toHaveLength(0);
    expect(r.people).toHaveLength(0);
  });

  it("a child with a Life policy is never asked for income", () => {
    const r = run(
      [{ id: "kid", name: "Kid", birth_year: YEAR - 9 }],
      [{ member_id: "kid", category: "Life", sum_assured: 50000 }],
    );
    expect(r.needIncome).toHaveLength(0);
  });

  it("income but no policies at all: a bar with no cover, not hidden", () => {
    const r = run([dan], []);
    expect(r.people).toHaveLength(1);
    expect(r.people[0].death.status).toBe("none");
    expect(r.people[0].ci.status).toBe("none");
    expect(r.overall).toBe("warning");
  });
});

describe("computeCoverCheck: currency", () => {
  it("converts foreign sum assured to SGD with the cached rate", () => {
    const r = run(
      [dan],
      [{ member_id: "dan", category: "Life", sum_assured: 75000, currency: "USD" }],
    );
    expect(r.hasForeign).toBe(true);
    expect(r.people[0].death.held).toBeCloseTo(100000); // 75,000 USD / 0.75
    expect(r.unconvertedPolicies).toBe(0);
  });

  it("flags and excludes a foreign policy with no cached rate (never guesses)", () => {
    const r = run(
      [dan],
      [
        { member_id: "dan", category: "Life", sum_assured: 100000, currency: "EUR" },
        { member_id: "dan", category: "Life", sum_assured: 50000, currency: "SGD" },
      ],
    );
    expect(r.unconvertedPolicies).toBe(1);
    expect(r.people[0].death.held).toBe(50000);
  });

  it("flags foreign policies when the rate table has not loaded at all", () => {
    const r = run(
      [dan],
      [{ member_id: "dan", category: "Life", sum_assured: 100000, currency: "USD" }],
      null,
    );
    expect(r.unconvertedPolicies).toBe(1);
    expect(r.people[0].death.held).toBe(0);
  });
});

describe("computeCoverCheck: overall summary", () => {
  it("is 'pass' only when every shown person meets both guides", () => {
    const r = run(
      [
        { id: "a", name: "A", monthly_income: 1000, birth_year: 1990 },
        { id: "b", name: "B", monthly_income: 1000, birth_year: 1990 },
      ],
      [
        { member_id: "a", category: "Life", sum_assured: 108000 },
        { member_id: "a", category: "Critical Illness", sum_assured: 48000 },
        { member_id: "b", category: "Life", sum_assured: 108000 },
      ],
    );
    expect(r.overall).toBe("warning");
    expect(r.meetingCount).toBe(1);
  });

  it("does not mutate its inputs", () => {
    const members = [{ ...dan }];
    const policies = [{ member_id: "dan", category: "Life", sum_assured: 1000 }];
    const before = JSON.stringify({ members, policies });
    run(members, policies);
    expect(JSON.stringify({ members, policies })).toBe(before);
  });
});

describe("scopeMembers", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("returns everyone for 'all'", () => {
    expect(scopeMembers(list, "all")).toHaveLength(3);
  });
  it("returns only the selected person", () => {
    expect(scopeMembers(list, "b")).toEqual([{ id: "b" }]);
  });
  it("returns nobody for an unknown id (never everybody)", () => {
    expect(scopeMembers(list, "zzz")).toEqual([]);
  });
  it("with a member filter, other people never show 'No cover recorded'", () => {
    // The dashboard's policy list is already limited to Dan when Dan is selected.
    const dashboardPolicies = [{ member_id: "dan", category: "Life", sum_assured: 500000 }];
    const r = run(scopeMembers([dan, mei], "dan"), dashboardPolicies);
    expect(r.people.map((p) => p.memberId)).toEqual(["dan"]);
  });
});

describe("parseMonthlyIncome", () => {
  it("blank means not set", () => {
    expect(parseMonthlyIncome("")).toBeNull();
    expect(parseMonthlyIncome("   ")).toBeNull();
  });
  it("accepts plain, comma and decimal numbers", () => {
    expect(parseMonthlyIncome("5000")).toBe(5000);
    expect(parseMonthlyIncome("5,000")).toBe(5000);
    expect(parseMonthlyIncome("1,234.5")).toBe(1234.5);
    expect(parseMonthlyIncome("0")).toBe(0);
  });
  it("rejects negative, non-numeric and absurd amounts", () => {
    expect(parseMonthlyIncome("-1")).toBeUndefined();
    expect(parseMonthlyIncome("abc")).toBeUndefined();
    expect(parseMonthlyIncome("5k")).toBeUndefined();
    expect(parseMonthlyIncome("10000001")).toBeUndefined();
    expect(parseMonthlyIncome("Infinity")).toBeUndefined();
    expect(parseMonthlyIncome("1e400")).toBeUndefined();
  });
  it("accepts the upper limit exactly", () => {
    expect(parseMonthlyIncome("10000000")).toBe(10000000);
  });
});
