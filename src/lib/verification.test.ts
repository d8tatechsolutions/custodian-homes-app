/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ notifyUser: vi.fn().mockResolvedValue(true) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));

import { encryptField } from "@/lib/crypto";
import { notifyUser } from "@/lib/notifications";
import { canPublish, missingDocuments } from "@/lib/verification";
import {
  decideVerification,
  saveVerification,
  VerificationError,
} from "@/lib/verification-service";

const { user } = getModelStubs();
const UPLOAD = "https://abc.ufs.sh/f/doc-1";

beforeEach(() => {
  resetModelStubs();
  vi.mocked(notifyUser).mockClear();
  user.updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
  user.find.mockReturnValue(buildQuery([{ _id: "sys-1" }]));
});

describe("what each account must send (decision 2026-12-03)", () => {
  it("owners: an ID and a title deed or other proof of ownership", () => {
    expect(missingDocuments("owner", [{ kind: "id" }])).toEqual([
      ["title_deed", "ownership_proof"],
    ]);
    expect(missingDocuments("owner", [{ kind: "id" }, { kind: "ownership_proof" }])).toEqual([]);
  });

  it("managers: business registration and the EARB certificate", () => {
    expect(missingDocuments("manager", [{ kind: "business_registration" }])).toEqual([
      ["earb_licence"],
    ]);
  });

  it("only verified owner accounts may publish; other roles have their own checks", () => {
    expect(canPublish({ role: "admin", verification: { status: "pending" } })).toBe(false);
    expect(canPublish({ role: "admin", verification: { status: "rejected" } })).toBe(false);
    expect(canPublish({ role: "admin" })).toBe(false);
    expect(canPublish({ role: "admin", verification: { status: "verified" } })).toBe(true);
    expect(canPublish({ role: "system-admin" })).toBe(true);
  });
});

describe("sending documents", () => {
  const ownerDoc = (
    status = "none",
    accountType = "owner",
    nationalId = encryptField("12345678"),
  ) =>
    buildQuery({
      _id: "u1",
      role: "admin",
      accountType,
      name: "Olive",
      nationalId,
      verification: { status },
    });

  it("sends a complete set for checking and tells Custodian Homes", async () => {
    user.findById.mockReturnValue(ownerDoc());
    await saveVerification("u1", {
      legalName: "Olive Wanjiru",
      documents: [
        { kind: "id", url: UPLOAD },
        { kind: "title_deed", url: `${UPLOAD}-2` },
      ],
      submit: true,
    });
    const [filter, update] = user.updateOne.mock.calls[0];
    expect(filter).toEqual({ _id: "u1", "verification.status": { $nin: ["pending", "verified"] } });
    expect(update.$set["verification.status"]).toBe("pending");
    expect(notifyUser).toHaveBeenCalledWith(
      "sys-1",
      expect.objectContaining({ type: "account:verification" }),
    );
  });

  it("refuses an incomplete set, and documents not uploaded through the app", async () => {
    user.findById.mockReturnValue(ownerDoc());
    await expect(
      saveVerification("u1", {
        legalName: "Olive",
        documents: [{ kind: "id", url: UPLOAD }],
        submit: true,
      }),
    ).rejects.toThrow(/every document/);
    await expect(
      saveVerification("u1", {
        legalName: "Olive",
        documents: [{ kind: "id", url: "https://evil.example.com/x.pdf" }],
        submit: false,
      }),
    ).rejects.toBeInstanceOf(VerificationError);
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("needs the ID number from Identity & verification before sending (decision 2026-12-05)", async () => {
    user.findById.mockReturnValue(ownerDoc("none", "owner", ""));
    await expect(
      saveVerification("u1", {
        legalName: "Olive Wanjiru",
        documents: [
          { kind: "id", url: UPLOAD },
          { kind: "title_deed", url: `${UPLOAD}-2` },
        ],
        submit: true,
      }),
    ).rejects.toThrow(/ID number in Identity & verification/);
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("a manager must give the EARB number", async () => {
    user.findById.mockReturnValue(ownerDoc("none", "manager"));
    await expect(
      saveVerification("u1", {
        legalName: "Prime Ltd",
        registrationNumber: "PVT-1",
        documents: [
          { kind: "business_registration", url: UPLOAD },
          { kind: "earb_licence", url: `${UPLOAD}-2` },
        ],
        submit: true,
      }),
    ).rejects.toThrow(/EARB/);
  });

  it("a verified or pending account can't change its documents", async () => {
    user.findById.mockReturnValue(ownerDoc("verified"));
    await expect(
      saveVerification("u1", { legalName: "x", documents: [], submit: false }),
    ).rejects.toThrow(/already verified/);
    user.findById.mockReturnValue(ownerDoc("pending"));
    await expect(
      saveVerification("u1", { legalName: "x", documents: [], submit: false }),
    ).rejects.toThrow(/being checked/);
  });
});

describe("deciding", () => {
  it("only a pending account can be decided", async () => {
    user.findOneAndUpdate.mockReturnValue(buildQuery(null));
    await expect(
      decideVerification({ userId: "u1", reviewerId: "sys-1", approve: true }),
    ).rejects.toThrow(/not waiting/);
    expect(user.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: "u1", role: "admin", "verification.status": "pending" },
      expect.anything(),
      expect.anything(),
    );
  });

  it("approval tells the account its listings can go public", async () => {
    user.findOneAndUpdate.mockReturnValue(buildQuery({ _id: "u1" }));
    await decideVerification({ userId: "u1", reviewerId: "sys-1", approve: true });
    expect(notifyUser).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({ title: "Your account is verified" }),
    );
  });
});
