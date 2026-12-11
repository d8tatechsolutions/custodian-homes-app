import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveTenantIds } from "@/app/api/v1/_helpers";
import { resolveRequestContext } from "@/lib/auth-scope";
import { type Language, preferredLanguage } from "@/lib/i18n";
import { requirePermission } from "@/lib/permissions";

/**
 * Who may download an invoice's or receipt's PDF (INV-9): staff who can read
 * that invoice, or the tenant (or former tenant, now a member) it is for. A
 * draft is never shown to a tenant. Returns the reader's language.
 */
export async function documentReader(
  request: NextRequest,
  invoice: {
    tenantId: string;
    ownerId: string;
    propertyId: string;
    unitId?: string;
    status: string;
  },
): Promise<Language | NextResponse> {
  const ctx = await resolveRequestContext(request);
  if (!ctx.auth || !ctx.user?.isActive)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const language = preferredLanguage(
    (ctx.user as { settings?: { language?: unknown } }).settings?.language,
    request.headers.get("cookie"),
  );
  if (ctx.user.role === "tenant" || ctx.user.role === "member") {
    const own = await resolveTenantIds(String(ctx.user._id));
    if (!own.includes(String(invoice.tenantId)) || invoice.status === "draft") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return language;
  }
  const denied = await requirePermission(request, "invoice:read", { resource: invoice });
  if (denied) return denied;
  return language;
}

export function pdfResponse(bytes: Uint8Array, filename: string): NextResponse {
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename.replace(/[^\w.-]/g, "_")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
