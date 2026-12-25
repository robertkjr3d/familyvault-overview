// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AuditTrail } from "@/components/AuditTrail";

const entry = {
  id: "1",
  action: "UPDATE",
  changedBy: "Alex",
  changedFields: ["member_id", "notes", "annual_fee"],
  oldData: { member_id: "aaa", notes: null, annual_fee: null },
  newData: { member_id: "gone", notes: "<p>Waive fee</p><p>Call bank</p>", annual_fee: 196 },
  createdAt: "2026-12-24T02:00:00Z",
};

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { entries: [entry] }, isLoading: false }),
}));
vi.mock("@/lib/auditLog", () => ({ getAuditTrailForRecord: vi.fn() }));
vi.mock("@/hooks/useIsGuest", () => ({ useIsGuest: () => false }));
vi.mock("@/hooks/useMembers", () => ({
  useMembers: () => ({ data: [{ id: "aaa", name: "Mei" }] }),
}));

describe("AuditTrail wording", () => {
  it("shows names and plain words, never internal ids or HTML tags", () => {
    const out = renderToStaticMarkup(<AuditTrail tableName="credit_cards" recordId="x" />);
    const all = new DOMParser().parseFromString(out, "text/html").body.textContent ?? "";
    expect(all).toContain("Owner: Mei → A removed member");
    expect(all).toContain("Notes: (empty) → Waive fee Call bank");
    expect(all).toContain("Annual fee: (empty) →");
    expect(all).not.toContain("<p>");
    expect(all).not.toContain("aaa");
  });
});
