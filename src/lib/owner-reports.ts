import { formatMoney } from "@/lib/currency";
import { formatDateIn } from "@/lib/i18n/dates";
import { nairobiToday } from "@/lib/maintenance/dates";
import { connectToDatabase } from "@/lib/mongoose";
import { notifyUser } from "@/lib/notifications";
import { type OwnerStatement, ownerStatement, periodRange } from "@/lib/owner-statements";
import { ManagerAppointment, type RentPayee } from "@/models/ManagerAppointment";
import { Notification } from "@/models/Notification";
import { Property } from "@/models/Property";
import { User } from "@/models/User";

/**
 * Statements across several managed properties (approved 2026-12-11):
 * - a property manager's one page for all the owners they work for;
 * - the owner's report, sent once at the start of each month for the last one.
 */

/** Days of the month on which a missed report is still sent. */
const SEND_DAYS = 7;
const MAX_STATEMENTS = 200;
const AT_ONCE = 5;

interface Row {
  _id: unknown;
  propertyId: string;
  ownerId: string;
  managerUserId: string;
  status: string;
  feePercent: number;
  rentTo: RentPayee;
  respondedAt?: Date | null;
  endedAt?: Date | null;
}

export interface ManagerStatementRow {
  appointmentId: string;
  ownerId: string;
  ownerName: string;
  propertyTitle: string;
  statement: OwnerStatement;
}

async function inBatches<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += AT_ONCE) {
    out.push(...(await Promise.all(items.slice(i, i + AT_ONCE).map(work))));
  }
  return out;
}

/** The appointments that were running at some point in the month. */
function duringMonth(period: string): Record<string, unknown> {
  const { from, to } = periodRange(period);
  return {
    status: { $in: ["active", "ended"] },
    $and: [
      { $or: [{ respondedAt: null }, { respondedAt: { $lt: to } }] },
      { $or: [{ endedAt: null }, { endedAt: { $gte: from } }] },
    ],
  };
}

/** Every property this manager ran in the month, with its statement, grouped by owner. */
export async function managerStatements(
  managerUserId: string,
  period: string,
): Promise<ManagerStatementRow[]> {
  await connectToDatabase();
  const rows = (await ManagerAppointment.find({ managerUserId, ...duringMonth(period) })
    .limit(MAX_STATEMENTS)
    .lean()) as Row[];
  const [owners, properties] = await Promise.all([
    User.find({ _id: { $in: [...new Set(rows.map((r) => r.ownerId))] } })
      .select("name")
      .lean() as Promise<{ _id: unknown; name?: string }[]>,
    Property.find({ _id: { $in: [...new Set(rows.map((r) => r.propertyId))] } })
      .select("title")
      .lean() as Promise<{ _id: unknown; title?: string }[]>,
  ]);
  const names = new Map(owners.map((o) => [String(o._id), o.name ?? ""]));
  const titles = new Map(properties.map((p) => [String(p._id), p.title ?? ""]));
  const out = await inBatches(rows, async (row) => ({
    appointmentId: String(row._id),
    ownerId: row.ownerId,
    ownerName: names.get(row.ownerId) ?? "",
    propertyTitle: titles.get(row.propertyId) ?? "",
    statement: await ownerStatement({ ...row, period }),
  }));
  return out.sort(
    (a, b) =>
      a.ownerName.localeCompare(b.ownerName) || a.propertyTitle.localeCompare(b.propertyTitle),
  );
}

/** The month before this one, in East Africa Time: "2026-11". */
export function lastMonth(now: Date): string {
  const [y, m] = nairobiToday(now).split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/**
 * Daily, acting only in the first week of a month: each owner whose property
 * a manager ran last month gets one report of what came in, the fee, the
 * repairs and what was sent on. Sent once: the notice's event id is the owner
 * and the month.
 */
export async function runOwnerReports(
  now: Date = new Date(),
  budgetMs = 30_000,
): Promise<{ sent: number; left: number } | { skipped: string }> {
  if (Number(nairobiToday(now).slice(8, 10)) > SEND_DAYS) {
    return { skipped: "Only in the first week of the month" };
  }
  const started = Date.now();
  const period = lastMonth(now);
  await connectToDatabase();
  const rows = (await ManagerAppointment.find(duringMonth(period))
    .select("propertyId ownerId managerUserId status feePercent rentTo respondedAt endedAt")
    .lean()) as Row[];
  const byOwner = new Map<string, Row[]>();
  for (const row of rows) byOwner.set(row.ownerId, [...(byOwner.get(row.ownerId) ?? []), row]);

  const eventOf = (ownerId: string) => `${ownerId}:${period}`;
  const done = new Set(
    (
      (await Notification.find({
        recipientUserId: { $in: [...byOwner.keys()] },
        dedupeKey: { $in: [...byOwner.keys()].map((id) => `manager:statement:${eventOf(id)}`) },
      })
        .select("recipientUserId")
        .lean()) as { recipientUserId: string }[]
    ).map((n) => n.recipientUserId),
  );
  let sent = 0;
  let left = 0;
  for (const [ownerId, owned] of byOwner) {
    if (done.has(ownerId)) continue;
    if (Date.now() - started > budgetMs) {
      left += 1;
      continue;
    }
    if (await sendReport(ownerId, owned, period, eventOf(ownerId))) sent += 1;
  }
  return { sent, left };
}

async function sendReport(
  ownerId: string,
  rows: Row[],
  period: string,
  eventId: string,
): Promise<boolean> {
  const properties = (await Property.find({ _id: { $in: rows.map((r) => r.propertyId) } })
    .select("title")
    .lean()) as { _id: unknown; title?: string }[];
  const titles = new Map(properties.map((p) => [String(p._id), p.title ?? ""]));
  const statements = await inBatches(rows, async (row) => ({
    title: titles.get(row.propertyId) ?? "",
    statement: await ownerStatement({ ...row, period }),
  }));
  const owner = (await User.findById(ownerId).select("settings.language").lean()) as {
    settings?: { language?: string };
  } | null;
  const saved = owner?.settings?.language;
  const language = saved === "sw" || saved === "so" ? saved : "en";
  const words = (
    t: (text: string, vars?: Record<string, string | number>) => string,
    lang: "en" | "sw" | "so",
  ) => {
    const month = formatDateIn(lang, new Date(`${period}-01T00:00:00Z`), {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    const lines = statements.map(({ title, statement: s }) => {
      const vars = {
        property: title || t("A property"),
        collected: formatMoney(s.collected, s.currency),
        billed: formatMoney(s.billed, s.currency),
        fee: formatMoney(s.fee, s.currency),
        repairs: formatMoney(s.repairs, s.currency),
        due: formatMoney(s.rentTo === "manager" ? s.dueToOwner : s.feeDueToManager, s.currency),
      };
      return t(
        s.rentTo === "manager"
          ? "{property}: {collected} collected of {billed}. Fee {fee}, repairs {repairs}. Still to be sent to you: {due}."
          : "{property}: {collected} collected of {billed}. Fee {fee}, repairs {repairs}. Fee to pay your manager: {due}.",
        vars,
      );
    });
    return {
      title: t("Your report for {month}", { month }),
      body: lines.join("\n"),
    };
  };
  const plain = (text: string, vars?: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (whole, key) => String(vars?.[key] ?? whole));
  return notifyUser(ownerId, {
    type: "manager:statement",
    ...words(plain, "en"),
    localize: (t) => words(t, language),
    link: "/dashboard/admin/management",
    channels: ["in-app", "email"],
    data: { eventId },
  });
}
