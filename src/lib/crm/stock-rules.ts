/**
 * Pure rules for units for sale and payment plans (CRM, decision 2026-12-10).
 * No database here, so every rule is tested on its own.
 */

export type SaleState =
  | "available"
  | "held"
  | "reserved"
  | "sold"
  | "blocked"
  | "withheld"
  | "allocated";

/** Words shown for each state: "reserved" is called Booked on screens. */
export const SALE_STATE_LABELS: Record<SaleState, string> = {
  available: "Available",
  held: "Held",
  reserved: "Booked",
  sold: "Sold",
  blocked: "Blocked",
  withheld: "Withheld",
  allocated: "Allocated",
};

export const ALLOCATION_BUCKETS = ["landowner", "partner", "bulk_buyer"] as const;
export type AllocationBucket = (typeof ALLOCATION_BUCKETS)[number];
export const ALLOCATION_LABELS: Record<AllocationBucket, string> = {
  landowner: "Landowner",
  partner: "Partner",
  bulk_buyer: "Bulk buyer",
};

const MONEY = (value: number) => Math.round(value * 100) / 100;
const DAY_MS = 86_400_000;

/** A hold that ran out is available again, without any job (decision: expire by time). */
export function effectiveState(
  unit: { saleStatus: string; hold?: { until?: Date | string | null } | null },
  now: Date,
): SaleState {
  if (unit.saleStatus === "held") {
    const until = unit.hold?.until ? new Date(unit.hold.until).getTime() : 0;
    return until > now.getTime() ? "held" : "available";
  }
  return (unit.saleStatus as SaleState) ?? "available";
}

/** The database filter for "this unit can be taken now" (free, or a hold that ran out). */
export function takeableFilter(now: Date) {
  return {
    $or: [{ saleStatus: "available" }, { saleStatus: "held", "hold.until": { $lte: now } }],
  };
}

export interface GridTotals {
  total: number;
  available: number;
  held: number;
  booked: number;
  sold: number;
  offSale: number;
  allocated: number;
}

/** Totals counted from the units themselves (never typed in). */
export function countStates(states: SaleState[]): GridTotals {
  const totals: GridTotals = {
    total: states.length,
    available: 0,
    held: 0,
    booked: 0,
    sold: 0,
    offSale: 0,
    allocated: 0,
  };
  for (const state of states) {
    if (state === "available") totals.available += 1;
    else if (state === "held") totals.held += 1;
    else if (state === "reserved") totals.booked += 1;
    else if (state === "sold") totals.sold += 1;
    else if (state === "allocated") totals.allocated += 1;
    else totals.offSale += 1;
  }
  return totals;
}

/** Typology table: per unit type, how many are in each state, and the price range. */
export function typologyTable(
  rows: { type: string; beds?: number; state: SaleState; price: number }[],
): ({ type: string; beds: number; minPrice: number; maxPrice: number } & GridTotals)[] {
  // A unit with no layout label is grouped by its bedroom count; the screen names it.
  const groups = new Map<
    string,
    { type: string; beds: number; states: SaleState[]; prices: number[] }
  >();
  for (const row of rows) {
    const beds = row.type ? 0 : (row.beds ?? 0);
    const key = `${row.type}|${beds}`;
    const group = groups.get(key) ?? { type: row.type, beds, states: [], prices: [] };
    group.states.push(row.state);
    if (row.price > 0) group.prices.push(row.price);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((g) => ({
      type: g.type,
      beds: g.beds,
      minPrice: g.prices.length ? Math.min(...g.prices) : 0,
      maxPrice: g.prices.length ? Math.max(...g.prices) : 0,
      ...countStates(g.states),
    }))
    .sort((a, b) => a.type.localeCompare(b.type) || a.beds - b.beds);
}

export function discountedPrice(listPrice: number, discountPercent: number): number {
  const pct = Math.min(100, Math.max(0, discountPercent));
  return MONEY(listPrice * (1 - pct / 100));
}

// ------------------------------------------------------------------ payment plans

export const PLAN_TYPES = ["instalments", "stages", "cash", "bank"] as const;
export type PlanType = (typeof PLAN_TYPES)[number];
export const PLAN_LABELS: Record<PlanType, string> = {
  instalments: "Deposit and monthly instalments",
  stages: "By construction stage",
  cash: "Cash",
  bank: "Mortgage or bank finance",
};

export interface PlanInput {
  price: number;
  deposit: { kind: "fixed" | "percent"; value: number };
  planType: PlanType;
  /** instalments */
  instalments?: number;
  everyMonths?: number;
  /** stages: shares of the balance after the deposit, in order. */
  stages?: { label: string; percent: number; dueDate?: Date | null }[];
  /** cash and bank: days after booking the balance is due. */
  balanceDays?: number;
}

export interface PlannedInstalment {
  number: number;
  label: string;
  dueDate: Date;
  amount: number;
  paidAmount: number;
  payments: never[];
}

export class PlanError extends Error {}

/** The deposit first (number 0), then the balance by the chosen plan; it adds up exactly. */
export function buildPlan(input: PlanInput, start: Date): PlannedInstalment[] {
  const price = MONEY(input.price);
  if (!(price > 0)) throw new PlanError("Enter a price");
  const deposit = MONEY(
    Math.min(
      price,
      input.deposit.kind === "fixed" ? input.deposit.value : (price * input.deposit.value) / 100,
    ),
  );
  const rows: PlannedInstalment[] = [
    { number: 0, label: "Deposit", dueDate: start, amount: deposit, paidAmount: 0, payments: [] },
  ];
  const rest = MONEY(price - deposit);
  if (rest <= 0) return rows;

  const after = (days: number) => new Date(start.getTime() + days * DAY_MS);

  if (input.planType === "cash" || input.planType === "bank") {
    rows.push({
      number: 1,
      label: input.planType === "bank" ? "Finance balance" : "Balance",
      dueDate: after(Math.max(1, input.balanceDays ?? (input.planType === "bank" ? 90 : 30))),
      amount: rest,
      paidAmount: 0,
      payments: [],
    });
    return rows;
  }

  if (input.planType === "stages") {
    const stages = input.stages ?? [];
    if (stages.length === 0) throw new PlanError("Add the construction stages");
    const total = stages.reduce((sum, s) => sum + s.percent, 0);
    if (Math.abs(total - 100) > 0.001) throw new PlanError("The stages must add up to 100%");
    let given = 0;
    stages.forEach((stage, i) => {
      const last = i === stages.length - 1;
      const amount = last ? MONEY(rest - given) : MONEY((rest * stage.percent) / 100);
      given = MONEY(given + amount);
      rows.push({
        number: i + 1,
        label: stage.label,
        // A stage without a date is due when the developer reports it reached.
        dueDate: stage.dueDate ?? after(365 * 5),
        amount,
        paidAmount: 0,
        payments: [],
      });
    });
    return rows;
  }

  const count = Math.max(1, Math.floor(input.instalments ?? 12));
  const every = Math.max(1, Math.floor(input.everyMonths ?? 1));
  const each = Math.floor((rest / count) * 100) / 100;
  for (let n = 1; n <= count; n += 1) {
    const due = new Date(start);
    due.setUTCMonth(due.getUTCMonth() + n * every);
    rows.push({
      number: n,
      label: "",
      dueDate: due,
      amount: n === count ? MONEY(rest - each * (count - 1)) : each,
      paidAmount: 0,
      payments: [],
    });
  }
  return rows;
}

/**
 * A revised schedule (developer approves; old one kept as history): amounts
 * already paid stay where they are; what is still owed is spread over the new
 * rows, which must add up to exactly that.
 */
export function reviseSchedule(
  current: { number: number; dueDate: Date; amount: number; paidAmount: number; label?: string }[],
  next: { dueDate: Date; amount: number; label?: string }[],
): { number: number; label: string; dueDate: Date; amount: number; paidAmount: number }[] {
  const owed = MONEY(current.reduce((s, i) => s + Math.max(0, i.amount - i.paidAmount), 0));
  const planned = MONEY(next.reduce((s, i) => s + i.amount, 0));
  if (Math.abs(owed - planned) > 0.009) {
    throw new PlanError("The new schedule must add up to what is still owed");
  }
  if (next.some((row) => !(row.amount > 0))) throw new PlanError("Every payment needs an amount");
  // Paid parts stay as they were (closed at what was paid).
  const kept = current
    .filter((i) => i.paidAmount > 0)
    .map((i) => ({
      number: i.number,
      label: i.label ?? "",
      dueDate: i.dueDate,
      amount: MONEY(i.paidAmount),
      paidAmount: MONEY(i.paidAmount),
    }));
  let number = kept.reduce((max, i) => Math.max(max, i.number), -1) + 1;
  const added = [...next]
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
    .map((row) => ({
      number: number++,
      label: row.label ?? "",
      dueDate: new Date(row.dueDate),
      amount: MONEY(row.amount),
      paidAmount: 0,
    }));
  return [...kept, ...added];
}

/** How much of the price is paid, as a percentage (for commission steps). */
export function paidPercent(price: number, paid: number): number {
  if (!(price > 0)) return 0;
  return Math.min(100, Math.round((paid / price) * 10_000) / 100);
}
