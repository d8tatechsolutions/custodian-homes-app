import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSession } from "@/lib/auth-scope";
import { DevelopmentError } from "@/lib/developments";
import { publicErrorMessage } from "@/lib/public-error";

/** The signed-in owner account (developers' routes re-check the account type inside). */
export async function ownerAccountActor(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return auth;
}

export function developmentErrorResponse(error: unknown, fallback: string): NextResponse {
  if (error instanceof DevelopmentError) {
    return NextResponse.json(
      { error: error.message, ...(error.reasons ? { reasons: error.reasons } : {}) },
      { status: error.status },
    );
  }
  return NextResponse.json(
    { error: publicErrorMessage(error, fallback, [DevelopmentError]) },
    { status: 500 },
  );
}

export const firstIssue = (error: { issues: { message: string }[] }) =>
  error.issues[0]?.message ?? "Check the details";

/** Fields a developer sets on a project. */
export const developmentFields = {
  name: z.string().trim().min(3, "Give the project a name").max(150),
  description: z.string().trim().max(5000).optional(),
  location: z.string().trim().max(200).optional(),
  photos: z.array(z.string().trim().max(500)).max(30).optional(),
  expectedCompletion: z.coerce.date().nullable().optional(),
  deposit: z
    .object({
      kind: z.enum(["fixed", "percent"]),
      value: z.coerce.number().min(0).max(1_000_000_000),
    })
    .refine((d) => d.kind === "fixed" || d.value <= 100, "A percentage is at most 100")
    .optional(),
  plan: z
    .object({
      instalments: z.coerce.number().int().min(1).max(120),
      everyMonths: z.coerce.number().int().min(1).max(12),
    })
    .optional(),
};
