import { describe, expect, it } from "vitest";
import { evaluatePolicy, MEMBER_ACTIONS } from "@/lib/authorization-policy";
import { roleLabel } from "@/lib/role-labels";
import { getDashboardAllowedRoles, roleRoute } from "@/lib/role-routes";
import { isHomeSeeker, isRole, isSignupRole, ROLES, SIGNUP_ROLES } from "@/lib/roles";

describe("roles (decision 2026-12-03)", () => {
  it("only members and owners may sign up; tenants and staff are invited", () => {
    expect([...SIGNUP_ROLES]).toEqual(["member", "admin"]);
    for (const invited of ["tenant", "caretaker", "custodian", "broker", "system-admin"]) {
      expect(isSignupRole(invited)).toBe(false);
    }
    expect(isSignupRole("member")).toBe(true);
  });

  it("members and tenants look for homes; nobody else does", () => {
    expect(isHomeSeeker("member")).toBe(true);
    expect(isHomeSeeker("tenant")).toBe(true);
    for (const role of ["admin", "custodian", "caretaker", "broker", "system-admin", "", null]) {
      expect(isHomeSeeker(role)).toBe(false);
    }
  });

  it("every role has a dashboard and a label", () => {
    for (const role of ROLES) {
      expect(roleRoute[role]).toMatch(/^\/dashboard\//);
      expect(roleLabel(role)).not.toBe("");
    }
    expect(roleLabel("member")).toBe("Member");
    expect(isRole("member")).toBe(true);
    expect(isRole("landlord")).toBe(false);
  });

  it("the member dashboard is for members only", () => {
    expect(getDashboardAllowedRoles("/dashboard/member/visits")).toEqual(["member"]);
  });
});

describe("member permissions", () => {
  const actor = { userId: "m1", role: "member" as const, isActive: true };

  it("their own notifications, settings, and invoices (a former tenant keeps them)", () => {
    for (const action of MEMBER_ACTIONS) {
      expect(evaluatePolicy({ actor, action, assignments: [] }).allowed).toBe(true);
    }
  });

  it("never property, tenant, money or chat actions, even with a forged assignment", () => {
    const forged = [
      {
        principalUserId: "m1",
        accessRole: "admin" as const,
        scopeType: "property" as const,
        propertyId: "p1",
        permissions: ["invoice:manage", "tenant:manage", "property:edit"],
        status: "active",
      },
    ];
    for (const action of [
      "property:edit",
      "tenant:manage",
      "invoice:manage",
      "chat:send",
      "unit:read",
    ] as const) {
      const result = evaluatePolicy({
        actor,
        action,
        resource: { propertyId: "p1", ownerId: "m1" },
        assignments: forged,
      });
      expect(result.allowed).toBe(false);
    }
  });
});
