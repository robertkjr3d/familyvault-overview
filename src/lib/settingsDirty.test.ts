import { describe, it, expect } from "vitest";
import { sameAsSaved, savedNumber } from "./settingsDirty";

describe("sameAsSaved", () => {
  it("is unchanged when the typed number equals the saved one", () => {
    expect(sameAsSaved("6000", 6000, 0)).toBe(true);
    expect(sameAsSaved("6000.0", 6000, 0)).toBe(true);
  });
  it("is changed when the number differs", () => {
    expect(sameAsSaved("6001", 6000, 0)).toBe(false);
  });
  it("treats an empty box like the value it is saved as", () => {
    expect(sameAsSaved("", 0, 0)).toBe(true);
    expect(sameAsSaved("", null, 0)).toBe(true);
    expect(sameAsSaved("", null, null)).toBe(true);
    expect(sameAsSaved("", 65, 65)).toBe(true);
    expect(sameAsSaved("", 70, 65)).toBe(false);
  });
  it("treats a never-saved setting as its default", () => {
    expect(sameAsSaved("90", undefined, 90)).toBe(true);
    expect(sameAsSaved("91", undefined, 90)).toBe(false);
  });
  it("rounds whole-number fields down, as they are saved", () => {
    expect(sameAsSaved("65.5", 65, 65, true)).toBe(true);
    expect(sameAsSaved("66", 65, 65, true)).toBe(false);
  });
  it("counts 0 as empty where the field is saved with a fallback", () => {
    expect(sameAsSaved("0", 65, 65)).toBe(true);
    expect(sameAsSaved("0", 0, 0)).toBe(true);
  });
  it("savedNumber falls back for text that is not a number", () => {
    expect(savedNumber("abc", 7)).toBe(7);
    expect(savedNumber("2045", null, true)).toBe(2045);
  });
});
