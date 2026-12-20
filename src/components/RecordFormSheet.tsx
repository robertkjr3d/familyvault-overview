import { useEffect, useState, type KeyboardEvent } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { useMembers } from "@/hooks/useMembers";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { recordConfigs, type FieldDef, type SelectOption } from "@/lib/recordConfigs";
import { MoneyInput } from "./MoneyInput";
import { X, Bell } from "lucide-react";
import { addDays, parseISO } from "date-fns";
import { useAppStore } from "@/lib/store";
import { flashNewRecord } from "@/components/HashHighlight";

// Sep 6 2026: cross-checked this list against every date field buildUpcomingItems()
// in alerts.ts actually reads (not assumed — grepped recordConfigs.ts for each field
// key buildUpcomingItems uses). Found 3 real gaps beyond just adding Cards' own field:
// loan_end_date and premium_end_date were already alert-triggering dates with no bell
// shown on their form field, and "next_due_date" was a dead leftover — no recordConfigs
// field anywhere still uses that key (insurance moved to start_date+frequency a while
// back per this project's own history), so it never matched anything. Removed it rather
// than leave a stale entry that looks like it's doing something.
const ALERT_FIELDS = new Set([
  "end_date", "fixed_rate_end", "reprice_date", "maturity_date",
  "loan_end_date", "premium_end_date", "points_expiry_date", "renewal_date",
]);

export function RecordFormSheet({
  configKey, open, onOpenChange, initial, recordId,
}: {
  configKey: keyof typeof recordConfigs;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initial?: Record<string, any>;
  recordId?: string;
}) {
  const cfg = recordConfigs[configKey];
  const isEdit = !!recordId;
  const [values, setValues] = useState<Record<string, any>>(() => seed(cfg.fields, initial));
  const [submitting, setSubmitting] = useState(false);
  const { data: members = [] } = useMembers();
  const qc = useQueryClient();
  const activeHouseholdId = useAppStore((s) => s.activeHouseholdId);

  const { data: properties = [] } = useQuery({
    queryKey: ["properties", activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: async () => {
      if (!activeHouseholdId) return [];
      const { data } = await supabase.from("properties").select("id, name").eq("household_id", activeHouseholdId);
      return data ?? [];
    },
  });

  // Existing records of this table, used to compute "most common value"
  // smart defaults (owner, currency, bank) for new records.
  const { data: existingRecords = [] } = useQuery({
    queryKey: [cfg.queryKey, "smart-defaults", activeHouseholdId],
    enabled: !!activeHouseholdId && !isEdit,
    queryFn: async () => {
      if (!activeHouseholdId) return [];
      const { data, error } = await supabase.from(cfg.table as any).select("*").eq("household_id", activeHouseholdId);
      if (error) return [];
      return data ?? [];
    },
  });

  const smartDefaults = isEdit ? {} : computeSmartDefaults(cfg.fields, existingRecords);

  useEffect(() => {
    if (open) setValues(seed(cfg.fields, initial, smartDefaults));
  }, [open, initial, cfg, JSON.stringify(smartDefaults)]);

  function setVal(k: string, v: any) {
    setValues((s) => ({ ...s, [k]: v }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (!isEdit && !activeHouseholdId) {
        toast.error("Select a household first.");
        setSubmitting(false);
        return;
      }

      const payload: Record<string, any> = {};
      for (const f of cfg.fields) {
        let v = values[f.key];
        if (f.type === "chips") {
          payload[f.key] = Array.isArray(v) ? v : [];
          continue;
        }
        if (v === "" || v === undefined) {
          if (isEdit) payload[f.key] = null;
          continue;
        }
        if (v === null) {
          if (isEdit) payload[f.key] = null;
          continue;
        }
        if (f.type === "number" || f.money) {
          const raw = String(v).replace(/,/g, "");
          v = raw === "" ? null : Number(raw);
        }
        payload[f.key] = v;
      }

      if (cfg.table === "savings_accounts" && !payload.group_name) {
        payload.group_name = payload.maturity_date ? "Fixed Deposits" : "Bank Accounts";
      }
      // If the user enters a balance but leaves "Balance as of" blank, default
      // it to today rather than leaving last_updated null — a brand-new
      // record showing "Never updated" the moment it's created is misleading;
      // they just told us the balance right now.
      if (cfg.table === "savings_accounts" && !isEdit && payload.balance != null && !payload.last_updated) {
        payload.last_updated = new Date().toISOString().slice(0, 10);
      }

      if (!isEdit && activeHouseholdId) {
        payload.household_id = activeHouseholdId;
      }

      for (const f of cfg.fields) {
        if (f.required && (payload[f.key] === undefined || payload[f.key] === "" || payload[f.key] === null)) {
          toast.error(`${f.label} is required`);
          setSubmitting(false);
          return;
        }
      }

      let savedId = recordId;
      if (isEdit) {
        const { data, error } = await supabase.from(cfg.table as any).update(payload).eq("id", recordId!).select("id").maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("Nothing was saved — you may not have permission to edit this record.");
      } else {
        const { data, error } = await supabase.from(cfg.table as any).insert(payload).select("id").single();
        if (error) throw error;
        savedId = (data as any)?.id;
      }

      toast.success(isEdit ? "Saved" : `${cfg.label} added`);
      // New record: remember it so its card scrolls into view and flashes once the
      // list refreshes. Skipped while a guided tour runs (the tour owns the scrolling).
      if (!isEdit && !useAppStore.getState().activeTour) flashNewRecord(savedId);
      // The core tour's last step (and the extras tour after it) must point at
      // THIS card, not whichever card is first in the list.
      if (!isEdit && useAppStore.getState().activeTour === "core" && savedId) {
        useAppStore.getState().setTourRecordId(savedId);
      }
      qc.invalidateQueries({ queryKey: [cfg.queryKey] });
      // Bug fix (July 2026): MemberFilterBar's own per-member count badge
      // keys its cache off the REAL table name (cfg.table), not this
      // queryKey alias — for insurance_policies/savings_accounts those two
      // strings differ ("insurance"/"savings" vs the real table name), so
      // that count badge silently never refreshed after adding a record
      // until a full page reload. Invalidating both covers every tab
      // regardless of whether its alias happens to match its table name.
      qc.invalidateQueries({ queryKey: [cfg.table] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err.message || "Could not save");
    } finally {
      setSubmitting(false);
    }
  }

  // Prevent Enter key from accidentally submitting form in text inputs
  function handleFormKeyDown(e: React.KeyboardEvent<HTMLFormElement>) {
    if (e.key === "Enter") {
      const tag = (e.target as HTMLElement).tagName;
      if (tag !== "TEXTAREA" && tag !== "BUTTON") {
        e.preventDefault();
      }
    }
  }

  // Group fields by section (or "" for ungrouped)
  const sections: { title: string; fields: FieldDef[] }[] = [];
  for (const f of cfg.fields) {
    const title = f.section ?? "";
    let s = sections.find((x) => x.title === title);
    if (!s) { s = { title, fields: [] }; sections.push(s); }
    s.fields.push(f);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="max-h-[92vh] w-full max-w-full overflow-x-hidden overflow-y-auto rounded-t-2xl px-4 pb-2 pt-3"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-muted-foreground/30" />
        <SheetHeader>
          <SheetTitle className="text-base pr-8">{isEdit ? `Edit ${cfg.label}` : `Add ${cfg.label}`}</SheetTitle>
        </SheetHeader>
        <form onSubmit={submit} onKeyDown={handleFormKeyDown} className="mt-4 space-y-4 pb-4">
          {sections.map((sec, idx) => {
            const visibleFields = sec.fields.filter((f) => !f.showIf || f.showIf(values));
            if (visibleFields.length === 0) return null;
            return (
              <div key={idx} className="space-y-3">
                {sec.title && (
                  <div className="border-b border-border pb-1.5 pt-1 text-sm font-bold">{sec.title}</div>
                )}
                {visibleFields.map((f) => (
                  <div key={f.key} className="space-y-1.5 p-1" data-tour={`field-${f.key}`}>
                    {/* p-1 added (Aug 28, 2026): this div is the tour's
                        actual highlight target for every form field step.
                        It had no padding of its own, so the highlight's
                        spotlight was hugging the label text and input
                        control tightly and unevenly — confirmed real cause
                        by reading driver.js's own source: it always uses a
                        single fixed global corner radius for every
                        highlight, with no per-element detection of the
                        real control's own shape, so a mismatch here can't
                        be fixed from the tour's side. A small even margin
                        around the actual target is the right fix. */}
                    <Label htmlFor={f.key} className="text-xs">
                      <span className="flex items-center gap-1">
                        {f.label}
                        {ALERT_FIELDS.has(f.key) && <Bell className="h-3 w-3 fill-yellow-500 text-yellow-500" />}
                        {f.required && <span className="text-urgent"> *</span>}
                      </span>
                    </Label>
                    <FieldInput
                      f={f}
                      value={values[f.key]}
                      onChange={(v) => setVal(f.key, v)}
                      members={members}
                      properties={properties}
                      currency={(f.currencyFrom && values[f.currencyFrom]) || "SGD"}
                    />
                  </div>
                ))}
              </div>
            );
          })}
          <div className="sticky bottom-0 -mx-4 flex gap-2 border-t border-border bg-background/95 px-4 py-3 backdrop-blur">
            <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="flex-1 cursor-pointer" disabled={submitting} data-tour="record-save">
              {submitting ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function optValue(o: SelectOption) { return typeof o === "string" ? o : o.value; }
function optLabel(o: SelectOption) { return typeof o === "string" ? o : o.label; }

function ChipsInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState("");
  function add() {
    const t = draft.trim();
    if (!t) return;
    if (!value.includes(t)) onChange([...value, t]);
    setDraft("");
  }
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
    else if (e.key === "Backspace" && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-input bg-background p-1.5">
      {value.map((v) => (
        <span key={v} className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs font-medium">
          {v}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== v))} className="cursor-pointer rounded-full hover:bg-background/60">
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onBlur={add}
        placeholder={placeholder || "Type and press Enter…"}
        className="min-w-[120px] flex-1 bg-transparent px-1 py-0.5 text-sm outline-none"
      />
    </div>
  );
}

function FieldInput({ f, value, onChange, members, properties, currency }: {
  f: FieldDef; value: any; onChange: (v: any) => void; members: any[]; properties: any[]; currency: string;
}) {
  if (f.type === "boolean") {
    return (
      <label className="flex cursor-pointer items-center gap-2 py-1 text-sm text-muted-foreground">
        <Checkbox checked={!!value} onCheckedChange={(v) => onChange(!!v)} />
        <span>{f.placeholder ?? "Enabled"}</span>
      </label>
    );
  }
  if (f.type === "chips") {
    const arr: string[] = Array.isArray(value) ? value : [];
    return <ChipsInput value={arr} onChange={onChange} placeholder={f.placeholder} />;
  }
  if (f.type === "textarea") {
    return <Textarea value={value ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={f.placeholder} rows={3} />;
  }
  if (f.type === "select") {
    return (
      <NativeSelect
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Select…</option>
        {f.options?.map((o) => (
          <option key={optValue(o)} value={optValue(o)}>{optLabel(o)}</option>
        ))}
      </NativeSelect>
    );
  }
  if (f.type === "property_select") {
    return (
      <NativeSelect
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">— None (not a mortgage) —</option>
        {properties.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </NativeSelect>
    );
  }
  if (f.type === "member") {
    return (
      <NativeSelect
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">{f.required ? "Select person…" : "— None —"}</option>
        {members.map((m) => <option key={m.id} value={m.id}>{m.emoji ? `${m.emoji} ` : ""}{m.name}</option>)}
      </NativeSelect>
    );
  }
  if (f.money) {
    return <MoneyInput value={value} onChange={onChange} currency={currency} placeholder={f.placeholder} />;
  }
  if (f.type === "number") {
    return <Input inputMode="decimal" value={value ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={f.placeholder} />;
  }
  if (f.type === "date") {
    return <DateInput value={value} onChange={onChange} className="h-9 w-full" />;
  }
  return <Input value={value ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={f.placeholder} />;
}

function seed(fields: FieldDef[], initial?: Record<string, any>, smartDefaults?: Record<string, any>) {
  const v: Record<string, any> = {};
  for (const f of fields) {
    const init = initial?.[f.key];
    if (f.type === "chips") {
      v[f.key] = Array.isArray(init) ? init : (Array.isArray(f.default) ? f.default : []);
    } else if (init !== undefined && init !== null) {
      v[f.key] = init;
    } else if (smartDefaults?.[f.key] !== undefined) {
      v[f.key] = smartDefaults[f.key];
    } else if (f.default !== undefined) {
      v[f.key] = f.default;
    } else {
      v[f.key] = "";
    }
  }
  return v;
}

// Computes "most common existing value" defaults for owner, currency, and bank
// fields, based on the household's existing records in this table. Falls back
// to nothing (undefined) if there's no data yet — seed() then uses f.default.
// ("mortgage_bank" is legacy: no form has that field since 3 Oct 2026. Harmless; left as is.)
const SMART_DEFAULT_KEYS = new Set(["member_id", "currency", "bank", "mortgage_bank"]);

function mostCommon(values: any[]): any {
  const counts = new Map<any, number>();
  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let best: any; let bestCount = 0;
  for (const [v, c] of counts) {
    if (c > bestCount) { best = v; bestCount = c; }
  }
  return best;
}

function computeSmartDefaults(fields: FieldDef[], records: Record<string, any>[]): Record<string, any> {
  if (!records.length) return {};
  const result: Record<string, any> = {};
  for (const f of fields) {
    if (!SMART_DEFAULT_KEYS.has(f.key)) continue;
    if (f.key === "member_id") {
      // Owner defaults to whoever the LAST record in this tab was added
      // for, not the most common owner overall — matches the real workflow
      // of adding several records in a row for the same person. (Every
      // other smart-default field still uses "most common": e.g. currency
      // should NOT flip because of one recent one-off foreign purchase.)
      const withDates = records.filter((r) => r.member_id != null && r.created_at);
      const last = withDates.length
        ? withDates.reduce((a, b) => (new Date(a.created_at) > new Date(b.created_at) ? a : b)).member_id
        : mostCommon(records.map((r) => r.member_id));
      if (last !== undefined) result[f.key] = last;
      continue;
    }
    const common = mostCommon(records.map((r) => r[f.key]));
    if (common !== undefined) result[f.key] = common;
  }
  return result;
}
