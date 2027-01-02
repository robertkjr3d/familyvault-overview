import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAppStore } from "@/lib/store";
import { useMembers, type Member } from "@/hooks/useMembers";
import { useCurrentRole } from "@/lib/useCurrentRole";
import { ESTATE_SECTIONS, useEstateChecklist, webLink } from "@/lib/estatePlanning";

type Status = "todo" | "progress" | "done" | "na";
type Row = {
  member_id: string;
  item_id: string;
  status: Status;
  external_url: string | null;
  notes: string | null;
};

const ITEMS = ESTATE_SECTIONS.flatMap((s) =>
  s.items.map((i) => ({ ...i, short: s.title.match(/\((\w+)\)/)?.[1] ?? s.title })),
);
const LABELS: Record<Status, string> = {
  todo: "Not yet",
  progress: "In progress",
  done: "Done",
  na: "Not applicable",
};
const MARK: Record<Status, string> = { todo: "○", progress: "…", done: "✓", na: "–" };
const NOTE_ID = "note";

// CPF nomination from 16, the other four from 21.
function tooYoung(m: Member, itemId: string) {
  if (!m.birth_year) return false;
  return new Date().getFullYear() - m.birth_year < (itemId === "cpf-nomination" ? 16 : 21);
}

const field =
  "w-full rounded-md border border-input bg-background px-2 py-1.5 text-base md:text-xs";

function Details({
  row,
  withLink,
  canEdit,
  onSave,
}: {
  row: Row | undefined;
  withLink: boolean;
  canEdit: boolean;
  onSave: (f: Partial<Row>) => Promise<boolean>;
}) {
  const [notes, setNotes] = useState(row?.notes ?? "");
  const [url, setUrl] = useState(row?.external_url ?? "");
  const [saving, setSaving] = useState(false);
  const dirty = notes !== (row?.notes ?? "") || url !== (row?.external_url ?? "");

  async function save() {
    const link = webLink(url);
    setSaving(true);
    const ok = await onSave({ notes: notes.trim() || null, external_url: link });
    setSaving(false);
    if (ok) {
      setNotes(notes.trim());
      setUrl(link ?? "");
      toast.success("Saved");
    }
  }

  return (
    <div className="space-y-2">
      {row?.external_url && (
        <a
          href={row.external_url}
          target="_blank"
          rel="noopener noreferrer"
          className="block truncate text-xs font-semibold text-primary"
        >
          Open saved link
        </a>
      )}
      {!canEdit ? (
        row?.notes && <p className="whitespace-pre-wrap text-xs">{row.notes}</p>
      ) : (
        <>
          {withLink && (
            <input
              aria-label="Link to document"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Link to the document (optional)"
              className={field}
            />
          )}
          <textarea
            aria-label="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={2000}
            rows={withLink ? 2 : 3}
            placeholder={withLink ? "Where is it kept?" : "Notes and comments"}
            className={field}
          />
          {dirty && (
            <button
              type="button"
              disabled={saving}
              onClick={save}
              className="rounded-md bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function EstateByMember({ earlier }: { earlier: ReactNode }) {
  const householdId = useAppStore((s) => s.activeHouseholdId);
  const memberFilter = useAppStore((s) => s.memberFilter);
  const { canEdit } = useCurrentRole();
  const { data: members = [] } = useMembers();
  const { rowByItemId } = useEstateChecklist();
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);

  const key = ["estate-members", householdId];
  const { data: rows = [], isError } = useQuery({
    queryKey: key,
    enabled: !!householdId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("estate_member_items")
        .select("member_id, item_id, status, external_url, notes")
        .eq("household_id", householdId);
      if (error) throw error;
      return data as Row[];
    },
  });

  const find = (m: string, i: string) => rows.find((r) => r.member_id === m && r.item_id === i);
  const statusOf = (m: Member, i: string): Status =>
    find(m.id, i)?.status ?? (tooYoung(m, i) ? "na" : "todo");

  // Sends only the changed columns, so saving a note never resets a status.
  async function save(memberId: string, itemId: string, fields: Partial<Row>) {
    const { error } = await (supabase as any).from("estate_member_items").upsert(
      {
        household_id: householdId,
        member_id: memberId,
        item_id: itemId,
        ...fields,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "member_id,item_id" },
    );
    if (error) {
      toast.error(`Could not save: ${error.message}`);
      return false;
    }
    await qc.invalidateQueries({ queryKey: key });
    return true;
  }

  const shown = members.filter((m) => memberFilter === "all" || m.id === memberFilter);

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="text-sm font-bold">📜 Estate Planning</h2>
      <p className="mt-0.5 text-[11px] text-muted-foreground">
        Everyone in this household can see this. Record-keeping only, not legal or medical advice.
      </p>
      {isError && <p className="mt-2 text-xs text-urgent">Could not load. Please refresh.</p>}
      {!isError && shown.length === 0 && (
        <p className="mt-2 text-xs text-muted-foreground">Add a family member to start.</p>
      )}
      <ul className="mt-3 divide-y divide-border">
        {!isError &&
          shown.map((m) => {
            const applicable = ITEMS.filter((i) => statusOf(m, i.id) !== "na");
            const done = applicable.filter((i) => statusOf(m, i.id) === "done").length;
            const open = openId === m.id;
            return (
              <li key={m.id} className="py-2">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenId(open ? null : m.id)}
                  className="w-full text-left"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{m.name}</span>
                    <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                      {applicable.length
                        ? `${done} of ${applicable.length} done`
                        : "Not applicable"}
                      <ChevronDown className={`h-3.5 w-3.5 ${open ? "rotate-180" : ""}`} />
                    </span>
                  </span>
                  <span className="mt-1.5 grid grid-cols-5 gap-1">
                    {ITEMS.map((i) => {
                      const s = statusOf(m, i.id);
                      return (
                        <span
                          key={i.id}
                          aria-label={`${i.short}: ${LABELS[s]}`}
                          className={`rounded-md py-1 text-center text-[10px] font-semibold ${
                            s === "done"
                              ? "bg-settled/15 text-settled"
                              : s === "progress"
                                ? "bg-primary/10 text-primary"
                                : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {i.short.replace(" Nomination", "")} {MARK[s]}
                        </span>
                      );
                    })}
                  </span>
                </button>
                {open && (
                  <div className="mt-3 space-y-3">
                    {ITEMS.map((i) => (
                      <div key={i.id} className="rounded-xl border border-border/60 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">{i.short}</span>
                          <select
                            aria-label={`${i.short} status`}
                            disabled={!canEdit}
                            value={statusOf(m, i.id)}
                            onChange={(e) => save(m.id, i.id, { status: e.target.value as Status })}
                            className="rounded-md border border-input bg-background px-2 py-1 text-base md:text-xs"
                          >
                            {Object.entries(LABELS).map(([v, l]) => (
                              <option key={v} value={v}>
                                {l}
                              </option>
                            ))}
                          </select>
                        </div>
                        <p className="my-1.5 text-xs text-muted-foreground">
                          {i.description}{" "}
                          {i.link && (
                            <a
                              href={i.link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-primary"
                            >
                              {i.link.label}
                            </a>
                          )}
                        </p>
                        <Details
                          row={find(m.id, i.id)}
                          withLink
                          canEdit={canEdit}
                          // A first save must not turn an under-age "Not applicable" into "Not yet".
                          onSave={(f) => save(m.id, i.id, { status: statusOf(m, i.id), ...f })}
                        />
                      </div>
                    ))}
                    <div>
                      <p className="mb-1 text-sm font-semibold">Notes</p>
                      <Details
                        row={find(m.id, NOTE_ID)}
                        withLink={false}
                        canEdit={canEdit}
                        onSave={(f) => save(m.id, NOTE_ID, f)}
                      />
                    </div>
                  </div>
                )}
              </li>
            );
          })}
      </ul>
      {rowByItemId.size > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-semibold text-primary">
            Earlier household list
          </summary>
          <div className="mt-2">{earlier}</div>
        </details>
      )}
    </section>
  );
}
