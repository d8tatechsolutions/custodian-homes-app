import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { crmErrorResponse, crmRequestActor } from "@/lib/crm/api";
import { countPendingApprovals } from "@/lib/crm/approvals";
import { listProjects, settingsOf } from "@/lib/crm/stock";
import { listSalesTeam } from "@/lib/crm/team";
import { isIdentityConfigured } from "@/lib/identity";
import { isSmsConfigured } from "@/lib/sms";

/** Who I am in the sales system, my projects, my team (names only) and what is switched on. */
export async function GET(request: NextRequest) {
  const actor = await crmRequestActor(request);
  if (actor instanceof NextResponse) return actor;
  try {
    const [projects, team, pending] = await Promise.all([
      listProjects(actor),
      actor.kind === "broker" ? Promise.resolve([]) : listSalesTeam(actor.developerId),
      actor.kind === "developer" ? countPendingApprovals(actor.developerId) : Promise.resolve(0),
    ]);
    return NextResponse.json({
      data: {
        kind: actor.kind,
        userId: actor.userId,
        developerId: actor.developerId,
        title: actor.kind === "staff" ? actor.title : null,
        permissions: actor.permissions,
        pendingApprovals: pending,
        projects: projects.map((p) => ({
          id: String(p._id),
          name: p.name,
          status: p.status,
          zone: p.zone ?? "",
          country: p.country ?? "KE",
          location: p.location ?? "",
          brokersMayHold: settingsOf(p).brokersMayHold,
        })),
        team: team
          .filter((m) => m.title === "sales" || m.title === "front_desk" || m.title === "finance")
          .map((m) => ({ id: m.id, name: m.name, title: m.title })),
        switches: { sms: isSmsConfigured(), identity: isIdentityConfigured() },
      },
    });
  } catch (error) {
    return crmErrorResponse(error, "Could not load the sales system");
  }
}
