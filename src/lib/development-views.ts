import { connectToDatabase } from "@/lib/mongoose";
import {
  Development,
  DevelopmentBroker,
  DevelopmentUnit,
  ProgressUpdate,
  Reservation,
} from "@/models/Development";
import { Unit } from "@/models/Unit";
import { User } from "@/models/User";

/** What developers, buyers, brokers and the public see of developments (decision 2026-12-03). */

const iso = (value?: Date | null) => (value ? new Date(value).toISOString() : null);

type DevRow = {
  _id: unknown;
  developerId: string;
  propertyId: string;
  name: string;
  description?: string;
  location?: string;
  photos?: string[];
  expectedCompletion?: Date | null;
  status: string;
  deposit: { kind: string; value: number };
  plan: { instalments: number; everyMonths: number };
  checkReasons?: { code: string; field?: string }[];
  handedOverTo?: string;
  publishedAt?: Date | null;
};

async function unitNames(unitIds: string[]) {
  const units = (await Unit.find({ _id: { $in: unitIds } })
    .select("name blockName floorName status")
    .lean()) as { _id: unknown; name?: string; blockName?: string; status?: string }[];
  return new Map(units.map((u) => [String(u._id), u]));
}

async function userNames(ids: string[]) {
  const users = (await User.find({ _id: { $in: ids } })
    .select("name email phone")
    .lean()) as { _id: unknown; name?: string; email?: string; phone?: string }[];
  return new Map(users.map((u) => [String(u._id), u]));
}

function serializePlan(
  instalments: {
    number: number;
    dueDate: Date;
    amount: number;
    paidAmount: number;
    payments?: { amount: number; paidOn: Date; method: string; reference?: string }[];
  }[],
) {
  return instalments.map((i) => ({
    number: i.number,
    dueDate: iso(i.dueDate),
    amount: i.amount,
    paidAmount: i.paidAmount,
    payments: (i.payments ?? []).map((p) => ({
      amount: p.amount,
      paidOn: iso(p.paidOn),
      method: p.method,
      reference: p.reference ?? "",
    })),
  }));
}

/** A developer's projects with everything they manage on them. */
export async function developerProjects(developerId: string) {
  await connectToDatabase();
  const devs = (await Development.find({ developerId }).sort({ createdAt: -1 }).lean()) as DevRow[];
  const ids = devs.map((d) => String(d._id));
  const [prices, reservations, brokers, updates] = await Promise.all([
    DevelopmentUnit.find({ developmentId: { $in: ids } }).lean() as Promise<
      { developmentId: string; unitId: string; price: number; saleStatus: string }[]
    >,
    Reservation.find({ developmentId: { $in: ids } })
      .sort({ createdAt: -1 })
      .limit(500)
      .lean() as Promise<
      {
        _id: unknown;
        developmentId: string;
        unitId: string;
        buyerUserId: string;
        status: string;
        price: number;
        message?: string;
        brokerUserId?: string;
        depositAmount: number;
        instalments: never[];
        createdAt?: Date;
      }[]
    >,
    DevelopmentBroker.find({ developmentId: { $in: ids }, status: "active" }).lean() as Promise<
      { developmentId: string; brokerUserId: string; commissionPercent: number }[]
    >,
    ProgressUpdate.find({ developmentId: { $in: ids } })
      .sort({ createdAt: -1 })
      .limit(200)
      .lean() as Promise<
      {
        _id: unknown;
        developmentId: string;
        title: string;
        body?: string;
        photos?: string[];
        createdAt?: Date;
      }[]
    >,
  ]);
  const propertyUnits = (await Unit.find({
    propertyId: { $in: devs.map((d) => d.propertyId) },
    deletedAt: null,
  })
    .select("name blockName propertyId status")
    .lean()) as {
    _id: unknown;
    name?: string;
    blockName?: string;
    propertyId: string;
    status?: string;
  }[];
  const people = await userNames([
    ...reservations.map((r) => r.buyerUserId),
    ...brokers.map((b) => b.brokerUserId),
    ...devs.map((d) => d.handedOverTo ?? "").filter(Boolean),
  ]);
  const unitName = new Map(
    propertyUnits.map((u) => [
      String(u._id),
      u.blockName ? `${u.name} · ${u.blockName}` : (u.name ?? ""),
    ]),
  );

  return devs.map((d) => {
    const id = String(d._id);
    const priceRows = prices.filter((p) => p.developmentId === id);
    return {
      id,
      propertyId: d.propertyId,
      name: d.name,
      description: d.description ?? "",
      location: d.location ?? "",
      photos: d.photos ?? [],
      expectedCompletion: iso(d.expectedCompletion),
      status: d.status,
      deposit: d.deposit,
      plan: d.plan,
      checkReasons: d.checkReasons ?? [],
      handoverOfferedTo: d.handedOverTo ? (people.get(d.handedOverTo)?.name ?? "") : "",
      units: propertyUnits
        .filter((u) => u.propertyId === d.propertyId)
        .map((u) => {
          const p = priceRows.find((row) => row.unitId === String(u._id));
          return {
            unitId: String(u._id),
            name: unitName.get(String(u._id)) ?? "",
            occupied: u.status === "occupied",
            price: p?.price ?? null,
            saleStatus: p?.saleStatus ?? null,
          };
        }),
      reservations: reservations
        .filter((r) => r.developmentId === id)
        .map((r) => {
          const buyer = people.get(r.buyerUserId);
          return {
            id: String(r._id),
            unitId: r.unitId,
            unitName: unitName.get(r.unitId) ?? "",
            buyerName: buyer?.name ?? "",
            buyerContact: buyer?.phone || buyer?.email || "",
            status: r.status,
            price: r.price,
            message: r.message ?? "",
            brokerName: r.brokerUserId ? (people.get(r.brokerUserId)?.name ?? "") : "",
            depositAmount: r.depositAmount,
            instalments: serializePlan(r.instalments),
            createdAt: iso(r.createdAt),
          };
        }),
      brokers: brokers
        .filter((b) => b.developmentId === id)
        .map((b) => ({
          brokerUserId: b.brokerUserId,
          name: people.get(b.brokerUserId)?.name ?? "",
          commissionPercent: b.commissionPercent,
        })),
      updates: updates
        .filter((u) => u.developmentId === id)
        .map((u) => ({
          id: String(u._id),
          title: u.title,
          body: u.body ?? "",
          photos: u.photos ?? [],
          createdAt: iso(u.createdAt),
        })),
    };
  });
}

const PUBLIC_STATUSES = ["selling", "completed"];

/** New developments on the Marketplace. */
export async function publicDevelopments(limit = 24) {
  await connectToDatabase();
  const devs = (await Development.find({ status: { $in: PUBLIC_STATUSES } })
    .sort({ publishedAt: -1 })
    .limit(limit)
    .select("name location photos expectedCompletion status")
    .lean()) as DevRow[];
  const ids = devs.map((d) => String(d._id));
  const units = (await DevelopmentUnit.find({ developmentId: { $in: ids } })
    .select("developmentId price saleStatus")
    .lean()) as { developmentId: string; price: number; saleStatus: string }[];
  return devs.map((d) => {
    const mine = units.filter((u) => u.developmentId === String(d._id));
    const available = mine.filter((u) => u.saleStatus === "available");
    return {
      id: String(d._id),
      name: d.name,
      location: d.location ?? "",
      photo: d.photos?.[0] ?? "",
      expectedCompletion: iso(d.expectedCompletion),
      completed: d.status === "completed",
      fromPrice: available.length ? Math.min(...available.map((u) => u.price)) : null,
      available: available.length,
      total: mine.length,
    };
  });
}

/** One development's public page. Only priced units are shown; buyers are never named. */
export async function publicDevelopment(id: string) {
  await connectToDatabase();
  const d = (await Development.findOne({
    _id: id,
    status: { $in: PUBLIC_STATUSES },
  }).lean()) as DevRow | null;
  if (!d) return null;
  const [units, updates, developer] = await Promise.all([
    DevelopmentUnit.find({ developmentId: id }).select("unitId price saleStatus").lean() as Promise<
      { unitId: string; price: number; saleStatus: string }[]
    >,
    ProgressUpdate.find({ developmentId: id }).sort({ createdAt: -1 }).limit(10).lean() as Promise<
      { _id: unknown; title: string; body?: string; photos?: string[]; createdAt?: Date }[]
    >,
    User.findById(d.developerId).select("name verification.status").lean() as Promise<{
      name?: string;
      verification?: { status?: string };
    } | null>,
  ]);
  const names = await unitNames(units.map((u) => u.unitId));
  return {
    id,
    name: d.name,
    description: d.description ?? "",
    location: d.location ?? "",
    photos: d.photos ?? [],
    expectedCompletion: iso(d.expectedCompletion),
    completed: d.status === "completed",
    deposit: d.deposit,
    plan: d.plan,
    developer: {
      name: developer?.name ?? "",
      verified: developer?.verification?.status === "verified",
    },
    units: units
      .map((u) => {
        const unit = names.get(u.unitId);
        return {
          unitId: u.unitId,
          name: unit?.blockName ? `${unit.name} · ${unit.blockName}` : (unit?.name ?? ""),
          price: u.price,
          saleStatus: u.saleStatus,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    updates: updates.map((u) => ({
      id: String(u._id),
      title: u.title,
      body: u.body ?? "",
      photos: u.photos ?? [],
      createdAt: iso(u.createdAt),
    })),
  };
}

/** A buyer's reservations and payment plans, with the project's news. */
export async function buyerPurchases(buyerUserId: string) {
  await connectToDatabase();
  const rows = (await Reservation.find({ buyerUserId })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean()) as {
    _id: unknown;
    developmentId: string;
    unitId: string;
    status: string;
    price: number;
    depositAmount: number;
    instalments: never[];
    closeReason?: string;
    createdAt?: Date;
  }[];
  const devIds = [...new Set(rows.map((r) => r.developmentId))];
  const [devs, updates, names] = await Promise.all([
    Development.find({ _id: { $in: devIds } })
      .select("name location expectedCompletion developerId")
      .lean() as Promise<DevRow[]>,
    ProgressUpdate.find({ developmentId: { $in: devIds } })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean() as Promise<
      {
        _id: unknown;
        developmentId: string;
        title: string;
        body?: string;
        photos?: string[];
        createdAt?: Date;
      }[]
    >,
    unitNames(rows.map((r) => r.unitId)),
  ]);
  const devById = new Map(devs.map((d) => [String(d._id), d]));
  return rows.map((r) => {
    const d = devById.get(r.developmentId);
    const unit = names.get(r.unitId);
    const seesNews = r.status === "confirmed" || r.status === "sold";
    return {
      id: String(r._id),
      developmentId: r.developmentId,
      projectName: d?.name ?? "",
      location: d?.location ?? "",
      expectedCompletion: iso(d?.expectedCompletion),
      unitName: unit?.blockName ? `${unit.name} · ${unit.blockName}` : (unit?.name ?? ""),
      status: r.status,
      price: r.price,
      depositAmount: r.depositAmount,
      closeReason: r.closeReason ?? "",
      instalments: serializePlan(r.instalments),
      updates: seesNews
        ? updates
            .filter((u) => u.developmentId === r.developmentId)
            .map((u) => ({
              id: String(u._id),
              title: u.title,
              body: u.body ?? "",
              photos: u.photos ?? [],
              createdAt: iso(u.createdAt),
            }))
        : [],
      createdAt: iso(r.createdAt),
    };
  });
}

/** Projects a broker sells, with their commission. */
export async function brokerDevelopments(brokerUserId: string) {
  await connectToDatabase();
  const deals = (await DevelopmentBroker.find({ brokerUserId, status: "active" }).lean()) as {
    developmentId: string;
    commissionPercent: number;
  }[];
  const devs = (await Development.find({ _id: { $in: deals.map((d) => d.developmentId) } })
    .select("name location status")
    .lean()) as DevRow[];
  return devs.map((d) => ({
    id: String(d._id),
    name: d.name,
    location: d.location ?? "",
    status: d.status,
    commissionPercent: deals.find((x) => x.developmentId === String(d._id))?.commissionPercent ?? 0,
  }));
}
