import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The change log needs three lists to agree: the database triggers, the tables the server
// will answer for, and the record types that show an edit count. A table missing from any
// one of them fails quietly (empty trail or no badge), so compare them here.
const read = (path: string) => readFileSync(path, "utf8");
const sorted = (re: RegExp, text: string) => [...text.matchAll(re)].map((m) => m[1]).sort();
const block = (path: string, start: string, end: string) => {
  const text = read(path);
  const from = text.indexOf(start);
  return text.slice(from, text.indexOf(end, from));
};

describe("audit trail coverage", () => {
  const triggers = sorted(
    /ON public\.(\w+) FOR EACH ROW EXECUTE FUNCTION log_financial_audit\(\)/g,
    read("supabase/schema.sql"),
  );

  it("includes credit cards", () => {
    expect(triggers).toContain("credit_cards");
  });

  it("server allows exactly the tables that have the trigger", () => {
    const list = block("src/lib/auditLog.ts", "const AUDITED_TABLES", "] as const");
    expect(sorted(/"(\w+)"/g, list)).toEqual(triggers);
  });

  it("cards count edits for exactly the tables that have the trigger", () => {
    const map = block("src/lib/useEntityCounts.ts", "const ENTITY_TYPE_TO_AUDITED_TABLE", "};");
    expect(sorted(/: "(\w+)"/g, map)).toEqual(triggers);
  });
});
