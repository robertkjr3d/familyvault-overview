import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentRole } from "@/lib/useCurrentRole";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { useAppStore } from "@/lib/store";

export function HistoryLog({ entityType, entityId }: { entityType: string; entityId: string }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");
  // The update being edited in place (its id and the text in the box), or null when none is.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNote, setEditNote] = useState("");

  const { canEdit } = useCurrentRole();
  const activeHouseholdId = useAppStore((st) => st.activeHouseholdId);
  const { data: entries = [] } = useQuery({
    queryKey: ["history", entityType, entityId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("record_history")
        .select("*")
        .eq("entity_type", entityType as any)
        .eq("entity_id", entityId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  async function addEntry() {
    if (!note.trim()) return;
    if (!activeHouseholdId) return toast.error("Select a household first.");
    const { error } = await supabase.from("record_history").insert({
      household_id: activeHouseholdId,
      entity_type: entityType as any,
      entity_id: entityId,
      note: note.trim(),
      occurred_on: new Date().toISOString().slice(0, 10),
    });
    if (error) return toast.error(error.message);
    setNote("");
    setAdding(false);
    qc.invalidateQueries({ queryKey: ["history", entityType, entityId] });
  }

  async function saveEdit(id: string, original: string) {
    const text = editNote.trim();
    if (!text) return toast.error("An update cannot be empty.");
    if (text === original) {
      setEditingId(null);
      return;
    }
    const { error } = await supabase.from("record_history").update({ note: text }).eq("id", id);
    if (error) return toast.error(error.message);
    setEditingId(null);
    qc.invalidateQueries({ queryKey: ["history", entityType, entityId] });
  }

  async function del(id: string) {
    if (!confirm("Delete this update?")) return;
    const { error } = await supabase.from("record_history").delete().eq("id", id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["history", entityType, entityId] });
  }

  return (
    <div className="space-y-2">
      {entries.length === 0 && !adding && (
        <p className="text-xs text-muted-foreground">No updates yet.</p>
      )}
      <ul className="space-y-1.5">
        {entries.map((e: any) =>
          editingId === e.id ? (
            <li key={e.id} className="space-y-2 rounded-md bg-muted/40 px-2 py-1.5 text-sm">
              <div className="font-semibold text-primary">
                {format(new Date(e.created_at), "dd MMM yyyy")}
              </div>
              <Textarea
                value={editNote}
                onChange={(ev) => setEditNote(ev.target.value)}
                rows={2}
                autoFocus
                aria-label="Edit update"
              />
              <div className="flex gap-2">
                <Button size="sm" onClick={() => saveEdit(e.id, e.note)}>
                  Save
                </Button>
                <Button size="sm" variant="outline" onClick={() => setEditingId(null)}>
                  Cancel
                </Button>
              </div>
            </li>
          ) : (
            <li
              key={e.id}
              className="group flex items-start justify-between gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-sm"
            >
              <div className="flex-1">
                <span className="font-semibold text-primary">
                  {format(new Date(e.created_at), "dd MMM yyyy")}
                </span>{" "}
                — {e.note}
              </div>
              {canEdit && (
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    onClick={() => {
                      setEditingId(e.id);
                      setEditNote(e.note);
                    }}
                    className="cursor-pointer rounded p-1 text-muted-foreground opacity-0 transition hover:bg-muted hover:text-foreground group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100"
                    aria-label="Edit update"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => del(e.id)}
                    className="cursor-pointer rounded p-1 text-urgent opacity-0 transition hover:bg-urgent/10 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100"
                    aria-label="Delete update"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </li>
          ),
        )}
      </ul>
      {!canEdit ? null : adding ? (
        <div className="space-y-2">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="What happened?"
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={addEntry}>
              Save
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setAdding(false);
                setNote("");
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Add Update
        </Button>
      )}
    </div>
  );
}
