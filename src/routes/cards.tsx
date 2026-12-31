import { SectionIcon } from "@/components/SectionIcon";
import { Bell } from "lucide-react";
import { noteCount } from "@/lib/notesHtml";
import { useState } from "react";
import { AddRecordFab } from "@/components/AddRecordFab";
import { EmptyAddTile } from "@/components/EmptyAddTile";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAppStore } from "@/lib/store";
import { MemberFilterBar } from "@/components/MemberFilterBar";
import { SortControl } from "@/components/SortControl";
import { RecordCard, FieldRow, Section } from "@/components/RecordCard";
import { useStatusMutation, useDeleteMutation } from "@/lib/mutations";
import { useRecordSorter } from "@/hooks/useRecordSorter";
import { fmtMoney, fmtDate } from "@/lib/format";
import { HashHighlight } from "@/components/HashHighlight";
import { useEditRecord, useDuplicateRecord } from "@/components/EditRecordButton";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { NotesEditor } from "@/components/NotesEditor";
import { HistoryLog } from "@/components/HistoryLog";
import { AuditTrail } from "@/components/AuditTrail";
import { DocumentsList } from "@/components/DocumentsList";
import { ReminderButton } from "@/components/ReminderButton";
import { RemindersList } from "@/components/RemindersList";
import { useEntityCounts } from "@/lib/useEntityCounts";

export const Route = createFileRoute("/cards")({
  component: CardsPage,
  head: () => ({ meta: [{ title: "Cards — FamilyHub SG" }] }),
});

function CardsPage() {
  const memberFilter = useAppStore((s) => s.memberFilter);
  const sortCards = useRecordSorter();
  const activeHouseholdId = useAppStore((s) => s.activeHouseholdId);
  const status = useStatusMutation("credit_cards", "credit_cards");
  const del = useDeleteMutation("credit_cards", "credit_cards", "credit_card");
  const counts = useEntityCounts("credit_card", activeHouseholdId);

  const { data: items = [], isSuccess: itemsLoaded } = useQuery({
    queryKey: ["credit_cards", memberFilter, activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: async () => {
      if (!activeHouseholdId) return [];
      let q = supabase.from("credit_cards" as any).select("*").eq("household_id", activeHouseholdId);
      if (memberFilter !== "all") q = q.eq("member_id", memberFilter);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  // Active cards first (same status-based grouping every other tab uses), then
  // Cancelled kept visible below rather than hidden — the user's own real example
  // (a cancelled card whose points moved elsewhere) is a record worth keeping, not
  // deleting, same reasoning already established for other tabs' historical rows.
  const activeCards = sortCards(items.filter((c: any) => c.card_status !== "Cancelled"));
  const cancelledCards = sortCards(items.filter((c: any) => c.card_status === "Cancelled"));

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Cards</h1>
        <SortControl />
      </div>
      <MemberFilterBar table="credit_cards" />
      {items.length === 0 ? (
        itemsLoaded && <EmptyAddTile emptyText="No cards yet." buttonText="Add a card" />
      ) : (
        <>
          {activeCards.length > 0 && (
            <section>
              <div className="space-y-3">
                {activeCards.map((card: any) => (
                  <CardRow
                    key={card.id}
                    card={card}
                    onStatus={(s) => status.mutate({ id: card.id, status: s })}
                    onDelete={() => del.mutate(card.id)}
                    reminderCount={counts.reminderCounts[card.id] || 0}
                    historyCount={counts.historyCounts[card.id] || 0}
                    auditCount={counts.auditCounts[card.id] || 0}
                    documentsCount={counts.documentsCounts[card.id] || 0}
                  />
                ))}
              </div>
            </section>
          )}
          {cancelledCards.length > 0 && (
            <section>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Cancelled</h2>
              <div className="space-y-3">
                {cancelledCards.map((card: any) => (
                  <CardRow
                    key={card.id}
                    card={card}
                    onStatus={(s) => status.mutate({ id: card.id, status: s })}
                    onDelete={() => del.mutate(card.id)}
                    reminderCount={counts.reminderCounts[card.id] || 0}
                    historyCount={counts.historyCounts[card.id] || 0}
                    auditCount={counts.auditCounts[card.id] || 0}
                    documentsCount={counts.documentsCounts[card.id] || 0}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}
      <AddRecordFab configKey="credit_cards" />
    </div>
  );
}

// Same small helper as loans.tsx/property.tsx/investments.tsx (each file keeps its
// own copy) — a bell next to a field's label showing it feeds a dashboard alert.
function AlertLabel({ text }: { text: string }) {
  return (
    <span className="flex items-center gap-1 whitespace-nowrap">
      {text}
      <Bell className="h-3 w-3 text-muted-foreground" />
    </span>
  );
}

function CardRow({
  card, onStatus, onDelete, reminderCount, historyCount, auditCount, documentsCount,
}: {
  card: any; onStatus: (s: any) => void; onDelete: () => void;
  reminderCount: number; historyCount: number; auditCount: number; documentsCount: number;
}) {
  const edit = useEditRecord("credit_cards", card);
  const dup = useDuplicateRecord("credit_cards", card);

  const [cardOpen, setCardOpen] = useState(false);
  const [section, setSection] = useState<"notes" | "reminders" | "history" | "audit" | "documents" | null>(null);

  function openSection(target: "notes" | "reminders" | "history" | "audit" | "documents") {
    setCardOpen(true);
    setSection(target);
    setTimeout(() => {
      document.getElementById(`${target}-${card.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  }

  // "None" (a card with no bank) is a real choice in the form, but not worth showing as a label.
  const subtitleParts = [
    card.issuer && card.issuer !== "None" ? card.issuer : null,
    card.network,
    card.last4 ? `••${card.last4}` : null,
  ].filter(Boolean);

  // The Action text already shows on the collapsed card (RecordCard's `action`), like every other tab,
  // so it is not repeated down here. No rows to show = no empty "Details" heading.
  const hasDetails =
    card.card_status === "Cancelled" ||
    !!card.reward_type ||
    card.min_spend != null ||
    card.annual_fee != null ||
    !!card.renewal_date ||
    !!card.points_expiry_date;

  return (
    <HashHighlight id={`record-${card.id}`}>
      <RecordCard
        title={card.name}
        subtitle={subtitleParts.length > 0 ? subtitleParts.join(" · ") : undefined}
        memberId={card.member_id}
        status={card.status}
        onStatusChange={onStatus}
        action={card.action}
        externalUrl={card.external_url}
        onEdit={edit.open}
        onDuplicate={dup.open}
        onDelete={onDelete}
        hasNotes={noteCount(card.notes) > 0}
        updatedAt={card.updated_at}
        createdAt={card.created_at}
        open={cardOpen}
        onOpenChange={setCardOpen}
        reminderCount={reminderCount}
        historyCount={historyCount}
        auditCount={auditCount}
        documentsCount={documentsCount}
        onNotesClick={() => openSection("notes")}
        onReminderClick={() => openSection("reminders")}
        onHistoryClick={() => openSection("history")}
        onDocumentsClick={() => openSection("documents")}
        rightMeta={
          card.points_balance ? (
            <div className="text-right text-xs">
              <div className="font-bold">{Number(card.points_balance).toLocaleString()}</div>
              <div className="text-muted-foreground">{card.reward_type === "Cashback" ? "cashback" : "points"}</div>
            </div>
          ) : null
        }
      >
        {hasDetails && (
          <Section title="Details">
            {card.card_status === "Cancelled" && <FieldRow label="Status" value="Cancelled" />}
            {card.reward_type && <FieldRow label="Reward type" value={card.reward_type} />}
            {card.min_spend != null && <FieldRow label="Min. spend to qualify" value={fmtMoney(card.min_spend)} />}
            {card.annual_fee != null && <FieldRow label="Annual fee" value={fmtMoney(card.annual_fee)} />}
            {card.renewal_date && <FieldRow label={<AlertLabel text="Membership renewal" />} value={fmtDate(card.renewal_date)} />}
            {card.points_expiry_date && <FieldRow label={<AlertLabel text="Points/rewards expiry" />} value={fmtDate(card.points_expiry_date)} />}
          </Section>
        )}

        <CollapsibleSection
          id={`notes-${card.id}`}
          icon={<SectionIcon name="notes" />}
          title="Notes"
          count={noteCount(card.notes)}
          open={section === "notes"}
          onOpenChange={(o) => setSection(o ? "notes" : null)}
        >
          <NotesEditor
            table="credit_cards"
            queryKey="credit_cards"
            id={card.id}
            value={card.notes}
          />
        </CollapsibleSection>

        <CollapsibleSection
          id={`reminders-${card.id}`}
          icon={<SectionIcon name="reminders" />}
          title="Reminders"
          count={reminderCount}
          open={section === "reminders"}
          onOpenChange={(o) => setSection(o ? "reminders" : null)}
        >
          <RemindersList entityType="credit_card" entityId={card.id} />
          <div className="flex justify-end pt-1">
            <ReminderButton entityType="credit_card" entityId={card.id} />
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          id={`history-${card.id}`}
          icon={<SectionIcon name="updates" />}
          title="Add an Update"
          count={historyCount}
          open={section === "history"}
          onOpenChange={(o) => setSection(o ? "history" : null)}
        >
          <HistoryLog entityType="credit_card" entityId={card.id} />
        </CollapsibleSection>

        <CollapsibleSection
          id={`audit-${card.id}`}
          icon={<SectionIcon name="audit" />}
          title="Audit Trail"
          count={auditCount}
          open={section === "audit"}
          onOpenChange={(o) => setSection(o ? "audit" : null)}
        >
          <AuditTrail tableName="credit_cards" recordId={card.id} />
        </CollapsibleSection>

        <CollapsibleSection
          id={`documents-${card.id}`}
          icon={<SectionIcon name="documents" />}
          title="Documents"
          count={documentsCount}
          open={section === "documents"}
          onOpenChange={(o) => setSection(o ? "documents" : null)}
        >
          <DocumentsList entityType="credit_card" entityId={card.id} />
        </CollapsibleSection>
      </RecordCard>
      {edit.element}
      {dup.element}
    </HashHighlight>
  );
}
