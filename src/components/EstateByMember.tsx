import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAppStore } from "@/lib/store";
import { useMembers } from "@/hooks/useMembers";
import { useCurrentRole } from "@/lib/useCurrentRole";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ESTATE_DOCS, asLink, fetchEstate, tooYoung } from "@/lib/estateData";

const field =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-base md:text-sm disabled:opacity-70";

function Fields(props: {
  link: string;
  comment: string;
  canEdit: boolean;
  onSave: (link: string, comment: string) => Promise<boolean>;
}) {
  const [link, setLink] = useState(props.link);
  const [comment, setComment] = useState(props.comment);
  const [saving, setSaving] = useState(false);
  const url = asLink(props.link);
  const [editLink, setEditLink] = useState(false);
  const dirty = link !== props.link || comment !== props.comment;

  return (
    <div className="mt-2 space-y-2">
      {url && !editLink ? (
        <div className="flex items-center gap-3 px-1">
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 flex-1 truncate text-sm text-primary underline"
          >
            {props.link}
          </a>
          {props.canEdit && (
            <button
              type="button"
              onClick={() => setEditLink(true)}
              className="py-2 text-xs font-semibold text-muted-foreground"
            >
              Edit
            </button>
          )}
        </div>
      ) : (
        <input
          aria-label="Link or where it's kept"
          placeholder="Link or where it’s kept"
          value={link}
          disabled={!props.canEdit}
          onChange={(e) => setLink(e.target.value)}
          className={field}
        />
      )}
      <textarea
        aria-label="Comment"
        placeholder="Comment"
        rows={3}
        maxLength={2000}
        value={comment}
        disabled={!props.canEdit}
        onChange={(e) => setComment(e.target.value)}
        className={field}
      />
      {props.canEdit && dirty && (
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            if (await props.onSave(link, comment)) {
              setLink(link.trim());
              setComment(comment.trim());
              setEditLink(false);
              toast.success("Saved");
            }
            setSaving(false);
          }}
          className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save"}
        </button>
      )}
    </div>
  );
}

export function EstateByMember() {
  const householdId = useAppStore((s) => s.activeHouseholdId);
  const memberFilter = useAppStore((s) => s.memberFilter);
  const { canEdit } = useCurrentRole();
  const { data: members = [] } = useMembers();
  const qc = useQueryClient();
  const [tab, setTab] = useState(ESTATE_DOCS[0].id);
  const [collapsed, setCollapsed] = useState(false);
  const key = ["estate", householdId];
  const { data, isError } = useQuery({
    queryKey: key,
    enabled: !!householdId,
    queryFn: () => fetchEstate(householdId!),
  });
  const shown = members.filter((m) => memberFilter === "all" || m.id === memberFilter);

  async function write(table: string, row: object, onConflict: string) {
    const { error } = await (supabase as any)
      .from(table)
      .upsert({ household_id: householdId, ...row }, { onConflict });
    if (error) {
      toast.error(`Could not save: ${error.message}`);
      return false;
    }
    await qc.invalidateQueries({ queryKey: key });
    return true;
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2>
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
          className="flex w-full items-center justify-between py-1 text-sm font-bold"
        >
          📜 Estate Planning
          <ChevronDown
            className={`h-4 w-4 text-muted-foreground ${collapsed ? "" : "rotate-180"}`}
          />
        </button>
      </h2>
      <div role="tablist" className="mt-3 flex gap-1">
        {ESTATE_DOCS.map((d) => (
          <button
            key={d.id}
            type="button"
            role="tab"
            aria-selected={!collapsed && tab === d.id}
            onClick={() => {
              setTab(d.id);
              setCollapsed(false);
            }}
            className={`h-11 flex-1 rounded-lg text-xs font-semibold ${
              !collapsed && tab === d.id
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {d.name}
          </button>
        ))}
      </div>
      {isError && <p className="mt-2 text-xs text-urgent">Could not load. Please refresh.</p>}
      {data &&
        // All five stay mounted so half-typed text survives switching tabs.
        ESTATE_DOCS.map((d) => (
          <div key={`${householdId}:${d.id}`} role="tabpanel" hidden={collapsed || tab !== d.id}>
            <div className="mt-3 flex items-center gap-2">
              <span className="text-sm font-semibold">{d.name}</span>
              <Popover>
                <PopoverTrigger
                  aria-label={`About ${d.name}`}
                  className="h-6 w-6 rounded-full border border-muted-foreground/50 font-serif text-xs italic text-muted-foreground"
                >
                  i
                </PopoverTrigger>
                <PopoverContent className="w-64 text-sm">{d.info}</PopoverContent>
              </Popover>
            </div>
            {shown.map((m) => {
              const young = tooYoung(m, d.minAge);
              return (
                <label key={m.id} className="flex h-11 items-center justify-between gap-2 text-sm">
                  <span className="truncate">{m.name}</span>
                  {young ? (
                    <span className="w-5 text-center text-muted-foreground">–</span>
                  ) : (
                    <input
                      type="checkbox"
                      className="h-5 w-5 accent-primary"
                      disabled={!canEdit}
                      checked={data.done.has(`${m.id}:${d.id}`)}
                      onChange={(e) =>
                        write(
                          "estate_member_items",
                          {
                            member_id: m.id,
                            item_id: d.id,
                            status: e.target.checked ? "done" : "todo",
                          },
                          "member_id,item_id",
                        )
                      }
                    />
                  )}
                </label>
              );
            })}
            <Fields
              link={data.docs.get(d.id)?.link ?? ""}
              comment={data.docs.get(d.id)?.comment ?? ""}
              canEdit={canEdit}
              onSave={(link, comment) =>
                write(
                  "estate_checklist",
                  {
                    item_id: d.id,
                    external_url: link.trim() || null,
                    notes: comment.trim() || null,
                  },
                  "household_id,item_id",
                )
              }
            />
          </div>
        ))}
    </section>
  );
}
