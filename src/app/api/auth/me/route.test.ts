/** @vitest-environment node */
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  findById: vi.fn(),
}));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: mocks.connect }));
vi.mock("@/lib/managed-owner", () => ({ getManagedOwnerId: vi.fn().mockResolvedValue("") }));
vi.mock("@/lib/crypto", () => ({ decryptFieldOrEmpty: (v: string) => v }));
vi.mock("@/models/User", () => ({
  User: { findById: (...args: unknown[]) => mocks.findById(...args) },
}));

import { GET } from "@/app/api/auth/me/route";
import { getJwtSecret } from "@/lib/jwt";
import { SESSION_IDLE_SECONDS } from "@/lib/session";

const USER = {
  _id: "u1",
  email: "olive@test.co",
  name: "Olive",
  role: "admin",
  isActive: true,
  tokenVersion: 2,
};

function sign(claims: Record<string, unknown>, iatSecondsAgo = 0) {
  const iat = Math.floor(Date.now() / 1000) - iatSecondsAgo;
  return jwt.sign({ userId: "u1", tokenVersion: 2, iat, ...claims }, getJwtSecret(), {
    algorithm: "HS256",
    expiresIn: "7d",
  });
}

function request(token?: string, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/auth/me", {
    headers: { ...(token ? { cookie: `ch-session=${token}` } : {}), ...headers },
  });
}

function userQuery(value: unknown) {
  return { select: () => ({ lean: () => Promise.resolve(value) }) };
}

describe("GET /api/auth/me", () => {
  beforeEach(() => {
    mocks.connect.mockReset().mockResolvedValue(undefined);
    mocks.findById.mockReset().mockReturnValue(userQuery(USER));
  });

  it("keeps the visitor signed in, with no error, when the database is unreachable", async () => {
    mocks.connect.mockRejectedValue(new Error("connection timed out"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(request(sign({ role: "admin", name: "Olive", email: "olive@test.co" })));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull();
    const body = await res.json();
    expect(body).toEqual({
      user: { id: "u1", email: "olive@test.co", name: "Olive", role: "admin" },
      degraded: true,
    });
    // Tried three times before answering from the session.
    expect(mocks.connect).toHaveBeenCalledTimes(3);
  });

  it("recovers when the database answers on a retry", async () => {
    mocks.connect.mockRejectedValueOnce(new Error("blip")).mockResolvedValue(undefined);
    const res = await GET(request(sign({})));
    const body = await res.json();
    expect(body.degraded).toBeUndefined();
    expect(body.user.id).toBe("u1");
  });

  it("signs out a bad token and clears the cookie", async () => {
    const res = await GET(request("not-a-token"));
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toContain("ch-session=;");
  });

  it("keeps a session under the cookie's old name and moves it to the new name", async () => {
    const res = await GET(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: `keja-token=${sign({})}` },
      }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).user.id).toBe("u1");
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/ch-session=[^;]+\./);
    expect(setCookie).toContain("keja-token=;");
  });

  it("prefers the new cookie when both are sent", async () => {
    const res = await GET(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: `keja-token=not-a-token; ch-session=${sign({})}` },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("signing out a bad token clears both cookie names", async () => {
    const res = await GET(
      new Request("http://localhost/api/auth/me", { headers: { cookie: "keja-token=bad" } }),
    );
    expect(res.status).toBe(401);
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("ch-session=;");
    expect(setCookie).toContain("keja-token=;");
  });

  it("signs out after a password reset (tokenVersion changed)", async () => {
    mocks.findById.mockReturnValue(userQuery({ ...USER, tokenVersion: 3 }));
    const res = await GET(request(sign({})));
    expect(res.status).toBe(401);
  });

  it("does not re-issue a fresh session on every call", async () => {
    const res = await GET(request(sign({})));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("carries a role change (member to tenant) into the session at once", async () => {
    const res = await GET(request(sign({ role: "member" })));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain("ch-session=");
    expect((await res.json()).user.role).toBe(USER.role);
  });

  it("does not re-issue when the session's role still matches", async () => {
    const res = await GET(request(sign({ role: USER.role })));
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("renews a session that is older than 12 hours (7 days on the web)", async () => {
    const res = await GET(request(sign({}, 13 * 60 * 60)));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain(`Max-Age=${SESSION_IDLE_SECONDS.web}`);
  });

  it("gives the installed app the 30-day session", async () => {
    const res = await GET(request(sign({}), { "x-app-mode": "standalone" }));
    expect(res.headers.get("set-cookie")).toContain(`Max-Age=${SESSION_IDLE_SECONDS.app}`);
    const token = /ch-session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1] ?? "";
    expect((jwt.decode(token) as { app?: boolean }).app).toBe(true);
  });

  it("returns no user for an anonymous visitor", async () => {
    const res = await GET(request());
    expect(await res.json()).toEqual({ user: null });
  });
});
