import { HEARD_FROM } from "@/lib/feedback";

// value is a chip label, or "Other: what they typed". onSave adds a Save button for "Other"
// where there is no Send button of its own.
export function HeardFromChips(props: {
  value: string;
  onPick: (v: string) => void;
  onSave?: () => void;
}) {
  const isOther = props.value.startsWith("Other");
  const typed = props.value.slice("Other: ".length);
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium">How did you hear about us? (optional)</p>
      <div className="flex flex-wrap gap-1.5">
        {HEARD_FROM.map((o) => {
          const on = o === "Other" ? isOther : props.value === o;
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => props.onPick(o)}
              className={`rounded-full border px-3 py-1 text-xs ${
                on ? "border-primary bg-primary text-primary-foreground" : "border-border"
              }`}
            >
              {o}
            </button>
          );
        })}
      </div>
      {isOther && (
        <div className="mt-2 flex gap-2">
          <input
            value={typed}
            onChange={(e) => props.onPick(e.target.value ? `Other: ${e.target.value}` : "Other")}
            maxLength={33}
            placeholder="Where did you hear about us?"
            aria-label="Where did you hear about us?"
            className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2 py-1.5 text-base sm:text-sm"
          />
          {props.onSave && (
            <button
              type="button"
              onClick={props.onSave}
              className="rounded-lg border border-border px-3 text-xs font-semibold"
            >
              Save
            </button>
          )}
        </div>
      )}
    </div>
  );
}
