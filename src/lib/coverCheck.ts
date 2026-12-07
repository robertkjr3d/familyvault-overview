import { convertToSgd, type FxRates } from "@/lib/format";

// Insurance cover check (replaces the old "Insurance Coverage Snapshot").
//
// Compares each earning adult's recorded cover with Singapore's rule-of-thumb
// guidance, per person:
//   - Death and total permanent disability (TPD): 9 x yearly income
//   - Critical illness: 4 x yearly income
// Sources: MoneySense "Basic Financial Planning Guide" and the Life Insurance
// Association Singapore "Protection Gap Study 2022" (averages of 9.0x and 3.9x).
// These are national AVERAGES for working adults, not a personal plan, which is
// why the card says "estimate".
//
// This file is pure: no React, no database. Everything is passed in so it can
// be tested exactly.

export const DEATH_TPD_MULTIPLE = 9;
export const CRITICAL_ILLNESS_MULTIPLE = 4;
// Working-age window. The LIA study covers ages 20 to 69 with dependants;
// MoneySense's guide is for working adults. Below 20 there is no benchmark.
// From 65 (retirement) the need falls and depends on estate and spouse, so no
// bar is shown.
export const MIN_AGE = 20;
export const RETIREMENT_AGE = 65;

// Policy categories (see INSURANCE_CATEGORIES in options.ts):
//  - Life and Mortgage sum assured count as death and TPD cover.
//  - Critical Illness sum assured counts as critical illness cover.
//  - Everything else is NOT counted: Health (no lump sum), Personal Accident
//    (accidents only), Disability (may be a monthly benefit), Car, Home,
//    Travel, Other.
const DEATH_TPD_CATEGORIES = new Set(["Life", "Mortgage"]);
const CRITICAL_ILLNESS_CATEGORIES = new Set(["Critical Illness"]);

export type CoverMember = {
  id: string;
  name: string;
  emoji?: string | null;
  birth_year?: number | null;
  monthly_income?: number | string | null;
};

export type CoverPolicy = {
  member_id?: string | null;
  category?: string | null;
  status?: string | null;
  sum_assured?: number | string | null;
  currency?: string | null;
};

export type CoverStatus = "meets" | "below" | "none";

export type CoverBar = {
  held: number; // SGD
  target: number; // SGD
  ratio: number; // held / target
  status: CoverStatus;
  // Whole-number percentage for display. Never shows 100 while below the
  // guide, and never shows 0 while some cover exists.
  pct: number;
};

export type PersonCover = {
  memberId: string;
  name: string;
  emoji: string | null;
  monthlyIncome: number;
  annualIncome: number;
  age: number | null;
  death: CoverBar;
  ci: CoverBar;
};

export type CoverCheckResult = {
  // People with a monthly income and in the working-age window: bars shown.
  people: PersonCover[];
  // People who hold at least one counted policy but have no income entered
  // (so no bar can be shown). Children and people 65+ are never listed.
  needIncome: { id: string; name: string }[];
  // People 65 or over with an income entered: no bar by design.
  retired: { id: string; name: string }[];
  // Counted-category active policies not linked to any person.
  unassignedPolicies: number;
  // Counted-category active policies with no sum assured entered.
  missingSumAssured: number;
  // Foreign-currency sum assured that could not be converted (no cached rate)
  // and therefore is NOT included in the figures above.
  unconvertedPolicies: number;
  // True if any counted policy is in a foreign currency (for the FX note).
  hasForeign: boolean;
  // One summary for the Financial Health line.
  overall: "unset" | "pass" | "warning";
  meetingCount: number; // people meeting BOTH guides
};

function toNumber(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
}

function makeBar(held: number, target: number): CoverBar {
  const ratio = target > 0 ? held / target : 0;
  const status: CoverStatus = held <= 0 ? "none" : ratio >= 1 ? "meets" : "below";
  let pct: number;
  if (status === "none") pct = 0;
  else if (status === "meets") pct = Math.floor(ratio * 100);
  else pct = Math.min(99, Math.max(1, Math.floor(ratio * 100)));
  return { held, target, ratio, status, pct };
}

export function computeCoverCheck({
  members,
  policies,
  fx,
  currentYear,
}: {
  members: CoverMember[];
  policies: CoverPolicy[];
  fx: FxRates | null | undefined;
  currentYear: number;
}): CoverCheckResult {
  const heldDeath = new Map<string, number>();
  const heldCi = new Map<string, number>();
  const hasCountedPolicy = new Set<string>();
  let unassignedPolicies = 0;
  let missingSumAssured = 0;
  let unconvertedPolicies = 0;
  let hasForeign = false;

  for (const p of policies) {
    if (p.status === "inactive") continue;
    const cat = p.category ?? "";
    const isDeath = DEATH_TPD_CATEGORIES.has(cat);
    const isCi = CRITICAL_ILLNESS_CATEGORIES.has(cat);
    if (!isDeath && !isCi) continue;

    const amount = toNumber(p.sum_assured);
    if (!p.member_id) {
      unassignedPolicies += 1;
      continue;
    }
    hasCountedPolicy.add(p.member_id);
    if (amount <= 0) {
      missingSumAssured += 1;
      continue;
    }
    const currency = p.currency || "SGD";
    if (currency !== "SGD") hasForeign = true;
    const sgd = convertToSgd(amount, currency, fx);
    if (sgd == null) {
      unconvertedPolicies += 1;
      continue;
    }
    const bucket = isDeath ? heldDeath : heldCi;
    bucket.set(p.member_id, (bucket.get(p.member_id) ?? 0) + sgd);
  }

  const people: PersonCover[] = [];
  const needIncome: { id: string; name: string }[] = [];
  const retired: { id: string; name: string }[] = [];

  for (const m of members) {
    const monthlyIncome = toNumber(m.monthly_income);
    const birthYear = m.birth_year ? Number(m.birth_year) : null;
    const age = birthYear && Number.isFinite(birthYear) ? currentYear - birthYear : null;

    if (age !== null && age < MIN_AGE) continue; // no benchmark for children
    if (age !== null && age >= RETIREMENT_AGE) {
      if (monthlyIncome > 0) retired.push({ id: m.id, name: m.name });
      continue;
    }
    if (monthlyIncome <= 0) {
      if (hasCountedPolicy.has(m.id)) needIncome.push({ id: m.id, name: m.name });
      continue;
    }
    const annualIncome = monthlyIncome * 12;
    people.push({
      memberId: m.id,
      name: m.name,
      emoji: m.emoji ?? null,
      monthlyIncome,
      annualIncome,
      age,
      death: makeBar(heldDeath.get(m.id) ?? 0, annualIncome * DEATH_TPD_MULTIPLE),
      ci: makeBar(heldCi.get(m.id) ?? 0, annualIncome * CRITICAL_ILLNESS_MULTIPLE),
    });
  }

  const meetingCount = people.filter(
    (p) => p.death.status === "meets" && p.ci.status === "meets",
  ).length;

  return {
    people,
    needIncome,
    retired,
    unassignedPolicies,
    missingSumAssured,
    unconvertedPolicies,
    hasForeign,
    overall: people.length === 0 ? "unset" : meetingCount === people.length ? "pass" : "warning",
    meetingCount,
  };
}

// The dashboard can be filtered to one family member, and its policy list is
// then already limited to that person. The people list must be limited the
// same way, otherwise everyone else would wrongly show "No cover recorded".
export function scopeMembers<T extends { id: string }>(members: T[], memberFilter: string): T[] {
  return memberFilter === "all" ? members : members.filter((m) => m.id === memberFilter);
}

// Parses the monthly income typed on the Members page. Blank means "not set"
// (null). Returns undefined for a value that is not a sensible amount, so the
// caller can refuse to save instead of storing nonsense.
export function parseMonthlyIncome(raw: string): number | null | undefined {
  const t = raw.replace(/,/g, "").trim();
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return undefined;
  return Math.round(n * 100) / 100;
}
