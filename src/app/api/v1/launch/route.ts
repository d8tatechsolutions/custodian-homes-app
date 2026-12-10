import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { durableRateLimit } from "@/lib/durable-rate-limit";
import { isLaunchCountry, LAUNCH_COUNTRIES } from "@/lib/launch-countries";
import { connectToDatabase } from "@/lib/mongoose";
import { COUNTRIES } from "@/lib/phone";
import { checkSameOrigin, rateLimit } from "@/lib/rate-limit";
import { LaunchInterest } from "@/models/LaunchInterest";

/** The two-letter country the hosting network reports for this visitor ("" when unknown). */
function ipCountry(request: NextRequest): string {
  const value = request.headers.get("x-vercel-ip-country") ?? "";
  return /^[A-Z]{2}$/.test(value) ? value : "";
}

/**
 * Where the visitor connects from, only to pick what the sign-up form shows
 * first (decision 2026-12-10): the dial code of their country when we list it,
 * and whether business sign-up is open there. The phone number still decides.
 */
export async function GET(request: NextRequest) {
  const country = ipCountry(request);
  const listed = COUNTRIES.find((c) => c.code === country);
  return NextResponse.json(
    {
      data: {
        country,
        dial: listed?.dial ?? "",
        open: country === "" || isLaunchCountry(country),
        launchCountries: LAUNCH_COUNTRIES.map((c) => c.code),
      },
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

const interestInput = z.object({
  email: z.string().trim().toLowerCase().max(254).email("Enter a valid email"),
  choice: z.enum(["owner", "manager", "developer", "broker"]),
  dial: z
    .string()
    .trim()
    .regex(/^\+\d{1,4}$/)
    .optional(),
});

/** "Notify me": stores the email once per account kind; never reveals whether it was new. */
export async function POST(request: NextRequest) {
  const originError = checkSameOrigin(request);
  if (originError) return originError;
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 5 });
  if (limited instanceof NextResponse) return limited;
  const durable = await durableRateLimit(request, {
    key: "launch-interest",
    windowMs: 60 * 60_000,
    limit: 10,
  });
  if (durable) return durable;

  const parsed = interestInput.safeParse(await readJsonBody(request).catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the details" },
      { status: 400 },
    );
  }
  await connectToDatabase();
  await LaunchInterest.updateOne(
    { email: parsed.data.email, choice: parsed.data.choice },
    {
      $set: { dial: parsed.data.dial ?? "", ipCountry: ipCountry(request) },
      $setOnInsert: { email: parsed.data.email, choice: parsed.data.choice },
    },
    { upsert: true },
  );
  return NextResponse.json({ data: { saved: true } });
}
