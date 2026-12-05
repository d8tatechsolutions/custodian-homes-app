/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest } from "@/test/utils/api-request";

const m = vi.hoisted(() => ({
  auth: vi.fn(),
  getKyc: vi.fn(),
  saveIdNumber: vi.fn(),
}));
vi.mock("@/lib/auth-scope", () => ({ authenticateSession: m.auth }));
vi.mock("@/lib/kyc-service", async () => {
  const actual = await vi.importActual<typeof import("@/lib/kyc-service")>("@/lib/kyc-service");
  return { ...actual, getKyc: m.getKyc, saveIdNumber: m.saveIdNumber };
});
vi.mock("@/lib/rate-limit", () => ({ rateLimit: vi.fn().mockResolvedValue(null) }));

import { GET, PUT } from "@/app/api/v1/users/me/kyc/route";
import { ID_NUMBER_LOCKED_MESSAGE, KycError } from "@/lib/kyc-service";

const VIEW = { role: "tenant", idNumber: { value: "", needed: false, locked: false } };

const put = (body: unknown) => PUT(buildRequest("/api/v1/users/me/kyc", { method: "PUT", body }));

beforeEach(() => {
  m.auth.mockReset().mockResolvedValue({ userId: "u1", role: "tenant" });
  m.getKyc.mockReset().mockResolvedValue(VIEW);
  m.saveIdNumber.mockReset().mockResolvedValue(VIEW);
});

describe("GET /api/v1/users/me/kyc", () => {
  it("401 when signed out", async () => {
    m.auth.mockResolvedValue(null);
    expect((await GET(buildRequest("/api/v1/users/me/kyc"))).status).toBe(401);
    expect(m.getKyc).not.toHaveBeenCalled();
  });

  it("returns the caller's own details, never cached", async () => {
    const res = await GET(buildRequest("/api/v1/users/me/kyc", { query: { userId: "other" } }));
    expect(res.status).toBe(200);
    expect(m.getKyc).toHaveBeenCalledWith("u1");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ data: VIEW });
  });

  it("an unexpected error is a plain 500 without its message", async () => {
    m.getKyc.mockRejectedValue(new Error("connection string mongodb://secret"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(buildRequest("/api/v1/users/me/kyc"));
    log.mockRestore();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Could not load your details" });
  });
});

describe("PUT /api/v1/users/me/kyc", () => {
  it("401 when signed out", async () => {
    m.auth.mockResolvedValue(null);
    expect((await put({ idNumber: "12345678" })).status).toBe(401);
    expect(m.saveIdNumber).not.toHaveBeenCalled();
  });

  it("saves on the caller's own record only; a userId in the body is ignored", async () => {
    const res = await put({ idNumber: "12345678", userId: "someone-else" });
    expect(res.status).toBe(200);
    expect(m.saveIdNumber).toHaveBeenCalledWith("u1", "12345678", { userId: "u1", role: "tenant" });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("400 with the reason for a bad number or a query object", async () => {
    const bad = await put({ idNumber: "12" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe(
      "Enter a valid ID or passport number (4 to 32 letters or digits)",
    );
    expect((await put({ idNumber: { $ne: null } })).status).toBe(400);
    expect((await put(null)).status).toBe(400);
    expect(m.saveIdNumber).not.toHaveBeenCalled();
  });

  it("409 with the explanation once the number has been checked", async () => {
    m.saveIdNumber.mockRejectedValue(new KycError(ID_NUMBER_LOCKED_MESSAGE, 409));
    const res = await put({ idNumber: "87654321" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(ID_NUMBER_LOCKED_MESSAGE);
  });
});
