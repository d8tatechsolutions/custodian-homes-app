import { Types } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmRequestActor } from "@/lib/crm/api";
import { listApprovals } from "@/lib/crm/approvals";
import { connectToDatabase } from "@/lib/mongoose";
import { SalesClient } from "@/models/crm/Sales";
import { Development } from "@/models/Development";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

/** Approvals: the developer sees all, staff what they asked for. `?status=pending|decided`. */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  if (actor.kind === "broker") return NextResponse.json({ data: [] });
  const status = new URL(request.url).searchParams.get("status");
  try {
    const rows = await listApprovals(actor, {
      status: status === "pending" || status === "decided" ? status : undefined,
    });
    await connectToDatabase();
    const ids = (list: (string | undefined)[]) => [
      ...new Set(
        list.filter((id): id is string => Boolean(id) && Types.ObjectId.isValid(id as string)),
      ),
    ];
    const [people, projects, units, clients] = await Promise.all([
      User.find({ _id: { $in: ids(rows.map((r) => r.requestedByUserId)) } })
        .select("name")
        .lean(),
      Development.find({ _id: { $in: ids(rows.map((r) => r.developmentId)) } })
        .select("name")
        .lean(),
      Unit.find({ _id: { $in: ids(rows.map((r) => r.unitId)) } })
        .select("name blockName")
        .lean(),
      SalesClient.find({ _id: { $in: ids(rows.map((r) => r.clientId)) } })
        .select("name")
        .lean(),
    ]);
    const nameOf = (list: unknown[]) =>
      new Map(
        (list as { _id: unknown; name?: string; blockName?: string }[]).map((x) => [
          String(x._id),
          [x.name, x.blockName].filter(Boolean).join(" · "),
        ]),
      );
    const [p, d, u, c] = [nameOf(people), nameOf(projects), nameOf(units), nameOf(clients)];
    return NextResponse.json({
      data: rows.map((r) => ({
        id: String(r._id),
        kind: r.kind,
        status: r.status,
        payload: r.payload,
        reason: r.reason ?? "",
        reservationId: r.reservationId ?? "",
        unitId: r.unitId ?? "",
        developmentId: r.developmentId ?? "",
        requestedBy:
          r.requestedByUserId === actor.developerId ? "" : (p.get(r.requestedByUserId) ?? ""),
        mine: r.requestedByUserId === actor.userId,
        projectName: d.get(r.developmentId ?? "") ?? "",
        unitName: u.get(r.unitId ?? "") ?? "",
        clientName: c.get(r.clientId ?? "") ?? "",
        decisionNote: r.decisionNote ?? "",
        applied: Boolean(r.appliedAt),
        createdAt: new Date(r.createdAt ?? Date.now()).toISOString(),
        decidedAt: r.decidedAt ? new Date(r.decidedAt).toISOString() : null,
      })),
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not load approvals");
  }
}
