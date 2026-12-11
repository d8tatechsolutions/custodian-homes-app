import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveInvoiceActor } from "@/app/api/v1/_helpers";
import {
  type ContractedRentSource,
  type RentSourceProperty,
  type RentSourceUnit,
  sumContractedRentForPeriod,
  sumOccupiedMonthlyRent,
  sumPotentialMonthlyRent,
} from "@/lib/amounts";
import { type CurrencyCode, currencyOf } from "@/lib/currency";
import { currentPeriod, PERIOD_REGEX, periodRange } from "@/lib/invoicing";
import { connectToDatabase } from "@/lib/mongoose";
import { requirePermission } from "@/lib/permissions";
import { Invoice } from "@/models/Invoice";
import { Lease } from "@/models/Lease";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";

/** Assignment-backed coverage of a staff member, resolved from the session. */
interface StaffScope {
  propertyIds: string[];
  unitIds: string[];
  tenantIds: string[];
}

interface AmountsInvoiceRow {
  amountDue: number;
  amountPaid?: number | null;
  currency?: string;
}

interface PeriodHistoryRow {
  _id: { period: string; currency?: string | null };
  billed: number;
  collected: number;
  open: number;
  count: number;
}

/** The money figures of one currency (client decision 2026-12-11: each apart). */
interface CurrencyFigures {
  potentialMonthlyRent: number;
  occupiedMonthlyRent: number;
  contractedRent: number;
  rentBilled: number;
  rentCollected: number;
  rentOutstanding: number;
}

/** Fold ANDed clauses into a single filter; a lone clause stays unwrapped. */
function allOf(clauses: Record<string, unknown>[]): Record<string, unknown> {
  if (clauses.length === 0) return {};
  if (clauses.length === 1) return clauses[0];
  return { $and: clauses };
}

/** Fold ORed clauses; `null` means the scope matches nothing at all. */
function anyOf(clauses: Record<string, unknown>[]): Record<string, unknown> | null {
  if (clauses.length === 0) return null;
  return clauses.length === 1 ? clauses[0] : { $or: clauses };
}

/**
 * `$or` clauses for collections carrying `propertyId`, `unitId` and `tenantId`
 * (invoices and leases). Empty arrays are omitted so a clause can never match
 * every document.
 */
function documentScopeClauses(scope: StaffScope): Record<string, unknown>[] {
  const clauses: Record<string, unknown>[] = [];
  if (scope.propertyIds.length > 0) {
    clauses.push({ propertyId: { $in: scope.propertyIds } });
  }
  if (scope.unitIds.length > 0) {
    clauses.push({ unitId: { $in: scope.unitIds } });
  }
  if (scope.tenantIds.length > 0) {
    clauses.push({ tenantId: { $in: scope.tenantIds } });
  }
  return clauses;
}

/**
 * Units have no `unitId`/`tenantId` of their own: property-level coverage
 * matches on `propertyId`, while block- and unit-level coverage resolves to
 * unit ids and matches on `_id`.
 */
function unitScopeClauses(scope: StaffScope): Record<string, unknown>[] {
  const clauses: Record<string, unknown>[] = [];
  if (scope.propertyIds.length > 0) {
    clauses.push({ propertyId: { $in: scope.propertyIds } });
  }
  if (scope.unitIds.length > 0) {
    clauses.push({ _id: { $in: scope.unitIds } });
  }
  return clauses;
}

function figuresFor(
  period: string,
  properties: RentSourceProperty[],
  units: RentSourceUnit[],
  invoices: AmountsInvoiceRow[],
  leases: (ContractedRentSource & { currency?: string })[],
): CurrencyFigures {
  return {
    potentialMonthlyRent: sumPotentialMonthlyRent(units, properties),
    occupiedMonthlyRent: sumOccupiedMonthlyRent(units, properties),
    contractedRent: sumContractedRentForPeriod(leases, period, leases[0]?.currency),
    rentBilled: invoices.reduce((sum, inv) => sum + inv.amountDue, 0),
    rentCollected: invoices.reduce(
      (sum, inv) => sum + Math.min(inv.amountDue, inv.amountPaid ?? 0),
      0,
    ),
    rentOutstanding: invoices.reduce(
      (sum, inv) => sum + Math.max(0, inv.amountDue - (inv.amountPaid ?? 0)),
      0,
    ),
  };
}

function buildAmountsResponse({
  period,
  properties = [],
  units = [],
  invoices = [],
  invoiceCount = 0,
  leases = [],
  periodHistory = [],
}: {
  period: string;
  properties?: (RentSourceProperty & { currency?: string })[];
  units?: RentSourceUnit[];
  invoices?: AmountsInvoiceRow[];
  invoiceCount?: number;
  leases?: (ContractedRentSource & { currency?: string })[];
  periodHistory?: PeriodHistoryRow[];
}) {
  // Money is summed per currency; units take their property's currency.
  const propertyCurrency = new Map(
    properties.map((p) => [String(p._id), currencyOf(p.currency)] as const),
  );
  const unitCurrency = (u: RentSourceUnit) => propertyCurrency.get(String(u.propertyId)) ?? "KES";
  const codes = new Set<CurrencyCode>([
    ...propertyCurrency.values(),
    ...invoices.map((i) => currencyOf(i.currency)),
    ...leases.map((l) => currencyOf(l.currency)),
    ...periodHistory.map((r) => currencyOf(r._id.currency)),
  ]);
  const currencies: Partial<Record<CurrencyCode, CurrencyFigures>> = {};
  for (const code of codes) {
    currencies[code] = figuresFor(
      period,
      properties.filter((p) => currencyOf(p.currency) === code),
      units.filter((u) => unitCurrency(u) === code),
      invoices.filter((i) => currencyOf(i.currency) === code),
      leases.filter((l) => currencyOf(l.currency) === code),
    );
  }
  // The main currency (KES when a property bills in it, else the most used)
  // fills the plain fields, so a single-currency portfolio reads exactly as
  // before. Old bills from before a switch don't count while a property does.
  const billing = new Set(propertyCurrency.values());
  const choices = billing.size > 0 ? billing : codes;
  const currency: CurrencyCode = choices.has("KES")
    ? "KES"
    : ([...choices].sort(
        (a, b) =>
          invoices.filter((i) => currencyOf(i.currency) === b).length -
          invoices.filter((i) => currencyOf(i.currency) === a).length,
      )[0] ?? "KES");
  const main = currencies[currency] ?? figuresFor(period, [], [], [], []);
  const openInvoiceCount = invoices.filter(
    (inv) => Math.max(0, inv.amountDue - (inv.amountPaid ?? 0)) > 0,
  ).length;

  // One row per period; money per currency in `totals`.
  const periods = new Map<
    string,
    {
      period: string;
      billed: number;
      collected: number;
      open: number;
      count: number;
      totals: Partial<Record<CurrencyCode, { billed: number; collected: number }>>;
    }
  >();
  for (const row of periodHistory) {
    const code = currencyOf(row._id.currency);
    const entry = periods.get(row._id.period) ?? {
      period: row._id.period,
      billed: 0,
      collected: 0,
      open: 0,
      count: 0,
      totals: {},
    };
    entry.open += row.open;
    entry.count += row.count;
    entry.totals[code] = { billed: row.billed, collected: row.collected };
    if (code === currency) {
      entry.billed = row.billed;
      entry.collected = row.collected;
    }
    periods.set(row._id.period, entry);
  }

  return {
    currency,
    currencies,
    ...main,
    openInvoiceCount,
    period,
    byPeriod: [...periods.values()].sort((a, b) => b.period.localeCompare(a.period)).slice(0, 12),
    unitCount: units.filter((unit) => unit.status === "available" || unit.status === "occupied")
      .length,
    invoiceCount,
    occupiedUnitCount: units.filter((unit) => unit.status === "occupied").length,
  };
}

/**
 * `GET /api/v1/amounts?propertyId=&ownerId=&period=`
 *
 * The single source of truth for staff money figures. Returns the current rent
 * roll (potential/occupied/contracted rent) plus collection totals for an
 * invoice period, and a per-period history so callers never have to sum a
 * paginated invoice list by hand.
 *
 * Potential/occupied rent use unit → floor → block → property rent. Billed,
 * collected and outstanding are scoped to the selected rent period and exclude
 * drafts and void invoices — `collected + outstanding === billed` for every
 * period, so every screen that reads this route reports the same numbers.
 *
 * Scope is derived from the session (same convention as `invoices/route.ts`),
 * never trusted from the query string: admins, caretakers and custodians read
 * only the properties, units and tenants their active assignments cover —
 * property-level assignments include every unit and lease of that property,
 * block/unit-level ones only the units they resolve to. Staff whose assignments
 * resolve to no scope fail closed to a zeroed payload. `ownerId` is honoured
 * for system-admins only.
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const requestedPropertyId = searchParams.get("propertyId");
  const requestedOwnerId = searchParams.get("ownerId");
  const requestedPeriod = searchParams.get("period");
  const period =
    requestedPeriod && PERIOD_REGEX.test(requestedPeriod) ? requestedPeriod : currentPeriod();

  const authError = await requirePermission(request, "invoice:read");
  if (authError instanceof NextResponse) return authError;

  await connectToDatabase();

  const actor = await resolveInvoiceActor(request, "invoice:read");
  if (actor instanceof NextResponse) return actor;

  // ---- Resolve the caller's scope -----------------------------------------
  let ownerScope = "";
  let assignedPropertyIds: string[] | null = null;
  let staffScope: StaffScope | null = null;

  switch (actor.role) {
    case "admin":
    case "caretaker":
    case "custodian":
      staffScope = {
        propertyIds: actor.propertyScopeIds,
        unitIds: actor.assignedUnitIds,
        tenantIds: actor.assignedTenantIds,
      };
      assignedPropertyIds = actor.assignedPropertyIds;
      break;
    case "system-admin":
      ownerScope = requestedOwnerId ?? "";
      break;
    default:
      // Tenants hold `invoice:read-own`, not `invoice:read`; anything else
      // reaching here has no business on a portfolio-wide amount rollup.
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (
    requestedPropertyId &&
    assignedPropertyIds &&
    !assignedPropertyIds.includes(requestedPropertyId)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const documentScope = staffScope ? anyOf(documentScopeClauses(staffScope)) : null;
  // Fail closed: a staff member whose assignments resolve to no property, unit
  // or tenant clause must never reach the queries with a blank filter — that
  // would report the whole platform's financials.
  if (staffScope && !documentScope) {
    return NextResponse.json(buildAmountsResponse({ period }));
  }
  const unitScope = staffScope ? anyOf(unitScopeClauses(staffScope)) : null;

  // ---- Filters are ANDed: a foreign `propertyId` simply matches nothing ----
  const propertyFilter = allOf([
    ...(requestedPropertyId
      ? [{ _id: requestedPropertyId }]
      : assignedPropertyIds
        ? [{ _id: { $in: assignedPropertyIds } }]
        : []),
    ...(ownerScope ? [{ ownerId: ownerScope }] : []),
  ]);

  const unitClauses: Record<string, unknown>[] = [];
  if (requestedPropertyId) unitClauses.push({ propertyId: requestedPropertyId });
  if (unitScope) unitClauses.push(unitScope);
  else if (!requestedPropertyId) {
    if (assignedPropertyIds) unitClauses.push({ propertyId: { $in: assignedPropertyIds } });
    else if (ownerScope) unitClauses.push({ ownerId: ownerScope });
  }
  const unitFilter = allOf(unitClauses);

  const invoiceStatusFilter = { $nin: ["draft", "void"] };
  const invoiceScopeClauses: Record<string, unknown>[] = [];
  if (requestedPropertyId) invoiceScopeClauses.push({ propertyId: requestedPropertyId });
  if (documentScope) invoiceScopeClauses.push(documentScope);
  else if (!requestedPropertyId && assignedPropertyIds) {
    invoiceScopeClauses.push({ propertyId: { $in: assignedPropertyIds } });
  }
  if (ownerScope) invoiceScopeClauses.push({ ownerId: ownerScope });
  const invoiceScopeFilter = allOf(invoiceScopeClauses);

  const invoiceFilter = { ...invoiceScopeFilter, period, status: invoiceStatusFilter };

  const { start: periodStart, end: periodEnd } = periodRange(period);
  const leaseClauses: Record<string, unknown>[] = [];
  if (requestedPropertyId) leaseClauses.push({ propertyId: requestedPropertyId });
  if (documentScope) leaseClauses.push(documentScope);
  else if (!requestedPropertyId && assignedPropertyIds) {
    leaseClauses.push({ propertyId: { $in: assignedPropertyIds } });
  }
  if (ownerScope) leaseClauses.push({ ownerId: ownerScope });
  const leaseFilter = allOf([
    {
      startDate: { $lte: periodEnd },
      $or: [{ endDate: { $exists: false } }, { endDate: null }, { endDate: { $gte: periodStart } }],
    },
    ...leaseClauses,
  ]);

  const [properties, units, invoices, invoiceCount, leases, periodHistory] = await Promise.all([
    Property.find(propertyFilter).select("blocks ownerId price currency layoutRents").lean(),
    Unit.find(unitFilter).lean(),
    Invoice.find(invoiceFilter).lean(),
    Invoice.countDocuments(invoiceFilter),
    Lease.find(leaseFilter).select("rentAmount startDate endDate currency").lean(),
    Invoice.aggregate<PeriodHistoryRow>([
      { $match: { ...invoiceScopeFilter, status: invoiceStatusFilter } },
      {
        $group: {
          _id: { period: "$period", currency: "$currency" },
          billed: { $sum: "$amountDue" },
          collected: {
            $sum: {
              $cond: [
                { $lt: [{ $ifNull: ["$amountPaid", 0] }, "$amountDue"] },
                { $ifNull: ["$amountPaid", 0] },
                "$amountDue",
              ],
            },
          },
          open: {
            $sum: {
              $cond: [
                { $gt: [{ $subtract: ["$amountDue", { $ifNull: ["$amountPaid", 0] }] }, 0] },
                1,
                0,
              ],
            },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { "_id.period": -1 } },
      // 12 months, a row per currency in each.
      { $limit: 12 * 4 },
    ]),
  ]);

  return NextResponse.json(
    buildAmountsResponse({
      period,
      properties,
      units,
      invoices,
      invoiceCount,
      leases,
      periodHistory,
    }),
  );
}
