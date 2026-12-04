import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import type { Translate } from "@/lib/i18n/plain";

/**
 * PDF invoices and receipts (client decision INV-9, 2026-12-03), drawn with
 * pdf-lib and its standard fonts: no files to load, works on serverless.
 * Pure: the caller gathers the data (`lib/invoice-documents`).
 */

export interface PdfIssuer {
  name: string;
  address?: string;
  phone?: string;
  email?: string;
  taxPin?: string;
  /** PNG or JPEG bytes. */
  logo?: { bytes: Uint8Array; type: "png" | "jpg" } | null;
}

export interface PdfDocumentData {
  kind: "invoice" | "receipt";
  number: string;
  /** Issue date (invoice) or payment date (receipt), already formatted. */
  date: string;
  period: string;
  tenantName: string;
  homeLabel: string;
  dueDate?: string;
  lines: Array<{ label: string; amount: string }>;
  total: { label: string; amount: string };
  extra: Array<{ label: string; value: string }>;
  note?: string;
}

const INK = rgb(0.12, 0.12, 0.12);
const MUTED = rgb(0.42, 0.42, 0.42);
const BRAND = rgb(0.678, 0.282, 0.161); // #AD4829, the site's terracotta
const RULE = rgb(0.86, 0.86, 0.86);

/**
 * The standard PDF fonts draw WinAnsi only. Swahili and Somali are written in
 * Latin letters, so only typographic marks need replacing; anything else
 * becomes "?" rather than failing the whole document.
 */
export function pdfSafe(text: string): string {
  return text
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/→/g, "->")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = pdfSafe(text).split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function renderPdf(
  data: PdfDocumentData,
  issuer: PdfIssuer,
  t: Translate,
  brandName: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfSafe(`${t(data.kind === "invoice" ? "Invoice" : "Receipt")} ${data.number}`));
  pdf.setProducer(pdfSafe(brandName));
  const page: PDFPage = pdf.addPage([595.28, 841.89]); // A4
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const left = 50;
  const right = 545;
  let y = 790;

  const draw = (
    text: string,
    x: number,
    at: number,
    opts: {
      size?: number;
      font?: PDFFont;
      color?: ReturnType<typeof rgb>;
      alignRight?: boolean;
    } = {},
  ) => {
    const size = opts.size ?? 10;
    const font = opts.font ?? regular;
    const safe = pdfSafe(text);
    const width = font.widthOfTextAtSize(safe, size);
    page.drawText(safe, {
      x: opts.alignRight ? x - width : x,
      y: at,
      size,
      font,
      color: opts.color ?? INK,
    });
  };

  // Issuer: logo, name and contact details on the left.
  let textLeft = left;
  if (issuer.logo) {
    try {
      const image =
        issuer.logo.type === "png"
          ? await pdf.embedPng(issuer.logo.bytes)
          : await pdf.embedJpg(issuer.logo.bytes);
      const scale = Math.min(56 / image.width, 56 / image.height);
      page.drawImage(image, {
        x: left,
        y: y - 56 + 12,
        width: image.width * scale,
        height: image.height * scale,
      });
      textLeft = left + 68;
    } catch {
      // A logo that cannot be read is left off; the document still goes out.
    }
  }
  draw(issuer.name, textLeft, y, { size: 14, font: bold });
  let iy = y - 15;
  for (const part of [issuer.address, issuer.phone, issuer.email]) {
    if (!part) continue;
    for (const line of wrap(part, regular, 9, 260)) {
      draw(line, textLeft, iy, { size: 9, color: MUTED });
      iy -= 11;
    }
  }
  if (issuer.taxPin) {
    draw(`${t("KRA PIN")}: ${issuer.taxPin}`, textLeft, iy, { size: 9, color: MUTED });
    iy -= 11;
  }

  // Title block on the right.
  draw(t(data.kind === "invoice" ? "INVOICE" : "RECEIPT"), right, y, {
    size: 20,
    font: bold,
    color: BRAND,
    alignRight: true,
  });
  draw(data.number, right, y - 18, { size: 10, font: bold, alignRight: true });
  draw(data.date, right, y - 31, { size: 9, color: MUTED, alignRight: true });

  y = Math.min(iy, y - 50) - 18;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1, color: RULE });
  y -= 22;

  // Who and what for.
  draw(t("Billed to"), left, y, { size: 9, color: MUTED });
  draw(t("For"), 320, y, { size: 9, color: MUTED });
  y -= 14;
  draw(data.tenantName, left, y, { size: 11, font: bold });
  draw(data.period, 320, y, { size: 11, font: bold });
  y -= 13;
  for (const line of wrap(data.homeLabel, regular, 9, 250)) {
    draw(line, left, y, { size: 9, color: MUTED });
    y -= 11;
  }
  if (data.dueDate) {
    draw(`${t("Due")}: ${data.dueDate}`, 320, y + 11, { size: 9, color: MUTED });
  }
  y -= 18;

  // Lines.
  page.drawRectangle({
    x: left,
    y: y - 6,
    width: right - left,
    height: 20,
    color: rgb(0.96, 0.95, 0.94),
  });
  draw(t("Description"), left + 8, y, { size: 9, font: bold });
  draw(t("Amount"), right - 8, y, { size: 9, font: bold, alignRight: true });
  y -= 22;
  for (const line of data.lines) {
    draw(line.label, left + 8, y, { size: 10 });
    draw(line.amount, right - 8, y, { size: 10, alignRight: true });
    y -= 18;
    page.drawLine({
      start: { x: left, y: y + 8 },
      end: { x: right, y: y + 8 },
      thickness: 0.5,
      color: RULE,
    });
  }
  y -= 6;
  draw(data.total.label, right - 140, y, { size: 11, font: bold, alignRight: true });
  draw(data.total.amount, right - 8, y, { size: 11, font: bold, alignRight: true, color: BRAND });
  y -= 26;

  for (const item of data.extra) {
    draw(`${item.label}: ${item.value}`, left, y, { size: 9, color: MUTED });
    y -= 13;
  }
  if (data.note) {
    y -= 6;
    for (const line of wrap(data.note, regular, 9, right - left)) {
      draw(line, left, y, { size: 9, color: MUTED });
      y -= 12;
    }
  }

  draw(t("Made with {brand}", { brand: brandName }), left, 40, { size: 8, color: MUTED });
  return pdf.save();
}
