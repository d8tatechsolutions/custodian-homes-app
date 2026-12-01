/** @vitest-environment node */
import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest, signToken } from "@/test/utils/api-request";
import { makeObjectId } from "@/test/utils/factories";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/auth-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth-scope")>();
  const { authenticate } = await import("@/lib/permissions");
  return { ...actual, authenticateSession: async (request: Request) => authenticate(request) };
});
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));

import { POST } from "@/app/api/auth/security/route";

const { user } = getModelStubs();
const ID = makeObjectId("security-user");
let HASH = "";

const call = (body: unknown, signedIn = true) =>
  POST(
    buildRequest("/api/auth/security", {
      method: "POST",
      body,
      token: signedIn ? signToken(ID) : undefined,
    }),
  );

describe("POST /api/auth/security", () => {
  beforeEach(async () => {
    resetModelStubs();
    HASH ||= await bcrypt.hash("old-password", 4);
    user.findById.mockReturnValue(
      buildQuery({ _id: ID, email: "a@b.co", role: "tenant", passwordHash: HASH, tokenVersion: 2 }),
    );
  });

  it("401 when signed out", async () => {
    expect((await call({ action: "sign-out-other-devices" }, false)).status).toBe(401);
  });

  it("refuses a wrong current password and changes nothing", async () => {
    const res = await call({
      action: "change-password",
      currentPassword: "guess",
      newPassword: "a-new-password",
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Your current password is not correct.");
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("refuses a short new password", async () => {
    const res = await call({
      action: "change-password",
      currentPassword: "old-password",
      newPassword: "short",
    });
    expect(res.status).toBe(400);
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("changes the password, ends every other session and keeps this device signed in", async () => {
    const res = await call({
      action: "change-password",
      currentPassword: "old-password",
      newPassword: "a-new-password",
    });
    expect(res.status).toBe(200);
    const [, update] = user.updateOne.mock.calls[0];
    expect(update.$set.tokenVersion).toBe(3);
    expect(await bcrypt.compare("a-new-password", update.$set.passwordHash)).toBe(true);
    expect(update.$set.passwordSetAt).toBeInstanceOf(Date);
    expect(res.headers.get("set-cookie")).toContain("ch-session=");
  });

  it("signs out other devices without touching the password", async () => {
    const res = await call({ action: "sign-out-other-devices" });
    expect(res.status).toBe(200);
    const [, update] = user.updateOne.mock.calls[0];
    expect(update.$set).toEqual({ tokenVersion: 3 });
  });

  it("rejects unknown actions and extra fields", async () => {
    expect((await call({ action: "delete-account" })).status).toBe(400);
    expect((await call({ action: "sign-out-other-devices", userId: "x" })).status).toBe(400);
  });
});
