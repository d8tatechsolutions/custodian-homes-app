/** @vitest-environment node */
import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SO as so } from "@/lib/i18n/so";
import { SW as sw } from "@/lib/i18n/sw";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const notify = vi.hoisted(() => ({ notifyUser: vi.fn() }));
const limit = vi.hoisted(() => ({ hitDurableLimit: vi.fn() }));

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => notify);
vi.mock("@/lib/durable-rate-limit", () => limit);
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));

import { wantsEmail } from "@/lib/notification-preferences";
import {
  alertAccount,
  DEVICE_COOKIE,
  deviceName,
  noteSignIn,
  noteWrongPassword,
  SECURITY_ALERT_COPY,
} from "@/lib/security-alerts";

const { user } = getModelStubs();
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";
const request = (cookie = "") =>
  new Request("https://example.test/api/auth", { headers: { cookie, "user-agent": ANDROID } });
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

beforeEach(() => {
  resetModelStubs();
  notify.notifyUser.mockReset().mockResolvedValue(true);
  limit.hitDurableLimit.mockReset().mockResolvedValue({ limited: false });
  user.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("account alerts", () => {
  it("remembers the first device silently and sets a cookie scripts cannot read", async () => {
    user.findById.mockReturnValue(buildQuery({ role: "tenant", knownDevices: [] }));
    const response = NextResponse.json({});
    await noteSignIn(request(), response, "u1");
    await settle();
    expect(notify.notifyUser).not.toHaveBeenCalled();
    const cookie = response.cookies.get(DEVICE_COOKIE);
    expect(cookie?.httpOnly).toBe(true);
    // Only a hash is kept.
    expect(JSON.stringify(user.updateOne.mock.calls)).not.toContain(cookie?.value);
  });

  it("warns about a new device, and not about a known one", async () => {
    user.findById.mockReturnValue(buildQuery({ role: "tenant", knownDevices: [{ hash: "x" }] }));
    const response = NextResponse.json({});
    await noteSignIn(request(), response, "u1");
    await settle();
    expect(notify.notifyUser).toHaveBeenCalledTimes(1);
    const [, notice] = notify.notifyUser.mock.calls[0];
    expect(notice).toMatchObject({
      type: "security:alert",
      link: "/dashboard/tenant/settings/security",
      channels: ["in-app", "email"],
    });
    expect(notice.body).toContain("Chrome, Android");

    // The same browser comes back with its cookie.
    const hash = user.updateOne.mock.calls[0][1].$push.knownDevices.$each[0].hash;
    user.findById.mockReturnValue(buildQuery({ role: "tenant", knownDevices: [{ hash }] }));
    notify.notifyUser.mockClear();
    const device = response.cookies.get(DEVICE_COOKIE)?.value;
    await noteSignIn(request(`${DEVICE_COOKIE}=${device}`), NextResponse.json({}), "u1");
    await settle();
    expect(notify.notifyUser).not.toHaveBeenCalled();
  });

  it("never fails a sign-in", async () => {
    user.findById.mockImplementation(() => {
      throw new Error("down");
    });
    await expect(noteSignIn(request(), NextResponse.json({}), "u1")).resolves.toBeUndefined();
  });

  it("tells the owner about wrong passwords only past the limit, once an hour", async () => {
    user.findById.mockReturnValue(buildQuery({ role: "admin" }));
    noteWrongPassword("u1", request());
    await settle();
    expect(notify.notifyUser).not.toHaveBeenCalled();
    limit.hitDurableLimit.mockResolvedValue({ limited: true });
    noteWrongPassword("u1", request());
    noteWrongPassword("u1", request());
    await settle();
    const ids = notify.notifyUser.mock.calls.map(([, notice]) => notice.data.eventId);
    expect(new Set(ids).size).toBe(1);
  });

  it("always emails, whatever the person's switches say", () => {
    const off = { role: "admin", settings: { emailNotifications: false } };
    expect(wantsEmail(off, "security:alert")).toBe(true);
    expect(wantsEmail(off, "invoice:paid")).toBe(false);
  });

  it("is translated", () => {
    for (const { title, body } of Object.values(SECURITY_ALERT_COPY)) {
      for (const words of [sw, so] as Record<string, string>[]) {
        expect(words[title]).toBeTruthy();
        const marks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
        expect(marks(words[body])).toEqual(marks(body));
      }
    }
  });

  it("names devices simply", () => {
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Version/17.0 Safari/604.1")).toBe(
      "Safari, iPhone",
    );
    expect(deviceName("")).toBe("");
  });

  it("says nothing for an account that does not exist", async () => {
    user.findById.mockReturnValue(buildQuery(null));
    alertAccount("gone", "password-changed");
    await settle();
    expect(notify.notifyUser).not.toHaveBeenCalled();
  });
});
