import { Link } from "@tanstack/react-router";
import { fmtMoney, type FxRates } from "@/lib/format";
import { FxInfoNote } from "@/components/FxInfoNote";
import { InfoTip } from "@/components/InfoTip";
import {
  DEATH_TPD_MULTIPLE,
  CRITICAL_ILLNESS_MULTIPLE,
  type CoverBar,
  type CoverCheckResult,
} from "@/lib/coverCheck";

// Dashboard card for the per-person insurance cover check. All the numbers come
// from computeCoverCheck() in src/lib/coverCheck.ts; this file only displays them.

const COVER_STATUS = {
  meets: { label: "Meets guide", bar: "bg-settled", text: "text-settled" },
  below: { label: "Below guide", bar: "bg-review", text: "text-review" },
  none: { label: "No cover recorded", bar: "bg-urgent", text: "text-urgent" },
} as const;

function CoverBarRow({ label, bar }: { label: string; bar: CoverBar }) {
  const cfg = COVER_STATUS[bar.status];
  const width = Math.min(bar.ratio * 100, 100);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="font-semibold">{label}</span>
        <span className={`font-semibold ${cfg.text}`}>
          {cfg.label}
          {bar.status === "below" ? ` · ${bar.pct}%` : ""}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full ${cfg.bar}`} style={{ width: `${width}%` }} />
      </div>
      <div className="mt-0.5 text-[10px] text-muted-foreground">
        {fmtMoney(bar.held)} of {fmtMoney(bar.target)}
      </div>
    </div>
  );
}

export function InsuranceCoverCheckCard({
  result,
  fx,
}: {
  result: CoverCheckResult;
  fx?: FxRates | null;
}) {
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const names = (list: { name: string }[]) => list.map((x) => x.name).join(", ");

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-bold">Insurance Cover Check</h2>
        <Link to="/insurance" className="text-xs font-semibold text-primary">
          View policies →
        </Link>
      </div>

      {result.people.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Add each person&apos;s monthly income in{" "}
          <Link to="/members" className="font-semibold text-primary underline">
            Members
          </Link>{" "}
          to compare their cover with Singapore guidance.
          {result.needIncome.length > 0 && <> Needed for: {names(result.needIncome)}.</>}
        </p>
      ) : (
        <div className="space-y-4">
          {result.people.map((p) => (
            <div key={p.memberId} className="space-y-2">
              <div className="text-xs font-bold">
                {p.emoji ? `${p.emoji} ` : ""}
                {p.name}
              </div>
              <CoverBarRow label="Death & TPD" bar={p.death} />
              <CoverBarRow label="Critical illness" bar={p.ci} />
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 space-y-0.5 text-[10px] text-muted-foreground">
        {result.people.length > 0 && result.needIncome.length > 0 && (
          <p>Add monthly income in Members to include {names(result.needIncome)}.</p>
        )}
        {result.retired.length > 0 && (
          <p>{names(result.retired)}: guide not shown (65 and over).</p>
        )}
        {result.unassignedPolicies > 0 && (
          <p>
            {result.unassignedPolicies}{" "}
            {plural(result.unassignedPolicies, "policy is", "policies are")} not linked to a person
            (set &quot;Insured&quot;) and not counted.
          </p>
        )}
        {result.missingSumAssured > 0 && (
          <p>
            {result.missingSumAssured}{" "}
            {plural(result.missingSumAssured, "policy is", "policies are")} missing a sum assured.
          </p>
        )}
        {result.unconvertedPolicies > 0 && (
          <p>
            {result.unconvertedPolicies} foreign-currency{" "}
            {plural(result.unconvertedPolicies, "policy is", "policies are")} not counted (no
            exchange rate yet).
          </p>
        )}
        <p>
          Guide: {DEATH_TPD_MULTIPLE} × yearly income for death and TPD, {CRITICAL_ILLNESS_MULTIPLE}{" "}
          × for critical illness. Estimate only, not advice.
          <span className="ml-1 inline-flex align-middle">
            <InfoTip label="How this cover check works">
              Yearly income is 12 × the monthly income in Members. Counts active Life and Mortgage
              policies for death and TPD, and Critical Illness policies for critical illness, in
              Singapore dollars. Not counted: Health, Personal Accident, Disability, Car, Home,
              Travel and Other policies. Add CPF Dependants&apos; Protection or employer cover as
              policies if you want them counted. Savings, loans and your family&apos;s situation are
              not included, and lower earners may need more than these averages. Source: MoneySense
              and the Life Insurance Association Singapore.
            </InfoTip>
          </span>
          {result.hasForeign && <FxInfoNote fx={fx} />}
        </p>
        <Link to="/insurance" className="inline-block font-semibold text-primary">
          Add sum assured →
        </Link>
      </div>
    </section>
  );
}
