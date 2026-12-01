/** @vitest-environment node */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/lib/mongoose", () => ({ connectToDatabase: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/models/User", () => ({ User: getModelStubs().user }));

import { GET, POST } from "@/app/api/v1/marketing/unsubscribe/route";
import { unsubscribeUrl } from "@/lib/marketing-digest";

const { user } = getModelStubs();
const ID = "c".repeat(24);

const req = (url: string, method = "GET") =>
  new NextRequest(url.replace(/^https?:\/\/[^/]+/, "http://localhost"), {
    method,
    headers: { "user-agent": "test" },
  });

describe("/api/v1/marketing/unsubscribe", () => {
  beforeEach(() => resetModelStubs());

  it("a signed link turns marketing email off and shows the confirmation page", async () => {
    const res = await GET(req(unsubscribeUrl(ID)));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toMatch(/\/unsubscribed$/);
    expect(user.updateOne).toHaveBeenCalledWith(
      { _id: ID },
      { $set: { "settings.marketingEmails": false } },
    );
  });

  it("a forged or edited link changes nothing", async () => {
    const res = await GET(req(`http://localhost/api/v1/marketing/unsubscribe?u=${ID}&t=forged`));
    expect(res.headers.get("location")).toMatch(/\/unsubscribed\?error=1$/);
    const other = unsubscribeUrl(ID).replace(`u=${ID}`, `u=${"d".repeat(24)}`);
    await GET(req(other));
    expect(user.updateOne).not.toHaveBeenCalled();
  });

  it("supports the mail providers' one-click POST", async () => {
    const res = await POST(req(unsubscribeUrl(ID), "POST"));
    expect(res.status).toBe(200);
    expect(user.updateOne).toHaveBeenCalled();
  });
});
