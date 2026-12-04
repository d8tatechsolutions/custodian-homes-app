import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveDashboardActor } from "@/app/api/v1/_helpers";
import { paymentsToReview } from "@/lib/invoice-payments";
import { requirePermission } from "@/lib/permissions";

/** Payments to review in the caller's scope: cash to confirm, online amounts that did not match. */
export async function GET(request: NextRequest) {
  const gate = await requirePermission(request, "invoice:mark-paid");
  if (gate) return gate;
  const actor = await resolveDashboardActor(request, "invoice:mark-paid");
  if (actor instanceof NextResponse) return actor;
  if (actor.role === "caretaker") return NextResponse.json({ data: [] });
  const scope =
    actor.role === "system-admin"
      ? null
      : {
          propertyIds: actor.propertyScopeIds,
          ownerIds: actor.role === "admin" ? [actor.userId] : [],
        };
  if (!scope) return NextResponse.json({ data: [] });
  return NextResponse.json({ data: await paymentsToReview(scope) });
}
