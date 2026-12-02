import { BrokerAuthorization } from "@/models/BrokerAuthorization";
import { BrokerProfile } from "@/models/BrokerProfile";
import { Listing } from "@/models/Listing";
import { ListingPublisher } from "@/models/ListingPublisher";
import { User } from "@/models/User";

/**
 * The approved broker of a unit (decisions 2026-12-02): one broker per unit.
 * Once a broker is approved, the home is listed in their name and they are the
 * point of contact: applying through it credits them, and they are told about
 * visits. A broker's authorisation can cover a unit, its block or the whole
 * property.
 */
export interface UnitBroker {
  brokerUserId: string;
  /** Agency name, or the broker's own name. */
  name: string;
  /** The broker's share code for the unit's live listing, when they have one. */
  shareCode?: string;
}

export interface UnitRef {
  _id: unknown;
  propertyId: unknown;
  blockId?: unknown;
}

interface AuthorizationRow {
  brokerId: string;
  scopeType: "property" | "block" | "unit";
  scopeId: string;
  propertyId: string;
  grantedAt?: Date;
}

/** Active, in-date authorisations that cover the unit or its block or property. */
export function covers(auth: AuthorizationRow, unit: UnitRef): boolean {
  if (String(auth.propertyId) !== String(unit.propertyId)) return false;
  if (auth.scopeType === "property") return true;
  if (auth.scopeType === "block") return !!unit.blockId && auth.scopeId === String(unit.blockId);
  return auth.scopeId === String(unit._id);
}

function activeNow(now: Date) {
  return {
    status: "active",
    validFrom: { $lte: now },
    $or: [{ validTo: null }, { validTo: { $gt: now } }],
  };
}

/**
 * Other brokers already approved for any unit this new authorisation would
 * cover. Used to keep one broker per unit when granting or approving.
 */
export async function conflictingBrokerAuthorization(input: {
  brokerId: string;
  propertyId: string;
  scopeType: "property" | "block" | "unit";
  scopeId: string;
  unitBlockId?: string;
  blockUnitIds?: string[];
  now?: Date;
}): Promise<boolean> {
  const others = (await BrokerAuthorization.find({
    ...activeNow(input.now ?? new Date()),
    propertyId: input.propertyId,
    brokerId: { $ne: input.brokerId },
  })
    .select("brokerId scopeType scopeId propertyId")
    .lean()) as unknown as AuthorizationRow[];
  if (others.length === 0) return false;
  // The whole property overlaps every other approval on it.
  if (input.scopeType === "property") return true;
  return others.some((other) => {
    if (other.scopeType === "property") return true;
    if (input.scopeType === "block") {
      if (other.scopeType === "block") return other.scopeId === input.scopeId;
      return (input.blockUnitIds ?? []).includes(other.scopeId);
    }
    // A unit: the same unit, or an approval on its block.
    if (other.scopeType === "unit") return other.scopeId === input.scopeId;
    return !!input.unitBlockId && other.scopeId === input.unitBlockId;
  });
}

/** The approved broker for each unit, keyed by unit id. Verified brokers only. */
export async function brokersForUnits(
  units: UnitRef[],
  now = new Date(),
): Promise<Map<string, UnitBroker>> {
  const result = new Map<string, UnitBroker>();
  if (units.length === 0) return result;
  const propertyIds = [...new Set(units.map((u) => String(u.propertyId)))];
  const auths = (await BrokerAuthorization.find({
    ...activeNow(now),
    propertyId: { $in: propertyIds },
  })
    .select("brokerId scopeType scopeId propertyId grantedAt")
    .sort({ grantedAt: 1 })
    .lean()) as unknown as AuthorizationRow[];
  if (auths.length === 0) return result;

  const brokerIds = [...new Set(auths.map((a) => a.brokerId))];
  const [profiles, users] = await Promise.all([
    BrokerProfile.find({ userId: { $in: brokerIds }, status: "verified" })
      .select("userId agencyName")
      .lean() as Promise<Array<{ userId: string; agencyName?: string }>>,
    User.find({ _id: { $in: brokerIds }, isActive: { $ne: false } })
      .select("name")
      .lean() as Promise<Array<{ _id: unknown; name?: string }>>,
  ]);
  const agency = new Map(profiles.map((p) => [p.userId, p.agencyName?.trim() ?? ""]));
  const personal = new Map(users.map((u) => [String(u._id), u.name?.trim() ?? ""]));

  for (const unit of units) {
    // The first approval wins; one broker per unit means there is normally one.
    const auth = auths.find((a) => covers(a, unit) && agency.has(a.brokerId));
    if (!auth) continue;
    const name = agency.get(auth.brokerId) || personal.get(auth.brokerId) || "";
    if (!name) continue;
    result.set(String(unit._id), { brokerUserId: auth.brokerId, name });
  }
  if (result.size === 0) return result;

  // Their share code on each unit's live listing, so applying there credits them.
  const unitIds = [...result.keys()];
  const listings = (await Listing.find({
    unitId: { $in: unitIds },
    state: "active",
    deletedAt: null,
  })
    .select("_id unitId")
    .lean()) as Array<{ _id: unknown; unitId: string }>;
  if (listings.length > 0) {
    const publishers = (await ListingPublisher.find({
      listingId: { $in: listings.map((l) => String(l._id)) },
      publisherRole: "broker",
      state: "active",
    })
      .select("listingId publisherUserId shareCode")
      .lean()) as Array<{ listingId: string; publisherUserId: string; shareCode: string }>;
    for (const listing of listings) {
      const broker = result.get(String(listing.unitId));
      if (!broker) continue;
      const publisher = publishers.find(
        (p) => p.listingId === String(listing._id) && p.publisherUserId === broker.brokerUserId,
      );
      if (publisher) broker.shareCode = publisher.shareCode;
    }
  }
  return result;
}
