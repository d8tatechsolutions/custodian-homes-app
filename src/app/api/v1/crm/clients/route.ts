import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmRequestActor, crmWrite, zodIssue } from "@/lib/crm/api";
import { clientFields, clientView } from "@/lib/crm/client-api";
import { findOrCreateClient, listClients } from "@/lib/crm/clients";

/** Client files I may see; `?q=` searches name, email or phone. */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  const params = new URL(request.url).searchParams;
  const project = params.get("project") ?? undefined;
  try {
    const rows = await listClients(actor, {
      q: params.get("q")?.slice(0, 100) || undefined,
      developmentId: project && isValidObjectId(project) ? project : undefined,
    });
    return NextResponse.json({ data: rows.map(clientView) });
  } catch (error) {
    return crmErrorResponse(error, "Could not load clients");
  }
}

/** Adds a client (or returns the one with the same phone). */
export async function POST(request: NextRequest) {
  const write = await crmWrite(request, 30);
  if (write instanceof NextResponse) return write;
  const parsed = clientFields.safeParse(write.body);
  if (!parsed.success) return NextResponse.json({ error: zodIssue(parsed.error) }, { status: 400 });
  try {
    const { client, created } = await findOrCreateClient(write.actor, parsed.data);
    return NextResponse.json(
      { data: { ...clientView(client), created } },
      { status: created ? 201 : 200 },
    );
  } catch (error) {
    return crmErrorResponse(error, "Could not save the client");
  }
}
