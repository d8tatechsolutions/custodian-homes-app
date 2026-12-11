import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { isLanguage } from "@/lib/i18n";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { DEFAULT_SETTINGS, settingsUpdate } from "@/lib/schemas";
import { isSmsConfigured } from "@/lib/sms";
import { User } from "@/models/User";

/** Stored values from before a language was dropped read as English. */
function withDefaults(stored: Record<string, unknown> | null | undefined) {
  const settings = { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
  if (!isLanguage(settings.language)) settings.language = "en";
  return settings;
}

export async function GET(request: NextRequest) {
  const authError = await requirePermission(request, "settings:read");
  if (authError) return authError;

  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectToDatabase();

  const user = await User.findById(auth.userId).select("settings").lean();
  return NextResponse.json({
    data: withDefaults(user?.settings),
    // Lets Settings say when SMS can't be sent yet (no Africa's Talking keys).
    meta: { smsAvailable: isSmsConfigured() },
  });
}

export async function PATCH(request: NextRequest) {
  const limit = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limit instanceof NextResponse) return limit;

  const originError = checkSameOrigin(request);
  if (originError) return originError;

  const authError = await requirePermission(request, "settings:write");
  if (authError) return authError;

  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await readJsonBody(request);
  const parsed = settingsUpdate.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid settings payload", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  await connectToDatabase();

  // Dotted-path fields keep the subdocument an insertable/updatable unit.
  const set: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed.data)) {
    set[`settings.${key}`] = value;
  }

  await User.updateOne({ _id: auth.userId }, { $set: set });

  const user = await User.findById(auth.userId).select("settings").lean();
  return NextResponse.json({
    data: withDefaults(user?.settings),
    meta: { smsAvailable: isSmsConfigured() },
  });
}
