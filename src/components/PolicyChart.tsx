import { useEffect, useState, useMemo } from "react";
import { ChevronDown, ChevronUp, LineChart as LineChartIcon, X } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ComposedChart,
  Area,
  Bar,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";
import {
  getAdvisorPolicyChart,
  upsertAdvisorPolicyChart,
  deleteAdvisorPolicyChart,
  listAdvisorPolicyCharts,
} from "@/lib/advisorAccess";
import {
  expandPhasesToYearlyBars,
  buildDefaultPhases,
  findPolicyChanges,
  applyPolicyRows,
  withCumulative,
  withCapital,
  computeBreakEven,
  hasCapital,
  allCapitalGuaranteed,
  annualisedReturns,
  formatReturn,
  capitalAtAge,
  type BreakEven,
  type ChartPhase,
  type ChartPhaseDirection,
  type ChartPhaseFrequency,
} from "@/lib/policyChartMath";
import { fmtMoney } from "@/lib/format";
import { MoneyInput } from "@/components/MoneyInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type AdvisorPolicyChartSummary = {
  id: string;
  title: string | null;
  phases: ChartPhase[];
  recordId: string;
  recordCategory: "insurance" | "investments";
  policyName: string;
  currency: string | null;
  updatedAt: string;
};

// Colours are chosen to stay away from the three running-total line colours below (magenta,
// teal, blue), so a policy's bars are never mistaken for a total line. With more than 6
// policies the colours repeat.
// Each policy in the compare view gets a {dark, light} pair from the same
// hue — dark for "pay in", light for "pay out" — rather than one color at
// two opacities. Opacity-only differentiation (the first version of this)
// read as "the same color" on at least one real screen/browser, per
// direct user feedback — distinct lightness values are unambiguous even
// on a washed-out display, which opacity alone isn't.
const CHART_COLOR_PAIRS: { dark: string; light: string }[] = [
  { dark: "#b91c1c", light: "#fca5a5" }, // red
  { dark: "#b45309", light: "#fcd34d" }, // amber
  { dark: "#15803d", light: "#86efac" }, // green
  { dark: "#7c2d12", light: "#fdba74" }, // brown / orange
  { dark: "#4d7c0f", light: "#bef264" }, // lime
  { dark: "#334155", light: "#cbd5e1" }, // slate
];

// The running-total lines (single chart and consolidated chart share these). They sit on top
// of the yearly bars, so they must be dark and bold, and must not look like the bars: the
// bars are red (pay in) and green (pay out), so the lines use magenta and teal, which are
// different hues. The third line is the "if cashed in" total (capital + payouts received).
const LINE_PAID_IN = "#c026d3"; // magenta
const LINE_RECEIVED = "#0d9488"; // teal
const LINE_VALUE = "#2563eb"; // blue
const LINE_WIDTH = 3;

// What the adviser-facing screens call the "capital" row type. The stored value stays "capital"
// (older saved charts), but on screen it is a cash / surrender value, never "capital": MAS and
// LIA have warned against describing investment-linked policies as capital guaranteed.
const CAPITAL_LABEL = "Cash value";

// Abbreviates large axis values (70000 -> "70k", 1250000 -> "1.25M") so the
// y-axis never gets clipped for realistic premium/payout figures — the
// bug this fixes was a 6-digit premium showing as "0000" because the
// axis column wasn't wide enough for the full unabbreviated number.
function tickAbbrev(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 2)}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(abs % 1_000 === 0 ? 0 : 1)}k`;
  return String(v);
}

function newPhaseId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `p${Date.now()}${Math.random()}`;
}

// A phase with an age outside 0-100 (almost always a bad upstream date
// feeding buildDefaultPhases, not something the FA typed on purpose) gets
// a plain-English message here instead of the raw zod validation array —
// buildDefaultPhases already clamps its own output, so this only fires
// for a phase the FA edited by hand into an out-of-range value.
function validatePhases(phases: ChartPhase[]): string | null {
  for (const p of phases) {
    if (p.startAge < 0 || p.startAge > 100 || p.endAge < 0 || p.endAge > 100) {
      return `"${p.label}" has an age outside 0-100 - check the start/end age.`;
    }
    if (p.endAge < p.startAge && (p.frequency !== "lump-sum" || p.direction === "capital")) {
      return `"${p.label}"'s end age is before its start age.`;
    }
  }
  return null;
}

// Shared by both AdvisorHome.tsx (for the per-record "(1) Displayed"
// label) and PolicyChartCompareSection — one query, one place that knows
// which charts exist for this client and which are currently toggled on
// in the compare view. "Displayed" is deliberately local-only state (not
// persisted) — it resets on page reload, same as the pre-existing
// compare-view toggle behavior before this change.
export function usePolicyCharts(householdId: string, memberId: string) {
  const { data: charts } = useQuery({
    queryKey: ["advisor-policy-charts", householdId, memberId],
    queryFn: () => listAdvisorPolicyCharts({ data: { householdId, memberId } }),
  });
  const [displayedIds, setDisplayedIds] = useState<Set<string>>(new Set());
  return {
    charts: charts as AdvisorPolicyChartSummary[] | undefined,
    displayedIds,
    setDisplayedIds,
  };
}

// ============================================================
// Per-record phase editor — a "Policy chart" toggle button + inline panel,
// same interaction shape as RecordNote in AdvisorHome.tsx.
// ============================================================
export function PolicyChartToggle({
  recordId,
  recordCategory,
  householdId,
  memberId,
  charts,
  displayedIds,
  setDisplayedIds,
}: {
  recordId: string;
  recordCategory: "insurance" | "investments";
  householdId: string;
  memberId: string;
  charts: AdvisorPolicyChartSummary[] | undefined;
  displayedIds: Set<string>;
  setDisplayedIds: (updater: (prev: Set<string>) => Set<string>) => void;
}) {
  const [open, setOpen] = useState(false);
  const existing = charts?.find((c) => c.recordId === recordId);
  const isDisplayed = existing ? displayedIds.has(existing.id) : false;

  let label = "Policy chart";
  if (!open && existing) label = `Policy chart (1)${isDisplayed ? " \u00b7 Displayed" : ""}`;
  else if (open) label = "Hide chart";

  return (
    <div className="mt-2">
      <button
        type="button"
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
        onPointerDown={(e) => {
          e.preventDefault();
          setOpen((v) => !v);
        }}
      >
        <LineChartIcon className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
        {open ? (
          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>
      {open && (
        <PolicyChartEditor
          recordId={recordId}
          recordCategory={recordCategory}
          householdId={householdId}
          memberId={memberId}
          setDisplayedIds={setDisplayedIds}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function PolicyChartEditor({
  recordId,
  recordCategory,
  householdId,
  memberId,
  setDisplayedIds,
  onClose,
}: {
  recordId: string;
  recordCategory: "insurance" | "investments";
  householdId: string;
  memberId: string;
  setDisplayedIds: (updater: (prev: Set<string>) => Set<string>) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [phases, setPhases] = useState<ChartPhase[] | null>(null); // null until seeded from the query below
  const [title, setTitle] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["advisor-policy-chart", householdId, memberId, recordId],
    queryFn: () =>
      getAdvisorPolicyChart({ data: { householdId, memberId, recordCategory, recordId } }),
  });

  // Seed local editable state exactly once when the query resolves — from
  // the saved chart if one exists, otherwise from buildDefaultPhases. Not
  // a useEffect: this file's other components avoid them elsewhere for
  // sync-on-every-render (RecordNote does the same pattern with useState
  // initializers), so this mirrors that instead of introducing a new
  // pattern for one component.
  if (phases === null && data) {
    const saved = data.chart;
    if (saved) {
      setPhases(saved.phases as ChartPhase[]);
      setTitle(saved.title ?? "");
    } else {
      setPhases(
        buildDefaultPhases(
          data.policy as Parameters<typeof buildDefaultPhases>[0],
          data.memberBirthYear,
        ),
      );
    }
    // Falls through to render with phases still null on THIS render pass;
    // the setState above triggers a re-render where phases is populated.
  }

  const saveMutation = useMutation({
    mutationFn: () =>
      upsertAdvisorPolicyChart({
        data: {
          householdId,
          memberId,
          recordId,
          recordCategory,
          title: title.trim() || undefined,
          phases: phases ?? [],
        },
      }),
    onSuccess: (result) => {
      toast.success("Chart added to the consolidated chart");
      // Saving a chart also shows it in the compare view immediately —
      // an FA who just built a chart wants to show it right away, not
      // hunt for a second toggle elsewhere on the page.
      setDisplayedIds((prev) => new Set(prev).add(result.chartId));
      void queryClient.invalidateQueries({
        queryKey: ["advisor-policy-chart", householdId, memberId, recordId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["advisor-policy-charts", householdId, memberId],
      });
    },
    onError: (err: unknown) =>
      toast.error(err instanceof Error ? err.message : "Unable to save chart."),
  });

  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!data?.chart) throw new Error("Nothing to delete yet.");
      return deleteAdvisorPolicyChart({ data: { chartId: data.chart.id } });
    },
    onSuccess: () => {
      toast.success("Chart removed");
      if (data?.chart) {
        const removedId = data.chart.id;
        setDisplayedIds((prev) => {
          const next = new Set(prev);
          next.delete(removedId);
          return next;
        });
      }
      void queryClient.invalidateQueries({
        queryKey: ["advisor-policy-chart", householdId, memberId, recordId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["advisor-policy-charts", householdId, memberId],
      });
    },
    onError: (err: unknown) =>
      toast.error(err instanceof Error ? err.message : "Unable to remove chart."),
  });

  // One row per age: yearly bars + running totals + (when the adviser entered any) the capital
  // the client could withdraw and the "total value if cashed in".
  const bars = useMemo(
    () => withCapital(withCumulative(expandPhasesToYearlyBars(phases ?? [])), phases ?? []),
    [phases],
  );
  const capitalUsed = hasCapital(phases ?? []);
  const breakEven = useMemo(() => computeBreakEven(bars), [bars]);

  // A clear way to close the panel, shown whether it is loading or ready.
  const closeButton = (
    <div className="flex items-center justify-between">
      <span className="text-xs font-semibold">Simplified policy chart</span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-7 gap-1 px-2 text-xs"
        onClick={onClose}
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
        Close
      </Button>
    </div>
  );

  if (isLoading || phases === null) {
    return (
      <div className="mt-2 space-y-2 rounded-lg border border-dashed border-border/60 p-3">
        {closeButton}
        <p className="text-xs text-muted-foreground">Loading...</p>
      </div>
    );
  }

  // A saved chart keeps its own copy of the figures. When the client has changed the policy
  // since the chart was saved, say so and offer to refresh the rows that came from the policy
  // (never the rows the adviser added). Nothing is saved until the adviser saves.
  const freshFromPolicy = data
    ? buildDefaultPhases(
        data.policy as Parameters<typeof buildDefaultPhases>[0],
        data.memberBirthYear,
      )
    : [];
  const policyUpdatedAt = (data?.policy as { updated_at?: string | null } | undefined)?.updated_at;
  const policyChanges =
    data?.chart && policyUpdatedAt && new Date(policyUpdatedAt) > new Date(data.chart.updated_at)
      ? findPolicyChanges(phases, freshFromPolicy)
      : [];

  function updatePhase(id: string, patch: Partial<ChartPhase>) {
    setPhases((prev) => (prev ?? []).map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }
  function removePhase(id: string) {
    setPhases((prev) => (prev ?? []).filter((p) => p.id !== id));
  }
  function addPhase() {
    setPhases((prev) => [
      ...(prev ?? []),
      {
        id: newPhaseId(),
        label: "New phase",
        direction: "in",
        startAge: 30,
        endAge: 30,
        amount: 0,
        frequency: "annual",
      },
    ]);
  }
  // "Capital available" starts the year after the last premium (e.g. a 3-year premium term
  // starting at 30 -> from 33), and stays available to the end unless the adviser changes it.
  function addCapital() {
    setPhases((prev) => {
      const list = prev ?? [];
      const premiumEnds = list.filter((p) => p.direction === "in").map((p) => p.endAge);
      const startAge = premiumEnds.length > 0 ? Math.min(100, Math.max(...premiumEnds) + 1) : 30;
      return [
        ...list,
        {
          id: newPhaseId(),
          label: CAPITAL_LABEL,
          direction: "capital",
          startAge,
          endAge: 100,
          amount: 0,
          frequency: "lump-sum",
        },
      ];
    });
  }
  function handleSave() {
    const problem = validatePhases(phases ?? []);
    if (problem) {
      toast.error(problem);
      return;
    }
    saveMutation.mutate();
  }

  return (
    <div className="mt-2 space-y-3 rounded-lg border border-dashed border-border/60 p-3">
      {closeButton}
      {policyChanges.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-review/10 p-2 text-xs text-review-foreground">
          <span>
            The client changed this policy after you saved the chart (
            {policyChanges.map((c) => c.label).join(", ")}). Rows you added stay as they are.
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            onClick={() => setPhases((prev) => applyPolicyRows(prev ?? [], freshFromPolicy))}
          >
            Update from policy
          </Button>
        </div>
      )}
      {data?.memberBirthYear == null && (
        <p className="rounded-md bg-review/10 p-2 text-[10px] text-review-foreground">
          No birth year on file, so ages are relative years, not real ages.
        </p>
      )}

      {bars.length > 0 && (
        <div>
          <div className="h-40 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {/* barCategoryGap near 0 (not a fixed oversized barSize) is deliberate: with up to
                  ~70 yearly categories (age 30-100), a fixed pixel bar width would either force
                  the chart to overflow/scroll (changing how the age axis reads) or overlap once
                  the chart narrows on a phone. Shrinking the gap between categories instead makes
                  each bar fill nearly its whole year-slot — the standard technique for many
                  categories in limited width (sometimes called a "barcode" density pattern) —
                  without touching the age scale or spacing at all; every age still gets exactly
                  one evenly-spaced slot, just a thinner sliver of empty space around it. */}
              <ComposedChart
                data={bars}
                margin={{ top: 4, right: 8, left: 4, bottom: 0 }}
                barCategoryGap={1}
                barGap={0}
              >
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis
                  dataKey="age"
                  ticks={ageTicks(bars.map((b) => b.age))}
                  interval={0}
                  tick={{ fontSize: 10, fill: "var(--color-chart-axis)" }}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fontSize: 10, fill: "var(--color-chart-axis)" }}
                  width={44}
                  tickFormatter={tickAbbrev}
                />
                {/* Right axis is deliberately separate from the left — cumulative totals run into
                    the hundreds of thousands while a single year's premium/payout is a fraction of
                    that. Sharing one axis would either flatten the bars to invisible slivers or
                    crush the axis scale for the running totals; two axes keep both readable. */}
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fontSize: 10, fill: "var(--color-chart-axis)" }}
                  width={44}
                  tickFormatter={tickAbbrev}
                />
                <Tooltip content={<ChartTooltip capitalUsed={capitalUsed} />} />
                {capitalUsed && (
                  <Area
                    yAxisId="right"
                    type="stepAfter"
                    dataKey="capital"
                    name="Cash value"
                    fill={LINE_VALUE}
                    fillOpacity={0.12}
                    stroke="none"
                    activeDot={false}
                  />
                )}
                <Bar yAxisId="left" dataKey="in" name="Pay in" fill="#b91c1c" />
                <Bar yAxisId="left" dataKey="out" name="Pay out" fill="#15803d" />
                <Line
                  yAxisId="right"
                  type="linear"
                  dataKey="cumulativeIn"
                  name="Total paid in"
                  stroke={LINE_PAID_IN}
                  strokeWidth={LINE_WIDTH}
                  dot={false}
                />
                <Line
                  yAxisId="right"
                  type="linear"
                  dataKey="cumulativeOut"
                  name="Total received"
                  stroke={LINE_RECEIVED}
                  strokeWidth={LINE_WIDTH}
                  dot={false}
                />
                {capitalUsed && (
                  <Line
                    yAxisId="right"
                    type="linear"
                    dataKey="totalValue"
                    name="Total if surrendered (cash value + received)"
                    stroke={LINE_VALUE}
                    strokeWidth={LINE_WIDTH}
                    dot={false}
                  />
                )}
                {(capitalUsed ? breakEven.withCapital : breakEven.payoutsOnly) != null && (
                  <ReferenceLine
                    yAxisId="right"
                    x={(capitalUsed ? breakEven.withCapital : breakEven.payoutsOnly) as number}
                    stroke={LINE_VALUE}
                    strokeDasharray="4 3"
                    label={{
                      value: `Break-even age ${capitalUsed ? breakEven.withCapital : breakEven.payoutsOnly}`,
                      position: breakEvenLabelPosition(
                        (capitalUsed ? breakEven.withCapital : breakEven.payoutsOnly) as number,
                        bars[0].age,
                        bars[bars.length - 1].age,
                      ),
                      fontSize: 10,
                      fontWeight: 700,
                      fill: LINE_VALUE,
                    }}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="text-center text-[9px] text-muted-foreground">Age</p>
          <ChartKey capitalUsed={capitalUsed} showBars />
          <BreakEvenNote
            breakEven={breakEven}
            capitalUsed={capitalUsed}
            capitalGuaranteed={allCapitalGuaranteed(phases ?? [])}
            paidAnything={(bars[bars.length - 1]?.cumulativeIn ?? 0) > 0}
            receivedAnything={(bars[bars.length - 1]?.cumulativeOut ?? 0) > 0}
          />
        </div>
      )}

      <Input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Chart title (optional, e.g. 'Retirement plan')"
        className="h-7 text-xs"
      />

      <div className="space-y-2">
        {(phases ?? []).map((p) => (
          <PhaseRow
            key={p.id}
            phase={p}
            onChange={(patch) => updatePhase(p.id, patch)}
            onRemove={() => removePhase(p.id)}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            onClick={addPhase}
          >
            + Add phase
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            onClick={addCapital}
          >
            + Cash value
          </Button>
        </div>
        <div className="flex gap-2">
          {data?.chart && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-muted-foreground"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              Remove chart
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            className="h-7 px-3 text-xs"
            disabled={saveMutation.isPending || (phases ?? []).length === 0}
            onClick={handleSave}
          >
            {saveMutation.isPending ? "Saving..." : "Add to consolidated chart"}
          </Button>
        </div>
      </div>
    </div>
  );
}

const DIRECTIONS: { value: ChartPhaseDirection; label: string }[] = [
  { value: "in", label: "Pay in" },
  { value: "out", label: "Pay out" },
  { value: "capital", label: "Cash value (if surrendered)" },
];
const FREQUENCIES: { value: ChartPhaseFrequency; label: string }[] = [
  { value: "annual", label: "Per year" },
  { value: "monthly", label: "Per month" },
  { value: "lump-sum", label: "One-time" },
];

// The editor's controls share one look: 32px tall (easier to hit than the old 24px), 16px text on
// phones (smaller text makes iPhone Safari zoom the page when a field is tapped) and 12px from
// the md breakpoint up. The shared Input already switches to 14px at md, which is what used to
// cut the last "0" off "100", so every size here is set for both breakpoints.
const FIELD_TEXT = "text-base md:text-xs";
const SELECT_CLASS = `h-8 w-full rounded border border-input bg-background px-1.5 ${FIELD_TEXT}`;

// A plain integer text field (0-100) - deliberately NOT type="number" (the GOV.UK Design System
// team's guidance for numbers like this): native spin arrows overlap the text on narrow widths,
// and number inputs silently throw away what they do not accept.
function AgeField({
  value,
  onChange,
  disabled,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <Input
      type="text"
      inputMode="numeric"
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) =>
        onChange(Math.max(0, Math.min(100, Number(e.target.value.replace(/[^0-9]/g, "")) || 0)))
      }
      className={`h-8 w-14 px-1 text-center ${FIELD_TEXT}`}
    />
  );
}

// Money field with thousands commas ("110,000") using the app's shared MoneyInput. The text being
// typed is kept here, so "2." and "0.5" can be typed (the number alone would swallow the dot),
// and it re-syncs if the amount is changed from outside.
function AmountField({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => {
    if ((Number(text) || 0) !== value) setText(value ? String(value) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to the amount changing from outside
  }, [value]);
  return (
    <MoneyInput
      size="sm"
      value={text}
      placeholder="Amount"
      onChange={(raw) => {
        const clean = raw.replace(/-/g, ""); // amounts are never negative here
        setText(clean);
        onChange(Number(clean) || 0);
      }}
    />
  );
}

function PhaseRow({
  phase,
  onChange,
  onRemove,
}: {
  phase: ChartPhase;
  onChange: (patch: Partial<ChartPhase>) => void;
  onRemove: () => void;
}) {
  const isCapital = phase.direction === "capital";

  // Switching a row to or from "Cash value" also resets the fields that mean something
  // different for it: a cash value is a single amount that is available from one age to another
  // (to 100 = for as long as the chart runs), never a monthly or yearly flow.
  function changeDirection(direction: ChartPhaseDirection) {
    if (direction === "capital") {
      onChange({
        direction,
        frequency: "lump-sum",
        endAge: 100,
        label: phase.label === "New phase" ? CAPITAL_LABEL : phase.label,
      });
    } else if (phase.direction === "capital") {
      onChange({
        direction,
        frequency: "annual",
        endAge: phase.startAge,
        guaranteed: undefined,
        label: phase.label === CAPITAL_LABEL ? "New phase" : phase.label,
      });
    } else {
      onChange({ direction });
    }
  }

  return (
    <div className="space-y-1.5 rounded-md bg-background/60 p-2">
      <div className="flex items-center gap-1.5">
        <Input
          value={phase.label}
          aria-label="Label"
          onChange={(e) => onChange({ label: e.target.value })}
          className={`h-8 flex-1 px-2 ${FIELD_TEXT}`}
          placeholder="Label"
        />
        <button
          type="button"
          onClick={onRemove}
          className="h-8 w-8 shrink-0 rounded text-base text-muted-foreground hover:bg-muted"
          aria-label="Remove phase"
        >
          ×
        </button>
      </div>
      <div className="grid grid-cols-2 items-center gap-1.5 text-xs">
        <select
          value={phase.direction}
          aria-label="Type"
          onChange={(e) => changeDirection(e.target.value as ChartPhaseDirection)}
          className={SELECT_CLASS}
        >
          {DIRECTIONS.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </select>
        {isCapital ? (
          <label className="flex items-center gap-1.5 text-muted-foreground">
            <input
              type="checkbox"
              checked={phase.guaranteed === true}
              onChange={(e) => onChange({ guaranteed: e.target.checked })}
              className="h-4 w-4"
            />
            Guaranteed by the insurer
          </label>
        ) : (
          <select
            value={phase.frequency}
            aria-label="How often"
            onChange={(e) => {
              const frequency = e.target.value as ChartPhaseFrequency;
              onChange(
                frequency === "lump-sum" ? { frequency, endAge: phase.startAge } : { frequency },
              );
            }}
            className={SELECT_CLASS}
          >
            {FREQUENCIES.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        )}
        <div className="flex items-center gap-1 text-muted-foreground">
          <span className="shrink-0">{isCapital ? "From age" : "Age"}</span>
          <AgeField
            label="Start age"
            value={phase.startAge}
            onChange={(startAge) => onChange({ startAge })}
          />
          <span className="shrink-0">to</span>
          <AgeField
            label="End age"
            value={phase.endAge}
            onChange={(endAge) => onChange({ endAge })}
            disabled={!isCapital && phase.frequency === "lump-sum"}
          />
        </div>
        <AmountField value={phase.amount} onChange={(amount) => onChange({ amount })} />
      </div>
      {isCapital && (
        <p className="text-[10px] text-muted-foreground">
          What the client would get if the policy were surrendered at this age, from the
          insurer&apos;s policy illustration. It is not counted as received. Age 100 = for as long
          as the chart runs.
        </p>
      )}
    </div>
  );
}

// ============================================================
// Break-even sentence and the key for the running-total lines
// ============================================================
export function BreakEvenNote({
  breakEven,
  capitalUsed,
  capitalGuaranteed,
  paidAnything,
  receivedAnything,
}: {
  breakEven: BreakEven;
  capitalUsed: boolean;
  /** True only when every cash value shown is marked guaranteed by the insurer. */
  capitalGuaranteed: boolean;
  paidAnything: boolean;
  receivedAnything: boolean;
}) {
  // Nothing to compare when nothing is paid in, or when nothing at all comes back (e.g. term cover).
  if (!paidAnything || (!capitalUsed && !receivedAnything)) return null;

  // Without a cash value the note only appears once payouts have caught up: a chart that was built
  // before this feature existed never gets a new negative sentence added to it.
  if (!capitalUsed) {
    if (breakEven.payoutsOnly == null) return null;
    return (
      <p className="mt-2 text-center text-xs font-semibold" style={{ color: LINE_VALUE }}>
        {`Payouts catch up with the total paid in at about age ${breakEven.payoutsOnly}.`}
      </p>
    );
  }

  // Short on purpose: one headline, one line saying what it rests on, one small warning. The
  // basis is always stated and never implies safety: investment-linked policies are not capital
  // guaranteed, so anything not ticked "guaranteed" is called illustrated.
  const basis = capitalGuaranteed
    ? "Based on guaranteed cash value."
    : "Based on illustrated cash value (not guaranteed).";
  return (
    <div className="mt-2 space-y-0.5 text-center">
      <p className="text-sm font-bold" style={{ color: LINE_VALUE }}>
        {breakEven.withCapital != null
          ? `Break-even at about age ${breakEven.withCapital}`
          : "Break-even not reached within this chart"}
      </p>
      <p className="text-[10px] text-muted-foreground">
        {basis}
        {breakEven.payoutsOnly != null && breakEven.payoutsOnly !== breakEven.withCapital
          ? ` On payouts alone: about age ${breakEven.payoutsOnly}.`
          : ""}
      </p>
      <p className="text-[9px] text-muted-foreground">
        For illustration only. Surrendering early may return less than you paid. The insurer&apos;s
        policy illustration is the official source.
      </p>
    </div>
  );
}

// Which side of the dashed break-even line its label goes on: to the right when the line is in
// the first half of the chart (so the label is not squeezed against the axis), else to the left.
function breakEvenLabelPosition(age: number, firstAge: number, lastAge: number) {
  const ratio = lastAge > firstAge ? (age - firstAge) / (lastAge - firstAge) : 0;
  return ratio < 0.5 ? ("insideTopLeft" as const) : ("insideTopRight" as const);
}

// The key under the chart: two matching columns, paid in on the left and received on the right,
// then (only when a cash value was entered) one bold line for what the client would hold in total.
// `showBars` is false in the consolidated chart, where each policy has its own bar colours and the
// policy list underneath already explains them.
function ChartKey({ capitalUsed, showBars }: { capitalUsed: boolean; showBars: boolean }) {
  const swatchBar = (color: string) => (
    <span
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
      style={{ background: color }}
      aria-hidden="true"
    />
  );
  const swatchLine = (color: string) => (
    <span
      className="inline-block h-[3px] w-5 shrink-0 rounded-full"
      style={{ background: color }}
      aria-hidden="true"
    />
  );
  const column = (title: string, barColor: string, lineColor: string) => (
    <div className="space-y-1">
      <p className="text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      {showBars && (
        <p className="flex items-center gap-1.5">
          {swatchBar(barColor)}
          Each year
        </p>
      )}
      <p className="flex items-center gap-1.5">
        {swatchLine(lineColor)}
        Running total
      </p>
    </div>
  );
  return (
    <div className="mt-2 text-[10px]">
      <div className="grid grid-cols-2 gap-x-4">
        {column("Paid in", "#b91c1c", LINE_PAID_IN)}
        <div className="border-l border-border pl-4">
          {column("Received", "#15803d", LINE_RECEIVED)}
        </div>
      </div>
      {capitalUsed && (
        <div className="mt-2 space-y-0.5 border-t border-border pt-2">
          <p
            className="flex items-center gap-1.5 text-[11px] font-bold"
            style={{ color: LINE_VALUE }}
          >
            {swatchLine(LINE_VALUE)}
            Total if surrendered
            <span className="font-normal text-muted-foreground">(cash value + received)</span>
          </p>
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <span
              className="inline-block h-2.5 w-5 shrink-0 rounded-sm"
              style={{ background: LINE_VALUE, opacity: 0.15 }}
              aria-hidden="true"
            />
            Shaded area = cash value
          </p>
        </div>
      )}
    </div>
  );
}

// What shows when you hover or tap the chart: the same two columns as the key (paid in on the left,
// received on the right), then the cash value and the bold "total if surrendered" underneath.
// It reads the numbers straight off the chart's own row for that age.
export function ChartTooltip({
  active,
  payload,
  capitalUsed,
  policies,
}: {
  active?: boolean;
  payload?: { payload: Record<string, number> }[];
  capitalUsed: boolean;
  /** Consolidated chart with several policies: also lists each one's amounts for the year. */
  policies?: { id: string; name: string }[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0].payload;
  const money = (n: number | undefined) => fmtMoney(n ?? 0, undefined);
  const byPolicy = (policies ?? []).filter(
    (p) => (row[`${p.id}_in`] || 0) + (row[`${p.id}_out`] || 0) > 0,
  );
  const col = (title: string, year: number, total: number, color: string) => (
    <div className="space-y-0.5">
      <p className="text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      <p className="flex justify-between gap-3">
        <span className="text-muted-foreground">This year</span>
        <span>{money(year)}</span>
      </p>
      <p className="flex justify-between gap-3 font-semibold" style={{ color }}>
        <span>Total so far</span>
        <span>{money(total)}</span>
      </p>
    </div>
  );
  return (
    <div className="min-w-[250px] rounded-lg border border-border bg-card p-2.5 text-[11px] shadow-md">
      <p className="mb-1.5 text-xs font-bold">Age {row.age}</p>
      <div className="grid grid-cols-2 gap-x-3">
        {col("Paid in", row.in, row.cumulativeIn, LINE_PAID_IN)}
        <div className="border-l border-border pl-3">
          {col("Received", row.out, row.cumulativeOut, LINE_RECEIVED)}
        </div>
      </div>
      {capitalUsed && (
        <div className="mt-1.5 space-y-0.5 border-t border-border pt-1.5">
          <p className="flex justify-between gap-3 text-muted-foreground">
            <span>Cash value</span>
            <span>{money(row.capital)}</span>
          </p>
          <p className="flex justify-between gap-3 text-xs font-bold" style={{ color: LINE_VALUE }}>
            <span>Total if surrendered</span>
            <span>{money(row.totalValue)}</span>
          </p>
          {Number.isFinite(row.annualReturn) && (
            <p
              className="flex justify-between gap-3 text-[11px] font-semibold"
              style={{ color: LINE_VALUE }}
            >
              <span>Average return per year (IRR)</span>
              <span>{formatReturn(row.annualReturn)}</span>
            </p>
          )}
        </div>
      )}
      {byPolicy.length > 0 && (
        <div className="mt-1.5 space-y-0.5 border-t border-border pt-1.5 text-[10px] text-muted-foreground">
          {byPolicy.map((p) => (
            <p key={p.id} className="flex justify-between gap-3">
              <span className="truncate">{p.name}</span>
              <span className="shrink-0">
                in {money(row[`${p.id}_in`])} · out {money(row[`${p.id}_out`])}
              </span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// One axis label every 5 years (35, 40, 45 ...): the previous every-3 ticks sometimes crowded
// together (e.g. "71 73"). Falls back to every age for a very short chart.
function ageTicks(ages: number[]): number[] {
  const fives = ages.filter((a) => a % 5 === 0);
  return fives.length >= 2 ? fives : ages;
}

// ============================================================
// Compare view - every saved chart for this client, toggleable, one
// {dark, light} color pair per policy. Renders nothing when the advisor
// hasn't saved any chart yet for this client.
// ============================================================
export function PolicyChartCompareSection({
  charts,
  displayedIds,
  setDisplayedIds,
}: {
  charts: AdvisorPolicyChartSummary[] | undefined;
  displayedIds: Set<string>;
  setDisplayedIds: (updater: (prev: Set<string>) => Set<string>) => void;
}) {
  if (!charts || charts.length === 0) return null;

  function toggle(id: string) {
    setDisplayedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const activeCharts = charts.filter((c) => displayedIds.has(c.id));
  const colorByChartId = new Map(
    charts.map((c, i) => [c.id, CHART_COLOR_PAIRS[i % CHART_COLOR_PAIRS.length]]),
  );

  // Merge each active chart's expanded bars into one age-indexed dataset,
  // with a dedicated {chartId}_in / {chartId}_out pair of series per
  // chart so each policy gets its own bars rather than being summed
  // together (summing would defeat the point of a compare view).
  const ageSet = new Set<number>();
  const expandedByChart = new Map<string, Map<number, { in: number; out: number }>>();
  for (const c of activeCharts) {
    const bars = expandPhasesToYearlyBars(c.phases);
    const byAge = new Map(bars.map((b) => [b.age, { in: b.in, out: b.out }]));
    expandedByChart.set(c.id, byAge);
    for (const b of bars) ageSet.add(b.age);
  }
  const ages = [...ageSet].sort((a, b) => a - b);
  // Combined running totals across every DISPLAYED policy — a household with 3 shared
  // policies but only 2 toggled on should see cumulative lines for just those 2, so this
  // is computed from activeCharts, not all charts. Deliberately a separate running sum from
  // withCumulative (which works on one policy's own bars): this one needs to add up the
  // union across policies at each age first, then run the cumulative total over that union.
  let runningIn = 0;
  let runningOut = 0;
  const merged = ages.map((age) => {
    const row: Record<string, number> = { age };
    let ageTotalIn = 0;
    let ageTotalOut = 0;
    for (const c of activeCharts) {
      const v = expandedByChart.get(c.id)?.get(age);
      row[`${c.id}_in`] = v?.in ?? 0;
      row[`${c.id}_out`] = v?.out ?? 0;
      ageTotalIn += v?.in ?? 0;
      ageTotalOut += v?.out ?? 0;
    }
    runningIn += ageTotalIn;
    runningOut += ageTotalOut;
    row.in = ageTotalIn;
    row.out = ageTotalOut;
    row.cumulativeIn = runningIn;
    row.cumulativeOut = runningOut;
    // Capital the client could withdraw across every displayed policy at this age, and what
    // they would hold in total if they cashed everything in (payouts received + that capital).
    let ageCapital = 0;
    for (const c of activeCharts) ageCapital += capitalAtAge(c.phases, age);
    row.capital = ageCapital;
    row.totalValue = runningOut + ageCapital;
    return row;
  });
  // Average return per year over everything shown together (same rule as a single policy).
  const mergedReturns = annualisedReturns(
    merged.map((r) => ({ age: r.age, in: r.in, out: r.out, capital: r.capital })),
  );
  merged.forEach((r, i) => {
    r.annualReturn = mergedReturns[i] ?? Number.NaN;
  });
  const capitalUsed = activeCharts.some((c) => hasCapital(c.phases));
  const breakEven = computeBreakEven(
    merged.map((r) => ({
      age: r.age,
      cumulativeIn: r.cumulativeIn,
      cumulativeOut: r.cumulativeOut,
      totalValue: r.totalValue,
    })),
  );
  const breakEvenAge = capitalUsed ? breakEven.withCapital : breakEven.payoutsOnly;

  return (
    <section className="mb-4 rounded-2xl border border-border bg-card p-4">
      <h3 className="mb-2 text-sm font-bold">Consolidated chart (simplified)</h3>
      <div className="mb-3 flex flex-wrap gap-2">
        {charts.map((c) => {
          const isOn = displayedIds.has(c.id);
          const pair = colorByChartId.get(c.id)!;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => toggle(c.id)}
              className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-opacity"
              style={{ borderColor: pair.dark, opacity: isOn ? 1 : 0.4 }}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: pair.dark }} />
              {c.title || c.policyName}
            </button>
          );
        })}
      </div>
      {merged.length > 0 ? (
        <div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {/* Same barCategoryGap/barGap tightening as the single-policy chart above, and the
                  same reasoning — this view can have up to ~70 age categories too. */}
              <ComposedChart
                data={merged}
                margin={{ top: 4, right: 8, left: 4, bottom: 0 }}
                barCategoryGap={1}
                barGap={0}
              >
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis
                  dataKey="age"
                  ticks={ageTicks(merged.map((r) => r.age))}
                  interval={0}
                  tick={{ fontSize: 10, fill: "var(--color-chart-axis)" }}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fontSize: 10, fill: "var(--color-chart-axis)" }}
                  width={44}
                  tickFormatter={tickAbbrev}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fontSize: 10, fill: "var(--color-chart-axis)" }}
                  width={44}
                  tickFormatter={tickAbbrev}
                />
                <Tooltip
                  content={
                    <ChartTooltip
                      capitalUsed={capitalUsed}
                      policies={
                        activeCharts.length > 1
                          ? activeCharts.map((c) => ({ id: c.id, name: c.title || c.policyName }))
                          : undefined
                      }
                    />
                  }
                />
                {capitalUsed && (
                  <Area
                    yAxisId="right"
                    type="stepAfter"
                    dataKey="capital"
                    name="Cash value (all shown)"
                    fill={LINE_VALUE}
                    fillOpacity={0.12}
                    stroke="none"
                    activeDot={false}
                  />
                )}
                {activeCharts.map((c) => {
                  const pair = colorByChartId.get(c.id)!;
                  return [
                    <Bar
                      yAxisId="left"
                      key={`${c.id}_in`}
                      dataKey={`${c.id}_in`}
                      name={`${c.title || c.policyName} (in)`}
                      fill={pair.dark}
                    />,
                    <Bar
                      yAxisId="left"
                      key={`${c.id}_out`}
                      dataKey={`${c.id}_out`}
                      name={`${c.title || c.policyName} (out)`}
                      fill={pair.light}
                    />,
                  ];
                })}
                {/* Combined totals across every displayed policy — fixed magenta/teal/blue, distinct
                    from each policy's own color pair above, since these represent the sum of all
                    of them together, not any one policy. */}
                <Line
                  yAxisId="right"
                  type="linear"
                  dataKey="cumulativeIn"
                  name="Total paid in (all shown)"
                  stroke={LINE_PAID_IN}
                  strokeWidth={LINE_WIDTH}
                  dot={false}
                />
                <Line
                  yAxisId="right"
                  type="linear"
                  dataKey="cumulativeOut"
                  name="Total received (all shown)"
                  stroke={LINE_RECEIVED}
                  strokeWidth={LINE_WIDTH}
                  dot={false}
                />
                {capitalUsed && (
                  <Line
                    yAxisId="right"
                    type="linear"
                    dataKey="totalValue"
                    name="Total if surrendered: cash value + received (all shown)"
                    stroke={LINE_VALUE}
                    strokeWidth={LINE_WIDTH}
                    dot={false}
                  />
                )}
                {breakEvenAge != null && (
                  <ReferenceLine
                    yAxisId="right"
                    x={breakEvenAge}
                    stroke={LINE_VALUE}
                    strokeDasharray="4 3"
                    label={{
                      value: `Break-even age ${breakEvenAge}`,
                      position: breakEvenLabelPosition(
                        breakEvenAge,
                        merged[0].age,
                        merged[merged.length - 1].age,
                      ),
                      fontSize: 10,
                      fontWeight: 700,
                      fill: LINE_VALUE,
                    }}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="text-center text-[9px] text-muted-foreground">Age</p>
          <ChartKey capitalUsed={capitalUsed} showBars={false} />
          <BreakEvenNote
            breakEven={breakEven}
            capitalUsed={capitalUsed}
            capitalGuaranteed={allCapitalGuaranteed(activeCharts.flatMap((c) => c.phases))}
            paidAnything={(merged[merged.length - 1]?.cumulativeIn ?? 0) > 0}
            receivedAnything={(merged[merged.length - 1]?.cumulativeOut ?? 0) > 0}
          />
          {activeCharts.length > 1 && (
            <div className="mt-2 grid grid-cols-2 gap-x-4 text-[10px]">
              <div className="space-y-1">
                <div className="text-[9px] font-semibold uppercase text-muted-foreground">
                  Pay in
                </div>
                {activeCharts.map((c) => (
                  <div key={c.id} className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: colorByChartId.get(c.id)!.dark }}
                    />
                    <span className="truncate">{c.title || c.policyName}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-1 border-l border-border pl-4">
                <div className="text-[9px] font-semibold uppercase text-muted-foreground">
                  Pay out
                </div>
                {activeCharts.map((c) => (
                  <div key={c.id} className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: colorByChartId.get(c.id)!.light }}
                    />
                    <span className="truncate">{c.title || c.policyName}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Toggle a policy above to show its chart.</p>
      )}
    </section>
  );
}
