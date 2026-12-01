/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { makeObjectId, makeUser } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({
  connectToDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));

import { GET, PATCH } from "@/app/api/v1/users/me/route";
import { decryptField, encryptField, isEncrypted } from "@/lib/crypto";

const { user } = getModelStubs();

const USER_ID = makeObjectId("user");

function tenantDoc(overrides: Record<string, unknown> = {}) {
  return {
    ...makeUser({ _id: USER_ID, role: "tenant" }),
    phone: "+254712345678",
    whatsapp: "",
    nationalId: "12345678",
    ...overrides,
  };
}

async function json(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

describe("GET /api/v1/users/me", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("401 when unauthenticated", async () => {
    const res = await GET(buildRequest("/api/v1/users/me"));
    expect(res.status).toBe(401);
  });

  it("returns the caller's contact and identity fields", async () => {
    user.findById.mockReturnValue(buildQuery(tenantDoc()));
    const res = await GET(buildRequest("/api/v1/users/me", { token: signToken(USER_ID) }));
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.data).toMatchObject({
      id: USER_ID,
      role: "tenant",
      phone: "+254712345678",
      whatsapp: "",
      nationalId: "12345678",
    });
  });

  it("decrypts the stored national id for the owner", async () => {
    user.findById.mockReturnValue(buildQuery(tenantDoc({ nationalId: encryptField("12345678") })));
    const res = await GET(buildRequest("/api/v1/users/me", { token: signToken(USER_ID) }));
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.data).toMatchObject({ nationalId: "12345678" });
  });

  it("returns an empty national id (not an error) when it was encrypted under another key", async () => {
    const original = process.env.FIELD_ENCRYPTION_KEY;
    process.env.FIELD_ENCRYPTION_KEY = "b".repeat(64);
    const foreign = encryptField("12345678");
    process.env.FIELD_ENCRYPTION_KEY = "c".repeat(64);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      user.findById.mockReturnValue(buildQuery(tenantDoc({ nationalId: foreign })));
      const res = await GET(buildRequest("/api/v1/users/me", { token: signToken(USER_ID) }));
      expect(res.status).toBe(200);
      const body = await json(res);
      expect(body.data).toMatchObject({ id: USER_ID, nationalId: "" });
    } finally {
      warn.mockRestore();
      if (original === undefined) delete process.env.FIELD_ENCRYPTION_KEY;
      else process.env.FIELD_ENCRYPTION_KEY = original;
    }
  });
});

describe("PATCH /api/v1/users/me", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  it("401 when unauthenticated", async () => {
    const res = await PATCH(
      buildRequest("/api/v1/users/me", { method: "PATCH", body: { name: "New Name" } }),
    );
    expect(res.status).toBe(401);
  });

  it("400 when the mobile number lacks a valid country code", async () => {
    user.findById.mockReturnValue(buildQuery(tenantDoc()));
    const res = await PATCH(
      buildRequest("/api/v1/users/me", {
        method: "PATCH",
        token: signToken(USER_ID),
        body: { phone: "0712345678" },
      }),
    );
    expect(res.status).toBe(400);
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("400 when the name is too short", async () => {
    user.findById.mockReturnValue(buildQuery(tenantDoc()));
    const res = await PATCH(
      buildRequest("/api/v1/users/me", {
        method: "PATCH",
        token: signToken(USER_ID),
        body: { name: "A" },
      }),
    );
    expect(res.status).toBe(400);
  });

  it("updates the contact fields and normalises the national id", async () => {
    user.findById
      .mockReturnValueOnce(buildQuery(tenantDoc()))
      .mockReturnValueOnce(
        buildQuery(tenantDoc({ phone: "+254733111222", whatsapp: "+254733111222" })),
      );

    const res = await PATCH(
      buildRequest("/api/v1/users/me", {
        method: "PATCH",
        token: signToken(USER_ID),
        body: {
          name: "Amina Otieno",
          phone: "+254733111222",
          whatsapp: "+254733111222",
          nationalId: "12-345 678",
        },
      }),
    );

    expect(res.status).toBe(200);
    const [filter, update] = user.updateOne.mock.calls[0];
    expect(filter).toEqual({ _id: USER_ID });
    expect(update.$set).toMatchObject({
      name: "Amina Otieno",
      phone: "+254733111222",
      whatsapp: "+254733111222",
    });
    expect(isEncrypted(update.$set.nationalId)).toBe(true);
    expect(decryptField(update.$set.nationalId)).toBe("12345678");
  });

  it("allows clearing the WhatsApp number to fall back to mobile", async () => {
    user.findById.mockReturnValue(buildQuery(tenantDoc()));
    const res = await PATCH(
      buildRequest("/api/v1/users/me", {
        method: "PATCH",
        token: signToken(USER_ID),
        body: { whatsapp: "" },
      }),
    );
    expect(res.status).toBe(200);
    const [, update] = user.updateOne.mock.calls[0];
    expect(update).toEqual({ $set: { whatsapp: "" } });
  });

  it("does not call updateOne when the payload is empty", async () => {
    user.findById.mockReturnValue(buildQuery(tenantDoc()));
    const res = await PATCH(
      buildRequest("/api/v1/users/me", { method: "PATCH", token: signToken(USER_ID), body: {} }),
    );
    expect(res.status).toBe(200);
    expect(user.updateOne).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/v1/users/me — a password without the current one", () => {
  beforeEach(() => {
    resetModelStubs();
  });

  const patch = () =>
    PATCH(
      buildRequest("/api/v1/users/me", {
        method: "PATCH",
        token: signToken(USER_ID),
        body: { password: "a-new-password" },
      }),
    );

  it("403 for an account that already chose a password (a stolen session can't take it over)", async () => {
    user.findById.mockReturnValue(buildQuery(tenantDoc({ passwordSetAt: new Date() })));
    const res = await patch();
    expect(res.status).toBe(403);
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("403 for an old account with no record and no fresh email link", async () => {
    user.findById.mockReturnValue(buildQuery(tenantDoc()));
    const res = await patch();
    expect(res.status).toBe(403);
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("403 once the 30 minutes after the email link have passed", async () => {
    user.findById.mockReturnValue(
      buildQuery(tenantDoc({ passwordSetupUntil: new Date(Date.now() - 1000) })),
    );
    expect((await patch()).status).toBe(403);
  });

  it("sets it within 30 minutes of opening the email link, ends other sessions, keeps this one", async () => {
    user.findById.mockReturnValue(
      buildQuery(tenantDoc({ passwordSetupUntil: new Date(Date.now() + 60_000) })),
    );
    const res = await patch();
    expect(res.status).toBe(200);
    const [, update] = user.updateOne.mock.calls[0];
    expect(update.$set.passwordHash).toEqual(expect.any(String));
    expect(update.$set.passwordSetAt).toBeInstanceOf(Date);
    expect(update.$unset).toEqual({ passwordSetupUntil: 1 });
    expect(update.$inc).toEqual({ tokenVersion: 1 });
    expect(res.headers.get("set-cookie")).toContain("ch-session=");
  });
});
