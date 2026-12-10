import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { COUNTRIES } from "@/lib/phone";

/** The two-letter country the hosting network reports for this visitor ("" when unknown). */
function ipCountry(request: NextRequest): string {
  const value = request.headers.get("x-vercel-ip-country") ?? "";
  return /^[A-Z]{2}$/.test(value) ? value : "";
}

/**
 * Where the visitor connects from, only to pick the dial code the sign-up form
 * shows first (decision 2026-12-10). Sign-up is open in every listed country;
 * the phone number someone enters still decides.
 */
export async function GET(request: NextRequest) {
  const country = ipCountry(request);
  const listed = COUNTRIES.find((c) => c.code === country);
  return NextResponse.json(
    { data: { country, dial: listed?.dial ?? "" } },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
