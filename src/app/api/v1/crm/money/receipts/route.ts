import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmRequestActor } from "@/lib/crm/api";
import { listReceipts, receiptsCsv } from "@/lib/crm/money";

const KINDS = new Set(["receipt", "credit_note", "debit_note", "refund"]);

function day(value: string | null, end = false): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  // Days are Nairobi days (UTC+3).
  const date = new Date(`${value}T${end ? "23:59:59.999" : "00:00:00"}+03:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Receipts and notes for a period; `?format=csv` downloads them for Excel. */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const p = new URL(request.url).searchParams;
  const project = p.get("project");
  const kind = p.get("kind");
  try {
    const rows = await listReceipts(actor, {
      from: day(p.get("from")),
      to: day(p.get("to"), true),
      developmentId: project && isValidObjectId(project) ? project : undefined,
      kind: kind && KINDS.has(kind) ? (kind as "receipt") : undefined,
    });
    if (p.get("format") === "csv") {
      return new NextResponse(receiptsCsv(rows), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="receipts-${new Date().toISOString().slice(0, 10)}.csv"`,
          "Cache-Control": "private, no-store",
        },
      });
    }
    return NextResponse.json({ data: rows });
  } catch (error) {
    return crmErrorResponse(error, "Could not load receipts");
  }
}
