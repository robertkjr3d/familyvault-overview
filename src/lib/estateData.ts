import { supabase } from "@/integrations/supabase/client";

// One source for the Home card and every export, so they cannot disagree.
export const ESTATE_DOCS = [
  {
    id: "will-draft",
    name: "Will",
    minAge: 21,
    info: "A Will specifies how your assets are distributed. Without one, Singapore intestacy laws apply and your estate may not go to who you intend.",
  },
  {
    id: "lpa-basic",
    name: "LPA",
    minAge: 21,
    info: "Appoints someone to act for you if you lose mental capacity. Apply early — you cannot apply after capacity is lost.",
  },
  {
    id: "cpf-nomination",
    name: "CPF",
    minAge: 16,
    info: "CPF funds do NOT follow your Will. You must nominate separately — otherwise the Public Trustee distributes them under intestacy rules (or an Inheritance Certificate for Muslims).",
  },
  {
    id: "amd-sign",
    name: "AMD",
    minAge: 21,
    info: "Instructs doctors NOT to use extraordinary life-sustaining treatment if you are terminally ill and unconscious. Does not affect normal care.",
  },
  {
    id: "acp-complete",
    name: "ACP",
    minAge: 21,
    info: "Non-legally-binding document capturing your values and care preferences for end-of-life decisions. Free at most public hospitals.",
  },
];

type Person = { id: string; name: string; birth_year?: number | null };
export type EstateData = {
  done: Set<string>; // `${memberId}:${itemId}`
  docs: Map<string, { link: string; comment: string }>;
};

export const tooYoung = (m: Person, minAge: number) =>
  !!m.birth_year && new Date().getFullYear() - m.birth_year < minAge;

// Only something that looks like a web address becomes a link; "Blue folder" stays text.
export function asLink(text: string): string | null {
  const v = text.trim();
  if (/^https?:\/\/\S+$/i.test(v)) return v;
  return /^[\w-]+(\.[\w-]+)*\.(com|sg|org|net|io|co)(\/\S*)?$/i.test(v) ? `https://${v}` : null;
}

export async function fetchEstate(householdId: string): Promise<EstateData> {
  const db = supabase as any;
  const [ticks, docs] = await Promise.all([
    db
      .from("estate_member_items")
      .select("member_id, item_id, status")
      .eq("household_id", householdId),
    db
      .from("estate_checklist")
      .select("item_id, external_url, notes")
      .eq("household_id", householdId),
  ]);
  // Fail loudly: a blank export that looks complete is worse than an error.
  if (ticks.error) throw ticks.error;
  if (docs.error) throw docs.error;
  return {
    done: new Set(
      ticks.data
        .filter((r: any) => r.status === "done")
        .map((r: any) => `${r.member_id}:${r.item_id}`),
    ),
    docs: new Map(
      docs.data.map((r: any) => [
        r.item_id,
        { link: r.external_url ?? "", comment: r.notes ?? "" },
      ]),
    ),
  };
}

export function estateRows(data: EstateData, members: Person[]) {
  return ESTATE_DOCS.map((d) => {
    const eligible = members.filter((m) => !tooYoung(m, d.minAge));
    const names = (yes: boolean) =>
      eligible
        .filter((m) => data.done.has(`${m.id}:${d.id}`) === yes)
        .map((m) => m.name)
        .join(", ") || "–";
    return {
      document: d.name,
      done: names(true),
      notYet: names(false),
      link: data.docs.get(d.id)?.link || "",
      comment: data.docs.get(d.id)?.comment || "",
    };
  });
}

export function estateSheet(data: EstateData, members: Person[]) {
  return {
    name: "Estate Planning",
    columns: [
      { header: "Document", key: "document" },
      { header: "Done", key: "done", wrap: true },
      { header: "Not yet", key: "notYet", wrap: true },
      { header: "Link or where it's kept", key: "link", wrap: true },
      { header: "Comment", key: "comment", wrap: true },
    ],
    rows: estateRows(data, members).map((r) => {
      const url = asLink(r.link);
      return { ...r, link: url ? { text: r.link, hyperlink: url } : r.link };
    }),
  };
}
