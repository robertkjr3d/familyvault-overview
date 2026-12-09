import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SaveButton } from "./SaveButton";

describe("SaveButton", () => {
  it("is disabled and shows no warning when nothing has changed", () => {
    const out = renderToStaticMarkup(<SaveButton dirty={false} onClick={() => {}} />);
    expect(out).toContain("disabled");
    expect(out).not.toContain("Unsaved changes");
  });

  it("is enabled and says there are unsaved changes once something changed", () => {
    const out = renderToStaticMarkup(<SaveButton dirty={true} onClick={() => {}} />);
    expect(out).not.toContain("disabled=");
    expect(out).toContain("Unsaved changes");
    expect(out).toContain("bg-primary");
  });

  it("shows Saving... only on a button that has changes", () => {
    expect(
      renderToStaticMarkup(<SaveButton dirty={true} pending={true} onClick={() => {}} />),
    ).toContain("Saving...");
    expect(
      renderToStaticMarkup(<SaveButton dirty={false} pending={true} onClick={() => {}} />),
    ).not.toContain("Saving...");
  });
});
