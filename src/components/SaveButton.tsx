// Save button for the Settings page. Grey and unclickable until something has
// been changed, then it turns to the main colour with an "Unsaved changes"
// label, so people notice they still need to press it.
export function SaveButton({
  dirty,
  pending = false,
  onClick,
}: {
  dirty: boolean;
  pending?: boolean;
  onClick: () => void;
}) {
  // Several Save buttons share one saving action; only the one with changes shows "Saving...".
  const busy = pending && dirty;
  return (
    <div className="mt-3 flex items-center gap-3">
      <button
        type="button"
        disabled={!dirty || busy}
        onClick={onClick}
        className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
          dirty
            ? "bg-primary text-primary-foreground"
            : "cursor-not-allowed bg-muted text-muted-foreground opacity-70"
        } disabled:cursor-not-allowed`}
      >
        {busy ? "Saving..." : "Save"}
      </button>
      {dirty && !busy && (
        <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
          Unsaved changes
        </span>
      )}
    </div>
  );
}
