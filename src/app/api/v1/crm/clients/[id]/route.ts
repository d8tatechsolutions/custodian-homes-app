import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { crmErrorResponse, crmRequestActor, crmWrite, validId, zodIssue } from "@/lib/crm/api";
import { listBookings } from "@/lib/crm/bookings";
import { clientFields, clientView } from "@/lib/crm/client-api";
import { getClient, updateClient } from "@/lib/crm/clients";
import { listLeads } from "@/lib/crm/leads";

const update = clientFields.partial().extend({
  ownerUserId: z
    .string()
    .refine((v) => v === "" || isValidObjectId(v))
    .optional(),
});

/** A client file with their bookings and leads. */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    const client = await getClient(actor, id);
    const [bookings, leads] = await Promise.all([
      listBookings(actor, {}).then((all) => all.filter((b) => b.clientId === id)),
      Promise.all(client.phones.map((phone) => listLeads(actor, { q: phone }))).then((sets) => {
        const seen = new Set<string>();
        return sets.flat().filter((l) => {
          if (seen.has(l.id)) return false;
          seen.add(l.id);
          return true;
        });
      }),
    ]);
    return NextResponse.json({ data: { ...clientView(client), bookings, leads } });
  } catch (error) {
    return crmErrorResponse(error, "Could not load the client");
  }
}

export async function PUT(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const bad = validId(id);
  if (bad) return bad;
  const write = await crmWrite(request, 30);
  if (write instanceof NextResponse) return write;
  const parsed = update.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    await updateClient(write.actor, id, parsed.data);
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    return crmErrorResponse(error, "Could not save the client");
  }
}
