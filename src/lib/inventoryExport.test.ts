import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import * as docxLib from "docx";
import {
  INVENTORY_COLUMNS,
  INVENTORY_FIT_WIDTH,
  buildInventoryDocx,
  buildInventoryRows,
  inventorySheetSpec,
  packInventoryDocx,
  readImageInfo,
  toSheetPhotos,
  withPhotoLinkColumn,
  type InvFolder,
  type InvItem,
  type LoadedImage,
} from "./inventoryExport";
import { buildWorkbookBuffer, computeLayout, type SheetSpec } from "./excelLayout";

const b64 = (s: string) => Uint8Array.from(Buffer.from(s, "base64"));
const JPEG_40x30 = b64(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAeACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDnqKKK8k/QwooooAKKKKACiiigAooooAKKKKAP/9k=",
);
const PNG_20x50 = b64(
  "iVBORw0KGgoAAAANSUhEUgAAABQAAAAyCAIAAADTHmxxAAAAKklEQVR4nO3LQREAAAQAMETSP4BYOrjz2/7L7omrOk9ZlmVZlmVZll/zAlPYAZCYC8S+AAAAAElFTkSuQmCC",
);

const folders: InvFolder[] = [
  { id: "f1", parent_id: null, name: "Aza’s room" },
  { id: "f1a", parent_id: "f1", name: "Metal cabinet" },
  { id: "f1b", parent_id: "f1", name: "Black drawer next to Desk" },
  { id: "f2", parent_id: null, name: "Kitchen" },
  { id: "f3", parent_id: null, name: "Empty store" },
];
const items: InvItem[] = [
  {
    id: "i1",
    folder_id: "f1",
    name: "Lightning cable to Headphone",
    action: "Ipad- headphone",
    photo_url: "a.jpg",
  },
  {
    id: "i2",
    folder_id: "f1a",
    name: "L1- bag: Uweei stainless steel vacuum container",
    category: "To sell",
    action: "",
    photo_url: "b.jpg",
  },
  {
    id: "i3",
    folder_id: "f1a",
    name: "L2- Singapore Mint Coin (Swee Pin's) KEEP/ Carousell",
    category: "Carousell",
    action: "Hold. On Carousell",
    photo_url: "c.png",
  },
  { id: "i4", folder_id: "f1b", name: "1st drawer- Cards", action: "", photo_url: null },
  {
    id: "i5",
    folder_id: "f2",
    name: "Fair price vouchers",
    action: "40x $10 vouchers",
    warranty_date: "2028-08-01",
    photo_url: null,
  },
];

describe("inventory rows", () => {
  it("walks locations, then each subfolder, and keeps a row for an empty location", () => {
    const { rows, items: refs } = buildInventoryRows(folders, items, () => "");
    expect(rows.map((r) => [r.location, r.subfolder, r.name])).toEqual([
      ["Aza’s room", "", "Lightning cable to Headphone"],
      ["Aza’s room", "Metal cabinet", "L1- bag: Uweei stainless steel vacuum container"],
      ["Aza’s room", "Metal cabinet", "L2- Singapore Mint Coin (Swee Pin's) KEEP/ Carousell"],
      ["Aza’s room", "Black drawer next to Desk", "1st drawer- Cards"],
      ["Kitchen", "", "Fair price vouchers"],
      ["Empty store", "", ""],
    ]);
    expect(refs[5]).toBeNull();
    expect(refs[0]?.id).toBe("i1");
  });
  it("puts Photo before Warranty / Expiry date", () => {
    const keys = INVENTORY_COLUMNS.map((c) => c.key);
    expect(keys.indexOf("photo_url")).toBeLessThan(keys.indexOf("warranty_date"));
  });
});

describe("inventory sheet layout", () => {
  const { rows } = buildInventoryRows(folders, items, (it) =>
    it.photo_url ? { text: "Open photo", hyperlink: "https://x.test/p" } : "",
  );
  const spec = inventorySheetSpec(rows);
  const L = computeLayout(spec);
  const col = (key: string) => L.columns[INVENTORY_COLUMNS.findIndex((c) => c.key === key)];

  it("keeps every row the same height, even for the longest item names", () => {
    expect(new Set(L.rowHeights).size).toBe(1);
    expect(L.rowLines.every((n) => n === 1)).toBe(true);
  });
  it("fits everything up to the Photo column on one screen (Warranty is last)", () => {
    const upToPhoto = L.columns.slice(
      0,
      INVENTORY_COLUMNS.findIndex((c) => c.key === "photo_url") + 1,
    );
    // 8 px per unit: about 1,000 px, the part of the sheet the owner could see on his screen
    expect(upToPhoto.reduce((s, c) => s + c.width, 0)).toBeLessThanOrEqual(136);
    expect(L.columns.reduce((s, c) => s + c.width, 0)).toBeLessThanOrEqual(INVENTORY_FIT_WIDTH);
  });
  it("sizes a column to its longest item with little spare room", () => {
    // 'Black drawer next to Desk' is 25 characters: well under the old width of 33
    expect(col("subfolder").width).toBeLessThanOrEqual(29);
    expect(col("category").width).toBeLessThanOrEqual(13);
  });
  it("lets only the Action / Notes column give way when a sheet is too wide", () => {
    const longNotes = rows.map((r, i) =>
      i === 0 ? { ...r, action: "A long note ".repeat(20) } : r,
    );
    const L2 = computeLayout(inventorySheetSpec(longNotes));
    const get = (l: typeof L, key: string) =>
      l.columns[INVENTORY_COLUMNS.findIndex((c) => c.key === key)].width;
    expect(get(L2, "name")).toBe(get(L, "name"));
    expect(get(L2, "subfolder")).toBe(get(L, "subfolder"));
    expect(L2.columns.reduce((s, c) => s + c.width, 0)).toBeLessThanOrEqual(INVENTORY_FIT_WIDTH);
    expect(L2.rowLines[0]).toBeGreaterThan(1);
  });
  it("centres normal rows up and down", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildWorkbookBuffer(ExcelJS, JSZip, [spec], "inventory"));
    const ws = wb.getWorksheet("Inventory")!;
    expect(ws.getCell("A2").alignment?.vertical).toBe("middle");
    expect(ws.getCell("C3").alignment?.indent ?? 0).toBe(0); // text is not indented, so wrapped lines line up
  });
});

describe("pictures in the Excel sheet", () => {
  it("reads the real size and type of JPEG and PNG files, and nothing else", () => {
    expect(readImageInfo(JPEG_40x30)).toEqual({ type: "jpg", width: 40, height: 30 });
    expect(readImageInfo(PNG_20x50)).toEqual({ type: "png", width: 20, height: 50 });
    expect(readImageInfo(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toBeNull();
  });
  it("embeds a picture only on rows that have one, and every row has the same height", async () => {
    const { rows, items: refs } = buildInventoryRows(folders, items, () => "");
    const loaded = new Map<string, LoadedImage | null>([
      ["a.jpg", { bytes: JPEG_40x30, info: { type: "jpg", width: 40, height: 30 } }],
      ["b.jpg", null], // a photo that could not be downloaded
      ["c.png", { bytes: JPEG_40x30, info: { type: "jpg", width: 40, height: 30 } }],
    ]);
    const spec: SheetSpec = {
      ...inventorySheetSpec(rows),
      photos: {
        key: "photo_url",
        boxPx: 80,
        items: toSheetPhotos(refs, loaded, (p) => "https://x.test/" + p),
      },
    };
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildWorkbookBuffer(ExcelJS, JSZip, [spec], "inventory"));
    const ws = wb.getWorksheet("Inventory")!;
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Inventory"]); // no Read Me in the Inventory tab export
    expect(ws.getImages()).toHaveLength(2);
    const heights = new Set<number>();
    for (let r = 2; r <= rows.length + 1; r++) heights.add(ws.getRow(r).height);
    expect(heights.size).toBe(1);
    expect([...heights][0]).toBeGreaterThanOrEqual(60);
    // pictures sit in the Photo column (6th), in the first and third item rows
    const photoCol = INVENTORY_COLUMNS.findIndex((c) => c.key === "photo_url");
    const placed = ws
      .getImages()
      .map((im) => [Math.floor(im.range.tl.nativeCol), Math.floor(im.range.tl.nativeRow)]);
    expect(placed).toEqual([
      [photoCol, 1],
      [photoCol, 3],
    ]);
  });
});

describe("photo link column and default font", () => {
  it("puts a small Link column right after the picture, and no link on the picture itself", async () => {
    const { rows, items: refs } = buildInventoryRows(folders, items, () => "");
    const spec: SheetSpec = {
      ...withPhotoLinkColumn(inventorySheetSpec(rows), refs, (p) => "https://x.test/" + p),
      photos: {
        key: "photo_url",
        boxPx: 80,
        items: toSheetPhotos(
          refs,
          new Map([["a.jpg", { bytes: JPEG_40x30, info: { type: "jpg", width: 40, height: 30 } }]]),
        ),
      },
    };
    const wb = new ExcelJS.Workbook();
    const built = await buildWorkbookBuffer(ExcelJS, JSZip, [spec], "inventory");
    await wb.xlsx.load(built);
    const ws = wb.getWorksheet("Inventory")!;
    const headers = (ws.getRow(1).values as any[]).slice(1);
    const at = headers.indexOf("Photo");
    expect(headers[at + 1]).toBe("Link");
    expect(headers[at + 2]).toBe("Warranty / Expiry date");
    expect((ws.getCell(2, at + 2).value as any).text).toBe("Link");
    expect((ws.getCell(2, at + 2).value as any).hyperlink).toBe("https://x.test/a.jpg");
    // hovering shows which website the link opens
    const sheetXml = await (await JSZip.loadAsync(built))
      .file("xl/worksheets/sheet1.xml")!
      .async("string");
    expect(sheetXml).toMatch(/<hyperlink [^>]*tooltip="Opens x\.test/);
    expect(ws.getCell(7, at + 2).value ?? "").toBe(""); // empty location: no link
    const xml = await (await JSZip.loadAsync(built))
      .file("xl/drawings/_rels/drawing1.xml.rels")!
      .async("string");
    expect(xml).not.toContain("https://x.test"); // nothing hyperlinked on the picture
  });
  it("makes Arial the workbook's default font so a column unit is 8 px in Excel and Numbers", async () => {
    const buf = await buildWorkbookBuffer(ExcelJS, JSZip, [inventorySheetSpec([])], "inventory");
    const styles = await (await JSZip.loadAsync(buf)).file("xl/styles.xml")!.async("string");
    const firstFont = styles.slice(styles.indexOf("<font>"), styles.indexOf("</font>"));
    expect(firstFont).toContain('val="Arial"');
    expect(firstFont).not.toContain("Calibri");
    expect(firstFont).not.toContain("scheme");
  });
});

describe("Word document", () => {
  async function xmlOf(data: Parameters<typeof buildInventoryDocx>[1]) {
    const doc = buildInventoryDocx(docxLib, data);
    const blob = await packInventoryDocx(docxLib, doc, JSZip);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    return { xml: await zip.file("word/document.xml")!.async("string"), zip };
  }
  const images = new Map<string, LoadedImage | null>([
    ["a.jpg", { bytes: JPEG_40x30, info: { type: "jpg", width: 40, height: 30 } }],
    ["b.jpg", null],
    ["c.png", { bytes: PNG_20x50, info: { type: "png", width: 20, height: 50 } }],
  ]);

  it("has a clickable contents list that points at real bookmarks", async () => {
    const { xml } = await xmlOf({ exportedOn: "15 December 2026", folders, items, images });
    const anchors = [...xml.matchAll(/<w:hyperlink [^>]*w:anchor="([^"]+)"/g)].map((m) => m[1]);
    const ids = [...xml.matchAll(/<w:bookmarkStart[^>]*w:id="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length); // Word needs every bookmark number to be unique
    const marks = [...xml.matchAll(/<w:bookmarkStart[^>]*w:name="([^"]+)"/g)].map((m) => m[1]);
    // 5 places in the contents + a "Contents" link back from each of the 3 locations
    expect(anchors.filter((a) => a !== "contents_top")).toHaveLength(5);
    expect(marks).toContain("Metal_cabinet_2"); // readable names, not place_12
    expect(marks.every((m) => /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(m))).toBe(true);
    expect(anchors).toContain("contents_top");
    for (const a of new Set(anchors)) expect(marks).toContain(a);
    expect(xml).toContain("3 locations");
  });
  it("packs the file without any Node-only call (a browser has no nodebuffer)", async () => {
    const doc = buildInventoryDocx(docxLib, { exportedOn: "x", folders, items, images });
    const browserLike = {
      Packer: {
        pack: docxLib.Packer.pack.bind(docxLib.Packer),
        toBuffer: () => {
          throw new Error("nodebuffer is not supported by this platform");
        },
        toBlob: () => {
          throw new Error("not expected");
        },
      },
    };
    const blob = await packInventoryDocx(browserLike, doc, JSZip);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(Object.keys(zip.files)).toContain("word/document.xml");
  });
  it("keeps each photo's real shape instead of forcing a square", async () => {
    const { xml } = await xmlOf({ exportedOn: "x", folders, items, images });
    const ext = [...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g)].map((m) => [+m[1], +m[2]]);
    expect(ext).toHaveLength(2); // a.jpg and c.png; b.jpg is unavailable
    expect(ext[0][0] / ext[0][1]).toBeCloseTo(40 / 30, 1);
    expect(ext[1][0] / ext[1][1]).toBeCloseTo(20 / 50, 1);
    expect(xml).toContain("Photo unavailable");
  });
  it("uses A4, shows notes and warranty in one column, and repeats table headings", async () => {
    const { xml } = await xmlOf({ exportedOn: "x", folders, items, images });
    expect(xml).toContain('w:w="11906"');
    expect(xml).toContain("Warranty / expiry: ");
    expect(xml).toContain("01 Aug 2028");
    expect(xml).toContain("<w:tblHeader");
    expect(xml).toContain("(empty)"); // the empty location
    expect(xml).not.toContain("<w:pBdr>"); // no rule lines under headings (they looked uneven)
  });
  it("is one flowing table with no page-break hints (Apple Pages mishandles them)", async () => {
    const { xml } = await xmlOf({ exportedOn: "x", folders, items, images });
    expect((xml.match(/<w:tbl>/g) ?? []).length).toBe(1);
    expect(xml).not.toContain("<w:keepNext");
    expect(xml).not.toContain("<w:pageBreakBefore");
    expect((xml.match(/<w:gridSpan w:val="3"\/>/g) ?? []).length).toBe(5 + 1); // 5 place bands + the "(empty)" row
    // each place's heading and photo share one row
    expect(xml).toContain("Metal cabinet");
  });
  it("drops the Photo column when no item has a photo", async () => {
    const noPhotos = items.map((i) => ({ ...i, photo_url: null }));
    const { xml } = await xmlOf({ exportedOn: "x", folders, items: noPhotos, images: new Map() });
    expect(xml).not.toContain(">Photo<");
  });
});
