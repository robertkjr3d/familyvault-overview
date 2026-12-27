import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAppStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Trash2, Save, UserPlus } from "lucide-react";
import { HashHighlight } from "@/components/HashHighlight";
import { useCurrentRole } from "@/lib/useCurrentRole";
import { MoneyInput } from "@/components/MoneyInput";
import { parseMonthlyIncome } from "@/lib/coverCheck";

export const Route = createFileRoute("/members")({
  component: MembersPage,
  head: () => ({ meta: [{ title: "Members - FamilyHub SG" }] }),
});

type MemberRow = {
  id: string;
  name: string;
  short_name: string | null;
  color: string;
  emoji: string;
  sort_order: number;
  birth_year: number | null;
  monthly_income: number | null;
};

// Editing state: the member fields plus the income as typed (a string), so a
// half-typed number such as "5." is never forced through a number too early.
type MemberDraft = Partial<MemberRow> & { income_input?: string };

const MEMBER_COLORS = [
  "hsl(345 83% 47%)",
  "hsl(221 83% 53%)",
  "hsl(164 73% 35%)",
  "hsl(40 95% 45%)",
  "hsl(262 83% 58%)",
  "hsl(12 76% 50%)",
];

const THIS_YEAR = new Date().getFullYear();

function MembersPage() {
  const qc = useQueryClient();
  const activeHouseholdId = useAppStore((s) => s.activeHouseholdId);
  const memberFilter = useAppStore((s) => s.memberFilter);
  const setMemberFilter = useAppStore((s) => s.setMemberFilter);
  const { role: currentRole, canEdit } = useCurrentRole();

  const [newName, setNewName] = useState("");
  const [newShortName, setNewShortName] = useState("");
  const [newEmoji, setNewEmoji] = useState("👤");
  const [newColor, setNewColor] = useState(MEMBER_COLORS[0]);
  const [newBirthYear, setNewBirthYear] = useState<string>("");
  const [newIncome, setNewIncome] = useState<string>("");
  const [savingNew, setSavingNew] = useState(false);

  const [editing, setEditing] = useState<Record<string, MemberDraft>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { data: members = [] } = useQuery({
    queryKey: ["members-manage", activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: async () => {
      if (!activeHouseholdId) return [];
      const { data, error } = await supabase
        .from("members" as any)
        .select("id, name, short_name, color, emoji, sort_order, birth_year, monthly_income")
        .eq("household_id", activeHouseholdId)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as MemberRow[];
    },
  });

  const nextSortOrder = useMemo(() => {
    if (members.length === 0) return 0;
    return Math.max(...members.map((m) => m.sort_order ?? 0)) + 1;
  }, [members]);

  async function addMember() {
    if (!activeHouseholdId) {
      toast.error("Select a household first.");
      return;
    }
    const name = newName.trim();
    if (!name) {
      toast.error("Member name is required.");
      return;
    }
    const parsedBirthYear = newBirthYear ? parseInt(newBirthYear) : null;
    const parsedIncome = parseMonthlyIncome(newIncome);
    if (parsedIncome === undefined) {
      toast.error("Please enter a valid monthly income, or leave it blank.");
      return;
    }

    setSavingNew(true);
    try {
      const payload = {
        household_id: activeHouseholdId,
        name,
        short_name: newShortName.trim() || null,
        emoji: (newEmoji.trim() || "👤").slice(0, 2),
        color: newColor,
        sort_order: nextSortOrder,
        birth_year: parsedBirthYear,
        // Only sent when filled in, so adding a member works exactly as before
        // for anyone who leaves income blank.
        ...(parsedIncome !== null ? { monthly_income: parsedIncome } : {}),
      };
      const { error } = await supabase.from("members" as any).insert(payload as any);
      if (error) throw error;
      setNewName("");
      setNewShortName("");
      setNewEmoji("👤");
      setNewBirthYear("");
      setNewIncome("");
      setNewColor(MEMBER_COLORS[(nextSortOrder + 1) % MEMBER_COLORS.length]);
      toast.success("Member added.");
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["members-manage", activeHouseholdId] });
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Unable to add member.");
    } finally {
      setSavingNew(false);
    }
  }

  async function saveMember(member: MemberRow) {
    const draft = editing[member.id] ?? {};
    const name = (draft.name ?? member.name).trim();
    if (!name) {
      toast.error("Member name is required.");
      return;
    }
    // null means the box was cleared, so only an untouched box keeps the saved year.
    const birthYearRaw = draft.birth_year !== undefined ? draft.birth_year : member.birth_year;
    const parsedBirthYear = birthYearRaw ? Number(birthYearRaw) : null;
    // Income is only written when the person actually edited that box, so
    // saving a name or colour change never touches it.
    let incomeUpdate: { monthly_income: number | null } | Record<string, never> = {};
    if (draft.income_input !== undefined) {
      const parsedIncome = parseMonthlyIncome(draft.income_input);
      if (parsedIncome === undefined) {
        toast.error("Please enter a valid monthly income, or leave it blank.");
        return;
      }
      incomeUpdate = { monthly_income: parsedIncome };
    }

    setSavingId(member.id);
    try {
      const { data, error } = await supabase
        .from("members" as any)
        .update({
          name,
          short_name: (draft.short_name ?? member.short_name ?? "").trim() || null,
          emoji: ((draft.emoji ?? member.emoji ?? "👤").trim() || "👤").slice(0, 2),
          color: draft.color ?? member.color,
          birth_year: parsedBirthYear,
          ...incomeUpdate,
        } as any)
        .eq("id", member.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Nothing was saved — you may not have permission to edit this.");
      toast.success("Member updated.");
      setEditing((prev) => {
        const next = { ...prev };
        delete next[member.id];
        return next;
      });
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["members-manage", activeHouseholdId] });
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Unable to update member.");
    } finally {
      setSavingId(null);
    }
  }

  async function deleteMember(member: MemberRow) {
    // Owner-only: removing a person is more destructive than editing their
    // name/color (which any editor can still do), and this matches what's
    // already documented as intended for member-removal elsewhere in the
    // app. Checked here too, not just via hiding the button below, since
    // the button being hidden doesn't stop this function being callable.
    if (currentRole !== "owner") {
      toast.error("Only the household owner can remove a member.");
      return;
    }
    if (members.length <= 1) {
      toast.error("At least one member is required.");
      return;
    }
    // Sep 22 2026: made the confirmation say what actually happens, verified live
    // against the database (not assumed) -- every record type keeps its data and
    // just loses its owner tag (a database-level "set null" rule on member_id),
    // EXCEPT advisor-sharing links for this member, which are removed outright.
    // Called out Health specifically because the Health page only lists records
    // grouped under a member's name -- an ownerless Health record has nowhere to
    // show up there today, so it can look "gone" even though the row still exists.
    if (
      !confirm(
        `Delete member "${member.name}"?\n\nTheir records (properties, loans, etc.) will be KEPT, just no longer linked to them. Health entries will still exist but won't show up on the Health page until reassigned. Any advisor-sharing access for this member will be removed.\n\nYou can restore this member from Settings > Recycle Bin for 30 days — but restoring only brings the person back, it does NOT automatically re-link their old records to them again.`,
      )
    )
      return;
    setDeletingId(member.id);
    try {
      // Snapshot the row into the Recycle Bin BEFORE deleting, same pattern
      // as every other table. Members don't have reminders/documents of
      // their own (nothing in this app attaches either to entity_type
      // "member"), so there's nothing else to snapshot alongside the row.
      const { error: trashError } = await supabase.from("deleted_records" as any).insert({
        household_id: activeHouseholdId,
        table_name: "members",
        entity_type: null,
        record_id: member.id,
        record_data: member,
        related_reminders: [],
      });
      if (trashError) throw trashError;
      const { data, error } = await supabase
        .from("members" as any)
        .delete()
        .eq("id", member.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data)
        throw new Error("Nothing was deleted — you may not have permission to remove this member.");
      if (memberFilter === member.id) setMemberFilter("all");
      toast.success("Member deleted — recoverable from Settings > Recycle Bin for 30 days");
      void qc.invalidateQueries({ queryKey: ["members"] });
      void qc.invalidateQueries({ queryKey: ["members-manage", activeHouseholdId] });
      void qc.invalidateQueries({ queryKey: ["deleted-records"] });
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Unable to delete member.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-4 pb-24">
      <h1 className="text-2xl font-bold tracking-tight">Members</h1>

      {!activeHouseholdId ? (
        <div className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
          Select a household to manage members.
        </div>
      ) : (
        <>
          {canEdit && (
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">Add member</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Name</Label>
                <Input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Alex"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Short name</Label>
                <Input
                  value={newShortName}
                  onChange={(e) => setNewShortName(e.target.value)}
                  placeholder="e.g. AL"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Birth year</Label>
                <Input
                  type="number"
                  min="1920"
                  max={THIS_YEAR}
                  value={newBirthYear}
                  onChange={(e) => setNewBirthYear(e.target.value)}
                  placeholder="e.g. 1985"
                />
                <p className="text-[10px] text-muted-foreground">
                  Used for CPF and retirement projections
                </p>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Monthly income (optional)</Label>
                <MoneyInput value={newIncome} onChange={setNewIncome} placeholder="e.g. 5,000" />
                <p className="text-[10px] text-muted-foreground">
                  Salary before CPF. Only used for the insurance cover check.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Emoji</Label>
                <Input
                  value={newEmoji}
                  onChange={(e) => setNewEmoji(e.target.value)}
                  placeholder="👤"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs">Color</Label>
                <div className="flex flex-wrap items-center gap-2">
                  {MEMBER_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Pick color ${c}`}
                      onClick={() => setNewColor(c)}
                      className={`h-7 w-7 rounded-full border ${newColor === c ? "border-foreground" : "border-border"}`}
                      style={{ background: c }}
                    />
                  ))}
                </div>
              </div>
            </div>
            <Button onClick={addMember} disabled={savingNew}>
              <UserPlus className="mr-1.5 h-4 w-4" />
              {savingNew ? "Adding..." : "Add member"}
            </Button>
          </section>
          )}

          <section className="space-y-3">
            {members.length > 0 && (
              <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Current members
              </h2>
            )}
            {members.length === 0 && (
              <div className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
                No members yet.
              </div>
            )}
            {members.map((member) => {
              const draft = editing[member.id] ?? {};
              const currentColor = draft.color ?? member.color;
              const currentBirthYear =
                draft.birth_year !== undefined ? draft.birth_year : member.birth_year;
              const currentAge = currentBirthYear ? THIS_YEAR - Number(currentBirthYear) : null;

              return (
                <HashHighlight key={member.id} id={`record-${member.id}`}>
                  <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label className="text-xs">Name</Label>
                        <Input
                        disabled={!canEdit}
                          value={draft.name ?? member.name}
                          onChange={(e) =>
                            setEditing((prev) => ({
                              ...prev,
                              [member.id]: { ...prev[member.id], name: e.target.value },
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">Short name</Label>
                        <Input
                        disabled={!canEdit}
                          value={draft.short_name ?? member.short_name ?? ""}
                          onChange={(e) =>
                            setEditing((prev) => ({
                              ...prev,
                              [member.id]: { ...prev[member.id], short_name: e.target.value },
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">
                          Birth year{" "}
                          {currentAge !== null && (
                            <span className="text-muted-foreground">(age {currentAge})</span>
                          )}
                        </Label>
                        <Input
                        disabled={!canEdit}
                          type="number"
                          min="1920"
                          max={THIS_YEAR}
                          value={currentBirthYear ?? ""}
                          onChange={(e) =>
                            setEditing((prev) => ({
                              ...prev,
                              [member.id]: {
                                ...prev[member.id],
                                birth_year: e.target.value ? parseInt(e.target.value) : null,
                              },
                            }))
                          }
                          placeholder="e.g. 1985"
                        />
                        <p className="text-[10px] text-muted-foreground">
                          Used for CPF and retirement projections
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">Monthly income (optional)</Label>
                        {canEdit ? (
                          <MoneyInput
                            value={
                              draft.income_input !== undefined
                                ? draft.income_input
                                : member.monthly_income != null
                                  ? String(member.monthly_income)
                                  : ""
                            }
                            onChange={(v) =>
                              setEditing((prev) => ({
                                ...prev,
                                [member.id]: { ...prev[member.id], income_input: v },
                              }))
                            }
                            placeholder="e.g. 5,000"
                          />
                        ) : (
                          <Input
                            disabled
                            value={member.monthly_income != null ? String(member.monthly_income) : ""}
                          />
                        )}
                        <p className="text-[10px] text-muted-foreground">
                          Salary before CPF. Only used for the insurance cover check.
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">Emoji</Label>
                        <Input
                        disabled={!canEdit}
                          value={draft.emoji ?? member.emoji}
                          onChange={(e) =>
                            setEditing((prev) => ({
                              ...prev,
                              [member.id]: { ...prev[member.id], emoji: e.target.value },
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1.5 sm:col-span-2">
                        <Label className="text-xs">Color</Label>
                        <div className="flex flex-wrap items-center gap-2">
                          {MEMBER_COLORS.map((c) => (
                            <button
                              key={`${member.id}-${c}`}
                              type="button"
                              aria-label={`Pick color ${c}`}
                              onClick={() =>
                                setEditing((prev) => ({
                                  ...prev,
                                  [member.id]: { ...prev[member.id], color: c },
                                }))
                              }
                              className={`h-7 w-7 rounded-full border ${currentColor === c ? "border-foreground" : "border-border"}`}
                              style={{ background: c }}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {canEdit && (
                      <Button onClick={() => saveMember(member)} disabled={savingId === member.id}>
                        <Save className="mr-1.5 h-4 w-4" />
                        {savingId === member.id ? "Saving..." : "Save"}
                      </Button>
                      )}
                      {currentRole === "owner" && (
                        <Button
                          variant="outline"
                          className="text-urgent"
                          onClick={() => deleteMember(member)}
                          disabled={deletingId === member.id || savingId === member.id}
                        >
                          <Trash2 className="mr-1.5 h-4 w-4" />
                          {deletingId === member.id ? "Deleting..." : "Delete"}
                        </Button>
                      )}
                    </div>
                  </div>
                </HashHighlight>
              );
            })}
          </section>
        </>
      )}
    </div>
  );
}
