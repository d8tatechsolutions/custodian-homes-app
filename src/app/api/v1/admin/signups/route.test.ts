/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRequest } from "@/test/utils/api-request";
import { getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const session = vi.hoisted(() => ({ current: null as null | { userId: string; role: string } }));
vi.mock("@/lib/auth-scope", () => ({ authenticateSession: async () => session.current }));
vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));

import { GET, lastMonthKeys } from "@/app/api/v1/admin/signups/route";

const { user } = getModelStubs();

describe("lastMonthKeys", () => {
  it("lists the last 12 months in Nairobi time, oldest first", () => {
    // 31 Dec 2026 22:30 UTC is already 1 Jan 2027 in Nairobi.
    const keys = lastMonthKeys(new Date("2026-12-31T22:30:00Z"));
    expect(keys).toHaveLength(12);
    expect(keys[0]).toBe("2026-02");
    expect(keys.at(-1)).toBe("2027-01");
  });
});

describe("GET /api/v1/admin/signups", () => {
  beforeEach(() => {
    resetModelStubs();
    session.current = null;
  });

  it("401 when signed out", async () => {
    expect((await GET(buildRequest("/api/v1/admin/signups"))).status).toBe(401);
  });

  it("403 for anyone but a platform admin", async () => {
    session.current = { userId: "u1", role: "admin" };
    expect((await GET(buildRequest("/api/v1/admin/signups"))).status).toBe(403);
  });

  it("returns a real count for each of the last 12 months, zero where nobody joined", async () => {
    session.current = { userId: "sa", role: "system-admin" };
    const keys = lastMonthKeys(new Date());
    user.aggregate.mockResolvedValue([{ _id: keys.at(-1), count: 7 }]);

    const res = await GET(buildRequest("/api/v1/admin/signups"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { month: string; count: number }[] };
    expect(body.data).toHaveLength(12);
    expect(body.data.at(-1)).toEqual({ month: keys.at(-1), count: 7 });
    expect(body.data[0].count).toBe(0);
  });
});
