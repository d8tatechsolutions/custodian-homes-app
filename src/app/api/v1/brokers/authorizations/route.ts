import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { brokerViewScope, scopedBrokerFilter, withPropertyTitles } from "@/lib/broker-view-scope";
import { authorizeBroker, listBrokerAuthorizations } from "@/lib/brokers";
import { BROKER_SCOPE_TYPES, type BrokerAuthStatus } from "@/lib/domain-enums";
import { connectToDatabase } from "@/lib/mongoose";
import { publicErrorMessage } from "@/lib/public-error";
import { User } from "@/models/User";

const authorizeSchema = z.object({
  brokerId: z.string().min(1, "brokerId is required"),
  scopeType: z.enum([...BROKER_SCOPE_TYPES]),
  scopeId: z.string().min(1, "scopeId is required"),
  propertyId: z.string().min(1, "propertyId is required"),
  validTo: z.string().datetime().optional().nullable(),
  notes: z.string().max(2000).optional(),
});

export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectToDatabase();
  const user = await User.findById(auth.userId).select("role isActive").lean();
  if (!user?.isActive) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const brokerIdParam = request.nextUrl.searchParams.get("brokerId");
  const propertyIdParam = request.nextUrl.searchParams.get("propertyId");
  // A plain string from the URL (never an operator object); unknown values match nothing.
  const statusParam = request.nextUrl.searchParams.get("status") as BrokerAuthStatus | null;

  // Scoped to what the actor may see (lib/broker-view-scope); other roles get 403.
  // This list used to return every owner's authorizations to any signed-in account.
  const scope = await brokerViewScope(auth.userId, user.role);
  if (scope.kind === "forbidden") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const query = scopedBrokerFilter(scope, { brokerId: brokerIdParam, propertyId: propertyIdParam });
  if (!query) return NextResponse.json({ authorizations: [] });
  const authorizations = await listBrokerAuthorizations({
    brokerId: query.brokerId as string | undefined,
    propertyId: query.propertyId as string | { $in: string[] } | undefined,
    status: statusParam ?? undefined,
  });

  return NextResponse.json({
    authorizations: await withPropertyTitles(authorizations as Array<{ propertyId?: string }>),
  });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectToDatabase();
  const user = await User.findById(auth.userId).select("role isActive").lean();
  if (!user?.isActive || (user.role !== "admin" && user.role !== "system-admin")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await readJsonBody(request);
    const parsed = authorizeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.format() },
        { status: 400 },
      );
    }

    const created = await authorizeBroker(
      { userId: auth.userId, role: user.role },
      {
        brokerId: parsed.data.brokerId,
        scopeType: parsed.data.scopeType,
        scopeId: parsed.data.scopeId,
        propertyId: parsed.data.propertyId,
        validTo: parsed.data.validTo ? new Date(parsed.data.validTo) : null,
        notes: parsed.data.notes,
      },
    );

    return NextResponse.json({ authorization: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: publicErrorMessage(err, "Failed to grant broker authorization") },
      { status: 400 },
    );
  }
}
