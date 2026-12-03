import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { writeAuditEvent } from "@/lib/audit";
import { authenticateSession } from "@/lib/auth-scope";
import { publicErrorMessage } from "@/lib/public-error";
import { rateLimit } from "@/lib/rate-limit";
import { DOCUMENT_KINDS } from "@/lib/verification";
import { getVerification, saveVerification, VerificationError } from "@/lib/verification-service";

async function ownerAccount(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return auth;
}

function errorResponse(error: unknown) {
  if (error instanceof VerificationError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return NextResponse.json(
    { error: publicErrorMessage(error, "Could not save your documents", [VerificationError]) },
    { status: 500 },
  );
}

/** The signed-in owner account's verification (decision 2026-12-03). */
export async function GET(request: NextRequest) {
  const auth = await ownerAccount(request);
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json({ data: await getVerification(auth.userId) });
  } catch (error) {
    return errorResponse(error);
  }
}

const saveInput = z.object({
  legalName: z.string().trim().max(150),
  registrationNumber: z.string().trim().max(60).optional(),
  earbNumber: z.string().trim().max(60).optional(),
  documents: z
    .array(
      z.object({
        kind: z.enum(DOCUMENT_KINDS),
        url: z.string().trim().max(500),
        name: z.string().trim().max(200).optional(),
      }),
    )
    .max(10),
  submit: z.boolean().default(false),
});

export async function PUT(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const auth = await ownerAccount(request);
  if (auth instanceof NextResponse) return auth;
  const parsed = saveInput.safeParse(await readJsonBody(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the details" },
      { status: 400 },
    );
  }
  try {
    const data = await saveVerification(auth.userId, parsed.data);
    if (parsed.data.submit) {
      await writeAuditEvent({
        actor: { userId: auth.userId, role: auth.role },
        action: "verification.submitted",
        entityType: "user",
        entityId: auth.userId,
        after: { documents: parsed.data.documents.map((d) => d.kind) },
        request: {
          ip: request.headers.get("x-forwarded-for"),
          userAgent: request.headers.get("user-agent"),
        },
      }).catch(() => undefined);
    }
    return NextResponse.json({ data });
  } catch (error) {
    return errorResponse(error);
  }
}
