import { getAppUrl } from "@/lib/brand";
import { escapeHtml } from "@/lib/email";
import { isBrokerBidsEnabled } from "@/lib/feature-flags";
import { languageOfTranslator } from "@/lib/i18n";
import { formatDateIn } from "@/lib/i18n/dates";
import { plainText, type Translate } from "@/lib/i18n/plain";
import { notifyUser } from "@/lib/notifications";
import { roleRoute } from "@/lib/role-routes";
import { brokersForUnits } from "@/lib/unit-broker";
import {
  isBookableStart,
  isReserved,
  localDate,
  RESERVATION_DAYS,
  slotsOn,
  VISIT_MAX_UPCOMING,
  VISIT_MINUTES,
  type VisitHours,
  visitHoursOf,
} from "@/lib/visits";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { Property } from "@/models/Property";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";
import { Visit } from "@/models/Visit";

export class VisitError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = "VisitError";
  }
}

const STAFF_ROLES = ["caretaker", "custodian"] as const;

/**
 * Who may host a visit, in order (decision 2026-12-02, same as tasks): the
 * property's caretakers/agents, else its custodians, else the owner. Only live
 * assignments of active accounts count.
 */
export async function hostCandidates(
  propertyId: string,
  ownerId: string,
  now = new Date(),
): Promise<string[]> {
  const rows = (await ManagementAssignment.find({
    propertyId,
    accessRole: { $in: [...STAFF_ROLES] },
    status: "active",
  })
    .select("principalUserId accessRole startsAt endsAt createdAt")
    .sort({ createdAt: 1 })
    .lean()) as {
    principalUserId: string;
    accessRole: string;
    startsAt?: Date | null;
    endsAt?: Date | null;
  }[];
  const live = rows.filter(
    (r) =>
      r.principalUserId !== ownerId &&
      (!r.startsAt || new Date(r.startsAt) <= now) &&
      (!r.endsAt || new Date(r.endsAt) > now),
  );
  const ids = [...new Set(live.map((r) => r.principalUserId))];
  const active = new Set(
    (
      (await User.find({ _id: { $in: ids }, isActive: true, role: { $in: [...STAFF_ROLES] } })
        .select("_id")
        .lean()) as { _id: unknown }[]
    ).map((u) => String(u._id)),
  );
  const byRole = (role: string) => [
    ...new Set(
      live
        .filter((r) => r.accessRole === role && active.has(r.principalUserId))
        .map((r) => r.principalUserId),
    ),
  ];
  const ordered = [...byRole("caretaker"), ...byRole("custodian")];
  const owner = (await User.findById(ownerId).select("isActive").lean()) as {
    isActive?: boolean;
  } | null;
  if (owner?.isActive) ordered.push(ownerId);
  return [...new Set(ordered)];
}

export interface VisitTarget {
  property: { _id: unknown; ownerId: string; title?: string; visitHours?: unknown };
  unit: { _id: unknown; name?: string } | null;
  unitKey: string;
  hours: VisitHours;
}

/** A published, available property and (when given) one of its vacant, unreserved units. */
export async function loadTarget(
  propertyId: string,
  unitId: string | null,
  now = new Date(),
): Promise<VisitTarget> {
  const property = (await Property.findOne({
    _id: propertyId,
    published: true,
    status: "available",
  })
    .select("_id ownerId title visitHours")
    .lean()) as VisitTarget["property"] | null;
  if (!property) throw new VisitError("This home is not open for visits.", 404);
  let unit: VisitTarget["unit"] = null;
  if (unitId) {
    const u = (await Unit.findOne({ _id: unitId, propertyId, deletedAt: null })
      .select("_id name status reservedUntil")
      .lean()) as {
      _id: unknown;
      name?: string;
      status?: string;
      reservedUntil?: Date | null;
    } | null;
    if (!u) throw new VisitError("That unit was not found.", 404);
    if (u.status !== "available" || isReserved(u, now)) {
      throw new VisitError("That unit is no longer available to visit.", 409);
    }
    unit = u;
  } else {
    const units = await Unit.countDocuments({ propertyId, deletedAt: null });
    if (units > 0) throw new VisitError("Choose the unit you'd like to visit.");
  }
  return {
    property,
    unit,
    unitKey: unit ? String(unit._id) : `property:${propertyId}`,
    hours: visitHoursOf(property.visitHours),
  };
}

export interface SlotView {
  startsAt: string;
  free: boolean;
}

/** The slots of one local day, each marked free or taken for this tenant and unit. */
export async function slotsFor(
  target: VisitTarget,
  tenantUserId: string,
  date: string,
  now = new Date(),
) {
  const slots = slotsOn(date, target.hours).filter((s) => isBookableStart(s, target.hours, now));
  if (slots.length === 0) return [] as SlotView[];
  const hosts = await hostCandidates(String(target.property._id), target.property.ownerId, now);
  const from = slots[0];
  const to = new Date(slots[slots.length - 1].getTime() + VISIT_MINUTES * 60_000);
  const busy = (await Visit.find({
    status: "booked",
    startsAt: { $gte: from, $lt: to },
    $or: [{ unitKey: target.unitKey }, { tenantUserId }, { hostUserId: { $in: hosts } }],
  })
    .select("unitKey tenantUserId hostUserId startsAt")
    .lean()) as { unitKey: string; tenantUserId: string; hostUserId: string; startsAt: Date }[];
  return slots.map((s) => {
    const at = s.getTime();
    const same = busy.filter((b) => new Date(b.startsAt).getTime() === at);
    const unitTaken = same.some((b) => b.unitKey === target.unitKey);
    const tenantTaken = same.some((b) => b.tenantUserId === tenantUserId);
    const hostsBusy = new Set(same.map((b) => b.hostUserId));
    const hostFree = hosts.some((h) => !hostsBusy.has(h));
    return {
      startsAt: s.toISOString(),
      free: hosts.length > 0 && !unitTaken && !tenantTaken && hostFree,
    };
  });
}

function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: unknown }).code === 11000
  );
}

/**
 * Books a slot for a tenant. Every rule is checked here, and the database's
 * unique indexes make a race between two bookers fail cleanly (409) instead of
 * double booking.
 */
export async function bookVisit(input: {
  tenantUserId: string;
  propertyId: string;
  unitId: string | null;
  startsAt: Date;
  note?: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const target = await loadTarget(input.propertyId, input.unitId, now);
  if (!isBookableStart(input.startsAt, target.hours, now)) {
    throw new VisitError("Choose one of the times offered (2 hours to 30 days ahead).");
  }
  const upcoming = (await Visit.find({
    tenantUserId: input.tenantUserId,
    status: "booked",
    startsAt: { $gte: now },
  })
    .select("unitKey")
    .lean()) as { unitKey: string }[];
  if (upcoming.some((v) => v.unitKey === target.unitKey)) {
    throw new VisitError("You already have a visit booked for this unit.", 409);
  }
  if (upcoming.length >= VISIT_MAX_UPCOMING) {
    throw new VisitError(
      `You can have up to ${VISIT_MAX_UPCOMING} upcoming visits. Cancel one to book another.`,
      409,
    );
  }

  const hosts = await hostCandidates(String(target.property._id), target.property.ownerId, now);
  if (hosts.length === 0) throw new VisitError("Nobody can host visits here yet.", 409);
  await Visit.init(); // indexes exist before the first booking writes
  const busyHosts = new Set(
    (
      (await Visit.find({ status: "booked", startsAt: input.startsAt, hostUserId: { $in: hosts } })
        .select("hostUserId")
        .lean()) as { hostUserId: string }[]
    ).map((v) => v.hostUserId),
  );
  const endsAt = new Date(input.startsAt.getTime() + VISIT_MINUTES * 60_000);
  for (const hostUserId of hosts.filter((h) => !busyHosts.has(h))) {
    try {
      const visit = await Visit.create({
        propertyId: String(target.property._id),
        ownerId: target.property.ownerId,
        unitId: target.unit ? String(target.unit._id) : "",
        unitKey: target.unitKey,
        tenantUserId: input.tenantUserId,
        hostUserId,
        startsAt: input.startsAt,
        endsAt,
        note: (input.note ?? "").slice(0, 500),
      });
      return { visit, target };
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      const message = String((error as { message?: string }).message ?? "");
      // Another booking took the unit or the tenant's own slot: no host change helps.
      if (message.includes("unitKey") || message.includes("tenantUserId")) {
        throw new VisitError("That time was just taken. Please pick another.", 409);
      }
      // That host was just booked by someone else: try the next one.
    }
  }
  throw new VisitError("That time was just taken. Please pick another.", 409);
}

/** Properties whose visits a staff member may see and manage. */
export async function staffPropertyIds(user: {
  _id: unknown;
  role: string;
}): Promise<string[] | "all"> {
  if (user.role === "system-admin") return "all";
  const id = String(user._id);
  const [owned, assigned] = await Promise.all([
    user.role === "admin"
      ? (Property.find({ ownerId: id }).select("_id").lean() as Promise<{ _id: unknown }[]>)
      : Promise.resolve([] as { _id: unknown }[]),
    ManagementAssignment.find({ principalUserId: id, status: "active" })
      .select("propertyId")
      .lean() as Promise<{ propertyId: string }[]>,
  ]);
  return [...new Set([...owned.map((p) => String(p._id)), ...assigned.map((a) => a.propertyId)])];
}

export async function canManageVisit(
  user: { _id: unknown; role: string },
  visit: { propertyId: string; hostUserId: string },
): Promise<boolean> {
  if (visit.hostUserId === String(user._id)) return true;
  if (!["admin", "custodian", "caretaker", "system-admin"].includes(user.role)) return false;
  const scope = await staffPropertyIds(user);
  return scope === "all" || scope.includes(visit.propertyId);
}

/** A visit's day and time as the reader sees them: Nairobi time, their language. */
const when = (at: Date, t: Translate = plainText) => {
  const local = new Date(at.getTime() + 3 * 3_600_000);
  const hh = String(local.getUTCHours()).padStart(2, "0");
  const mm = String(local.getUTCMinutes()).padStart(2, "0");
  return { date: dayOf(at, t), time: `${hh}:${mm}` };
};
const dayOf = (at: Date, t: Translate = plainText) =>
  formatDateIn(languageOfTranslator(t), at, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Nairobi",
  });

async function names(ids: string[]) {
  const rows = (await User.find({ _id: { $in: ids } })
    .select("name")
    .lean()) as { _id: unknown; name?: string }[];
  return new Map(rows.map((r) => [String(r._id), r.name ?? ""]));
}

interface VisitLike {
  _id: unknown;
  propertyId: string;
  unitId?: string;
  tenantUserId: string;
  hostUserId: string;
  startsAt: Date;
}

async function placeOf(visit: VisitLike) {
  const [property, unit] = await Promise.all([
    Property.findById(visit.propertyId).select("title").lean() as Promise<{
      title?: string;
    } | null>,
    visit.unitId
      ? (Unit.findById(visit.unitId).select("name").lean() as Promise<{ name?: string } | null>)
      : Promise.resolve(null),
  ]);
  return { title: property?.title ?? "", unit: unit?.name ?? "" };
}

/** Each person's visits page, by role (hosts can be owners, custodians or caretakers). */
async function visitsPathFor(userId: string): Promise<string> {
  const user = (await User.findById(userId).select("role").lean()) as { role?: string } | null;
  const base =
    user?.role && user.role in roleRoute
      ? roleRoute[user.role as keyof typeof roleRoute]
      : "/dashboard";
  return `${base}/visits`;
}

export type VisitOutcome = "successful" | "not-interested" | "no-show";

const OUTCOME_TEXT: Record<VisitOutcome, string> = {
  successful: "The visit went well.",
  "not-interested": "The visitor was not interested.",
  "no-show": "The visitor did not come.",
};

/**
 * The broker a unit is listed by is told about its visits (decision
 * 2026-12-02: the owner's team still hosts). Brokers see the place and time,
 * never the visitor's name or contact. Best-effort: never throws.
 */
export async function notifyBrokerOfVisit(
  visit: VisitLike,
  event:
    | { kind: "booked" }
    | { kind: "cancelled"; reason: string }
    | { kind: "completed"; outcome: VisitOutcome; reservedUntil?: Date | null },
) {
  try {
    if (!isBrokerBidsEnabled()) return;
    const brokers = await brokersForUnits([
      // No unit (a whole-building visit) still matches a property-wide approval.
      { _id: visit.unitId ?? "", propertyId: visit.propertyId },
    ]);
    const broker = brokers.get(visit.unitId ?? "");
    if (!broker) return;
    const place = await placeOf(visit);
    const link = "/dashboard/broker";
    const where = (t: Translate) =>
      place.unit
        ? t("Unit {unit} at {property}", { unit: place.unit, property: place.title })
        : place.title;
    const words = (t: Translate) => {
      const lw = when(new Date(visit.startsAt), t);
      const vars = { place: where(t), date: lw.date, time: lw.time };
      if (event.kind === "booked") {
        return {
          title: t("Visit booked on your listing"),
          body: t("A visit to {place} is booked for {date} at {time}.", vars),
        };
      }
      if (event.kind === "cancelled") {
        const said = event.reason ? ` ${t(event.reason)}` : "";
        return {
          title: t("Visit cancelled on your listing"),
          body: `${t("The visit to {place} on {date} at {time} was cancelled.", vars)}${said}`,
        };
      }
      const held = event.reservedUntil
        ? ` ${t("The unit is held for the visitor until {date}.", { date: dayOf(event.reservedUntil, t) })}`
        : "";
      return {
        title: t("Visit outcome on your listing"),
        body: `${t("Visit to {place} on {date} at {time}:", vars)} ${t(OUTCOME_TEXT[event.outcome])}${held}`,
      };
    };
    const english = words(plainText);
    await notifyUser(broker.brokerUserId, {
      type:
        event.kind === "booked"
          ? "visit:booked"
          : event.kind === "cancelled"
            ? "visit:cancelled"
            : "visit:outcome",
      title: english.title,
      body: english.body,
      link,
      channels: ["in-app", "email"],
      data: { eventId: `${String(visit._id)}:broker:${event.kind}` },
      email: {
        subjectPrefix: english.title,
        content: "",
        text: "",
        linkUrl: `${getAppUrl()}${link}`,
      },
      localize: (t) => {
        const { title, body } = words(t);
        return {
          title,
          body,
          email: {
            subjectPrefix: title,
            content: `<p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">${t("Hi there,")}</p><p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;">${escapeHtml(body)}</p>`,
            text: `${t("Hi there,")}\n\n${body}`,
          },
        };
      },
    });
  } catch (error) {
    console.warn("[visits] broker notice failed", error instanceof Error ? error.message : "");
  }
}

/** Both sides hear about a new visit (in-app and email, in their own language). */
export async function notifyVisitBooked(visit: VisitLike) {
  const place = await placeOf(visit);
  const people = await names([visit.tenantUserId]);
  const w = when(new Date(visit.startsAt));
  const id = String(visit._id);
  const hostLink = await visitsPathFor(visit.hostUserId);
  const where = (t: (s: string, v?: Record<string, string | number>) => string) =>
    place.unit
      ? t("Unit {unit} at {property}", { unit: place.unit, property: place.title })
      : place.title;
  await Promise.all([
    notifyUser(visit.hostUserId, {
      type: "visit:booked",
      title: "Visit booked",
      body: `${people.get(visit.tenantUserId) || "A tenant"} will visit ${place.title} on ${w.date} at ${w.time}.`,
      link: hostLink,
      channels: ["in-app", "email"],
      data: { eventId: `${id}:booked` },
      email: {
        subjectPrefix: "Visit booked",
        content: "",
        text: "",
        linkUrl: `${getAppUrl()}${hostLink}`,
      },
      localize: (t) => {
        const lw = when(new Date(visit.startsAt), t);
        const body = t("{who} will visit {place} on {date} at {time}.", {
          who: people.get(visit.tenantUserId) || t("A tenant"),
          place: where(t),
          date: lw.date,
          time: lw.time,
        });
        return {
          title: t("Visit booked"),
          body,
          email: {
            subjectPrefix: t("Visit booked: {date} at {time}", lw),
            content: `<p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">${t("Hi there,")}</p><p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;">${escapeHtml(body)}</p><p style="text-align: center; margin: 32px 0;"><a href="{{APP_URL}}" style="font-weight: 600;">${t("Open visits")}</a></p>`,
            text: `${t("Hi there,")}\n\n${body}`,
          },
        };
      },
    }),
    notifyUser(visit.tenantUserId, {
      type: "visit:booked",
      title: "Visit confirmed",
      body: `Your visit to ${place.title} is booked for ${w.date} at ${w.time}.`,
      link: "/dashboard/tenant/visits",
      channels: ["in-app", "email"],
      data: { eventId: `${id}:booked` },
      email: {
        subjectPrefix: "Visit confirmed",
        content: "",
        text: "",
        linkUrl: `${getAppUrl()}/dashboard/tenant/visits`,
      },
      localize: (t) => {
        const lw = when(new Date(visit.startsAt), t);
        const body = t("Your visit to {place} is booked for {date} at {time}.", {
          place: where(t),
          date: lw.date,
          time: lw.time,
        });
        return {
          title: t("Visit confirmed"),
          body,
          email: {
            subjectPrefix: t("Visit confirmed: {date} at {time}", lw),
            content: `<p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">${t("Hi there,")}</p><p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;">${escapeHtml(body)}</p><p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;">${t("If you can't make it, cancel from your visits page so someone else can take the time.")}</p><p style="text-align: center; margin: 32px 0;"><a href="{{APP_URL}}" style="font-weight: 600;">${t("My visits")}</a></p>`,
            text: `${t("Hi there,")}\n\n${body}`,
          },
        };
      },
    }),
    notifyBrokerOfVisit(visit, { kind: "booked" }),
  ]);
}

/** The other side hears a visit was cancelled (and the unit's broker, if any). */
export async function notifyVisitCancelled(visit: VisitLike, byUserId: string, reason: string) {
  const place = await placeOf(visit);
  const w = when(new Date(visit.startsAt));
  const recipients = [visit.tenantUserId, visit.hostUserId].filter((id) => id !== byUserId);
  const hostLink = await visitsPathFor(visit.hostUserId);
  const linkFor = (userId: string) =>
    userId === visit.tenantUserId ? "/dashboard/tenant/visits" : hostLink;
  await Promise.all(
    recipients.map((userId) =>
      notifyUser(userId, {
        type: "visit:cancelled",
        title: "Visit cancelled",
        body: `The visit to ${place.title} on ${w.date} at ${w.time} was cancelled.${reason ? ` ${reason}` : ""}`,
        link: linkFor(userId),
        channels: ["in-app", "email"],
        data: { eventId: `${String(visit._id)}:cancelled:${userId}` },
        email: {
          subjectPrefix: "Visit cancelled",
          content: "",
          text: "",
          linkUrl: `${getAppUrl()}${linkFor(userId)}`,
        },
        localize: (t) => {
          const lw = when(new Date(visit.startsAt), t);
          // A reason the host typed stays as written; the platform's own is translated.
          const said = reason ? t(reason) : "";
          const body = `${t("The visit to {place} on {date} at {time} was cancelled.", { place: place.unit ? t("Unit {unit} at {property}", { unit: place.unit, property: place.title }) : place.title, date: lw.date, time: lw.time })}${said ? ` ${said}` : ""}`;
          return {
            title: t("Visit cancelled"),
            body,
            email: {
              subjectPrefix: t("Visit cancelled"),
              content: `<p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">${t("Hi there,")}</p><p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;">${escapeHtml(body)}</p>`,
              text: `${t("Hi there,")}\n\n${body}`,
            },
          };
        },
      }),
    ),
  );
  await notifyBrokerOfVisit(visit, { kind: "cancelled", reason });
}

/** The tenant hears the unit is held for them. */
export async function notifyUnitReserved(visit: VisitLike, until: Date) {
  const place = await placeOf(visit);
  const date = dayOf(until);
  await notifyUser(visit.tenantUserId, {
    type: "visit:reserved",
    title: "Unit reserved for you",
    body: `${place.unit ? `Unit ${place.unit} at ` : ""}${place.title} is held for you until ${date}. Apply before then to keep it.`,
    link: `/properties/${visit.propertyId}`,
    channels: ["in-app", "email"],
    data: { eventId: `${String(visit._id)}:reserved` },
    email: {
      subjectPrefix: "Unit reserved for you",
      content: "",
      text: "",
      linkUrl: `${getAppUrl()}/properties/${visit.propertyId}`,
    },
    localize: (t) => {
      const placeText = place.unit
        ? t("Unit {unit} at {property}", { unit: place.unit, property: place.title })
        : place.title;
      const body = t("{place} is held for you until {date}. Apply before then to keep it.", {
        place: placeText,
        date: dayOf(until, t),
      });
      return {
        title: t("Unit reserved for you"),
        body,
        email: {
          subjectPrefix: t("Unit reserved for you"),
          content: `<p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">${t("Hi there,")}</p><p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;">${escapeHtml(body)}</p><p style="text-align: center; margin: 32px 0;"><a href="{{APP_URL}}" style="font-weight: 600;">${t("Apply now")}</a></p>`,
          text: `${t("Hi there,")}\n\n${body}`,
        },
      };
    },
  });
}

/**
 * Reserve the visited unit for the tenant (decision: 7 days): off the market,
 * and everyone else's upcoming visits to it are cancelled with a notice.
 */
export async function reserveUnitForVisit(visit: VisitLike, byUserId: string, now = new Date()) {
  if (!visit.unitId) return null;
  const until = new Date(now.getTime() + RESERVATION_DAYS * 86_400_000);
  const updated = await Unit.findOneAndUpdate(
    {
      _id: visit.unitId,
      status: "available",
      deletedAt: null,
      // Free, or already held for this same tenant (a repeated click).
      $or: [
        { reservedUntil: null },
        { reservedUntil: { $lte: now } },
        { reservedForUserId: visit.tenantUserId },
      ],
    },
    {
      $set: {
        reservedForUserId: visit.tenantUserId,
        reservedUntil: until,
        reservedVisitId: String(visit._id),
      },
    },
    { new: true },
  ).lean();
  if (!updated) {
    throw new VisitError("That unit is no longer vacant, or is held for another tenant.", 409);
  }
  const others = (await Visit.find({
    unitKey: visit.unitId,
    status: "booked",
    startsAt: { $gte: now },
    _id: { $ne: visit._id },
  }).lean()) as (VisitLike & { _id: unknown })[];
  for (const other of others) {
    await Visit.updateOne(
      { _id: other._id, status: "booked" },
      {
        $set: {
          status: "cancelled",
          cancelledById: byUserId,
          cancelReason: UNIT_RESERVED_REASON,
        },
      },
    );
    await notifyVisitCancelled(other, byUserId, UNIT_RESERVED_REASON);
  }
  await notifyUnitReserved(visit, until);
  return until;
}

const UNIT_RESERVED_REASON = "The unit has been reserved for another tenant.";

/** Daily: tomorrow's visits remind both sides. */
export async function runVisitReminders(now = new Date()) {
  const tomorrow = localDate(new Date(now.getTime() + 86_400_000));
  const start = new Date(`${tomorrow}T00:00:00+03:00`);
  const end = new Date(start.getTime() + 86_400_000);
  const visits = (await Visit.find({ status: "booked", startsAt: { $gte: start, $lt: end } })
    .limit(500)
    .lean()) as VisitLike[];
  let sent = 0;
  for (const visit of visits) {
    const place = await placeOf(visit);
    const w = when(new Date(visit.startsAt));
    const hostLink = await visitsPathFor(visit.hostUserId);
    for (const userId of [visit.tenantUserId, visit.hostUserId]) {
      const ok = await notifyUser(userId, {
        type: "visit:reminder",
        title: "Visit tomorrow",
        body: `${place.title} at ${w.time} tomorrow.`,
        link: userId === visit.tenantUserId ? "/dashboard/tenant/visits" : hostLink,
        channels: ["in-app", "email"],
        data: { eventId: `${String(visit._id)}:reminder` },
        email: {
          subjectPrefix: "Visit tomorrow",
          content: "",
          text: "",
          linkUrl: `${getAppUrl()}${userId === visit.tenantUserId ? "/dashboard/tenant/visits" : hostLink}`,
        },
        localize: (t) => {
          const body = t("Reminder: the visit to {place} is tomorrow at {time}.", {
            place: place.unit
              ? t("Unit {unit} at {property}", { unit: place.unit, property: place.title })
              : place.title,
            time: w.time,
          });
          return {
            title: t("Visit tomorrow"),
            body,
            email: {
              subjectPrefix: t("Visit tomorrow at {time}", { time: w.time }),
              content: `<p style="margin: 0 0 16px; font-size: 16px; line-height: 1.6;">${t("Hi there,")}</p><p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6;">${escapeHtml(body)}</p>`,
              text: `${t("Hi there,")}\n\n${body}`,
            },
          };
        },
      });
      if (ok) sent += 1;
    }
  }
  return { visits: visits.length, sent };
}
