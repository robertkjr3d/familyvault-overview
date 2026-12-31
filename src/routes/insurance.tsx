import { SectionIcon } from "@/components/SectionIcon";
import { useState } from "react";
import { noteCount } from "@/lib/notesHtml";
import { useCurrentRole } from "@/lib/useCurrentRole";
import { Bell } from "lucide-react";
import { AddRecordFab } from "@/components/AddRecordFab";
import { EmptyAddTile } from "@/components/EmptyAddTile";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { differenceInDays, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAppStore } from "@/lib/store";
import { MemberFilterBar } from "@/components/MemberFilterBar";
import { SortControl } from "@/components/SortControl";
import { RecordCard, FieldRow, Section } from "@/components/RecordCard";
import { useStatusMutation, useDeleteMutation } from "@/lib/mutations";
import { useRecordSorter } from "@/hooks/useRecordSorter";
import { fmtMoney, fmtDate, groupByCurrency, totalWithFx } from "@/lib/format";
import { FxInfoNote } from "@/components/FxInfoNote";
import { ForeignCurrencyTotals } from "@/components/ForeignCurrencyTotals";
import { HashHighlight } from "@/components/HashHighlight";
import { useEditRecord, useDuplicateRecord } from "@/components/EditRecordButton";
import { freqLabel, INSURANCE_CATEGORIES } from "@/lib/options";
import { DocumentsList } from "@/components/DocumentsList";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { HistoryLog } from "@/components/HistoryLog";
import { AuditTrail } from "@/components/AuditTrail";
import { NotesEditor } from "@/components/NotesEditor";
import { ReminderButton } from "@/components/ReminderButton";
import { RemindersList } from "@/components/RemindersList";
import { computeNextOccurrence } from "@/lib/alerts";
import { useEntityCounts } from "@/lib/useEntityCounts";
import { useToday } from "@/lib/today";
import { isSurrenderValueVested } from "@/lib/lifetimeChartMath";
import { useFxRates } from "@/hooks/useFxRates";
import { getAdvisorNotesForHousehold } from "@/lib/advisorAccess";
import { LastUpdatedLine } from "@/components/LastUpdatedLine";

export const Route = createFileRoute("/insurance")({
  component: InsurancePage,
  head: () => ({ meta: [{ title: "Insurance — FamilyHub SG" }] }),
});

// Same staleness math as investments.tsx's staleDays — kept as a separate
// local copy (not extracted to a shared helper) to match that file's existing
// pattern rather than introducing a new shared module for one function.
function staleDays(lastUpdated: string | null | undefined) {
  if (!lastUpdated) return null;
  try {
    return differenceInDays(new Date(), parseISO(lastUpdated));
  } catch {
    return null;
  }
}

// Mirrors investments.tsx's UpdateValueInline exactly (same permission-safe
// .select("id").maybeSingle() check per the RLS-silent-zero-rows gotcha), but
// updates surrender_value + surrender_value_last_updated on insurance_policies
// instead of current_value + last_updated on investments.
function UpdateSurrenderValueInline({
  id,
  current,
}: {
  id: string;
  current: number | null | undefined;
}) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(current?.toString() ?? "");
  const qc = useQueryClient();
  const { canEdit } = useCurrentRole();

  async function save() {
    const num = Number(val.replace(/,/g, ""));
    if (isNaN(num)) {
      toast.error("Enter a valid number");
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const { data, error } = await supabase
      .from("insurance_policies")
      .update({ surrender_value: num, surrender_value_last_updated: today } as any)
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error) toast.error(error.message);
    else if (!data) toast.error("Nothing was updated — you may not have permission to edit this.");
    else {
      toast.success("Surrender value updated");
      qc.invalidateQueries({ queryKey: ["insurance"] });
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

function InsurancePage() {
  const memberFilter = useAppStore((s) => s.memberFilter);
  const sortCards = useRecordSorter();
  const activeHouseholdId = useAppStore((s) => s.activeHouseholdId);
  const status = useStatusMutation("insurance_policies", "insurance");
  const del = useDeleteMutation("insurance_policies", "insurance", "insurance");
  const counts = useEntityCounts("insurance", activeHouseholdId);
  const { data: fxRates } = useFxRates();
  const [selectedCategory, setSelectedCategory] = useState<string>("All");

  const { data: items = [], isSuccess: itemsLoaded } = useQuery({
    queryKey: ["insurance", memberFilter, activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: async () => {
      if (!activeHouseholdId) return [];
      let q = supabase.from("insurance_policies").select("*").eq("household_id", activeHouseholdId);
      if (memberFilter !== "all") q = q.eq("member_id", memberFilter);
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  });

  // Separate query, deliberately independent of `items` above — if this
  // fails or is slow, the actual insurance list must still render
  // normally. Every existing calculation below (annualTotals, categories,
  // etc.) is untouched and only ever reads `items`.
  const { data: advisorNotesData } = useQuery({
    queryKey: ["advisor-notes", activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: () => getAdvisorNotesForHousehold({ data: { householdId: activeHouseholdId! } }),
  });
  const advisorNotesByRecordId = new Map<string, NonNullable<typeof advisorNotesData>["notes"]>();
  for (const n of advisorNotesData?.notes ?? []) {
    if (n.recordCategory !== "insurance") continue;
    const arr = advisorNotesByRecordId.get(n.recordId) ?? [];
    arr.push(n);
    advisorNotesByRecordId.set(n.recordId, arr);
  }

  const annualTotals = groupByCurrency(items, (i: any) => {
    if (!i.premium) return 0;
    const f = (i.frequency || "annual").toLowerCase();
    const mult = f.includes("month") ? 12 : f.includes("quart") ? 4 : f.includes("semi") ? 2 : 1;
    return Number(i.premium) * mult;
  });
  const totalAnnual = totalWithFx(annualTotals, fxRates);

  const presentCategories = new Set(items.map((i: any) => i.category));
  const categories = INSURANCE_CATEGORIES.filter((c) => presentCategories.has(c));
  // If the only policy in the selected category gets deleted (or filters change),
  // fall back to "All" rather than silently rendering a blank page.
  const effectiveCategory =
    selectedCategory === "All" || categories.includes(selectedCategory) ? selectedCategory : "All";
  const visibleCategories =
    effectiveCategory === "All" ? categories : categories.filter((c) => c === effectiveCategory);

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Insurance</h1>
        <SortControl />
      </div>
      <p className="text-xs text-muted-foreground">
        {items.length} policies · {fmtMoney(totalAnnual)} / year total
        {annualTotals.foreign.length > 0 && <FxInfoNote fx={fxRates} />}
      </p>
      <ForeignCurrencyTotals foreign={annualTotals.foreign} fx={fxRates} />
      <MemberFilterBar table="insurance_policies" />
      <p className="text-[11px] text-muted-foreground">
        Looking for ILP or Endowment policies? Those are tracked under{" "}
        <a href="/investments" className="font-semibold text-primary underline">
          Investments
        </a>
        .
      </p>

      {categories.length > 1 && (
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {["All", ...categories].map((cat) => {
            const isSelected = effectiveCategory === cat;
            const count =
              cat === "All" ? items.length : items.filter((i: any) => i.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`flex-shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  isSelected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground"
                }`}
              >
                {cat} <span className="opacity-70">({count})</span>
              </button>
            );
          })}
        </div>
      )}

      {itemsLoaded && items.length === 0 && (
        <EmptyAddTile emptyText="No policies yet." buttonText="Add a policy" />
      )}

      {visibleCategories.map((cat) => (
        <section key={cat}>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            {cat}
          </h2>
          <div className="space-y-3">
            {sortCards(items.filter((i: any) => i.category === cat)).map((p: any) => (
              <InsuranceRow
                key={p.id}
                p={p}
                onStatus={(s) => status.mutate({ id: p.id, status: s })}
                onDelete={() => del.mutate(p.id)}
                reminderCount={counts.reminderCounts[p.id] || 0}
                historyCount={counts.historyCounts[p.id] || 0}
                auditCount={counts.auditCounts[p.id] || 0}
                documentsCount={counts.documentsCounts[p.id] || 0}
                advisorNotes={advisorNotesByRecordId.get(p.id) ?? []}
              />
            ))}
          </div>
        </section>
      ))}
      <AddRecordFab configKey="insurance_policies" />
    </div>
  );
}

function AlertLabel({ text }: { text: string }) {
  return (
    <span className="flex items-center gap-1 whitespace-nowrap">
      {text}
      <Bell className="h-3 w-3 text-muted-foreground" />
    </span>
  );
}

function InsuranceRow({
  p,
  onStatus,
  onDelete,
  reminderCount,
  historyCount,
  auditCount,
  documentsCount,
  advisorNotes,
}: {
  p: any;
  onStatus: (s: any) => void;
  onDelete: () => void;
  reminderCount: number;
  historyCount: number;
  auditCount: number;
  documentsCount: number;
  advisorNotes: any[];
}) {
  const edit = useEditRecord("insurance_policies", p);
  const dup = useDuplicateRecord("insurance_policies", p);

  // Derived from start_date + frequency, same logic the bell/dashboard use —
  // not the manually-set next_due_date field, which no longer drives alerts.
  const nextDue = computeNextOccurrence(p.start_date, p.frequency, p.end_date, new Date());

  // Test-Mode-aware (not the raw `new Date()` above — that's pre-existing,
  // unrelated behavior for the "next due" alert). This one specifically must
  // respect the simulated date, since it needs to agree with the dashboard's
  // own net worth figure (routes/index.tsx), which already does.
  const { today } = useToday();
  const surrenderVested = isSurrenderValueVested(p, today);

  // Only meaningful once vested — pre-vesting the card shows "From <date>",
  // not a live dollar figure, so there's nothing to flag as stale yet.
  const surrenderStale = staleDays(p.surrender_value_last_updated);
  const isSurrenderStale = surrenderVested && surrenderStale != null && surrenderStale >= 90;

  const [cardOpen, setCardOpen] = useState(false);
  const [section, setSection] = useState<
    "notes" | "reminders" | "history" | "audit" | "documents" | null
  >(null);

  function openSection(target: "notes" | "reminders" | "history" | "audit" | "documents") {
    setCardOpen(true);
    setSection(target);
    setTimeout(() => {
      document
        .getElementById(`${target}-${p.id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  }

  return (
    <HashHighlight id={`record-${p.id}`}>
      <RecordCard
        title={p.name}
        subtitle={p.provider}
        memberId={p.member_id}
        status={p.status}
        onStatusChange={onStatus}
        action={p.action}
        externalUrl={p.external_url}
        tags={Array.isArray(p.also_covers) ? p.also_covers : null}
        isGiro={!!p.is_giro}
        onEdit={edit.open}
        onDelete={onDelete}
        onDuplicate={dup.open}
        hasNotes={noteCount(p.notes) > 0}
        hasAdvisorNote={advisorNotes.length > 0}
        updatedAt={p.updated_at}
        createdAt={p.created_at}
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
            <div className="text-muted-foreground">Premium</div>
            <div className="font-bold text-urgent">
              {fmtMoney(p.premium, p.currency)}/{freqLabel(p.frequency)}
            </div>
            {p.payout_amount != null && (
              <div className="mt-0.5 text-settled">
                <div className="text-[10px] text-muted-foreground">Payout</div>
                <div className="font-semibold">
                  {fmtMoney(p.payout_amount, p.currency)}
                  {p.payout_frequency ? `/${freqLabel(p.payout_frequency)}` : ""}
                </div>
              </div>
            )}
            {p.surrender_value != null && (
              <div className="mt-1 text-settled">
                <div className="text-[10px] text-muted-foreground">
                  Surrender value
                  {isSurrenderStale && (
                    <span className="ml-1 text-review" title={`Updated ${surrenderStale}d ago`}>
                      ⚠
                    </span>
                  )}
                </div>
                {surrenderVested ? (
                  <>
                    <div className="font-semibold">{fmtMoney(p.surrender_value, p.currency)}</div>
                    <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-muted-foreground">
                      {isSurrenderStale && (
                        <span
                          className="inline-block h-1.5 w-1.5 rounded-full"
                          style={{ background: "hsl(38 95% 55%)" }}
                          aria-label="Surrender value is stale"
                        />
                      )}
                      <LastUpdatedLine date={p.surrender_value_last_updated} />
                    </div>
                  </>
                ) : (
                  <div className="font-semibold">From {fmtDate(p.surrender_value_date)}</div>
                )}
              </div>
            )}
          </div>
        }
      >
        <Section title="Policy">
          <FieldRow label="Policy #" value={p.policy_number} />
          <FieldRow label="Coverage" value={p.coverage} />
          <FieldRow label="Currency" value={p.currency} />
          <FieldRow label="Sum assured" value={fmtMoney(p.sum_assured, p.currency)} />
          <FieldRow label="Start" value={fmtDate(p.start_date)} />
          <FieldRow label={<AlertLabel text="End" />} value={fmtDate(p.end_date)} />
          <FieldRow
            label={<AlertLabel text="Next premium due" />}
            value={
              nextDue ? <span className="font-semibold text-primary">{fmtDate(nextDue)}</span> : "—"
            }
          />
        </Section>
        {(p.payout_amount ||
          p.payout_start_date ||
          p.payout_end_date ||
          p.beneficiary ||
          p.surrender_value != null) && (
          <Section title="Payout">
            {p.surrender_value != null && (
              <FieldRow
                label="Surrender value (current)"
                value={
                  surrenderVested
                    ? fmtMoney(p.surrender_value, p.currency)
                    : `${fmtMoney(0, p.currency)} (not yet vested)`
                }
              />
            )}
            {p.surrender_value != null && p.surrender_value_date && (
              <FieldRow
                label="Surrender value effective from"
                value={fmtDate(p.surrender_value_date)}
              />
            )}
            {p.surrender_value != null && surrenderVested && (
              <div className="mt-1 flex items-center justify-between gap-2 rounded-md border border-dashed border-border/60 px-3 py-2">
                <div className="text-xs">
                  {isSurrenderStale ? (
                    <span className="font-medium" style={{ color: "hsl(38 95% 35%)" }}>
                      ● Surrender value is {surrenderStale}d old — update it
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Update surrender value</span>
                  )}
                </div>
                <UpdateSurrenderValueInline id={p.id} current={p.surrender_value} />
              </div>
            )}
            {p.payout_amount && (
              <FieldRow
                label="Payout amount (est.)"
                value={fmtMoney(p.payout_amount, p.currency)}
              />
            )}
            {p.payout_start_date && (
              <FieldRow label="Payout start" value={fmtDate(p.payout_start_date)} />
            )}
            {p.payout_frequency && (
              <FieldRow label="Payout frequency" value={freqLabel(p.payout_frequency)} />
            )}
            {p.payout_end_date && (
              <FieldRow label="Payout end" value={fmtDate(p.payout_end_date)} />
            )}
            {p.beneficiary && <FieldRow label="Beneficiary" value={p.beneficiary} />}
          </Section>
        )}

        <CollapsibleSection
          id={`notes-${p.id}`}
          icon={<SectionIcon name="notes" />}
          title="Notes"
          count={noteCount(p.notes)}
          open={section === "notes"}
          onOpenChange={(o) => setSection(o ? "notes" : null)}
        >
          <NotesEditor table="insurance_policies" queryKey="insurance" id={p.id} value={p.notes} />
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
          id={`reminders-${p.id}`}
          icon={<SectionIcon name="reminders" />}
          title="Reminders"
          count={reminderCount}
          open={section === "reminders"}
          onOpenChange={(o) => setSection(o ? "reminders" : null)}
        >
          <RemindersList entityType="insurance" entityId={p.id} />
          <div className="flex justify-end pt-1">
            <ReminderButton entityType="insurance" entityId={p.id} />
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          id={`history-${p.id}`}
          icon={<SectionIcon name="updates" />}
          title="Add an Update"
          count={historyCount}
          open={section === "history"}
          onOpenChange={(o) => setSection(o ? "history" : null)}
        >
          <HistoryLog entityType="insurance" entityId={p.id} />
        </CollapsibleSection>

        <CollapsibleSection
          id={`audit-${p.id}`}
          icon={<SectionIcon name="audit" />}
          title="Audit Trail"
          count={auditCount}
          open={section === "audit"}
          onOpenChange={(o) => setSection(o ? "audit" : null)}
        >
          <AuditTrail tableName="insurance_policies" recordId={p.id} />
        </CollapsibleSection>

        <CollapsibleSection
          id={`documents-${p.id}`}
          icon={<SectionIcon name="documents" />}
          title="Documents"
          count={documentsCount}
          open={section === "documents"}
          onOpenChange={(o) => setSection(o ? "documents" : null)}
        >
          <DocumentsList entityType="insurance" entityId={p.id} />
        </CollapsibleSection>
      </RecordCard>
      {edit.element}
      {dup.element}
    </HashHighlight>
  );
}
