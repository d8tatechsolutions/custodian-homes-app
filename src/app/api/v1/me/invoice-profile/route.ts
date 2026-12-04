import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { connectToDatabase } from "@/lib/mongoose";
import { rateLimit } from "@/lib/rate-limit";
import { isUploadedFileUrl } from "@/lib/upload-rules";
import { User } from "@/models/User";

/**
 * The details printed on PDF invoices and receipts (client decision INV-9):
 * the owner's or property manager's business name, contact details and logo.
 * Owner accounts only (owners, property managers and developers).
 */

async function ownerAccount(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await connectToDatabase();
  const user = (await User.findById(auth.userId)
    .select("_id role isActive invoiceProfile")
    .lean()) as {
    _id: unknown;
    role?: string;
    isActive?: boolean;
    invoiceProfile?: Record<string, string>;
  } | null;
  if (!user?.isActive) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return user;
}

const EMPTY = { businessName: "", address: "", phone: "", email: "", taxPin: "", logoUrl: "" };

export async function GET(request: NextRequest) {
  const user = await ownerAccount(request);
  if (user instanceof NextResponse) return user;
  return NextResponse.json({ data: { ...EMPTY, ...(user.invoiceProfile ?? {}) } });
}

const text = (max: number) => z.string().trim().max(max);
const input = z.object({
  businessName: text(120),
  address: text(300),
  phone: text(40),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email").max(200)]),
  taxPin: text(40),
  logoUrl: z.union([
    z.literal(""),
    z.string().trim().max(500).refine(isUploadedFileUrl, "Upload the logo here"),
  ]),
});

export async function PUT(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 20 });
  if (limited instanceof NextResponse) return limited;
  const user = await ownerAccount(request);
  if (user instanceof NextResponse) return user;
  const parsed = input.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the details" },
      { status: 400 },
    );
  }
  await User.updateOne({ _id: user._id }, { $set: { invoiceProfile: parsed.data } });
  return NextResponse.json({ data: parsed.data });
}
