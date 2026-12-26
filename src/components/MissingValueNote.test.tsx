// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MissingValueNote } from "@/components/MissingValueNote";
import { hasCurrentValue } from "@/lib/missingValue";

const text = (names: string[]) => {
  const html = renderToStaticMarkup(
    <MissingValueNote names={names} one="investment" many="investments" effect="left out." />,
  );
  return new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";
};

describe("missing current value", () => {
  it("treats blank and 0 as not entered", () => {
    for (const current_value of [null, undefined, 0, "0", ""])
      expect(hasCurrentValue({ current_value })).toBe(false);
    expect(hasCurrentValue({ current_value: 1200 })).toBe(true);
    expect(hasCurrentValue({ current_value: "0.50" })).toBe(true);
  });

  it("says nothing when every value is entered", () => {
    expect(text([])).toBe("");
  });

  it("counts one and several", () => {
    expect(text(["A"])).toContain("1 investment has no current value, left out.");
    expect(text(["A", "B"])).toContain("2 investments have no current value, left out.");
  });
});
