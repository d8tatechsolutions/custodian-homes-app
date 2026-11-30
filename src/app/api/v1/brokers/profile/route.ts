import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { getBrokerProfile, upsertBrokerProfile } from "@/lib/brokers";
import { publicErrorMessage } from "@/lib/public-error";

const profileSchema = z.object({
  agencyName: z.string().optional(),
  licenseNumber: z.string().optional(),
  phone: z.string().min(1, "Phone is required"),
  email: z.string().email("Valid email is required"),
  counties: z.array(z.string()).optional(),
  specialties: z.array(z.string()).optional(),
  payoutMethod: z
    .object({
      payoutType: z.enum(["mpesa", "bank", "none"]),
      accountName: z.string().optional(),
      accountNumber: z.string().optional(),
      bankName: z.string().optional(),
    })
    .optional(),
});

export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const profile = await getBrokerProfile(auth.userId);
  // A broker who hasn't registered yet has no profile: a normal state, not an error.
  if (!profile) {
    return NextResponse.json({ profile: null });
  }

  return NextResponse.json({ profile });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await readJsonBody(request);
    const parsed = profileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.format() },
        { status: 400 },
      );
    }

    const profile = await upsertBrokerProfile(auth.userId, parsed.data);
    return NextResponse.json({ profile }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: publicErrorMessage(err, "Failed to update profile") },
      { status: 500 },
    );
  }
}

export const PATCH = POST;
