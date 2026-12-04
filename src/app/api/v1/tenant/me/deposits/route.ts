import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveTenantActor, resolveTenantIds } from "@/app/api/v1/_helpers";
import { depositsFor } from "@/lib/deposits";

/** The signed-in tenant's (or former tenant's) deposits and any deductions. */
export async function GET(request: NextRequest) {
  const userId = await resolveTenantActor(request);
  if (userId instanceof NextResponse) return userId;
  const tenantIds = await resolveTenantIds(userId);
  if (tenantIds.length === 0) return NextResponse.json({ data: [] });
  return NextResponse.json({ data: await depositsFor(tenantIds) });
}
