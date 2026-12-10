/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ notifyUser: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/verification-server", () => ({ ownerCanPublish: vi.fn().mockResolvedValue(true) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/models/Unit", () => ({ Unit: getModelStubs().unit }));
vi.mock("@/models/Tenant", () => ({ Tenant: getModelStubs().tenant }));
vi.mock("@/models/ManagementAssignment", () => ({
  ManagementAssignment: getModelStubs().managementAssignment,
}));
vi.mock("@/models/SaleCommission", async () => {
  const { createModelStub } = await import("@/test/utils/model-mocks");
  return { SaleCommission: createModelStub() };
});
// The CRM side of a booking (client file, follow-ups, commission) has its own tests.
vi.mock("@/lib/crm/hooks", () => ({
  onBooked: vi.fn().mockResolvedValue(undefined),
  onPayment: vi.fn().mockResolvedValue(undefined),
  onSold: vi.fn().mockResolvedValue(undefined),
  onCancelled: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/crm/clients", () => ({
  clientForMember: vi.fn().mockResolvedValue({ _id: "c1" }),
}));
vi.mock("@/lib/crm/stock", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/crm/stock")>()),
  afterBooking: vi.fn().mockResolvedValue(undefined),
  cancelBooking: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/Development", async () => {
  const { createModelStub } = await import("@/test/utils/model-mocks");
  return {
    Development: createModelStub(),
    DevelopmentUnit: createModelStub(),
    Reservation: createModelStub(),
    ProgressUpdate: createModelStub(),
    DevelopmentBroker: createModelStub(),
  };
});

import { onSold } from "@/lib/crm/hooks";
import {
  acceptHandover,
  buildInstalments,
  confirmReservation,
  markSold,
  publishDevelopment,
  recordInstalmentPayment,
  requestReservation,
} from "@/lib/developments";
import { ownerCanPublish } from "@/lib/verification-server";
import * as models from "@/models/Development";
import { SaleCommission } from "@/models/SaleCommission";

type Stub = ReturnType<typeof import("@/test/utils/model-mocks").createModelStub>;
const Development = models.Development as unknown as Stub;
const DevelopmentUnit = models.DevelopmentUnit as unknown as Stub;
const Reservation = models.Reservation as unknown as Stub;
const DevelopmentBroker = models.DevelopmentBroker as unknown as Stub;
const commission = SaleCommission as unknown as Stub;
const { user, unit, property, tenant, managementAssignment } = getModelStubs();

const dev = {
  _id: "dev-1",
  developerId: "d1",
  propertyId: "p1",
  name: "Skyline Residences",
  description: "Two and three bedroom apartments near the bypass.",
  location: "Ruaka",
  photos: ["https://x.ufs.sh/f/a"],
  status: "selling",
  deposit: { kind: "percent" as const, value: 10 },
  plan: { instalments: 3, everyMonths: 1 },
};
const reservation = (over: Record<string, unknown> = {}) => ({
  _id: "r1",
  developmentId: "dev-1",
  propertyId: "p1",
  unitId: "u1",
  developerId: "d1",
  buyerUserId: "b1",
  status: "requested",
  price: 1_000_000,
  depositAmount: 0,
  instalments: [],
  createdAt: new Date("2026-11-01T00:00:00Z"),
  ...over,
});

beforeEach(() => {
  resetModelStubs();
  for (const stub of [Development, DevelopmentUnit, Reservation, DevelopmentBroker, commission]) {
    for (const fn of Object.values(stub)) fn.mockReset();
  }
  Reservation.updateOne.mockResolvedValue({ modifiedCount: 1 });
  Reservation.find.mockReturnValue(buildQuery([]));
  DevelopmentUnit.updateOne.mockResolvedValue({ modifiedCount: 1 });
  Development.updateOne.mockResolvedValue({ modifiedCount: 1 });
  unit.findById.mockReturnValue(buildQuery({ name: "A1", blockName: "Block A" }));
  vi.mocked(ownerCanPublish).mockResolvedValue(true);
});

describe("payment plan (decision 2026-12-03)", () => {
  it("deposit, then equal instalments that add up exactly to the price", () => {
    const { deposit, instalments } = buildInstalments(
      1_000_000,
      { deposit: { kind: "percent", value: 10 }, plan: { instalments: 3, everyMonths: 2 } },
      new Date("2026-01-15T00:00:00Z"),
    );
    expect(deposit).toBe(100_000);
    expect(instalments.map((i) => i.amount)).toEqual([100_000, 300_000, 300_000, 300_000]);
    expect(instalments[1].dueDate.toISOString().slice(0, 10)).toBe("2026-03-15");
    const total = instalments.reduce((s, i) => s + i.amount, 0);
    expect(total).toBe(1_000_000);
  });

  it("rounding goes to the last instalment", () => {
    const { instalments } = buildInstalments(
      1_000_001,
      { deposit: { kind: "fixed", value: 1 }, plan: { instalments: 3, everyMonths: 1 } },
      new Date(),
    );
    expect(instalments.reduce((s, i) => s + i.amount, 0)).toBeCloseTo(1_000_001, 2);
  });
});

describe("publishing", () => {
  it("an unverified developer can't publish", async () => {
    Development.findOne.mockReturnValue(buildQuery({ ...dev, status: "draft" }));
    vi.mocked(ownerCanPublish).mockResolvedValue(false);
    await expect(publishDevelopment("dev-1", "d1")).rejects.toThrow(/Verify your account/);
  });

  it("a phone number in the description keeps it off the Marketplace, with the reasons", async () => {
    Development.findOne.mockReturnValue(
      buildQuery({ ...dev, status: "draft", description: "Call 0712 345 678 to view" }),
    );
    await expect(publishDevelopment("dev-1", "d1")).rejects.toMatchObject({
      status: 400,
      reasons: expect.arrayContaining([expect.objectContaining({ code: "contact_phone" })]),
    });
  });
});

describe("reservations", () => {
  it("only members and tenants can reserve", async () => {
    user.findById.mockReturnValue(buildQuery({ role: "admin", isActive: true }));
    await expect(
      requestReservation({ developmentId: "dev-1", unitId: "u1", buyerUserId: "o1" }),
    ).rejects.toThrow(/member account/);
  });

  it("confirming takes the unit first; a unit taken meanwhile is refused", async () => {
    Reservation.findOne.mockReturnValue(buildQuery(reservation()));
    Development.findById.mockReturnValue(buildQuery(dev));
    DevelopmentUnit.updateOne.mockResolvedValue({ modifiedCount: 0 });
    await expect(confirmReservation({ id: "r1", developerId: "d1" })).rejects.toThrow(
      /no longer available/,
    );
    expect(Reservation.updateOne).not.toHaveBeenCalled();
  });

  it("confirming makes the plan and declines the other requests for the same home", async () => {
    Reservation.findOne.mockReturnValue(buildQuery(reservation()));
    Development.findById.mockReturnValue(buildQuery(dev));
    Reservation.find.mockReturnValue(buildQuery([{ _id: "r2", buyerUserId: "b2" }]));
    await confirmReservation({ id: "r1", developerId: "d1" });
    const [, update] = Reservation.updateOne.mock.calls[0];
    expect(update.$set.status).toBe("confirmed");
    expect(update.$set.depositAmount).toBe(100_000);
    expect(update.$set.instalments).toHaveLength(4);
    expect(Reservation.updateOne).toHaveBeenCalledWith(
      { _id: "r2", status: "requested" },
      { $set: expect.objectContaining({ status: "declined" }) },
    );
  });

  it("a broker must be on the project to be credited", async () => {
    Reservation.findOne.mockReturnValue(buildQuery(reservation()));
    Development.findById.mockReturnValue(buildQuery(dev));
    DevelopmentBroker.exists.mockResolvedValue(null);
    await expect(
      confirmReservation({ id: "r1", developerId: "d1", brokerUserId: "br-x" }),
    ).rejects.toThrow(/does not sell this project/);
  });
});

describe("payments and sale", () => {
  const confirmed = () =>
    reservation({
      status: "confirmed",
      brokerUserId: "br-1",
      instalments: [
        { number: 0, dueDate: new Date(), amount: 100_000, paidAmount: 0, payments: [] },
        { number: 1, dueDate: new Date(), amount: 900_000, paidAmount: 0, payments: [] },
      ],
    });

  it("refuses more than what is left, future dates and dates before the reservation", async () => {
    Reservation.findOne.mockReturnValue(buildQuery(confirmed()));
    const base = { id: "r1", developerId: "d1", number: 0, method: "mpesa" as const };
    await expect(
      recordInstalmentPayment({ ...base, amount: 100_001, paidOn: new Date() }),
    ).rejects.toThrow(/more than what is left/);
    await expect(
      recordInstalmentPayment({ ...base, amount: 10, paidOn: new Date(Date.now() + 86_400_000) }),
    ).rejects.toThrow(/future/);
    await expect(
      recordInstalmentPayment({ ...base, amount: 10, paidOn: new Date("2026-01-01") }),
    ).rejects.toThrow(/before the reservation/);
  });

  it("selling hands commission to the sales system (one commission per sale)", async () => {
    Reservation.findOne.mockReturnValue(buildQuery(confirmed()));
    Development.findById.mockReturnValue(buildQuery({ name: "Skyline" }));
    await markSold({ id: "r1", developerId: "d1" });
    expect(Reservation.updateOne).toHaveBeenCalledWith(
      { _id: "r1", status: "confirmed" },
      { $set: expect.objectContaining({ status: "sold" }) },
    );
    expect(vi.mocked(onSold)).toHaveBeenCalledWith("r1");
    expect(commission.create).not.toHaveBeenCalled();
  });
});

describe("handover", () => {
  it("not while a reservation is open or tenants live there", async () => {
    Development.findOne.mockReturnValue(buildQuery({ ...dev, handedOverTo: "o1" }));
    Reservation.exists.mockResolvedValue({ _id: "r1" });
    tenant.exists.mockResolvedValue(null);
    await expect(acceptHandover("dev-1", "o1")).rejects.toThrow(/open reservation/);
    expect(property.updateOne).not.toHaveBeenCalled();
  });

  it("the new owner becomes the owner; the developer's access ends", async () => {
    Development.findOne.mockReturnValue(buildQuery({ ...dev, handedOverTo: "o1" }));
    Reservation.exists.mockResolvedValue(null);
    tenant.exists.mockResolvedValue(null);
    property.updateOne.mockResolvedValue({ modifiedCount: 1 });
    await acceptHandover("dev-1", "o1");
    expect(property.updateOne).toHaveBeenCalledWith(
      { _id: "p1", ownerId: "d1" },
      { $set: { ownerId: "o1" } },
    );
    expect(managementAssignment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ propertyId: "p1", principalUserId: "d1" }),
      expect.anything(),
    );
    expect(managementAssignment.create).toHaveBeenCalledWith(
      expect.objectContaining({ principalUserId: "o1", accessRole: "admin", propertyId: "p1" }),
    );
  });
});
