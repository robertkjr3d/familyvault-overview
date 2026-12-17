// Shared by every inventory export: Settings > "Export everything" and the zip backup (fullExport.ts),
// and the Inventory tab's own Excel and Word exports (routes/inventory.tsx). One place for the row
// order, the column list, photo handling and the Word layout, so the exports can never drift apart.
// Pure functions where possible (no database, no browser) so they can be tested.

import type { ExportColumn, ExportRow, SheetPhoto, SheetSpec } from "@/lib/excelLayout";

export type InvFolder = {
  id: string;
  parent_id: string | null;
  name: string;
  photo_url?: string | null;
};
export type InvItem = {
  id: string;
  folder_id: string;
  name: string | null;
  category?: string | null;
  action?: string | null;
  warranty_date?: string | null;
  photo_url?: string | null;
};

/** Photo before warranty: the picture matters more, and it keeps the first screen of the sheet useful. */
export const INVENTORY_COLUMNS: ExportColumn[] = [
  { header: "Location", key: "location" },
  { header: "Subfolder", key: "subfolder" },
  { header: "Item name", key: "name" },
  { header: "Category", key: "category" },
  { header: "Action / Notes", key: "action", flex: true },
  { header: "Photo", key: "photo_url" },
  { header: "Warranty / Expiry date", key: "warranty_date", numFmt: "dd mmm yyyy" },
];

/**
 * About one laptop screen (column units, 8 px each). Everything up to the Photo column is about 132 for typical
 * data, so it shows without sideways scrolling; Warranty is last. If long notes push the sheet past this, only
 * the Action / Notes column narrows (its text wraps).
 */
export const INVENTORY_FIT_WIDTH = 150;

export type InventoryRowsResult = {
  rows: ExportRow[];
  /** The item each row shows (null for a placeholder row of an empty location or subfolder). */
  items: (InvItem | null)[];
};

/**
 * One row per item, grouped by location then subfolder (folders in the order given), plus a placeholder
 * row for a location or subfolder with no items so empty places still show up.
 */
export function buildInventoryRows(
  folders: InvFolder[],
  items: InvItem[],
  photoCell: (item: InvItem) => any,
): InventoryRowsResult {
  const top = folders.filter((f) => f.parent_id === null);
  const childrenByParent = new Map<string, InvFolder[]>();
  folders.forEach((f) => {
    if (f.parent_id) {
      const arr = childrenByParent.get(f.parent_id) ?? [];
      arr.push(f);
      childrenByParent.set(f.parent_id, arr);
    }
  });
  const itemsByFolder = new Map<string, InvItem[]>();
  items.forEach((it) => {
    const arr = itemsByFolder.get(it.folder_id) ?? [];
    arr.push(it);
    itemsByFolder.set(it.folder_id, arr);
  });

  const rows: ExportRow[] = [];
  const refs: (InvItem | null)[] = [];
  const blank = (location: string, subfolder: string) => {
    rows.push({
      location,
      subfolder,
      name: "",
      category: "",
      action: "",
      photo_url: "",
      warranty_date: null,
    });
    refs.push(null);
  };
  const add = (location: string, subfolder: string, it: InvItem) => {
    rows.push({
      location,
      subfolder,
      name: it.name ?? "",
      category: it.category ?? "",
      action: it.action ?? "",
      photo_url: photoCell(it),
      warranty_date: it.warranty_date ? new Date(it.warranty_date) : null,
    });
    refs.push(it);
  };

  top.forEach((f) => {
    const direct = itemsByFolder.get(f.id) ?? [];
    const children = childrenByParent.get(f.id) ?? [];
    if (direct.length === 0 && children.length === 0) blank(f.name, "");
    direct.forEach((it) => add(f.name, "", it));
    children.forEach((sf) => {
      const sub = itemsByFolder.get(sf.id) ?? [];
      if (sub.length === 0) blank(f.name, sf.name);
      sub.forEach((it) => add(f.name, sf.name, it));
    });
  });
  return { rows, items: refs };
}

export function inventorySheetSpec(rows: ExportRow[]): SheetSpec {
  return { name: "Inventory", columns: INVENTORY_COLUMNS, rows, fitWidth: INVENTORY_FIT_WIDTH };
}

// ─── Pictures ─────────────────────────────────────────────────────────────────

export type ImageInfo = { type: "jpg" | "png" | "gif"; width: number; height: number };

/** Format and pixel size read straight from the file's header; null for anything else (webp, heic...). */
export function readImageInfo(b: Uint8Array): ImageInfo | null {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { type: "png", width: dv.getUint32(16), height: dv.getUint32(20) };
  }
  if (b.length > 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    return { type: "gif", width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = b[i + 1];
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      if (marker >= 0xd0 && marker <= 0xd9) {
        i += 2;
        continue;
      }
      const len = (b[i + 2] << 8) | b[i + 3];
      // SOF0..SOF15 except DHT (c4), JPG (c8) and DAC (cc) carry the picture size
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return {
          type: "jpg",
          height: (b[i + 5] << 8) | b[i + 6],
          width: (b[i + 7] << 8) | b[i + 8],
        };
      }
      i += 2 + len;
    }
  }
  return null;
}

export type LoadedImage = { bytes: Uint8Array; info: ImageInfo };

/**
 * Makes a picture smaller (longest side `maxPx`) so a document of many photos stays a sensible size.
 * Runs in the browser (canvas). Anything that cannot be shrunk is returned as it is.
 */
export async function shrinkImage(bytes: Uint8Array, maxPx: number): Promise<LoadedImage | null> {
  const info = readImageInfo(bytes);
  try {
    if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
      return info ? { bytes, info } : null;
    }
    if (info && Math.max(info.width, info.height) <= maxPx && info.type === "jpg") {
      return { bytes, info };
    }
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
    const scale = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return info ? { bytes, info } : null;
    ctx.fillStyle = "#ffffff"; // a transparent PNG would turn black as a JPEG
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.78));
    if (!blob) return info ? { bytes, info } : null;
    const out = new Uint8Array(await blob.arrayBuffer());
    return { bytes: out, info: { type: "jpg", width: w, height: h } };
  } catch {
    return info ? { bytes, info } : null;
  }
}

export async function fetchBytes(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Pictures for the Excel sheet: one per row (null = none), each shrunk to a small thumbnail. */
export function toSheetPhotos(
  refs: (InvItem | null)[],
  loaded: Map<string, LoadedImage | null>,
  linkFor?: (path: string) => string | undefined,
): (SheetPhoto | null)[] {
  return refs.map((it) => {
    const img = it?.photo_url ? loaded.get(it.photo_url) : null;
    if (!img) return null;
    return {
      bytes: img.bytes,
      width: img.info.width,
      height: img.info.height,
      link: it?.photo_url ? linkFor?.(it.photo_url) : undefined,
    };
  });
}

// ─── Word document ───────────────────────────────────────────────────────────

const NAVY = "1F3A5F";
const GREY = "667085";
const LINE = "D0D5DD";
const PAGE_W = 11906; // A4, in twentieths of a point
const PAGE_H = 16838;
const MARGIN = 1021; // 1.8 cm
const TEXT_W = PAGE_W - MARGIN * 2; // 9864
const PHOTO_BOX_PX = 100; // about 2.9 cm on paper

export type InventoryDocData = {
  exportedOn: string;
  folders: InvFolder[];
  items: InvItem[];
  images: Map<string, LoadedImage | null>;
};

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

/**
 * Word layout: a clickable contents list (location, then subfolders), then each location as a heading with
 * one tidy table per place: Photo | Item (name + category) | Notes (notes + warranty). A4, narrow margins.
 */
export function buildInventoryDocx(lib: any, data: InventoryDocData): any {
  const {
    Document,
    Paragraph,
    TextRun,
    ImageRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    BorderStyle,
    ShadingType,
    AlignmentType,
    VerticalAlign,
    HeadingLevel,
    Bookmark,
    InternalHyperlink,
    TabStopType,
    Footer,
    PageNumber,
  } = lib;

  const top = data.folders.filter((f) => f.parent_id === null);
  const childrenByParent = new Map<string, InvFolder[]>();
  data.folders.forEach((f) => {
    if (f.parent_id) {
      const arr = childrenByParent.get(f.parent_id) ?? [];
      arr.push(f);
      childrenByParent.set(f.parent_id, arr);
    }
  });
  const itemsByFolder = new Map<string, InvItem[]>();
  data.items.forEach((it) => {
    const arr = itemsByFolder.get(it.folder_id) ?? [];
    arr.push(it);
    itemsByFolder.set(it.folder_id, arr);
  });
  const countIn = (id: string) => (itemsByFolder.get(id) ?? []).length;
  const countTop = (f: InvFolder) =>
    countIn(f.id) + (childrenByParent.get(f.id) ?? []).reduce((s, c) => s + countIn(c.id), 0);

  const showPhotoCol = data.items.some((it) => it.photo_url);
  const colW = showPhotoCol ? [1800, 4900, TEXT_W - 1800 - 4900] : [5400, TEXT_W - 5400];

  // Arial is named on every run: Apple Pages ignores the document default for bold text and shows a serif font.
  const run = (text: string, o: Record<string, any> = {}) =>
    new TextRun({ text, font: "Arial", ...o });
  const link = (anchor: string, text: string, o: Record<string, any> = {}) =>
    new InternalHyperlink({
      anchor,
      children: [run(text, { color: "1F5FBF", underline: {}, ...o })],
    });

  // Bookmark names show up when a viewer such as Pages says "Go to bookmark", so they are readable:
  // "Metal_cabinet_3". Letters, digits and underscore only (Word's rule), unique, at most 40 characters.
  let nextId = 0;
  const idOf = new Map<string, string>();
  const nameOf = new Map(data.folders.map((f) => [f.id, f.name]));
  const anchorFor = (folderId: string) => {
    let a = idOf.get(folderId);
    if (!a) {
      const slug =
        (nameOf.get(folderId) ?? "place")
          .normalize("NFKD")
          .replace(/[^A-Za-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 30) || "place";
      a = `${/^[A-Za-z]/.test(slug) ? slug : "p_" + slug}_${++nextId}`;
      idOf.set(folderId, a);
    }
    return a;
  };

  function picture(
    path: string | null | undefined,
    boxPx: number,
    align: any = AlignmentType.CENTER,
  ): any | null {
    if (!path) return null;
    const img = data.images.get(path);
    if (!img) {
      return new Paragraph({
        children: [run("Photo unavailable", { italics: true, color: GREY, size: 16 })],
      });
    }
    const { width, height, type } = img.info;
    const scale = Math.min(1, boxPx / Math.max(width, height));
    try {
      return new Paragraph({
        alignment: align,
        keepNext: true,
        spacing: { before: 40, after: 160 },
        children: [
          new ImageRun({
            type,
            data: img.bytes,
            transformation: {
              width: Math.max(1, Math.round(width * scale)),
              height: Math.max(1, Math.round(height * scale)),
            },
          }),
        ],
      });
    } catch {
      return new Paragraph({
        children: [run("Photo unavailable", { italics: true, color: GREY, size: 16 })],
      });
    }
  }

  const border = { style: BorderStyle.SINGLE, size: 4, color: LINE };
  const borders = { top: border, bottom: border, left: border, right: border };
  const margins = { top: 70, bottom: 70, left: 100, right: 100 };

  const cell = (width: number, children: any[], extra: Record<string, any> = {}) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      borders,
      margins,
      verticalAlign: VerticalAlign.CENTER,
      children,
      ...extra,
    });

  function itemTable(items: InvItem[]): any {
    const head = new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        ...(showPhotoCol ? [["Photo", colW[0]]] : []),
        ["Item", colW[showPhotoCol ? 1 : 0]],
        ["Notes", colW[showPhotoCol ? 2 : 1]],
      ].map(([label, w]: any) =>
        cell(
          w,
          [
            new Paragraph({
              keepNext: true,
              children: [run(label, { bold: true, size: 18, color: NAVY })],
            }),
          ],
          { shading: { type: ShadingType.CLEAR, fill: "EEF2F7", color: "auto" } },
        ),
      ),
    });
    const rows = items.map((it) => {
      const itemCell = [
        new Paragraph({ children: [run(it.name ?? "", { bold: true })] }),
        ...(it.category
          ? [new Paragraph({ children: [run(it.category, { color: GREY, size: 18 })] })]
          : []),
      ];
      const notes: any[] = [];
      if (it.action) {
        it.action
          .split(/\r?\n/)
          .forEach((ln) => notes.push(new Paragraph({ children: [run(ln)] })));
      }
      if (it.warranty_date) {
        notes.push(
          new Paragraph({
            children: [
              run("Warranty / expiry: ", { color: GREY, size: 18 }),
              run(fmtDate(it.warranty_date), { bold: true, size: 18 }),
            ],
          }),
        );
      }
      if (notes.length === 0) notes.push(new Paragraph({ children: [] }));
      const photo = it.photo_url ? picture(it.photo_url, PHOTO_BOX_PX) : null;
      return new TableRow({
        cantSplit: true,
        children: [
          ...(showPhotoCol ? [cell(colW[0], [photo ?? new Paragraph({ children: [] })])] : []),
          cell(colW[showPhotoCol ? 1 : 0], itemCell),
          cell(colW[showPhotoCol ? 2 : 1], notes),
        ],
      });
    });
    return new Table({
      width: { size: TEXT_W, type: WidthType.DXA },
      columnWidths: colW,
      rows: [head, ...rows],
    });
  }

  // A gap of an exact height. Word, Pages and Google Docs all keep it, whereas "space before/after"
  // on ordinary paragraphs is dropped or squeezed by some viewers.
  const gap = (twips: number) =>
    new Paragraph({
      spacing: { before: 0, after: 0, line: twips, lineRule: "exact" },
      children: [run("", { size: 2 })],
    });
  const spacer = (after = 120) => gap(after);
  const children: any[] = [];

  // ── Page planner ────────────────────────────────────────────────────────────
  // Apple Pages ignores "keep with next", which left a heading at the foot of one page and its photo on
  // the next. So the document measures roughly how tall each block is and starts a block on a new page
  // when its heading, photo and first table row would not all fit. The sizes are estimates (about 14%
  // spare is kept), so a viewer with different fonts could still differ by a line or two.
  const PAGE_LIMIT = Math.round((PAGE_H - MARGIN * 2) * 0.86);
  const px = (n: number) => n * 15; // twips per pixel
  const HEAD_ROW = 420;
  let y = 0;
  const imageHeightPx = (path: string | null | undefined, box: number): number => {
    if (!path) return 0;
    const img = data.images.get(path);
    if (!img) return 20; // "Photo unavailable" line
    const { width, height } = img.info;
    return Math.max(1, Math.round(height * Math.min(1, box / Math.max(width, height))));
  };
  const lineCount = (text: string, perLine: number) =>
    text.split(/\r?\n/).reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
  const rowHeight = (it: InvItem): number => {
    const photo = it.photo_url ? px(imageHeightPx(it.photo_url, PHOTO_BOX_PX)) + 130 : 0;
    const name = lineCount(it.name ?? "", 40) * 252 + (it.category ? 240 : 0);
    const notes = (it.action ? lineCount(it.action, 27) * 252 : 0) + (it.warranty_date ? 240 : 0);
    return Math.max(photo, name, notes, 252) + 160;
  };
  const headerHeight = (level: 1 | 2, photoPath: string | null | undefined, box: number) =>
    (level === 1 ? 480 + 700 + 160 : 200 + 520 + 80) +
    (photoPath ? px(imageHeightPx(photoPath, box)) + 200 : 0);
  /** Height the start of a place needs so its heading, photo and first row stay together. */
  const startNeed = (level: 1 | 2, f: InvFolder, list: InvItem[], box: number) =>
    headerHeight(level, f.photo_url, box) +
    (list.length ? HEAD_ROW + rowHeight(list[0]) + 400 : 320);
  /** Returns true when the block has to begin on a new page; moves the planner along either way. */
  const planStart = (need: number, headerH: number): boolean => {
    let breakBefore = false;
    if (y > 0 && y + need > PAGE_LIMIT) {
      breakBefore = true;
      y = 0;
    }
    y += headerH;
    return breakBefore;
  };
  const planTable = (list: InvItem[]) => {
    if (list.length === 0) {
      y += 320;
      return;
    }
    y += HEAD_ROW;
    list.forEach((it) => {
      const h = rowHeight(it);
      if (y + h > PAGE_LIMIT)
        y = HEAD_ROW + h; // continues on the next page under a repeated heading row
      else y += h;
    });
    y += 220;
  };

  // Title block
  const totalItems = data.items.length;
  children.push(
    new Paragraph({
      spacing: { after: 60 },
      children: [run("Home Inventory", { bold: true, size: 44, color: NAVY })],
    }),
    new Paragraph({
      spacing: { before: 0, after: 0 },
      children: [
        run(
          `FamilyHub SG  ·  Exported ${data.exportedOn}  ·  ${totalItems} ${totalItems === 1 ? "item" : "items"} in ${top.length} ${top.length === 1 ? "location" : "locations"}`,
          { color: GREY, size: 20 },
        ),
      ],
    }),
    gap(420),
  );

  // Contents (clickable)
  children.push(
    new Paragraph({
      spacing: { before: 0, after: 0 },
      children: [
        new Bookmark({
          id: "contents_top",
          children: [run("Contents", { bold: true, size: 26, color: NAVY })],
        }),
      ],
    }),
    gap(160),
  );
  y += 1100 + 60 + 300 + 420 + 380 + 160;
  top.forEach((f, i) => {
    y += (i === 0 ? 0 : 140) + 50 + 280;
    children.push(
      new Paragraph({
        spacing: { before: i === 0 ? 0 : 140, after: 50 },
        children: [
          link(anchorFor(f.id), f.name, { bold: true }),
          run(`   ${countTop(f)}`, { color: GREY, size: 18 }),
        ],
      }),
    );
    (childrenByParent.get(f.id) ?? []).forEach((sf) => {
      y += 40 + 260;
      children.push(
        new Paragraph({
          // Leading spaces rather than a paragraph indent: every viewer (Word, Pages, Google Docs) keeps them.
          spacing: { after: 40 },
          children: [
            run("\u2003\u2003"),
            link(anchorFor(sf.id), sf.name, { size: 20 }),
            run(`   ${countIn(sf.id)}`, { color: GREY, size: 18 }),
          ],
        }),
      );
    });
  });
  children.push(gap(420));
  y += 420;
  y = y % PAGE_LIMIT;

  const backLink = () => [run("\t"), link("contents_top", "Contents ↑", { size: 16 })];

  top.forEach((f) => {
    const direct = itemsByFolder.get(f.id) ?? [];
    const subs = childrenByParent.get(f.id) ?? [];
    // A location heading must not be left alone at the foot of a page: when it has no items of its own,
    // its first subfolder has to fit with it.
    const firstSub = subs[0];
    const extra =
      direct.length === 0 && firstSub
        ? startNeed(2, firstSub, itemsByFolder.get(firstSub.id) ?? [], 120)
        : 0;
    const breakBefore = planStart(
      startNeed(1, f, direct, 150) + extra,
      headerHeight(1, f.photo_url, 150),
    );
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        pageBreakBefore: breakBefore,
        tabStops: [{ type: TabStopType.RIGHT, position: TEXT_W }],
        spacing: { before: 480, after: 160 },
        children: [
          new Bookmark({
            id: anchorFor(f.id),
            children: [run(f.name, { bold: true, size: 30, color: NAVY })],
          }),
          ...backLink(),
        ],
      }),
    );
    const fp = picture(f.photo_url, 150, AlignmentType.LEFT);
    if (fp) children.push(fp);
    if (direct.length === 0 && subs.length === 0) {
      children.push(new Paragraph({ children: [run("(empty)", { italics: true, color: GREY })] }));
      planTable([]);
    }
    if (direct.length > 0) {
      children.push(itemTable(direct), gap(220));
      planTable(direct);
    }
    subs.forEach((sf) => {
      const sub = itemsByFolder.get(sf.id) ?? [];
      const brk = planStart(startNeed(2, sf, sub, 120), headerHeight(2, sf.photo_url, 120));
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          keepNext: true,
          pageBreakBefore: brk,
          spacing: { before: 200, after: 80 },
          children: [
            new Bookmark({
              id: anchorFor(sf.id),
              children: [run(sf.name, { bold: true, size: 24, color: NAVY })],
            }),
            run(`   ${sub.length} ${sub.length === 1 ? "item" : "items"}`, {
              color: GREY,
              size: 18,
            }),
          ],
        }),
      );
      const sp = picture(sf.photo_url, 120, AlignmentType.LEFT);
      if (sp) children.push(sp);
      if (sub.length === 0) {
        children.push(
          new Paragraph({ children: [run("(empty)", { italics: true, color: GREY })] }),
        );
        planTable([]);
      } else {
        children.push(itemTable(sub), gap(220));
        planTable(sub);
      }
    });
  });

  return new Document({
    creator: "FamilyHub SG",
    title: "Home Inventory",
    styles: {
      default: {
        document: {
          run: { font: "Arial", size: 20 },
          paragraph: { spacing: { line: 252, lineRule: "auto" } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE_W, height: PAGE_H },
            margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    children: ["FamilyHub SG  ·  Home Inventory  ·  Page ", PageNumber.CURRENT],
                    color: GREY,
                    size: 16,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
}

/**
 * Packs the document into a .docx file. The docx library numbers every bookmark "1"; Word expects each
 * bookmark number to be unique, so they are renumbered 1, 2, 3... here (each start with its own end).
 * If anything goes wrong the file is returned exactly as the library made it.
 */
export async function packInventoryDocx(lib: any, doc: any, JSZipCtor: any): Promise<Blob> {
  const type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  // "uint8array" works in every browser; toBuffer() needs Node and fails in a browser ("nodebuffer is not supported").
  const raw: Uint8Array = await lib.Packer.pack(doc, "uint8array");
  try {
    const zip = await JSZipCtor.loadAsync(raw);
    const xml: string = await zip.file("word/document.xml").async("string");
    let n = 0;
    const fixed = xml.replace(
      /<w:bookmarkStart ([^>]*?)w:id="\d+"([^>]*?)\/>|<w:bookmarkEnd w:id="\d+"\/>/g,
      (m, a, b) =>
        m.startsWith("<w:bookmarkStart")
          ? `<w:bookmarkStart ${a}w:id="${++n}"${b}/>`
          : `<w:bookmarkEnd w:id="${n}"/>`,
    );
    zip.file("word/document.xml", fixed);
    return new Blob([await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" })], {
      type,
    });
  } catch {
    return new Blob([raw as BlobPart], { type });
  }
}

/**
 * For the Inventory tab's Excel with pictures: a small "Link" column right after the picture. Putting the
 * link on the picture itself makes Numbers draw a green arrow over the photo, so it gets its own cell.
 */
export function withPhotoLinkColumn(
  spec: SheetSpec,
  refs: (InvItem | null)[],
  linkFor: (path: string) => string | undefined,
): SheetSpec {
  const at = spec.columns.findIndex((c) => c.key === "photo_url");
  const columns = [...spec.columns];
  columns.splice(at + 1, 0, { header: "Link", key: "photo_link" });
  const rows = spec.rows.map((r, i) => {
    const url = refs[i]?.photo_url ? linkFor(refs[i]!.photo_url!) : undefined;
    return { ...r, photo_link: url ? { text: "Link", hyperlink: url } : "" };
  });
  return { ...spec, columns, rows };
}
