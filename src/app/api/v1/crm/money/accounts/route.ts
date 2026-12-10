import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import { listAccounts, saveAccount } from "@/lib/crm/money";

const input = z.object({
  id: z.string().refine(isValidObjectId).optional(),
  kind: z.enum(["bank", "mpesa", "cash"]),
  name: z.string().trim().min(2, "Name the account").max(120),
  number: z.string().trim().max(60).optional(),
  bankName: z.string().trim().max(120).optional(),
  active: z.boolean().optional(),
});

/** The developer's bank, M-Pesa and cash accounts (where payments go in). */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  if (actor.kind === "broker") return NextResponse.json({ data: [] });
  try {
    const rows = await listAccounts(actor);
    return NextResponse.json({
      data: rows.map((r) => ({
        id: String(r._id),
        kind: r.kind,
        name: r.name,
        number: r.number ?? "",
        bankName: r.bankName ?? "",
        active: r.active,
      })),
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not load accounts");
  }
}

export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 20);
  if (write instanceof NextResponse) return write;
  const parsed = input.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    return NextResponse.json({ data: await saveAccount(write.actor, parsed.data) });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the account");
  }
}
