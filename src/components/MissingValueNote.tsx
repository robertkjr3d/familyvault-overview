import { InfoTip } from "@/components/InfoTip";

const SHOWN = 5;

/** One line under a totals box naming what could not be counted, and why. */
export function MissingValueNote({
  names,
  one,
  many,
  effect,
}: {
  names: string[];
  one: string;
  many: string;
  effect: string;
}) {
  if (names.length === 0) return null;
  const extra = names.length - SHOWN;
  return (
    <div className="mt-3 flex items-start justify-between gap-2 border-t border-border/60 pt-2 text-xs text-muted-foreground">
      <span>
        {names.length} {names.length === 1 ? `${one} has` : `${many} have`} no current value,{" "}
        {effect}
      </span>
      <InfoTip label="Which ones">
        <p>
          {names.slice(0, SHOWN).join(", ")}
          {extra > 0 ? ` and ${extra} more` : ""}.
        </p>
        <p className="mt-1">Open each one and add its current value.</p>
      </InfoTip>
    </div>
  );
}
