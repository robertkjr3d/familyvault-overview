import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Regression guard: browser auto-translate crashes React (removeChild / insertBefore errors).
// The root page must keep telling browsers not to translate it.
describe("root page opts out of browser translation", () => {
  const root = readFileSync(resolve(__dirname, "../routes/__root.tsx"), "utf8");
  it('has translate="no" on the html element', () => {
    expect(root).toMatch(/<html[^>]*lang="en"[^>]*translate="no"/);
  });
  it("has the google notranslate meta tag", () => {
    expect(root).toMatch(/name: "google", content: "notranslate"/);
  });
});
