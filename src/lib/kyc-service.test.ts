/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));
vi.mock("@/models/BrokerProfile", () => ({ BrokerProfile: getModelStubs().brokerProfile }));
const audit = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@/lib/audit-records", () => ({ recordAudit: audit }));

import { decryptField, encryptField, isEncrypted } from "@/lib/crypto";
import { getKyc, ID_NUMBER_LOCKED_MESSAGE, KycError, saveIdNumber } from "@/lib/kyc-service";

const { user, brokerProfile } = getModelStubs();
const ACTOR = { userId: "u1", role: "tenant" };

function account(overrides: Record<string, unknown> = {}) {
  return {
    _id: "u1",
    role: "tenant",
    email: "amina@home.co",
    phone: "+254712345678",
    isVerified: true,
    emailVerifiedAt: new Date("2026-12-01T08:00:00Z"),
    nationalId: "",
    ...overrides,
  };
}

beforeEach(() => {
  resetModelStubs();
  audit.mockClear();
  user.updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
  brokerProfile.updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
});

describe("getKyc", () => {
  it("a tenant: optional ID, email confirmed with its date, mobile not confirmed by code", async () => {
    user.findById.mockReturnValue(buildQuery(account({ nationalId: encryptField("12345678") })));
    const view = await getKyc("u1");
    expect(view.idNumber).toEqual({ value: "12345678", needed: false, locked: false });
    expect(view.email).toEqual({
      address: "amina@home.co",
      confirmed: true,
      confirmedAt: "2026-12-01T08:00:00.000Z",
    });
    expect(view.phone).toEqual({ number: "+254712345678", confirmed: false });
    expect(view.documents).toBeNull();
    expect(view.business).toBeNull();
  });

  it("an owner account: needed; locked while pending or verified", async () => {
    for (const [status, locked] of [
      ["none", false],
      ["rejected", false],
      ["pending", true],
      ["verified", true],
    ] as const) {
      user.findById.mockReturnValue(
        buildQuery(account({ role: "admin", verification: { status } })),
      );
      const view = await getKyc("u1");
      expect(view.idNumber.needed).toBe(true);
      expect(view.idNumber.locked, status).toBe(locked);
      expect(view.documents).toEqual({ status });
    }
  });

  it("a broker: locked only once the business profile is verified", async () => {
    user.findById.mockReturnValue(buildQuery(account({ role: "broker" })));
    brokerProfile.findOne.mockReturnValue(buildQuery({ status: "pending" }));
    expect((await getKyc("u1")).idNumber.locked).toBe(false);
    brokerProfile.findOne.mockReturnValue(buildQuery({ status: "verified" }));
    const view = await getKyc("u1");
    expect(view.idNumber.locked).toBe(true);
    expect(view.business).toEqual({ status: "verified" });
  });

  it("an unconfirmed email is not shown as confirmed", async () => {
    user.findById.mockReturnValue(
      buildQuery(account({ isVerified: false, emailVerifiedAt: null })),
    );
    expect((await getKyc("u1")).email.confirmed).toBe(false);
  });

  it("404 when the account is gone", async () => {
    user.findById.mockReturnValue(buildQuery(null));
    await expect(getKyc("u1")).rejects.toBeInstanceOf(KycError);
  });
});

describe("saveIdNumber", () => {
  it("stores it encrypted and normalised, on the caller's own record, and audits it", async () => {
    user.findById.mockReturnValue(buildQuery(account()));
    await saveIdNumber("u1", "12-345 678", ACTOR);
    const [filter, update] = user.updateOne.mock.calls[0];
    expect(filter).toEqual({ _id: "u1" });
    expect(isEncrypted(update.$set.nationalId)).toBe(true);
    expect(decryptField(update.$set.nationalId)).toBe("12345678");
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "user.id_number_changed", entityId: "u1" }),
    );
    // The audit entry never carries the number itself.
    expect(JSON.stringify(audit.mock.calls)).not.toContain("12345678");
  });

  it("removing it clears the field and is audited as a removal", async () => {
    user.findById.mockReturnValue(buildQuery(account({ nationalId: encryptField("12345678") })));
    await saveIdNumber("u1", "", ACTOR);
    expect(user.updateOne.mock.calls[0][1]).toEqual({ $set: { nationalId: "" } });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "user.id_number_removed" }),
    );
  });

  it("the same number again changes nothing", async () => {
    user.findById.mockReturnValue(buildQuery(account({ nationalId: encryptField("12345678") })));
    await saveIdNumber("u1", "12 345 678", ACTOR);
    expect(user.updateOne).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("an owner account pending or verified can't change it", async () => {
    for (const status of ["pending", "verified"]) {
      user.findById.mockReturnValue(
        buildQuery(account({ role: "admin", verification: { status } })),
      );
      await expect(saveIdNumber("u1", "87654321", ACTOR)).rejects.toThrow(ID_NUMBER_LOCKED_MESSAGE);
    }
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("an owner account's lock is part of the update (a verification sent meanwhile wins)", async () => {
    user.findById.mockReturnValue(buildQuery(account({ role: "admin" })));
    user.updateOne.mockResolvedValue({ matchedCount: 0, modifiedCount: 0 });
    await expect(saveIdNumber("u1", "87654321", ACTOR)).rejects.toMatchObject({ status: 409 });
    expect(user.updateOne.mock.calls[0][0]).toEqual({
      _id: "u1",
      "verification.status": { $nin: ["pending", "verified"] },
    });
    expect(audit).not.toHaveBeenCalled();
  });

  it("a broker's profile copy follows until the profile is verified; then it is locked", async () => {
    user.findById.mockReturnValue(buildQuery(account({ role: "broker" })));
    brokerProfile.findOne.mockReturnValue(buildQuery({ status: "pending" }));
    await saveIdNumber("u1", "87654321", ACTOR);
    const [filter, update] = brokerProfile.updateOne.mock.calls[0];
    expect(filter).toEqual({ userId: "u1", status: { $ne: "verified" } });
    expect(decryptField(update.$set.nationalId)).toBe("87654321");

    brokerProfile.findOne.mockReturnValue(buildQuery({ status: "verified" }));
    await expect(saveIdNumber("u1", "11112222", ACTOR)).rejects.toMatchObject({ status: 409 });
  });
});
