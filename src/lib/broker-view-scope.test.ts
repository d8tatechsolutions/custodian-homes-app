/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

const scopeMock = vi.hoisted(() => vi.fn());
vi.mock("@/models/Property", () => ({ Property: getModelStubs().property }));
vi.mock("@/lib/permissions", () => ({ getAdminAssignmentScope: scopeMock }));

import { brokerViewScope, scopedBrokerFilter } from "@/lib/broker-view-scope";

const { property } = getModelStubs();

beforeEach(() => {
  resetModelStubs();
  scopeMock.mockResolvedValue({ propertyScopeIds: ["managed"], assignedUnitIds: [] });
  property.find.mockReturnValue(buildQuery([{ _id: "owned" }]));
});

describe("brokerViewScope", () => {
  it("refuses tenants, caretakers and custodians", async () => {
    for (const role of ["tenant", "caretaker", "custodian"]) {
      expect(await brokerViewScope("u", role)).toEqual({ kind: "forbidden" });
    }
  });

  it("gives an owner the properties they own or manage", async () => {
    expect(await brokerViewScope("owner", "admin")).toEqual({
      kind: "properties",
      propertyIds: ["owned", "managed"],
    });
    expect(property.find).toHaveBeenCalledWith({ ownerId: "owner" });
  });

  it("keeps a broker to their own rows even if another broker id is asked for", () => {
    expect(
      scopedBrokerFilter({ kind: "broker", brokerId: "me" }, { brokerId: "someone-else" }),
    ).toEqual({ brokerId: "me" });
  });

  it("never lets an owner widen past their properties", () => {
    const scope = { kind: "properties" as const, propertyIds: ["owned"] };
    expect(scopedBrokerFilter(scope, {})).toEqual({ propertyId: { $in: ["owned"] } });
    expect(scopedBrokerFilter(scope, { propertyId: "owned" })).toEqual({ propertyId: "owned" });
    expect(scopedBrokerFilter(scope, { propertyId: "theirs" })).toBeNull();
  });
});
