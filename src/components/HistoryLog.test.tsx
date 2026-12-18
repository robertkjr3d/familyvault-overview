// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
// "Add an Update" log (HistoryLog): editors get a pencil beside the bin to edit an update's text in place.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let CAN_EDIT = true;
const updateEq = vi.fn(async () => ({ error: null }));
const updateFn = vi.fn((_vals: any) => ({ eq: updateEq }));
const invalidate = vi.fn();
const toastError = vi.fn();

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: [{ id: "u1", note: "Rate fixed for 2 years", created_at: "2026-12-01T03:00:00Z" }],
  }),
  useQueryClient: () => ({ invalidateQueries: invalidate }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ update: updateFn, insert: vi.fn(), delete: vi.fn() }) },
}));
vi.mock("@/lib/useCurrentRole", () => ({ useCurrentRole: () => ({ canEdit: CAN_EDIT }) }));
vi.mock("@/lib/store", () => ({
  useAppStore: (sel: any) => sel({ activeHouseholdId: "h1" }),
}));
vi.mock("sonner", () => ({
  toast: { error: (...a: any[]) => toastError(...a), success: vi.fn() },
}));

import { HistoryLog } from "./HistoryLog";

let host: HTMLDivElement;
let root: Root;

async function mount() {
  await act(async () => {
    root.render(<HistoryLog entityType="loan" entityId="e1" />);
  });
}
const q = (sel: string) => host.querySelector(sel) as HTMLElement | null;
const btn = (label: string) => q(`button[aria-label="${label}"]`);
const textButton = (text: string) =>
  Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.trim() === text) as
    | HTMLButtonElement
    | undefined;
async function type(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  CAN_EDIT = true;
  updateFn.mockClear();
  updateEq.mockClear();
  invalidate.mockClear();
  toastError.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("HistoryLog edit", () => {
  it("shows a pencil next to the bin for editors, and neither for viewers", async () => {
    await mount();
    expect(btn("Edit update")).not.toBeNull();
    expect(btn("Delete update")).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    CAN_EDIT = false;
    await mount();
    expect(btn("Edit update")).toBeNull();
    expect(btn("Delete update")).toBeNull();
  });

  it("opens the update's text, saves only the changed text, and refreshes the list", async () => {
    await mount();
    await act(async () => btn("Edit update")!.click());
    const box = q("textarea") as HTMLTextAreaElement;
    expect(box.value).toBe("Rate fixed for 2 years");
    await type(box, "Rate fixed for 3 years");
    await act(async () => textButton("Save")!.click());
    expect(updateFn).toHaveBeenCalledWith({ note: "Rate fixed for 3 years" });
    expect(updateEq).toHaveBeenCalledWith("id", "u1");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["history", "loan", "e1"] });
    expect(q("textarea")).toBeNull(); // back to the normal list
  });

  it("does not save an empty or unchanged update, and Cancel changes nothing", async () => {
    await mount();
    await act(async () => btn("Edit update")!.click());
    await type(q("textarea") as HTMLTextAreaElement, "   ");
    await act(async () => textButton("Save")!.click());
    expect(updateFn).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalled();
    await type(q("textarea") as HTMLTextAreaElement, "Rate fixed for 2 years");
    await act(async () => textButton("Save")!.click());
    expect(updateFn).not.toHaveBeenCalled(); // unchanged: just closes
    expect(q("textarea")).toBeNull();
    await act(async () => btn("Edit update")!.click());
    await act(async () => textButton("Cancel")!.click());
    expect(updateFn).not.toHaveBeenCalled();
  });
});
