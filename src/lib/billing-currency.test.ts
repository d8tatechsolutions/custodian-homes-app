/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, createModelStub } from "@/test/utils/model-mocks";

vi.mock("@/models/Property", () => ({ Property: createModelStub() }));
vi.mock("@/models/Lease", () => ({ Lease: createModelStub() }));

import { billingCurrency, propertyCurrencies } from "@/lib/billing-currency";
import { pickCurrencyFor } from "@/lib/currency";
import { Lease } from "@/models/Lease";
import { Property } from "@/models/Property";

type Stub = ReturnType<typeof createModelStub>;
const property = Property as unknown as Stub;
const lease = Lease as unknown as Stub;
const ID = "64b7f0c2a1b2c3d4e5f60718";
const ID2 = "64b7f0c2a1b2c3d4e5f60719";

beforeEach(() => {
  vi.clearAllMocks();
  property.findById.mockReturnValue(buildQuery(null));
  lease.findById.mockReturnValue(buildQuery(null));
});

describe("which currency a bill uses (client decision 2026-12-11)", () => {
  it("takes the lease's, then the property's, else KES", async () => {
    lease.findById.mockReturnValue(buildQuery({ currency: "USD" }));
    property.findById.mockReturnValue(buildQuery({ currency: "UGX" }));
    expect(await billingCurrency({ leaseId: ID, propertyId: ID2 })).toBe("USD");
    lease.findById.mockReturnValue(buildQuery(null));
    expect(await billingCurrency({ leaseId: ID, propertyId: ID2 })).toBe("UGX");
    property.findById.mockReturnValue(buildQuery({}));
    expect(await billingCurrency({ propertyId: ID2 })).toBe("KES");
  });

  it("never looks up an invalid id", async () => {
    expect(await billingCurrency({ leaseId: "x", propertyId: "p1" })).toBe("KES");
    expect(lease.findById).not.toHaveBeenCalled();
    expect(property.findById).not.toHaveBeenCalled();
  });

  it("maps many properties at once", async () => {
    property.find.mockReturnValue(buildQuery([{ _id: ID, currency: "USD" }, { _id: ID2 }]));
    const map = await propertyCurrencies([ID, ID2, "bad", ""]);
    expect(map.get(ID)).toBe("USD");
    expect(map.get(ID2)).toBe("KES");
    expect(property.find.mock.calls[0][0]).toEqual({ _id: { $in: [ID, ID2] } });
  });

  it("lets listings choose the country's currency or USD only", () => {
    expect(pickCurrencyFor("KE")).toBe("KES");
    expect(pickCurrencyFor("SO")).toBe("USD");
    expect(pickCurrencyFor("KE", "USD")).toBe("USD");
    expect(pickCurrencyFor("KE", "UGX")).toBeNull();
    expect(pickCurrencyFor("UG", "")).toBe("UGX");
  });
});
