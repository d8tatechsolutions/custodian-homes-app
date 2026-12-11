import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateSession } from "@/lib/auth-scope";
import { IdentityError, myIdentity, startAccountCheck } from "@/lib/identity";
import { publicErrorMessage } from "@/lib/public-error";
import { rateLimit } from "@/lib/rate-limit";

/** The signed-in person's identity check (status and document type only; never the number). */
export async function GET(request: NextRequest) {
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(
    { data: await myIdentity(auth.userId) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

/** Starts a check with Didit and returns the page to open. */
export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60 * 60_000, limit: 5 });
  if (limited instanceof NextResponse) return limited;
  const auth = await authenticateSession(request);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({
      data: await startAccountCheck({
        userId: auth.userId,
        returnPath: "/identity/done",
        fromCountry: request.headers.get("x-vercel-ip-country") ?? "",
      }),
    });
  } catch (error) {
    if (error instanceof IdentityError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[identity]", error);
    return NextResponse.json(
      {
        error: publicErrorMessage(error, "The identity check could not start. Try again later.", [
          IdentityError,
        ]),
      },
      { status: 500 },
    );
  }
}
