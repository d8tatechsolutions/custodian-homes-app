import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmRequestActor } from "@/lib/crm/api";
import { matchStatement } from "@/lib/crm/money";
import { sheetFromRequest } from "@/lib/crm/sheet";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Reads an M-Pesa or bank statement (Excel or CSV) and suggests the booking
 * for each payment in. Nothing is recorded until finance confirms each one.
 */
export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const rows = await sheetFromRequest(request);
  if ("error" in rows) return NextResponse.json({ error: rows.error }, { status: 400 });
  try {
    const lines = await matchStatement(actor, rows);
    if (lines.length === 0) {
      return NextResponse.json(
        {
          error: "No payments found. The statement needs a receipt number, date and amount column.",
        },
        { status: 400 },
      );
    }
    return NextResponse.json({
      data: lines.map(({ paidOn: _paidOn, ...line }) => line),
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not read the statement");
  }
}
