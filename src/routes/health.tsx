import { SectionIcon } from "@/components/SectionIcon";
import { AddRecordFab } from "@/components/AddRecordFab";
import { EmptyAddTile } from "@/components/EmptyAddTile";
import { noteCount } from "@/lib/notesHtml";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMembers } from "@/hooks/useMembers";
import { useAppStore } from "@/lib/store";
import { MemberFilterBar } from "@/components/MemberFilterBar";
import { SortControl } from "@/components/SortControl";
import { RecordCard } from "@/components/RecordCard";
import { useStatusMutation, useDeleteMutation } from "@/lib/mutations";
import { useRecordSorter } from "@/hooks/useRecordSorter";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { NotesEditor } from "@/components/NotesEditor";
import { HistoryLog } from "@/components/HistoryLog";
import { DocumentsList } from "@/components/DocumentsList";
import { useEditRecord } from "@/components/EditRecordButton";
import { ReminderButton } from "@/components/ReminderButton";
import { RemindersList } from "@/components/RemindersList";
import { HashHighlight } from "@/components/HashHighlight";

export const Route = createFileRoute("/health")({
  component: HealthPage,
  head: () => ({ meta: [{ title: "Health — FamilyHub SG" }] }),
});

function HealthPage() {
  const memberFilter = useAppStore((s) => s.memberFilter);
  const sortCards = useRecordSorter();
  const activeHouseholdId = useAppStore((s) => s.activeHouseholdId);
  const status = useStatusMutation("health_conditions", "health");
  const del = useDeleteMutation("health_conditions", "health", "health");
  const { data: members = [] } = useMembers();

  const { data: items = [], isSuccess: itemsLoaded } = useQuery({
    queryKey: ["health", memberFilter, activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: async () => {
      if (!activeHouseholdId) return [];
      let q = supabase.from("health_conditions").select("*").eq("household_id", activeHouseholdId);
      if (memberFilter !== "all") q = q.eq("member_id", memberFilter);
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Health</h1>
        <SortControl />
      </div>
      <MemberFilterBar table="health_conditions" />
      {itemsLoaded && items.length === 0 && (
        <EmptyAddTile emptyText="No health records yet." buttonText="Add a health record" />
      )}
      {members.map((m) => {
        const conditions = items.filter((c: any) => c.member_id === m.id);
        if (conditions.length === 0) return null;
        return (
          <section key={m.id}>
            <h2
              className="mb-2 text-xs font-bold uppercase tracking-wider"
              style={{ color: m.color }}
            >
              {m.name}
            </h2>
            <div className="space-y-3">
              {sortCards(conditions).map((c: any) => (
                <HealthRow
                  key={c.id}
                  c={c}
                  onStatus={(s) => status.mutate({ id: c.id, status: s })}
                  onDelete={() => del.mutate(c.id)}
                />
              ))}
            </div>
          </section>
        );
      })}
      {/* Sep 22 2026 -- this page only ever rendered a Health entry under a member's
          section, keyed off c.member_id === m.id. member_id is a nullable column
          (deleting a member sets it null rather than deleting the record -- see
          members.tsx), so a Health entry that has lost its owner had NO section to
          render in and effectively vanished from this page, even though the row
          still exists and still shows up in exports/backups. This catches every
          condition that didn't match any current member (member_id null today;
          written defensively so it also catches any future case, e.g. bad data,
          rather than assuming null is the only possibility) and gives it a home. */}
      {(() => {
        const memberIds = new Set(members.map((m) => m.id));
        const unassigned = items.filter((c: any) => !memberIds.has(c.member_id));
        if (unassigned.length === 0) return null;
        return (
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Unassigned
            </h2>
            <div className="space-y-3">
              {sortCards(unassigned).map((c: any) => (
                <HealthRow
                  key={c.id}
                  c={c}
                  onStatus={(s) => status.mutate({ id: c.id, status: s })}
                  onDelete={() => del.mutate(c.id)}
                />
              ))}
            </div>
          </section>
        );
      })()}
      <AddRecordFab configKey="health_conditions" />
    </div>
  );
}

function HealthRow({
  c,
  onStatus,
  onDelete,
}: {
  c: any;
  onStatus: (s: any) => void;
  onDelete: () => void;
}) {
  const edit = useEditRecord("health_conditions", c);
  return (
    <HashHighlight id={`record-${c.id}`}>
      <RecordCard
        title={c.name}
        memberId={c.member_id}
        status={c.status}
        onStatusChange={onStatus}
        onEdit={edit.open}
        onDelete={onDelete}
        hasNotes={noteCount(c.notes) > 0}
        updatedAt={c.updated_at}
        createdAt={c.created_at}
        chipGroups={[
          { label: "Take", items: c.supplements ?? [], toneClassName: "bg-accent" },
          { label: "Do", items: c.actions ?? [], toneClassName: "bg-settled-soft" },
        ]}
        action={c.details}
        actionLabel="Details"
      >
        <CollapsibleSection icon={<SectionIcon name="notes" />} title="Notes" count={noteCount(c.notes)}>
          <NotesEditor table="health_conditions" queryKey="health" id={c.id} value={c.notes} />
        </CollapsibleSection>
        <CollapsibleSection icon={<SectionIcon name="updates" />} title="Add an Update">
          <HistoryLog entityType="health" entityId={c.id} />
        </CollapsibleSection>
        <CollapsibleSection icon={<SectionIcon name="documents" />} title="Documents">
          <DocumentsList entityType="health" entityId={c.id} />
        </CollapsibleSection>

        <RemindersList entityType="health" entityId={c.id} />
        <div className="flex justify-end pt-1">
          <ReminderButton entityType="health" entityId={c.id} />
        </div>
      </RecordCard>
      {edit.element}
    </HashHighlight>
  );
}
