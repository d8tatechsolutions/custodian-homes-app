import type { DashboardActor } from "@/app/api/v1/_helpers";
import { canAssignToOthers } from "@/lib/maintenance/access";
import { ManagementAssignment } from "@/models/ManagementAssignment";
import { ManagerAppointment } from "@/models/ManagerAppointment";
import type { ITaskAssignee } from "@/models/Task";
import { User } from "@/models/User";
import { Vendor } from "@/models/Vendor";

export interface AssigneeInput {
  kind: "staff" | "vendor";
  userId?: string;
  vendorId?: string;
}

export interface ResolvedAssignee {
  assignee: ITaskAssignee | null;
  /** Legacy mirror fields read by the v1 pages and the `assignedTo` filter. */
  assignedTo: string;
  assignedToName: string;
}

const STAFF_ROLES = new Set(["caretaker", "custodian", "admin"]);

/**
 * Validates an assignee for a task on `propertyId` owned by `ownerId`:
 * - caretakers may only assign themselves;
 * - staff must be active and either own the property or hold an active
 *   assignment on it;
 * - vendors must belong to the property's admin, be active and serve it.
 */
export async function resolveAssignee(
  actor: DashboardActor,
  input: AssigneeInput | null | undefined,
  propertyId: string,
  ownerId: string,
): Promise<ResolvedAssignee | { error: string }> {
  if (!input) return { assignee: null, assignedTo: "", assignedToName: "" };

  if (!canAssignToOthers(actor) && !(input.kind === "staff" && input.userId === actor.userId)) {
    return { error: "Caretakers can only assign tasks to themselves" };
  }

  if (input.kind === "vendor") {
    const vendor = (await Vendor.findOne({ _id: input.vendorId, ownerId, isActive: true })
      .select("name propertyIds")
      .lean()) as { _id: unknown; name: string; propertyIds?: string[] } | null;
    if (!vendor) return { error: "That service provider is not available" };
    if (!(vendor.propertyIds ?? []).includes(propertyId)) {
      return { error: "That service provider does not serve this property" };
    }
    return {
      assignee: { kind: "vendor", vendorId: String(vendor._id), userId: "", name: vendor.name },
      assignedTo: "",
      assignedToName: vendor.name,
    };
  }

  const user = (await User.findById(input.userId).select("name role isActive").lean()) as {
    _id: unknown;
    name?: string;
    role?: string;
    isActive?: boolean;
  } | null;
  if (!user?.isActive || !STAFF_ROLES.has(user.role ?? "")) {
    return { error: "That person cannot be assigned tasks" };
  }
  const userId = String(user._id);
  if (userId !== ownerId) {
    const onProperty = await ManagementAssignment.exists({
      principalUserId: userId,
      propertyId,
      status: "active",
    });
    if (!onProperty) return { error: "That person does not work on this property" };
  }
  return {
    assignee: { kind: "staff", userId, vendorId: "", name: user.name ?? "" },
    assignedTo: userId,
    assignedToName: user.name ?? "",
  };
}

const MANAGING_ROLES = new Set(["caretaker", "custodian"]);

/**
 * Owner fallback (decided 2026-11-28, manager added 2026-12-03): a task that
 * would otherwise be left unassigned goes to the property's appointed manager,
 * else to the owner, but only when nobody manages the
 * property — no active caretaker (agents included) or custodian assignment
 * that is live today and belongs to an active account. Returns null when
 * someone does manage it, or when the owner's account is not active, so the
 * existing behaviour (unassigned, for staff to pick up) is kept.
 */
export async function ownerFallbackAssignee(
  propertyId: string,
  ownerId: string,
  now = new Date(),
): Promise<ResolvedAssignee | null> {
  if (!propertyId || !ownerId) return null;

  const rows = (await ManagementAssignment.find({
    propertyId,
    accessRole: { $in: [...MANAGING_ROLES] },
    status: "active",
  })
    .select("principalUserId startsAt endsAt")
    .lean()) as { principalUserId: string; startsAt?: Date | null; endsAt?: Date | null }[];
  const live = rows.filter(
    (r) =>
      r.principalUserId !== ownerId &&
      (!r.startsAt || new Date(r.startsAt).getTime() <= now.getTime()) &&
      (!r.endsAt || new Date(r.endsAt).getTime() > now.getTime()),
  );
  if (live.length > 0) {
    const managers = await User.countDocuments({
      _id: { $in: live.map((r) => r.principalUserId) },
      isActive: true,
      role: { $in: [...MANAGING_ROLES] },
    });
    if (managers > 0) return null;
  }

  // Next, the property's appointed manager (decision 2026-12-03), then the owner.
  const appointment = (await ManagerAppointment.findOne({ propertyId, status: "active" })
    .select("managerUserId")
    .lean()) as { managerUserId?: string } | null;
  if (appointment?.managerUserId) {
    const manager = (await User.findById(appointment.managerUserId)
      .select("name isActive")
      .lean()) as { name?: string; isActive?: boolean } | null;
    if (manager?.isActive) {
      const name = manager.name ?? "";
      return {
        assignee: { kind: "staff", userId: appointment.managerUserId, vendorId: "", name },
        assignedTo: appointment.managerUserId,
        assignedToName: name,
      };
    }
  }

  const owner = (await User.findById(ownerId).select("name isActive").lean()) as {
    _id: unknown;
    name?: string;
    isActive?: boolean;
  } | null;
  if (!owner?.isActive) return null;
  const name = owner.name ?? "";
  return {
    assignee: { kind: "staff", userId: ownerId, vendorId: "", name },
    assignedTo: ownerId,
    assignedToName: name,
  };
}
