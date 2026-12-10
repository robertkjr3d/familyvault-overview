import { useState } from "react";
import { NativeSelect } from "@/components/ui/native-select";

export type PlannedEvent = {
  id: string;
  label: string;
  year: number;
  amount: number;
  type: "inflow" | "outflow";
};

// One planned event while it is being edited: the same four fields as the add form above,
// filled in with what is saved. Save stays grey until something actually changed.
export function PlannedEventEditRow({
  event,
  currency,
  onCancel,
  onSave,
}: {
  event: PlannedEvent;
  currency: string;
  onCancel: () => void;
  onSave: (values: {
    label: string;
    year: number;
    amount: number;
    type: "inflow" | "outflow";
  }) => Promise<void>;
}) {
  const [label, setLabel] = useState(event.label);
  const [year, setYear] = useState(String(event.year));
  const [amount, setAmount] = useState(String(Number(event.amount)));
  const [type, setType] = useState<"inflow" | "outflow">(event.type);
  const [saving, setSaving] = useState(false);

  const yearNum = parseInt(year);
  const amountNum = parseFloat(amount);
  const valid =
    label.trim() !== "" &&
    Number.isInteger(yearNum) &&
    yearNum >= 1900 &&
    yearNum <= 2100 &&
    Number.isFinite(amountNum) &&
    amountNum >= 0;
  const changed =
    label.trim() !== event.label ||
    yearNum !== event.year ||
    amountNum !== Number(event.amount) ||
    type !== event.type;

  return (
    <li className="space-y-2 rounded-xl bg-background/50 p-3 my-2">
      <input
        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm"
        placeholder="Label"
        aria-label="Label"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
      />
      <div className="grid grid-cols-3 gap-2">
        <input
          type="number"
          min="1900"
          max="2100"
          className="rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm"
          placeholder="Year"
          aria-label="Year"
          value={year}
          onChange={(e) => setYear(e.target.value)}
        />
        <input
          type="number"
          min="0"
          className="rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm"
          placeholder={`Amount (${currency})`}
          aria-label={`Amount (${currency})`}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <NativeSelect
          className="h-auto rounded-lg py-2"
          aria-label="Type"
          value={type}
          onChange={(e) => setType(e.target.value as "inflow" | "outflow")}
        >
          <option value="outflow">Outflow</option>
          <option value="inflow">Inflow</option>
        </NativeSelect>
      </div>
      <div className="flex items-center gap-2">
        <button
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            valid && changed
              ? "bg-primary text-primary-foreground"
              : "cursor-not-allowed bg-muted text-muted-foreground opacity-70"
          }`}
          disabled={!valid || !changed || saving}
          onClick={async () => {
            setSaving(true);
            await onSave({ label: label.trim(), year: yearNum, amount: amountNum, type });
            setSaving(false);
          }}
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button
          className="rounded-lg border border-input px-4 py-2 text-sm font-semibold"
          disabled={saving}
          onClick={onCancel}
        >
          Cancel
        </button>
        {!valid && (
          <span className="text-xs text-muted-foreground">
            Needs a label, a year (1900–2100) and an amount.
          </span>
        )}
      </div>
    </li>
  );
}
