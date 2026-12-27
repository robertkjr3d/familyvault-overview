// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
// Renders the REAL Investments page: a blank current value must never read as a loss.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let ITEMS: any[] = [];

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => ({ options: opts }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (o: any) =>
    String(o.queryKey?.[0]) === "advisor-notes" ? { data: { notes: [] } } : { data: ITEMS },
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/useCurrentRole", () => ({
  useCurrentRole: () => ({ canEdit: true, isViewer: false }),
}));
vi.mock("@/components/AddRecordFab", () => ({ AddRecordFab: () => null }));
vi.mock("@/components/MemberFilterBar", () => ({ MemberFilterBar: () => null }));
vi.mock("@/components/SortControl", () => ({ SortControl: () => null }));
vi.mock("@/components/RecordCard", () => ({
  RecordCard: ({ title, rightMeta, children }: any) => (
    <div data-card={title}>
      <div data-meta>{rightMeta}</div>
      <div data-body>{children}</div>
    </div>
  ),
  FieldRow: ({ label, value }: any) => (
    <div data-row>
      <span data-label>{label}</span>
      <span data-value>{value}</span>
    </div>
  ),
  Section: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/lib/mutations", () => ({
  useStatusMutation: () => ({ mutate: vi.fn() }),
  useDeleteMutation: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/hooks/useRecordSorter", () => ({ useRecordSorter: () => (x: any) => x }));
vi.mock("@/lib/useEntityCounts", () => ({
  useEntityCounts: () => ({
    reminderCounts: {},
    historyCounts: {},
    auditCounts: {},
    documentsCounts: {},
  }),
}));
vi.mock("@/hooks/useFxRates", () => ({ useFxRates: () => ({ data: undefined }) }));
vi.mock("@/components/ForeignCurrencyTotals", () => ({ ForeignCurrencyTotals: () => null }));
vi.mock("@/components/FxInfoNote", () => ({ FxInfoNote: () => null }));
vi.mock("@/components/HashHighlight", () => ({
  HashHighlight: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/components/EditRecordButton", () => ({
  useEditRecord: () => ({ open: vi.fn() }),
  useDuplicateRecord: () => ({ open: vi.fn() }),
}));
vi.mock("@/components/CollapsibleSection", () => ({ CollapsibleSection: () => null }));
vi.mock("@/components/NotesEditor", () => ({ NotesEditor: () => null }));
vi.mock("@/components/HistoryLog", () => ({ HistoryLog: () => null }));
vi.mock("@/components/AuditTrail", () => ({ AuditTrail: () => null }));
vi.mock("@/components/DocumentsList", () => ({ DocumentsList: () => null }));
vi.mock("@/components/ReminderButton", () => ({ ReminderButton: () => null }));
vi.mock("@/components/RemindersList", () => ({ RemindersList: () => null }));
vi.mock("@/components/LastUpdatedLine", () => ({ LastUpdatedLine: () => null }));
vi.mock("@/lib/advisorAccess", () => ({ getAdvisorNotesForHousehold: vi.fn() }));

import { Route } from "@/routes/investments";
import { fmtMoney } from "@/lib/format";

const Page = (Route as any).options.component as () => any;
const ILP = "ILP (Investment-Linked Policy)";

const base = {
  group_name: "Stocks",
  currency: "SGD",
  status: "review",
  invested_tracking: "manual",
};
const has = { ...base, id: "a", name: "Has", cost_basis: 1000, current_value: 1200 };
const blank = { ...base, id: "b", name: "Blank", cost_basis: 5000, current_value: null };

async function pageText(items: any[]) {
  ITEMS = items;
  const el = document.createElement("div");
  const root = createRoot(el);
  await act(async () => root.render(<Page />));
  const text = el.textContent ?? "";
  act(() => root.unmount());
  return text;
}

describe("investment with no current value", () => {
  it("is left out of Gain / Loss and named in a note", async () => {
    const text = await pageText([has, blank]);
    expect(text).toContain(`Total invested${fmtMoney(6000)}`);
    expect(text).toContain(`Gain / Loss${fmtMoney(200)}`);
    expect(text).toContain("1 investment has no current value");
    expect(text).not.toContain(fmtMoney(-5000));
  });

  it("shows a dash, not $0, when nothing has a value", async () => {
    const text = await pageText([blank]);
    expect(text).toContain("Current value—Gain / Loss—");
  });
});
