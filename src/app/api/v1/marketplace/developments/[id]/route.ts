import { isValidObjectId } from "mongoose";
import { NextResponse } from "next/server";
import { publicDevelopment } from "@/lib/development-views";
import { PUBLIC_EDGE_CACHE } from "@/lib/edge-cache";

/** One development's public page (public; buyers are never named). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const data = await publicDevelopment(id);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ data }, { headers: { "Cache-Control": PUBLIC_EDGE_CACHE } });
}
