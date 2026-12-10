import { inflateRawSync } from "node:zlib";

/**
 * Reads the first sheet of an Excel file (.xlsx) or a CSV into rows of text,
 * for lead imports and M-Pesa / bank statements. No extra library: an .xlsx is
 * a zip of XML files, read here with Node's zlib. Formulas give their saved
 * values; dates come as Excel serial numbers and are turned into ISO dates
 * where the column looks like a date.
 */

export const MAX_SHEET_BYTES = 900_000;
export const MAX_SHEET_ROWS = 5000;

export class SheetError extends Error {}

// ------------------------------------------------------------------ CSV

export function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const clean = text.replace(/^﻿/, "");
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === "," || ch === ";" || ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (rows.length > MAX_SHEET_ROWS) break;
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim()));
}

// ------------------------------------------------------------------ zip

function unzip(buffer: Buffer): Map<string, Buffer> {
  // End of central directory: the last record with signature 0x06054b50.
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65_557); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new SheetError("not a zip");
  const count = buffer.readUInt16LE(eocd + 10);
  let at = buffer.readUInt32LE(eocd + 16);
  const files = new Map<string, Buffer>();
  for (let n = 0; n < count && n < 500; n += 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new SheetError("bad zip");
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extraLength = buffer.readUInt16LE(at + 30);
    const commentLength = buffer.readUInt16LE(at + 32);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;
    if (
      !/^xl\/(sharedStrings\.xml|workbook\.xml|worksheets\/sheet\d+\.xml|_rels\/workbook\.xml\.rels)$/.test(
        name,
      )
    ) {
      continue;
    }
    const localName = buffer.readUInt16LE(local + 26);
    const localExtra = buffer.readUInt16LE(local + 28);
    const start = local + 30 + localName + localExtra;
    const data = buffer.subarray(start, start + size);
    if (size > 20_000_000) throw new SheetError("too big");
    files.set(name, method === 0 ? data : inflateRawSync(data, { maxOutputLength: 30_000_000 }));
  }
  return files;
}

// ------------------------------------------------------------------ xlsx

function decode(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

function columnIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, "");
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function readXlsx(buffer: Buffer): string[][] {
  const files = unzip(buffer);
  const shared: string[] = [];
  const sharedXml = files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "";
  for (const si of sharedXml.match(/<si>[\s\S]*?<\/si>/g) ?? []) {
    const parts = [...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decode(m[1]));
    shared.push(parts.join(""));
  }
  // The first sheet in the workbook's order.
  const workbook = files.get("xl/workbook.xml")?.toString("utf8") ?? "";
  const rels = files.get("xl/_rels/workbook.xml.rels")?.toString("utf8") ?? "";
  // The id comes from the uploaded file: escape it before it goes into a pattern.
  const firstId = /<sheet [^>]*r:id="([^"]+)"/
    .exec(workbook)?.[1]
    ?.slice(0, 40)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const target = firstId
    ? (new RegExp(`<Relationship [^>]*Id="${firstId}"[^>]*Target="([^"]+)"`).exec(rels)?.[1] ??
      new RegExp(`<Relationship [^>]*Target="([^"]+)"[^>]*Id="${firstId}"`).exec(rels)?.[1])
    : undefined;
  const path = target ? `xl/${target.replace(/^\/?xl\//, "")}` : "xl/worksheets/sheet1.xml";
  const sheet = (files.get(path) ?? files.get("xl/worksheets/sheet1.xml"))?.toString("utf8");
  if (!sheet) throw new SheetError("no sheet");
  const rows: string[][] = [];
  for (const rowXml of sheet.match(/<row[^>]*>[\s\S]*?<\/row>/g) ?? []) {
    const row: string[] = [];
    for (const cell of rowXml.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []) {
      const ref = /r="([A-Z]+)\d+"/.exec(cell)?.[1] ?? "";
      const type = /t="([^"]+)"/.exec(cell)?.[1] ?? "";
      const style = /s="(\d+)"/.exec(cell)?.[1];
      let value = "";
      if (type === "inlineStr") value = decode(/<t[^>]*>([\s\S]*?)<\/t>/.exec(cell)?.[1] ?? "");
      else {
        const raw = /<v>([\s\S]*?)<\/v>/.exec(cell)?.[1] ?? "";
        value = type === "s" ? (shared[Number(raw)] ?? "") : decode(raw);
        // Styled whole numbers in a plausible date range: Excel dates.
        if (!type && style && /^\d{5}(\.\d+)?$/.test(value)) {
          const serial = Number(value);
          if (serial > 30_000 && serial < 80_000) {
            value = new Date(Math.round((serial - 25_569) * 86_400_000)).toISOString();
          }
        }
      }
      const index = ref ? columnIndex(ref) : row.length;
      while (row.length < index) row.push("");
      row[index] = value.trim();
    }
    rows.push(row);
    if (rows.length > MAX_SHEET_ROWS) break;
  }
  return rows;
}

/** CSV or .xlsx, by content (an .xlsx starts with the zip signature "PK"). */
export function readSheet(buffer: Buffer): string[][] {
  if (buffer.length > MAX_SHEET_BYTES) throw new SheetError("too big");
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) return readXlsx(buffer);
  return readCsv(buffer.toString("utf8"));
}

/** For routes: the uploaded file's rows, or an error message for the person. */
export async function sheetFromRequest(request: Request): Promise<string[][] | { error: string }> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return { error: "Choose an Excel or CSV file" };
  }
  const file = form.get("file");
  if (!(file instanceof Blob)) return { error: "Choose an Excel or CSV file" };
  if (file.size > MAX_SHEET_BYTES) return { error: "The file is too large (at most 900 KB)" };
  try {
    return readSheet(Buffer.from(await file.arrayBuffer()));
  } catch {
    return { error: "This file could not be read. Save it as .xlsx or .csv and try again." };
  }
}
