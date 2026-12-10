/**
 * Pure money rules for development sales (CRM phase 4). No database here.
 */

const MONEY = (value: number) => Math.round(value * 100) / 100;
const DAY_MS = 86_400_000;

export interface Instalment {
  number: number;
  label?: string;
  dueDate: Date;
  amount: number;
  paidAmount: number;
}

/** What is still owed on a plan. */
export function owedOn(instalments: Instalment[]): number {
  return MONEY(instalments.reduce((sum, i) => sum + Math.max(0, i.amount - i.paidAmount), 0));
}

/** A payment goes to the oldest open instalments first (by due date, then number). */
export function allocatePayment(
  instalments: Instalment[],
  amount: number,
): { number: number; amount: number }[] {
  let left = MONEY(amount);
  const open = [...instalments]
    .filter((i) => i.amount - i.paidAmount > 0.009)
    .sort(
      (a, b) =>
        new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime() || a.number - b.number,
    );
  const out: { number: number; amount: number }[] = [];
  for (const row of open) {
    if (left <= 0.009) break;
    const take = MONEY(Math.min(left, row.amount - row.paidAmount));
    out.push({ number: row.number, amount: take });
    left = MONEY(left - take);
  }
  if (left > 0.009) throw new RangeError("more than owed");
  return out;
}

/**
 * A credit note lowers what is owed: from the last unpaid instalment backwards
 * (amounts already paid never change).
 */
export function applyCredit(instalments: Instalment[], amount: number): Instalment[] {
  if (amount - owedOn(instalments) > 0.009) throw new RangeError("more than owed");
  let left = MONEY(amount);
  const rows = instalments.map((i) => ({ ...i }));
  const order = [...rows].sort(
    (a, b) => new Date(b.dueDate).getTime() - new Date(a.dueDate).getTime() || b.number - a.number,
  );
  for (const row of order) {
    if (left <= 0.009) break;
    const open = MONEY(row.amount - row.paidAmount);
    if (open <= 0) continue;
    const take = MONEY(Math.min(open, left));
    row.amount = MONEY(row.amount - take);
    left = MONEY(left - take);
  }
  return rows;
}

export interface AgingBuckets {
  current: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  d90plus: number;
  total: number;
}

/** Overdue amounts by how late they are (arrears aging). */
export function agingOf(instalments: Instalment[], now: Date): AgingBuckets {
  const out: AgingBuckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0, total: 0 };
  for (const i of instalments) {
    const left = MONEY(i.amount - i.paidAmount);
    if (left <= 0.009) continue;
    const late = Math.floor((now.getTime() - new Date(i.dueDate).getTime()) / DAY_MS);
    if (late <= 0) out.current = MONEY(out.current + left);
    else if (late <= 30) out.d1_30 = MONEY(out.d1_30 + left);
    else if (late <= 60) out.d31_60 = MONEY(out.d31_60 + left);
    else if (late <= 90) out.d61_90 = MONEY(out.d61_90 + left);
    else out.d90plus = MONEY(out.d90plus + left);
    if (late > 0) out.total = MONEY(out.total + left);
  }
  return out;
}

/** "2026-12" for a date (EAT is UTC+3; months are counted in Nairobi time). */
export function monthKey(date: Date): string {
  const eat = new Date(new Date(date).getTime() + 3 * 3_600_000);
  return `${eat.getUTCFullYear()}-${String(eat.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Cashflow by month: what was received, and what is due (expected). */
export function cashflow(
  receipts: { amount: number; paidOn: Date }[],
  instalments: Instalment[],
  months: string[],
): { month: string; received: number; expected: number }[] {
  const received = new Map<string, number>();
  for (const r of receipts) {
    const key = monthKey(r.paidOn);
    received.set(key, MONEY((received.get(key) ?? 0) + r.amount));
  }
  const expected = new Map<string, number>();
  for (const i of instalments) {
    const key = monthKey(i.dueDate);
    expected.set(key, MONEY((expected.get(key) ?? 0) + Math.max(0, i.amount - i.paidAmount)));
  }
  return months.map((month) => ({
    month,
    received: received.get(month) ?? 0,
    expected: expected.get(month) ?? 0,
  }));
}

/** The months from `from` for `count` months, as "YYYY-MM". */
export function monthsFrom(from: Date, count: number): string[] {
  const [y, m] = monthKey(from).split("-").map(Number);
  const out: string[] = [];
  for (let n = 0; n < count; n += 1) {
    const total = y * 12 + (m - 1) + n;
    out.push(`${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`);
  }
  return out;
}

/** The late penalty on an overdue instalment, once past the grace days. */
export function latePenalty(
  instalment: Instalment,
  rule: { enabled: boolean; percent: number; graceDays: number },
  now: Date,
): number {
  if (!rule.enabled || !(rule.percent > 0)) return 0;
  const left = MONEY(instalment.amount - instalment.paidAmount);
  if (left <= 0.009) return 0;
  const late = Math.floor((now.getTime() - new Date(instalment.dueDate).getTime()) / DAY_MS);
  if (late <= rule.graceDays) return 0;
  return MONEY((left * rule.percent) / 100);
}

export function receiptNumber(
  kind: "receipt" | "credit_note" | "debit_note" | "refund",
  value: number,
) {
  const prefix = { receipt: "RCT", credit_note: "CRN", debit_note: "DBN", refund: "RFD" }[kind];
  return `${prefix}-${String(value).padStart(6, "0")}`;
}

/** One CSV line, quoted for Excel (and safe from formula injection). */
export function csvLine(cells: (string | number | null | undefined)[]): string {
  return cells
    .map((cell) => {
      let text = cell === null || cell === undefined ? "" : String(cell);
      if (/^[=+\-@\t\r]/.test(text) && typeof cell !== "number") text = `'${text}`;
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    })
    .join(",");
}

// ------------------------------------------------------------------ M-Pesa statement matching

export interface StatementLine {
  reference: string;
  paidOn: Date;
  amount: number;
  phone: string;
  name: string;
  account: string;
}

const MPESA_HEADERS: Record<string, keyof StatementLine> = {
  "receipt no.": "reference",
  "receipt no": "reference",
  receipt: "reference",
  "transaction id": "reference",
  reference: "reference",
  "completion time": "paidOn",
  date: "paidOn",
  "transaction date": "paidOn",
  "paid in": "amount",
  amount: "amount",
  credit: "amount",
  phone: "phone",
  msisdn: "phone",
  "other party info": "name",
  name: "name",
  "account no.": "account",
  "account no": "account",
  account: "account",
  "a/c no.": "account",
  "bill ref number": "account",
};

/** Reads a statement exported from M-Pesa (or a bank) into payment lines; money out is skipped. */
export function readStatement(rows: unknown[][]): StatementLine[] {
  const headIndex = rows.findIndex((row) =>
    row.some(
      (cell) =>
        MPESA_HEADERS[
          String(cell ?? "")
            .trim()
            .toLowerCase()
        ] === "reference",
    ),
  );
  if (headIndex < 0) return [];
  const columns = rows[headIndex].map(
    (c) =>
      MPESA_HEADERS[
        String(c ?? "")
          .trim()
          .toLowerCase()
      ],
  );
  const out: StatementLine[] = [];
  for (const row of rows.slice(headIndex + 1)) {
    const line: StatementLine = {
      reference: "",
      paidOn: new Date(Number.NaN),
      amount: 0,
      phone: "",
      name: "",
      account: "",
    };
    columns.forEach((key, i) => {
      if (!key) return;
      const value = String(row[i] ?? "").trim();
      if (key === "amount") line.amount = Number(value.replace(/[^\d.]/g, "")) || 0;
      else if (key === "paidOn") line.paidOn = new Date(value);
      else line[key] = value.slice(0, 150);
    });
    // "Other party info" is often "2547XXXXXXXX - NAME".
    if (!line.phone && /^\+?\d{9,15}\s*-/.test(line.name)) {
      const [phone, ...rest] = line.name.split("-");
      line.phone = phone.trim();
      line.name = rest.join("-").trim();
    }
    if (line.reference && line.amount > 0 && !Number.isNaN(line.paidOn.getTime())) out.push(line);
  }
  return out;
}
