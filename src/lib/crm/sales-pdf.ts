import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import type { Translate } from "@/lib/i18n/plain";
import { type PdfIssuer, pdfSafe } from "@/lib/invoice-pdf";

/**
 * PDFs for development sales (CRM): receipts and notes, statements, offer
 * letters, payment schedules and demand notes. Same look as the invoice PDFs
 * (pdf-lib standard fonts), with tables that run onto more pages.
 */

export interface SalesPdf {
  title: string;
  number: string;
  date: string;
  to: { name: string; lines: string[] };
  about: { label: string; lines: string[] };
  facts?: { label: string; value: string }[];
  paragraphs?: string[];
  table?: { columns: { label: string; right?: boolean; width: number }[]; rows: string[][] };
  totals?: { label: string; value: string; strong?: boolean }[];
  closing?: string[];
  signatures?: string[];
}

const INK = rgb(0.12, 0.12, 0.12);
const MUTED = rgb(0.42, 0.42, 0.42);
const BRAND = rgb(0.678, 0.282, 0.161);
const RULE = rgb(0.86, 0.86, 0.86);
const LEFT = 50;
const RIGHT = 545;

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

export async function renderSalesPdf(
  doc: SalesPdf,
  issuer: PdfIssuer,
  t: Translate,
  brandName: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfSafe(`${doc.title} ${doc.number}`));
  pdf.setProducer(pdfSafe(brandName));
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = pdf.addPage([595.28, 841.89]);
  let y = 790;

  const draw = (
    text: string,
    x: number,
    opts: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; right?: boolean } = {},
  ) => {
    const size = opts.size ?? 10;
    const font = opts.font ?? regular;
    const safe = pdfSafe(text);
    const width = font.widthOfTextAtSize(safe, size);
    page.drawText(safe, { x: opts.right ? x - width : x, y, size, font, color: opts.color ?? INK });
  };
  const footer = () => {
    const keep = y;
    y = 40;
    draw(t("Made with {brand}", { brand: brandName }), LEFT, { size: 8, color: MUTED });
    y = keep;
  };
  const room = (needed: number) => {
    if (y - needed > 60) return;
    footer();
    page = pdf.addPage([595.28, 841.89]);
    y = 790;
  };

  // Issuer and title.
  let textLeft = LEFT;
  if (issuer.logo) {
    try {
      const image =
        issuer.logo.type === "png"
          ? await pdf.embedPng(issuer.logo.bytes)
          : await pdf.embedJpg(issuer.logo.bytes);
      const scale = Math.min(56 / image.width, 56 / image.height);
      page.drawImage(image, {
        x: LEFT,
        y: y - 44,
        width: image.width * scale,
        height: image.height * scale,
      });
      textLeft = LEFT + 68;
    } catch {
      // Unreadable logo: left off.
    }
  }
  const top = y;
  draw(issuer.name, textLeft, { size: 14, font: bold });
  y -= 15;
  for (const part of [issuer.address, issuer.phone, issuer.email]) {
    if (!part) continue;
    for (const line of wrap(part, regular, 9, 250)) {
      draw(line, textLeft, { size: 9, color: MUTED });
      y -= 11;
    }
  }
  if (issuer.taxPin) {
    draw(`${t("KRA PIN")}: ${issuer.taxPin}`, textLeft, { size: 9, color: MUTED });
    y -= 11;
  }
  const after = y;
  y = top;
  draw(doc.title.toUpperCase(), RIGHT, { size: 16, font: bold, color: BRAND, right: true });
  y -= 18;
  if (doc.number) draw(doc.number, RIGHT, { size: 10, font: bold, right: true });
  y -= 13;
  draw(doc.date, RIGHT, { size: 9, color: MUTED, right: true });
  y = Math.min(after, top - 50) - 16;
  page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 1, color: RULE });
  y -= 20;

  // To / About.
  const blockTop = y;
  draw(t("To"), LEFT, { size: 9, color: MUTED });
  y -= 14;
  draw(doc.to.name, LEFT, { size: 11, font: bold });
  y -= 13;
  for (const line of doc.to.lines.flatMap((l) => wrap(l, regular, 9, 240))) {
    draw(line, LEFT, { size: 9, color: MUTED });
    y -= 11;
  }
  const leftEnd = y;
  y = blockTop;
  draw(doc.about.label, 320, { size: 9, color: MUTED });
  y -= 14;
  for (const [i, line] of doc.about.lines.entries()) {
    for (const part of wrap(line, i === 0 ? bold : regular, i === 0 ? 11 : 9, 225)) {
      draw(part, 320, {
        size: i === 0 ? 11 : 9,
        font: i === 0 ? bold : regular,
        color: i === 0 ? INK : MUTED,
      });
      y -= i === 0 ? 13 : 11;
    }
  }
  y = Math.min(y, leftEnd) - 14;

  for (const fact of doc.facts ?? []) {
    room(14);
    draw(`${fact.label}:`, LEFT, { size: 9, color: MUTED });
    draw(fact.value, 200, { size: 9 });
    y -= 13;
  }
  if (doc.facts?.length) y -= 6;

  for (const paragraph of doc.paragraphs ?? []) {
    for (const line of wrap(paragraph, regular, 10, RIGHT - LEFT)) {
      room(14);
      draw(line, LEFT, { size: 10 });
      y -= 13;
    }
    y -= 6;
  }

  if (doc.table) {
    const cols = doc.table.columns;
    const total = cols.reduce((s, c) => s + c.width, 0);
    const xs: number[] = [];
    let x = LEFT;
    for (const c of cols) {
      xs.push(x);
      x += ((RIGHT - LEFT) * c.width) / total;
    }
    const header = () => {
      page.drawRectangle({
        x: LEFT,
        y: y - 6,
        width: RIGHT - LEFT,
        height: 20,
        color: rgb(0.96, 0.95, 0.94),
      });
      cols.forEach((c, i) => {
        const end = i === cols.length - 1 ? RIGHT - 6 : xs[i + 1] - 6;
        draw(c.label, c.right ? end : xs[i] + 6, { size: 9, font: bold, right: c.right });
      });
      y -= 20;
    };
    room(40);
    header();
    for (const row of doc.table.rows) {
      if (y < 90) {
        room(1000);
        header();
      }
      cols.forEach((c, i) => {
        const end = i === cols.length - 1 ? RIGHT - 6 : xs[i + 1] - 6;
        const width = end - xs[i] - 6;
        const text = wrap(row[i] ?? "", regular, 9, width)[0] ?? "";
        draw(text, c.right ? end : xs[i] + 6, { size: 9, right: c.right });
      });
      y -= 15;
      page.drawLine({
        start: { x: LEFT, y: y + 5 },
        end: { x: RIGHT, y: y + 5 },
        thickness: 0.5,
        color: RULE,
      });
    }
    y -= 6;
  }

  for (const line of doc.totals ?? []) {
    room(16);
    draw(line.label, RIGHT - 140, {
      size: line.strong ? 11 : 10,
      font: line.strong ? bold : regular,
      right: true,
    });
    draw(line.value, RIGHT - 6, {
      size: line.strong ? 11 : 10,
      font: line.strong ? bold : regular,
      right: true,
      color: line.strong ? BRAND : INK,
    });
    y -= 16;
  }
  if (doc.totals?.length) y -= 8;

  for (const paragraph of doc.closing ?? []) {
    for (const line of wrap(paragraph, regular, 9, RIGHT - LEFT)) {
      room(12);
      draw(line, LEFT, { size: 9, color: MUTED });
      y -= 12;
    }
    y -= 4;
  }

  if (doc.signatures?.length) {
    room(80);
    y -= 40;
    const width = (RIGHT - LEFT) / doc.signatures.length;
    doc.signatures.forEach((who, i) => {
      const x = LEFT + i * width;
      page.drawLine({ start: { x, y }, end: { x: x + width - 30, y }, thickness: 0.7, color: INK });
      const keep = y;
      y -= 12;
      draw(who, x, { size: 9, color: MUTED });
      y = keep;
    });
    y -= 20;
  }

  footer();
  return pdf.save();
}
