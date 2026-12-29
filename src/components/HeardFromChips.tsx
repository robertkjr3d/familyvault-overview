import { HEARD_FROM } from "@/lib/feedback";

export function HeardFromChips(props: { value: string; onPick: (v: string) => void }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium">How did you hear about us? (optional)</p>
      <div className="flex flex-wrap gap-1.5">
        {HEARD_FROM.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={props.value === o}
            onClick={() => props.onPick(o)}
            className={`rounded-full border px-3 py-1 text-xs ${
              props.value === o
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border"
            }`}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}
