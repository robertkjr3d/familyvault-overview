import { SectionIcon } from "@/components/SectionIcon";
import { useState } from "react";
import { noteCount } from "@/lib/notesHtml";
import { AddRecordFab } from "@/components/AddRecordFab";
import { EmptyAddTile } from "@/components/EmptyAddTile";
import { Bell } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAppStore } from "@/lib/store";
import { MemberFilterBar } from "@/components/MemberFilterBar";
import { SortControl } from "@/components/SortControl";
import { RecordCard, FieldRow, Section } from "@/components/RecordCard";
import { useStatusMutation, useDeleteMutation } from "@/lib/mutations";
import { useRecordSorter } from "@/hooks/useRecordSorter";
import { fmtMoney, fmtDate, fmtMonth, fmtPct, groupByCurrency, totalWithFx } from "@/lib/format";
import { useFxRates } from "@/hooks/useFxRates";
import { ForeignCurrencyTotals } from "@/components/ForeignCurrencyTotals";
import { FxInfoNote } from "@/components/FxInfoNote";
import { HashHighlight } from "@/components/HashHighlight";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { NotesEditor } from "@/components/NotesEditor";
import { HistoryLog } from "@/components/HistoryLog";
import { AuditTrail } from "@/components/AuditTrail";
import { DocumentsList } from "@/components/DocumentsList";
import { RateSchedule } from "@/components/loan/RateSchedule";
import { ReminderButton } from "@/components/ReminderButton";
import { RemindersList } from "@/components/RemindersList";
import { monthlyPayment, remainingBalance, monthsSince } from "@/lib/loanMath";
import { useToday } from "@/lib/today";
import { useEditRecord, useDuplicateRecord } from "@/components/EditRecordButton";
import { useEntityCounts } from "@/lib/useEntityCounts";

export const Route = createFileRoute("/loans")({
  component: LoansPage,
  head: () => ({ meta: [{ title: "Loans — FamilyHub SG" }] }),
});

function LoansPage() {
  const memberFilter = useAppStore((s) => s.memberFilter);
  const sortCards = useRecordSorter();
  const activeHouseholdId = useAppStore((s) => s.activeHouseholdId);
  const status = useStatusMutation("loans", "loans");
  const del = useDeleteMutation("loans", "loans", "loan");
  const { today } = useToday();
  const counts = useEntityCounts("loan", activeHouseholdId);
  const { data: fxRates } = useFxRates();

  const { data: loans = [], isSuccess: loansLoaded } = useQuery({
    queryKey: ["loans", memberFilter, activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: async () => {
      if (!activeHouseholdId) return [];
      let q = supabase.from("loans").select("*").eq("household_id", activeHouseholdId);
      if (memberFilter !== "all") q = q.eq("member_id", memberFilter);
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  });

  // Property names, so a mortgage card can say which property it is linked to.
  // Same query key and columns as the property pickers in the record forms.
  const { data: properties = [] } = useQuery({
    queryKey: ["properties", activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: async () => {
      if (!activeHouseholdId) return [];
      const { data } = await supabase
        .from("properties")
        .select("id, name")
        .eq("household_id", activeHouseholdId);
      return data ?? [];
    },
  });
  const propertyNameById = new Map<string, string>(
    properties.map((p: { id: string; name: string | null }) => [p.id, p.name ?? "Property"]),
  );

  const balanceTotals = groupByCurrency(loans, (l: any) => l.balance);

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Loans</h1>
        <SortControl />
      </div>
      <MemberFilterBar table="loans" tourTarget="member-filter-loans" />
      {loansLoaded && loans.length === 0 && (
        <EmptyAddTile emptyText="No loans yet." buttonText="Add a loan" />
      )}
      <div className="space-y-3">
        {sortCards(loans).map((l: any) => (
          <LoanRow
            key={l.id}
            l={l}
            propertyName={l.property_id ? (propertyNameById.get(l.property_id) ?? null) : null}
            today={today}
            onStatus={(s) => status.mutate({ id: l.id, status: s })}
            onDelete={() => del.mutate(l.id)}
            reminderCount={counts.reminderCounts[l.id] || 0}
            historyCount={counts.historyCounts[l.id] || 0}
            auditCount={counts.auditCounts[l.id] || 0}
            documentsCount={counts.documentsCounts[l.id] || 0}
          />
        ))}
      </div>
      {loans.length > 0 && (
        <div className="mt-2 rounded-2xl border border-urgent/40 bg-urgent-soft/20 p-4 text-sm">
          {/* mt-2 added (Aug 28, 2026): per real-device Safari testing, the
              tour's Step 9 popover (which appears directly below the
              just-saved loan card above) sat just slightly too close to
              this box's top edge, clipping into it. driver.js has no
              per-step spacing control (confirmed earlier — global only),
              so the fix is a small amount of extra breathing room here on
              the page itself, on top of the existing space-y-4 gap. */}
          <div className="flex justify-between">
            <span className="text-muted-foreground">
              Total owed{balanceTotals.foreign.length > 0 && <FxInfoNote fx={fxRates} />}
            </span>
            <span className="font-bold text-urgent">
              −{fmtMoney(totalWithFx(balanceTotals, fxRates))}
            </span>
          </div>
          <ForeignCurrencyTotals foreign={balanceTotals.foreign} fx={fxRates} />
          <p className="mt-1 text-[11px] text-muted-foreground">Subtracted from your net worth.</p>
        </div>
      )}
      <AddRecordFab configKey="loans" />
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

function LoanRow({
  l,
  propertyName,
  today,
  onStatus,
  onDelete,
  reminderCount,
  historyCount,
  auditCount,
  documentsCount,
}: {
  l: any;
  propertyName: string | null;
  today: Date;
  onStatus: (s: any) => void;
  onDelete: () => void;
  reminderCount: number;
  historyCount: number;
  auditCount: number;
  documentsCount: number;
}) {
  const setMemberFilter = useAppStore((s) => s.setMemberFilter);
  const edit = useEditRecord("loans", l);
  const dup = useDuplicateRecord("loans", l);
  const principal = Number(l.original_amount ?? l.balance ?? 0);
  const rate = Number(l.rate ?? 0);
  const term = Number(l.term_years ?? 0);
  const calcPmt = principal && term ? monthlyPayment(principal, rate, term) : 0;
  const calcBal =
    principal && term && l.start_date
      ? remainingBalance(principal, rate, term, monthsSince(l.start_date, today))
      : null;
  const rateParts = [l.rate ? `${l.rate}%` : null, l.rate_label || null].filter(Boolean);
  const rateSubtitle = rateParts.join(" · ");
  const actionParts = [
    l.reprice_date ? `Reprice by ${fmtMonth(l.reprice_date)}` : null,
    l.action || null,
  ].filter(Boolean);
  const actionLabel = actionParts.join(" · ") || null;
  const displayedMonthlyPayment = l.monthly_payment || calcPmt;

  const [cardOpen, setCardOpen] = useState(false);
  const [section, setSection] = useState<
    "notes" | "reminders" | "history" | "audit" | "documents" | null
  >(null);

  function openSection(target: "notes" | "reminders" | "history" | "audit" | "documents") {
    setCardOpen(true);
    setSection(target);
    setTimeout(() => {
      document
        .getElementById(`${target}-${l.id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  }

  return (
    <HashHighlight id={`record-${l.id}`}>
      <RecordCard
        title={`${l.bank} · ${l.purpose ?? ""}`}
        memberId={l.member_id}
        status={l.status}
        onStatusChange={onStatus}
        action={actionLabel}
        externalUrl={l.external_url}
        onEdit={edit.open}
        onDuplicate={dup.open}
        onDelete={onDelete}
        hasNotes={noteCount(l.notes) > 0}
        updatedAt={l.updated_at}
        createdAt={l.created_at}
        open={cardOpen}
        onOpenChange={setCardOpen}
        reminderCount={reminderCount}
        historyCount={historyCount}
        auditCount={auditCount}
        documentsCount={documentsCount}
        onNotesClick={() => openSection("notes")}
        onReminderClick={() => openSection("reminders")}
        onHistoryClick={() => openSection("history")}
        onAuditClick={() => openSection("audit")}
        onDocumentsClick={() => openSection("documents")}
        rightMeta={
          <div className="text-right text-xs">
            <div className="text-muted-foreground">Balance</div>
            <div className="font-bold text-urgent">
              {fmtMoney(l.balance, l.currency)}{" "}
              <span className="text-[10px] font-normal text-muted-foreground">(est.)</span>
            </div>
            {displayedMonthlyPayment && (
              <div className="font-semibold text-urgent">
                −{fmtMoney(displayedMonthlyPayment, l.currency)}/mo
              </div>
            )}
            {rateSubtitle && (
              <div className="text-[10px] text-muted-foreground">{rateSubtitle}</div>
            )}
          </div>
        }
      >
        <Section title="Loan details">
          {propertyName && (
            <FieldRow
              label="Linked property"
              value={
                <Link
                  to="/property"
                  hash={`record-${l.property_id}`}
                  onClick={() => setMemberFilter("all")}
                  className="font-semibold text-primary underline"
                >
                  {propertyName}
                </Link>
              }
            />
          )}
          <FieldRow label="Original amount" value={fmtMoney(l.original_amount, l.currency)} />
          <FieldRow label="Current balance" value={fmtMoney(l.balance, l.currency)} />
          <FieldRow label="Loan start" value={fmtDate(l.start_date)} />
          <FieldRow label="Term (years)" value={l.term_years ?? "—"} />
          <FieldRow label="Current rate" value={l.rate_label || fmtPct(l.rate)} />
          <FieldRow label={<AlertLabel text="Reprice date" />} value={fmtDate(l.reprice_date)} />
          <FieldRow
            label={<AlertLabel text="Loan end date" />}
            value={
              l.loan_end_date ? (
                fmtDate(l.loan_end_date)
              ) : (
                <span className="text-muted-foreground text-xs">
                  Not set — chart assumes ongoing
                </span>
              )
            }
          />
          <FieldRow
            label="Est. monthly repayment"
            value={
              calcPmt ? (
                <span className="font-bold text-primary">{fmtMoney(calcPmt, l.currency)}</span>
              ) : (
                "—"
              )
            }
          />
          {calcBal != null && (
            <FieldRow
              label="Est. balance today"
              value={<span className="text-muted-foreground">{fmtMoney(calcBal, l.currency)}</span>}
            />
          )}
        </Section>

        <CollapsibleSection icon={<SectionIcon name="chart" />} title="Loan Rate Schedule">
          <RateSchedule loanId={l.id} />
        </CollapsibleSection>

        <CollapsibleSection
          id={`notes-${l.id}`}
          icon={<SectionIcon name="notes" />}
          title="Notes"
          count={noteCount(l.notes)}
          open={section === "notes"}
          onOpenChange={(o) => setSection(o ? "notes" : null)}
        >
          <NotesEditor table="loans" queryKey="loans" id={l.id} value={l.notes} />
        </CollapsibleSection>

        <CollapsibleSection
          id={`reminders-${l.id}`}
          icon={<SectionIcon name="reminders" />}
          title="Reminders"
          count={reminderCount}
          open={section === "reminders"}
          onOpenChange={(o) => setSection(o ? "reminders" : null)}
          dataTour="reminders-section"
        >
          <RemindersList entityType="loan" entityId={l.id} />
          <div className="flex justify-end pt-1">
            <ReminderButton entityType="loan" entityId={l.id} />
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          id={`history-${l.id}`}
          icon={<SectionIcon name="updates" />}
          title="Add an Update"
          count={historyCount}
          open={section === "history"}
          onOpenChange={(o) => setSection(o ? "history" : null)}
        >
          <HistoryLog entityType="loan" entityId={l.id} />
        </CollapsibleSection>

        <CollapsibleSection
          id={`audit-${l.id}`}
          icon={<SectionIcon name="audit" />}
          title="Audit Trail"
          count={auditCount}
          open={section === "audit"}
          onOpenChange={(o) => setSection(o ? "audit" : null)}
        >
          <AuditTrail tableName="loans" recordId={l.id} />
        </CollapsibleSection>

        <CollapsibleSection
          id={`documents-${l.id}`}
          icon={<SectionIcon name="documents" />}
          title="Documents"
          count={documentsCount}
          open={section === "documents"}
          onOpenChange={(o) => setSection(o ? "documents" : null)}
        >
          <DocumentsList entityType="loan" entityId={l.id} />
        </CollapsibleSection>
      </RecordCard>
      {edit.element}
      {dup.element}
    </HashHighlight>
  );
}
