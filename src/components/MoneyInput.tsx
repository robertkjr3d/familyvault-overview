import { Input } from "@/components/ui/input";

function formatDisplay(v: string | number | null | undefined) {
  if (v == null || v === "") return "";
  const raw = String(v).replace(/,/g, "");
  if (raw === "-" || raw === "") return raw;
  if (!/^-?\d*\.?\d*$/.test(raw)) return String(v);
  const [intp, dec] = raw.split(".");
  const intFmt = Number(intp || "0").toLocaleString("en-US");
  return dec !== undefined ? `${intFmt}.${dec}` : raw.startsWith("-") && intp === "" ? "-" : intFmt;
}

export function MoneyInput({
  value,
  onChange,
  currency = "SGD",
  placeholder,
  id,
  size = "default",
}: {
  value: string | number | null | undefined;
  onChange: (v: string) => void;
  currency?: string;
  placeholder?: string;
  id?: string;
  // "sm" is the compact version used in tight editor rows (policy chart); everything else uses the default.
  size?: "default" | "sm";
}) {
  // Only SGD keeps the "$" symbol. CURRENCY_SYMBOLS maps USD/AUD/HKD/CAD/NZD
  // to that same "$" — which would make an entry in any of those currencies
  // visually indistinguishable from SGD while typing. Showing the 3-letter
  // code instead removes that ambiguity, matching fmtMoney()'s display.
  const sym = currency === "SGD" ? "$" : currency;
  const small = size === "sm";
  return (
    <div className="relative">
      <span
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 select-none font-medium text-muted-foreground ${
          small ? "left-2 text-xs" : "left-3 text-sm"
        }`}
      >
        {sym}
      </span>
      <Input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={formatDisplay(value)}
        onChange={(e) => {
          const raw = e.target.value.replace(/,/g, "");
          if (raw === "" || raw === "-" || /^-?\d*\.?\d*$/.test(raw)) onChange(raw);
        }}
        placeholder={placeholder}
        className={
          small
            ? `h-8 px-1.5 text-base md:text-xs ${sym.length > 1 ? "pl-9" : "pl-5"}`
            : sym.length > 1
              ? "pl-11"
              : "pl-7"
        }
      />
    </div>
  );
}
