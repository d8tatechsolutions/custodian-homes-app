import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { resolveAttributionDispute } from "@/lib/attributions";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import type { Role } from "@/lib/permissions";
import { publicErrorMessage } from "@/lib/public-error";
import { rateLimit } from "@/lib/rate-limit";
import { BrokerProfile } from "@/models/BrokerProfile";
import { CommissionAgreement } from "@/models/CommissionAgreement";
import { User } from "@/models/User";

const disputeInput = z.object({
  reason: z.string().trim().min(1).max(1000),
  newBrokerUserId: z.string().trim().min(1).optional(),
  newAgreementId: z.string().trim().min(1).optional(),
  newSource: z.enum(["broker", "direct", "platform", "admin"]).optional(),
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;
  const auth = await authenticateSession(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!isValidObjectId(id)) {
    return NextResponse.json({ error: "Invalid attribution id" }, { status: 400 });
  }

  await connectToDatabase();
  const user = await User.findById(auth.userId).select("role isActive").lean();
  if (!user?.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "system-admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await readJsonBody(request);
  const parsed = disputeInput.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid dispute payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  // Credit can only move to a verified broker, and only to an agreement that exists for
  // that broker; the page offers only those, and the server checks it too.
  const { newBrokerUserId, newAgreementId } = parsed.data;
  if (newBrokerUserId) {
    const broker = isValidObjectId(newBrokerUserId)
      ? await BrokerProfile.findOne({ userId: newBrokerUserId, status: "verified" })
          .select("_id")
          .lean()
      : null;
    if (!broker) {
      return NextResponse.json({ error: "Pick a verified broker" }, { status: 400 });
    }
  }
  if (newAgreementId) {
    const agreement = isValidObjectId(newAgreementId)
      ? await CommissionAgreement.findById(newAgreementId).select("brokerId").lean<{
          brokerId?: string;
        } | null>()
      : null;
    if (!agreement || (newBrokerUserId && agreement.brokerId !== newBrokerUserId)) {
      return NextResponse.json(
        { error: "That agreement doesn't match the broker" },
        { status: 400 },
      );
    }
  }

  try {
    const result = await resolveAttributionDispute(
      { userId: String(user._id), role: user.role as Role },
      id,
      parsed.data,
    );
    return NextResponse.json({ data: result });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "";
    const message = publicErrorMessage(error, "Failed to resolve dispute");
    const status = raw.includes("not found") ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
