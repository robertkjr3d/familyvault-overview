import { SectionIcon } from "@/components/SectionIcon";
import { useState } from "react";
import { noteCount } from "@/lib/notesHtml";
import { useCurrentRole } from "@/lib/useCurrentRole";
import { Info, Bell } from "lucide-react";
import { AddRecordFab } from "@/components/AddRecordFab";
import { EmptyAddTile } from "@/components/EmptyAddTile";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { differenceInDays, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAppStore } from "@/lib/store";
import { MemberFilterBar } from "@/components/MemberFilterBar";
import { SortControl } from "@/components/SortControl";
import { RecordCard, FieldRow, Section } from "@/components/RecordCard";
import { useStatusMutation, useDeleteMutation } from "@/lib/mutations";
import { useRecordSorter } from "@/hooks/useRecordSorter";
import { fmtMoney, fmtPct, fmtDate, groupByCurrency, totalWithFx } from "@/lib/format";
import { ForeignCurrencyTotals } from "@/components/ForeignCurrencyTotals";
import { MissingValueNote } from "@/components/MissingValueNote";
import { hasCurrentValue } from "@/lib/missingValue";
import { FxInfoNote } from "@/components/FxInfoNote";
import { freqWord } from "@/lib/options";
import { effectiveInvested } from "@/lib/premiumsPaid";
import { HashHighlight } from "@/components/HashHighlight";
import { useEditRecord, useDuplicateRecord } from "@/components/EditRecordButton";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { NotesEditor } from "@/components/NotesEditor";
import { HistoryLog } from "@/components/HistoryLog";
import { AuditTrail } from "@/components/AuditTrail";
import { DocumentsList } from "@/components/DocumentsList";
import { ReminderButton } from "@/components/ReminderButton";
import { RemindersList } from "@/components/RemindersList";
import { LastUpdatedLine } from "@/components/LastUpdatedLine";
import { useEntityCounts } from "@/lib/useEntityCounts";
import { useFxRates } from "@/hooks/useFxRates";
import { getAdvisorNotesForHousehold } from "@/lib/advisorAccess";

export const Route = createFileRoute("/investments")({
  component: InvestmentsPage,
  head: () => ({ meta: [{ title: "Investments — FamilyHub SG" }] }),
});

function staleDays(lastUpdated: string | null | undefined) {
  if (!lastUpdated) return null;
  try {
    return differenceInDays(new Date(), parseISO(lastUpdated));
  } catch {
    return null;
  }
}

function UpdateValueInline({ id, current }: { id: string; current: number | null | undefined }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(current?.toString() ?? "");
  const qc = useQueryClient();
  const { canEdit } = useCurrentRole();

  async function save() {
    const num = Number(val.replace(/,/g, ""));
    // Number("") is 0, so an emptied box would silently overwrite the value.
    if (!val.trim() || isNaN(num)) {
      toast.error("Enter a valid number");
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const { data, error } = await supabase
      .from("investments")
      .update({ current_value: num, last_updated: today } as any)
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error) toast.error(error.message);
    else if (!data) toast.error("Nothing was updated — you may not have permission to edit this.");
    else {
      toast.success("Value updated");
      qc.invalidateQueries({ queryKey: ["investments"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setEditing(false);
    }
  }

  if (!editing) {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-7 px-2 text-xs"
        onClick={(e) => {
          e.stopPropagation();
          setEditing(true);
        }}
      >
        Update
      </Button>
    );
  }
  if (!canEdit) return null;

  return (
    <div className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <Input
        type="text"
        inputMode="decimal"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        className="h-7 w-24 text-xs"
        autoFocus
      />
      <Button type="button" size="sm" className="h-7 px-2 text-xs" onClick={save}>
        Save
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 px-1.5 text-xs"
        onClick={() => setEditing(false)}
      >
        ✕
      </Button>
    </div>
  );
}

function InvestmentsPage() {
  const memberFilter = useAppStore((s) => s.memberFilter);
  const sortCards = useRecordSorter();
  const activeHouseholdId = useAppStore((s) => s.activeHouseholdId);
  const status = useStatusMutation("investments", "investments");
  const del = useDeleteMutation("investments", "investments", "investment");
  const counts = useEntityCounts("investment", activeHouseholdId);
  const { data: fxRates } = useFxRates();

  const { data: items = [], isSuccess: itemsLoaded } = useQuery({
    queryKey: ["investments", memberFilter, activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: async () => {
      if (!activeHouseholdId) return [];
      let q = supabase.from("investments").select("*").eq("household_id", activeHouseholdId);
      if (memberFilter !== "all") q = q.eq("member_id", memberFilter);
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  });

  // Separate query, deliberately independent of `items` above — if this
  // fails or is slow, the actual investments list must still render
  // normally. Every existing calculation below is untouched and only ever
  // reads `items`.
  const { data: advisorNotesData } = useQuery({
    queryKey: ["advisor-notes", activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: () => getAdvisorNotesForHousehold({ data: { householdId: activeHouseholdId! } }),
  });
  const advisorNotesByRecordId = new Map<string, NonNullable<typeof advisorNotesData>["notes"]>();
  for (const n of advisorNotesData?.notes ?? []) {
    if (n.recordCategory !== "investments") continue;
    const arr = advisorNotesByRecordId.get(n.recordId) ?? [];
    arr.push(n);
    advisorNotesByRecordId.set(n.recordId, arr);
  }

  const groups = Array.from(new Set(items.map((i: any) => i.group_name)));
  // "Amount invested" for each investment: the typed figure (Manual, the default)
  // or the premiums-paid estimate when that policy is set to Estimated. For
  // Manual this returns cost_basis exactly as stored, so nothing changes there.
  const today = new Date();
  const investedOf = (i: (typeof items)[number]) => effectiveInvested(i, today).amount;
  const anyEstimated = items.some((i) => effectiveInvested(i, today).mode === "estimated");
  const costTotals = groupByCurrency(items, investedOf);
  const valueTotals = groupByCurrency(items, (i: any) => i.current_value);
  // Gain / Loss only compares investments that have a current value.
  const valued = items.filter(hasCurrentValue);
  const unvaluedNames = items.filter((i: any) => !hasCurrentValue(i)).map((i: any) => i.name);
  const gainTotals = groupByCurrency(
    valued,
    (i: any) => (Number(i.current_value) || 0) - (Number(investedOf(i)) || 0),
  );
  const totalCost = totalWithFx(costTotals, fxRates);
  const totalValue = totalWithFx(valueTotals, fxRates);
  const totalGain = totalWithFx(gainTotals, fxRates);

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Investments</h1>
        <SortControl />
      </div>
      <MemberFilterBar table="investments" />
      {items.length === 0 ? (
        itemsLoaded && (
          <EmptyAddTile emptyText="No investments yet." buttonText="Add an investment" />
        )
      ) : (
        <>
          {groups.map((g) => (
            <section key={g}>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {g}
              </h2>
              <div className="space-y-3">
                {sortCards(items.filter((i: any) => i.group_name === g)).map((inv: any) => (
                  <InvestmentRow
                    key={inv.id}
                    inv={inv}
                    onStatus={(s) => status.mutate({ id: inv.id, status: s })}
                    onDelete={() => del.mutate(inv.id)}
                    reminderCount={counts.reminderCounts[inv.id] || 0}
                    historyCount={counts.historyCounts[inv.id] || 0}
                    auditCount={counts.auditCounts[inv.id] || 0}
                    documentsCount={counts.documentsCounts[inv.id] || 0}
                    advisorNotes={advisorNotesByRecordId.get(inv.id) ?? []}
                  />
                ))}
              </div>
            </section>
          ))}
          <div className="rounded-2xl border border-border bg-card p-4 text-sm">
            <div className="flex justify-between">
              <span>
                Total invested{costTotals.foreign.length > 0 && <FxInfoNote fx={fxRates} />}
                {anyEstimated && (
                  <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                    (includes estimates)
                  </span>
                )}
              </span>
              <span className="font-bold">{fmtMoney(totalCost)}</span>
            </div>
            <ForeignCurrencyTotals foreign={costTotals.foreign} fx={fxRates} />
            <div className="mt-2 flex justify-between">
              <span>
                Current value{valueTotals.foreign.length > 0 && <FxInfoNote fx={fxRates} />}
              </span>
              <span className="font-bold">
                {valued.length === 0 ? "—" : fmtMoney(totalValue)}
              </span>
            </div>
            <ForeignCurrencyTotals foreign={valueTotals.foreign} fx={fxRates} />
            <div className="mt-2 flex justify-between">
              <span>
                Gain / Loss{gainTotals.foreign.length > 0 && <FxInfoNote fx={fxRates} />}
                {anyEstimated && (
                  <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                    (includes estimates)
                  </span>
                )}
              </span>
              {valued.length === 0 ? (
                <span className="font-bold">—</span>
              ) : (
                <span className={`font-bold ${totalGain >= 0 ? "text-settled" : "text-urgent"}`}>
                  {fmtMoney(totalGain)}
                </span>
              )}
            </div>
            <ForeignCurrencyTotals foreign={gainTotals.foreign} fx={fxRates} />
            <MissingValueNote
              names={unvaluedNames}
              one="investment"
              many="investments"
              effect="so Gain / Loss leaves them out."
            />
          </div>
        </>
      )}
      <AddRecordFab configKey="investments" />
    </div>
  );
}

function InvestmentRow({
  inv,
  onStatus,
  onDelete,
  reminderCount,
  historyCount,
  auditCount,
  documentsCount,
  advisorNotes,
}: {
  inv: any;
  onStatus: (s: any) => void;
  onDelete: () => void;
  reminderCount: number;
  historyCount: number;
  auditCount: number;
  documentsCount: number;
  advisorNotes: any[];
}) {
  const edit = useEditRecord("investments", inv);
  const dup = useDuplicateRecord("investments", inv);
  const invested = effectiveInvested(inv);
  const gain = (inv.current_value || 0) - (invested.amount || 0);
  const hasValue = hasCurrentValue(inv);
  // Uses a dedicated last_updated field (stamped only when the value itself is
  // changed via Update, or edited on the form) rather than the system updated_at
  // timestamp — updated_at resets on ANY edit (e.g. tweaking the strategy notes),
  // which would silently clear the staleness warning without the value actually
  // having been refreshed. Same reasoning savings_accounts already uses.
  const stale = staleDays(inv.last_updated);
  const isStale = hasValue && stale != null && stale >= 90;
  const isILPOrEndowment =
    inv.group_name === "ILP (Investment-Linked Policy)" || inv.group_name === "Endowment";
  const staleTitle = "Updated " + stale + "d ago";
  const staleIndicator = isStale ? (
    <span className="ml-1 text-review" title={staleTitle}>
      ⚠
    </span>
  ) : null;

  // Premium shown on the collapsed card in its actual frequency — e.g. $3,600/yr
  // not converted to a monthly estimate (that was confusing). Monthly equivalent
  // still feeds the dashboard cash flow via investmentPremiumMonthly().
  const premiumDisplay = (() => {
    if (!isILPOrEndowment || !inv.premium_amount) return null;
    const amt = Number(inv.premium_amount);
    const freq = (inv.premium_frequency || "annual").toLowerCase();
    if (freq === "one-off" || freq === "one_off") return null;
    const suffix =
      freq === "monthly"
        ? "/mo"
        : freq === "quarterly"
          ? "/qtr"
          : freq === "semi-annual"
            ? "/6mo"
            : "/yr";
    return { amt, suffix };
  })();

  const [cardOpen, setCardOpen] = useState(false);
  const [section, setSection] = useState<
    "notes" | "reminders" | "history" | "audit" | "documents" | null
  >(null);

  function openSection(target: "notes" | "reminders" | "history" | "audit" | "documents") {
    setCardOpen(true);
    setSection(target);
    setTimeout(() => {
      document
        .getElementById(`${target}-${inv.id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  }

  return (
    <HashHighlight id={`record-${inv.id}`}>
      <RecordCard
        title={inv.name}
        memberId={inv.member_id}
        isGiro={!!inv.is_giro}
        status={inv.status}
        onStatusChange={onStatus}
        action={inv.action}
        externalUrl={inv.external_url}
        onEdit={edit.open}
        onDuplicate={dup.open}
        onDelete={onDelete}
        hasNotes={noteCount(inv.notes) > 0}
        hasAdvisorNote={advisorNotes.length > 0}
        updatedAt={inv.updated_at}
        createdAt={inv.created_at}
        open={cardOpen}
        onOpenChange={setCardOpen}
        reminderCount={reminderCount}
        historyCount={historyCount}
        auditCount={auditCount}
        documentsCount={documentsCount}
        onNotesClick={() => openSection("notes")}
        onAdvisorNoteClick={() => setCardOpen(true)}
        onReminderClick={() => openSection("reminders")}
        onHistoryClick={() => openSection("history")}
        onAuditClick={() => openSection("audit")}
        onDocumentsClick={() => openSection("documents")}
        rightMeta={
          <div className="text-right text-xs">
            <div className="text-muted-foreground">Value (est.){staleIndicator}</div>
            <div className="font-bold">
              {hasValue ? fmtMoney(inv.current_value, inv.currency) : "—"}
            </div>
            {hasValue ? (
              <div className={gain >= 0 ? "text-settled" : "text-urgent"}>
                {fmtMoney(gain, inv.currency)}
                {invested.mode === "estimated" && (
                  <span className="ml-1 text-[10px] font-normal text-muted-foreground">est.</span>
                )}
              </div>
            ) : (
              <div className="font-medium text-review">Add value</div>
            )}
            <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-muted-foreground">
              {isStale && (
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{ background: "hsl(38 95% 55%)" }}
                  aria-label="Value is stale"
                />
              )}
              <LastUpdatedLine date={inv.last_updated} />
            </div>
            {premiumDisplay != null && (
              <div className="mt-1 font-semibold text-urgent">
                −{fmtMoney(premiumDisplay.amt, inv.currency)}
                {premiumDisplay.suffix}
              </div>
            )}
          </div>
        }
      >
        <div className="flex items-center justify-between gap-2 rounded-md border border-dashed border-border/60 px-3 py-2">
          <div className="text-xs">
            {!hasValue ? (
              <span className="font-medium text-review">
                Add the current value to see gain or loss
              </span>
            ) : isStale ? (
              <span className="font-medium" style={{ color: "hsl(38 95% 35%)" }}>
                ● Current value is {stale} days old — update it
              </span>
            ) : (
              <span className="text-muted-foreground">Update current value</span>
            )}
          </div>
          <UpdateValueInline id={inv.id} current={inv.current_value} />
        </div>
        <Section title="Holding">
          {invested.mode === "estimated" ? (
            <>
              <FieldRow
                label="Estimated premiums paid"
                value={
                  <span>
                    {fmtMoney(invested.amount, inv.currency)}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      ({invested.payments} {invested.payments === 1 ? "payment" : "payments"})
                    </span>
                  </span>
                }
              />
              <p className="px-1 pb-1 text-[11px] leading-snug text-muted-foreground">
                Estimate only. It assumes every scheduled payment from the start date to today
                succeeded. It does not include premium increases or decreases, premium holidays,
                missed payments, top-ups, recurring single premiums or withdrawals. The gain below
                uses this estimate. To use your own figure, edit this policy and choose Manual.
              </p>
              {inv.cost_basis != null && (
                <FieldRow
                  label="Amount invested you typed (not used)"
                  value={
                    <span className="text-muted-foreground">
                      {fmtMoney(inv.cost_basis, inv.currency)}
                    </span>
                  }
                />
              )}
            </>
          ) : (
            <>
              <FieldRow label="Amount invested" value={fmtMoney(inv.cost_basis, inv.currency)} />
              {invested.mode === "fallback" && (
                <p className="px-1 pb-1 text-[11px] leading-snug text-muted-foreground">
                  Estimated tracking is on, but it needs a premium amount, a start date and a
                  recurring frequency (monthly, quarterly, semi-annual or annual). Until then the
                  figure you typed is used.
                </p>
              )}
            </>
          )}
          <FieldRow
            label="Current value (est.)"
            value={
              // Green normally; red only when it is worth less than was put in,
              // so the colour never tells a loss-maker it is doing fine.
              hasValue ? (
                <span className={gain < 0 ? "text-urgent" : "text-settled"}>
                  {fmtMoney(inv.current_value, inv.currency)}
                </span>
              ) : (
                "—"
              )
            }
          />
          <FieldRow label="Value as of" value={fmtDate(inv.last_updated)} />
          <FieldRow
            label={
              <span className="inline-flex items-center">
                Projected return
                <InfoNote text="This rate is for your own reference only. The Lifetime Net Worth chart uses one global growth rate set in Settings → Projection Assumptions, not this field." />
              </span>
            }
            value={fmtPct(inv.projected_return_pct)}
          />
          {isILPOrEndowment && inv.coverage && <FieldRow label="Coverage" value={inv.coverage} />}
          {isILPOrEndowment && inv.premium_amount && (
            <FieldRow
              label="Premium amount"
              value={
                <span className="text-urgent">{fmtMoney(inv.premium_amount, inv.currency)}</span>
              }
            />
          )}
          {isILPOrEndowment && inv.premium_start_date && (
            <FieldRow label="Premium start" value={fmtDate(inv.premium_start_date)} />
          )}
          {isILPOrEndowment && inv.premium_frequency && (
            <FieldRow label="Premium frequency" value={freqWord(inv.premium_frequency)} />
          )}
          {isILPOrEndowment && inv.premium_end_date && (
            <FieldRow
              label={<AlertLabel text="Premium end" />}
              value={fmtDate(inv.premium_end_date)}
            />
          )}
          {isILPOrEndowment && inv.payout_amount && (
            <FieldRow
              label="Payout amount (est.)"
              value={fmtMoney(inv.payout_amount, inv.currency)}
            />
          )}
          {isILPOrEndowment && inv.payout_start_date && (
            <FieldRow label="Payout start" value={fmtDate(inv.payout_start_date)} />
          )}
          {isILPOrEndowment && inv.payout_frequency && (
            <FieldRow label="Payout frequency" value={freqWord(inv.payout_frequency)} />
          )}
          {isILPOrEndowment && inv.payout_end_date && (
            <FieldRow label="Payout end" value={fmtDate(inv.payout_end_date)} />
          )}
        </Section>

        {inv.strategy && (
          <Section title="Strategy">
            <p className="text-sm text-foreground/80">{inv.strategy}</p>
          </Section>
        )}

        <CollapsibleSection
          id={`notes-${inv.id}`}
          icon={<SectionIcon name="notes" />}
          title="Notes"
          count={noteCount(inv.notes)}
          open={section === "notes"}
          onOpenChange={(o) => setSection(o ? "notes" : null)}
        >
          <NotesEditor table="investments" queryKey="investments" id={inv.id} value={inv.notes} />
        </CollapsibleSection>

        {advisorNotes.length > 0 && (
          <CollapsibleSection
            icon={<SectionIcon name="adviser" />}
            title="Adviser's Note"
            count={advisorNotes.length}
            defaultOpen
          >
            <div className="space-y-3">
              {advisorNotes.map((n) => (
                <div key={n.id} className="rounded-lg border border-primary/15 bg-primary/5 p-2.5">
                  <p className="text-[10px] font-semibold text-primary/80">{n.advisorName}</p>
                  <p className="whitespace-pre-wrap text-sm text-foreground">{n.note}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Updated {fmtDate(n.updatedAt)}
                  </p>
                </div>
              ))}
            </div>
          </CollapsibleSection>
        )}

        <CollapsibleSection
          id={`reminders-${inv.id}`}
          icon={<SectionIcon name="reminders" />}
          title="Reminders"
          count={reminderCount}
          open={section === "reminders"}
          onOpenChange={(o) => setSection(o ? "reminders" : null)}
        >
          <RemindersList entityType="investment" entityId={inv.id} />
          <div className="flex justify-end pt-1">
            <ReminderButton entityType="investment" entityId={inv.id} />
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          id={`history-${inv.id}`}
          icon={<SectionIcon name="updates" />}
          title="Add an Update"
          count={historyCount}
          open={section === "history"}
          onOpenChange={(o) => setSection(o ? "history" : null)}
        >
          <HistoryLog entityType="investment" entityId={inv.id} />
        </CollapsibleSection>

        <CollapsibleSection
          id={`audit-${inv.id}`}
          icon={<SectionIcon name="audit" />}
          title="Audit Trail"
          count={auditCount}
          open={section === "audit"}
          onOpenChange={(o) => setSection(o ? "audit" : null)}
        >
          <AuditTrail tableName="investments" recordId={inv.id} />
        </CollapsibleSection>

        <CollapsibleSection
          id={`documents-${inv.id}`}
          icon={<SectionIcon name="documents" />}
          title="Documents"
          count={documentsCount}
          open={section === "documents"}
          onOpenChange={(o) => setSection(o ? "documents" : null)}
        >
          <DocumentsList entityType="investment" entityId={inv.id} />
        </CollapsibleSection>
      </RecordCard>
      {edit.element}
      {dup.element}
    </HashHighlight>
  );
}

// Same small helper as loans.tsx/property.tsx (each file keeps its own copy —
// not shared) — a bell next to a field's label to show it feeds a dashboard alert.
function AlertLabel({ text }: { text: string }) {
  return (
    <span className="flex items-center gap-1 whitespace-nowrap">
      {text}
      <Bell className="h-3 w-3 text-muted-foreground" />
    </span>
  );
}

// Sep 6 2026: was the same hand-rolled `absolute left-0 top-5 w-56` bug as
// FxInfoNote.tsx (see that file's comment for the full explanation) — same
// fix, same shared Popover primitive, same reasoning. Overflowed off the
// right edge of the screen on any field positioned toward the right.
function InfoNote({ text }: { text: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          className="ml-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
          aria-label="More info"
        >
          <Info className="h-3 w-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        collisionPadding={16}
        className="w-56 max-w-[calc(100vw-2rem)] p-2 text-[11px] font-normal normal-case leading-snug text-muted-foreground"
      >
        {text}
      </PopoverContent>
    </Popover>
  );
}
