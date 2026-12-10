import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmWrite, zodIssue } from "@/lib/crm/api";
import { closePeriod } from "@/lib/crm/money";

const input = z.object({ through: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date") });

/** Closes the books through a day (Nairobi time): nothing on or before it can be added. */
export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 10);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  const through = new Date(`${parsed.data.through}T23:59:59.999+03:00`);
  if (Number.isNaN(through.getTime()))
    return NextResponse.json({ error: "Choose the date" }, { status: 400 });
  try {
    await closePeriod(write.actor, through);
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not close the period");
  }
}
