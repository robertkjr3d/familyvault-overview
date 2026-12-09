import { Plus } from "lucide-react";
import { useCurrentRole } from "@/lib/useCurrentRole";
import { ADD_RECORD_EVENT } from "@/lib/addRecordEvent";

// Shown on a list page that has no records yet. People who can edit get a
// big tappable tile (same action as the round + button, which new users miss).
// View-only people get plain text, because they have no + button at all.
export function EmptyAddTile({ emptyText, buttonText }: { emptyText: string; buttonText: string }) {
  const { canEdit } = useCurrentRole();

  if (!canEdit) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(ADD_RECORD_EVENT))}
      className="flex w-full cursor-pointer flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card p-8 text-center transition-colors hover:bg-muted/40 active:scale-[0.99]"
    >
      <span
        className="flex h-11 w-11 items-center justify-center rounded-full text-white"
        style={{ background: "var(--aza)" }}
      >
        <Plus className="h-5 w-5" strokeWidth={2.5} />
      </span>
      <span className="text-sm font-semibold">{buttonText}</span>
      <span className="text-xs text-muted-foreground">{emptyText}</span>
    </button>
  );
}
