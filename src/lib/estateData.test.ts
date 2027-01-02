import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { asLink, estateSheet } from "./estateData";
import { buildWorkbookBuffer } from "./excelLayout";

const members = [
  { id: "a", name: "Dad", birth_year: 1960 },
  { id: "c", name: "Kid", birth_year: new Date().getFullYear() - 5 },
];
const data = {
  done: new Set(["a:will-draft"]),
  docs: new Map([["will-draft", { link: "Blue folder", comment: "Line one\nLine two" }]]),
};

describe("estate export", () => {
  it("links only web addresses", () => {
    expect(asLink("Blue folder")).toBeNull();
    expect(asLink("javascript:alert(1)")).toBeNull();
    expect(asLink("drive.google.com/x")).toBe("https://drive.google.com/x");
  });
  it("writes a sheet that keeps line breaks and leaves children out", async () => {
    const buf = await buildWorkbookBuffer(ExcelJS, JSZip, [estateSheet(data, members)]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const text = JSON.stringify(wb.getWorksheet("Estate Planning")!.getSheetValues());
    expect(text).toContain("Line one\\nLine two");
    expect(text).toContain("Dad");
    expect(text).not.toContain("Kid");
  });
});
