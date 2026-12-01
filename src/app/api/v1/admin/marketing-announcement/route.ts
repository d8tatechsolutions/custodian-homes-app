import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { recordAudit } from "@/lib/audit-records";
import { authenticateSession } from "@/lib/auth-scope";
import { sendMarketingAnnouncement } from "@/lib/marketing-digest";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";
import { User } from "@/models/User";

const input = z
  .object({
    subject: z.string().trim().min(3).max(120),
    message: z.string().trim().min(10).max(5000),
  })
  .strict();

/** GET: how many people would receive it. POST: send. System admins only. */
async function systemAdmin(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "system-admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return auth;
}

export async function GET(request: NextRequest) {
  const actor = await systemAdmin(request);
  if (actor instanceof NextResponse) return actor;
  await connectToDatabase();
  const audience = await User.countDocuments({
    "settings.marketingEmails": true,
    isActive: true,
    isVerified: true,
    email: { $exists: true, $nin: [null, ""] },
  });
  return NextResponse.json({ data: { audience } });
}

export async function POST(request: NextRequest) {
  // Mass email: a few per hour at most.
  const limited = await rateLimit(request, { windowMs: 60 * 60_000, limit: 3 });
  if (limited instanceof NextResponse) return limited;
  const actor = await systemAdmin(request);
  if (actor instanceof NextResponse) return actor;

  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "A subject (3–120 characters) and a message (10–5,000) are needed" },
      { status: 400 },
    );
  }
  await connectToDatabase();
  const result = await sendMarketingAnnouncement(parsed.data);
  await recordAudit({
    actor: { userId: actor.userId, role: actor.role },
    entityType: "user",
    entityId: actor.userId,
    action: "marketing.announcement-sent",
    after: { subject: parsed.data.subject, sent: result.sent },
  });
  return NextResponse.json({ data: result });
}
