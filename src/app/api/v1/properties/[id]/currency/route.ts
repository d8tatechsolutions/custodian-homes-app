import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/app/api/v1/_helpers";
import { authenticateSession } from "@/lib/auth-scope";
import { CURRENCY_CODES, currencyOf } from "@/lib/currency";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import {
  allowedCurrencies,
  CurrencyChangeError,
  changePropertyCurrency,
  quoteCurrencyChange,
} from "@/lib/property-currency";
import { publicErrorMessage } from "@/lib/public-error";
import { rateLimit } from "@/lib/rate-limit";
import { Property } from "@/models/Property";
import { User } from "@/models/User";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** Money rules: the owner or the property manager (and the platform admin) only. */
async function load(request: NextRequest, id: string) {
  if (!isValidObjectId(id))
    return NextResponse.json({ error: "Property not found" }, { status: 404 });
  const gate = await requirePermission(request, "invoice:manage");
  if (gate) return gate;
  await connectToDatabase();
  const property = (await Property.findById(id).select("ownerId country currency").lean()) as {
    ownerId: string;
    country?: string;
    currency?: string;
  } | null;
  if (!property) return NextResponse.json({ error: "Property not found" }, { status: 404 });
  const scoped = await requirePermission(request, "invoice:manage", {
    resource: { ownerId: property.ownerId, propertyId: id },
  });
  if (scoped) return scoped;
  const auth = await authenticateSession(request);
  const user = (await User.findById(auth?.userId).select("role").lean()) as {
    role?: string;
  } | null;
  if (user?.role !== "admin" && user?.role !== "system-admin") {
    return NextResponse.json(
      { error: "Only the owner or the property manager can change the currency" },
      { status: 403 },
    );
  }
  return { property, actor: { userId: String(auth?.userId), role: user.role } };
}

function fail(error: unknown) {
  if (error instanceof CurrencyChangeError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return NextResponse.json(
    { error: publicErrorMessage(error, "Could not change the currency", [CurrencyChangeError]) },
    { status: 500 },
  );
}

const toInput = z.enum(CURRENCY_CODES, { message: "Choose a currency from the list" });

/** The current currency, the choices, and (with `?to=`) the rate a change would use. */
export async function GET(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params;
  const loaded = await load(request, id);
  if (loaded instanceof NextResponse) return loaded;
  const current = currencyOf(loaded.property.currency);
  const data: Record<string, unknown> = {
    currency: current,
    choices: allowedCurrencies(loaded.property),
  };
  const to = request.nextUrl.searchParams.get("to");
  if (to) {
    const parsed = toInput.safeParse(to);
    if (!parsed.success)
      return NextResponse.json({ error: "Choose a currency from the list" }, { status: 400 });
    try {
      data.quote = await quoteCurrencyChange(loaded.property, parsed.data);
    } catch (error) {
      return fail(error);
    }
  }
  return NextResponse.json({ data });
}

const changeInput = z.object({ to: toInput, confirmedRate: z.coerce.number().positive() });

/** Switches the currency at the rate the person confirmed (see lib/property-currency). */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const limited = await rateLimit(request, { windowMs: 60_000, limit: 5 });
  if (limited instanceof NextResponse) return limited;
  const { id } = await ctx.params;
  const loaded = await load(request, id);
  if (loaded instanceof NextResponse) return loaded;
  const parsed = changeInput.safeParse(await readJsonBody(request).catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the details" },
      { status: 400 },
    );
  }
  try {
    const result = await changePropertyCurrency({
      propertyId: id,
      to: parsed.data.to,
      confirmedRate: parsed.data.confirmedRate,
      actor: loaded.actor,
    });
    return NextResponse.json({ data: result });
  } catch (error) {
    return fail(error);
  }
}
