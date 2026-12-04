import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import {
  developmentErrorResponse,
  developmentFields,
  firstIssue,
  ownerAccountActor,
} from "@/lib/development-api";
import { developerProjects } from "@/lib/development-views";
import { createDevelopment } from "@/lib/developments";
import { rateLimit } from "@/lib/rate-limit";

/** GET: the developer's projects. POST: a new project on one of their properties. */
export async function GET(request: NextRequest) {
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ data: await developerProjects(auth.userId) });
}

const createInput = z.object({
  propertyId: z.string().refine(isValidObjectId, "Choose a property"),
  ...developmentFields,
});

export async function POST(request: NextRequest) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 10 });
  if (limited instanceof NextResponse) return limited;
  const auth = await ownerAccountActor(request);
  if (auth instanceof NextResponse) return auth;
  const parsed = createInput.safeParse(await readJsonBody(request));
  if (!parsed.success)
    return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 });
  try {
    const { id } = await createDevelopment(auth.userId, parsed.data);
    return NextResponse.json({ data: { id } }, { status: 201 });
  } catch (error) {
    return developmentErrorResponse(error, "Could not create the project");
  }
}
