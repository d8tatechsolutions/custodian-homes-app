import { describe, expect, it } from "vitest";
import {
  adminNav,
  brokerNav,
  buildDashboardNav,
  caretakerNav,
  caretakerNavWithTenants,
  custodianNav,
  findGroupForPath,
  groupNavItems,
  memberNav,
  systemAdminNav,
  tenantNav,
  tenantSubRoutes,
} from "@/config/dashboardNav";

describe("tenant navigation", () => {
  it("includes the tenant discovery and favourites entries", () => {
    expect(tenantNav.map((item) => item.label)).toEqual([
      "Overview",
      "My Home",
      "Visits",
      "Payments",
      "Requests",
      "Messages",
      "Documents",
      "Purchases",
      "Find a Home",
      "Favourites",
      "Notifications",
      "Settings",
      "History",
      "Marketplace",
    ]);
  });

  it("routes each entry to its consolidated page, keeping Browse external", () => {
    expect(tenantNav.map((item) => item.to)).toEqual([
      "/dashboard/tenant",
      "/dashboard/tenant/home",
      "/dashboard/tenant/visits",
      "/dashboard/tenant/payments",
      "/dashboard/tenant/requests",
      "/dashboard/tenant/messages",
      "/dashboard/tenant/documents",
      "/dashboard/tenant/purchases",
      "/properties",
      "/dashboard/tenant/favourites",
      "/dashboard/tenant/notifications",
      "/dashboard/tenant/settings",
      "/dashboard/tenant/history",
      "/marketplace",
    ]);
    // The Marketplace waits for broker listings to be switched on.
    expect(tenantNav.find((item) => item.to === "/marketplace")?.releaseFlag).toBe("brokerBids");
  });

  it("derives sub-routes from the internal entries only", () => {
    expect(tenantSubRoutes).toEqual([
      "/dashboard/tenant/home",
      "/dashboard/tenant/visits",
      "/dashboard/tenant/payments",
      "/dashboard/tenant/requests",
      "/dashboard/tenant/messages",
      "/dashboard/tenant/documents",
      "/dashboard/tenant/purchases",
      "/dashboard/tenant/favourites",
      "/dashboard/tenant/notifications",
      "/dashboard/tenant/settings",
      "/dashboard/tenant/history",
    ]);
  });
});

describe("admin navigation", () => {
  it("provides full admin dashboard sections pointing to /dashboard/admin", () => {
    expect(adminNav.some((item) => item.to === "/dashboard/admin")).toBe(true);
    expect(adminNav.some((item) => item.to === "/dashboard/admin/portfolio")).toBe(true);
    expect(adminNav.some((item) => item.to === "/dashboard/admin/units")).toBe(true);
    expect(adminNav.some((item) => item.to === "/dashboard/admin/tenants")).toBe(true);
    expect(adminNav.some((item) => item.to === "/dashboard/admin/accounting")).toBe(true);
    expect(adminNav.some((item) => item.to === "/dashboard/admin/team")).toBe(true);
    expect(adminNav.some((item) => item.to === "/dashboard/admin/brokers")).toBe(true);
  });
});

describe("manager navigation is unaffected", () => {
  it("keeps applications and move requests on the manager dashboard", () => {
    expect(adminNav.some((item) => item.to === "/dashboard/admin/applications")).toBe(true);
    expect(adminNav.some((item) => item.to === "/dashboard/admin/move-requests")).toBe(true);
  });

  it("still hides applications from caretakers", () => {
    expect(caretakerNav.some((item) => item.to === "/dashboard/caretaker/applications")).toBe(
      false,
    );
  });
});

describe("custodian navigation", () => {
  it("includes Communications", () => {
    expect(custodianNav.some((item) => item.to === "/dashboard/custodian/communications")).toBe(
      true,
    );
  });
});

describe("system admin navigation", () => {
  it("includes Communications", () => {
    expect(
      systemAdminNav.some((item) => item.to === "/dashboard/system-admin/communications"),
    ).toBe(true);
  });
});

describe("broker navigation", () => {
  it("includes broker specific sections pointing to /dashboard/broker", () => {
    expect(brokerNav.map((item) => item.to)).toEqual([
      "/dashboard/broker",
      "/dashboard/broker/listings",
      "/dashboard/broker/developments",
      "/dashboard/broker/authorizations",
      "/dashboard/broker/prospects",
      "/dashboard/broker/messages",
      "/dashboard/broker/commissions",
      "/dashboard/broker/profile",
      "/dashboard/broker/settings",
      "/dashboard/broker/history",
      "/properties",
      "/marketplace",
    ]);
  });
});

describe("nav grouping", () => {
  const allNavs = [
    adminNav,
    caretakerNav,
    caretakerNavWithTenants,
    custodianNav,
    brokerNav,
    systemAdminNav,
    tenantNav,
    buildDashboardNav("admin"),
  ];
  const knownGroups = new Set([
    "overview",
    "properties",
    "listings",
    "home",
    "people",
    "operations",
    "finance",
    "administration",
    "browse",
    "account",
  ]);

  it("assigns every configured item a known group", () => {
    for (const nav of allNavs) {
      for (const item of nav) {
        expect(item.group, `${item.label} (${item.to})`).toBeDefined();
        expect(knownGroups.has(item.group as string), `${item.label} (${item.to})`).toBe(true);
      }
    }
  });

  it("gathers each group once, in the same order for every role", () => {
    expect(groupNavItems(adminNav).map((g) => [g.id, g.label, g.items.length])).toEqual([
      ["overview", "Overview", 1],
      ["properties", "Properties", 4],
      ["people", "People", 7],
      ["operations", "Operations", 6],
      ["finance", "Finance", 1],
      ["administration", "Administration", 2],
      ["account", "Account", 3],
      ["browse", "Browse", 2],
    ]);
    // Links added after the base list (privileges, release flags) join their group.
    for (const nav of allNavs) {
      const ids = groupNavItems(nav).map((g) => g.id);
      expect(new Set(ids).size, ids.join(",")).toBe(ids.length);
    }
    expect(
      groupNavItems(caretakerNavWithTenants)
        .find((g) => g.id === "people")
        ?.items.map((i) => i.label),
    ).toEqual(["Move Requests", "Tenants", "Applications"]);
  });

  it("every signed-in menu can reach Find a Home", () => {
    for (const nav of allNavs) expect(nav.some((item) => item.to === "/properties")).toBe(true);
  });

  it("shows the new pages only to the roles the server allows (decisions 2026-11-30)", () => {
    const paths = (nav: { to: string }[]) => nav.map((i) => i.to);
    expect(paths(adminNav)).toEqual(
      expect.arrayContaining(["/dashboard/admin/leads", "/dashboard/admin/access"]),
    );
    expect(paths(custodianNav)).toContain("/dashboard/custodian/leads");
    expect(paths(systemAdminNav)).toEqual(
      expect.arrayContaining([
        "/dashboard/system-admin/leads",
        "/dashboard/system-admin/claims",
        "/dashboard/system-admin/attributions",
      ]),
    );
    // Caretakers can't read leads on the server, so they get no Leads link.
    expect(paths(caretakerNav).some((p) => p.endsWith("/leads"))).toBe(false);
  });

  it("tenant menu: Overview, My home, Account, Browse", () => {
    expect(groupNavItems(tenantNav).map((g) => [g.id, g.items.length])).toEqual([
      ["overview", 1],
      ["home", 7],
      ["account", 3],
      ["browse", 3],
    ]);
  });

  it("member menu: Overview, Home search, Account, Browse (decision 2026-12-03)", () => {
    expect(groupNavItems(memberNav).map((g) => [g.id, g.items.length])).toEqual([
      ["overview", 1],
      ["search", 3],
      ["account", 4],
      ["browse", 3],
    ]);
    expect(memberNav.map((i) => i.to)).toContain("/dashboard/member/purchases");
  });

  it("groups broker messages under operations, commissions under finance and profile under account", () => {
    expect(groupNavItems(brokerNav).map((g) => [g.id, g.items.length])).toEqual([
      ["overview", 1],
      ["listings", 2],
      ["people", 2],
      ["operations", 1],
      ["finance", 1],
      ["account", 3],
      ["browse", 2],
    ]);
  });

  it("skips items without a group", () => {
    const plain = { ...adminNav[0], group: undefined };
    expect(groupNavItems([plain])).toEqual([]);
    expect(groupNavItems([])).toEqual([]);
  });
});

describe("findGroupForPath", () => {
  const adminGroups = groupNavItems(adminNav);
  const tenantGroups = groupNavItems(tenantNav);

  it("matches root routes exactly", () => {
    expect(findGroupForPath(adminGroups, "/dashboard/admin")).toBe("overview");
    expect(findGroupForPath(adminGroups, "/dashboard/admin/portfolio")).not.toBe("overview");
  });

  it("matches nested routes by prefix", () => {
    expect(findGroupForPath(adminGroups, "/dashboard/admin/portfolio/123")).toBe("properties");
    expect(findGroupForPath(adminGroups, "/dashboard/admin/notifications")).toBe("account");
    expect(findGroupForPath(adminGroups, "/dashboard/admin/settings")).toBe("account");
  });

  it("resolves tenant deep links and external routes", () => {
    expect(findGroupForPath(tenantGroups, "/dashboard/tenant/favourites")).toBe("browse");
    expect(findGroupForPath(tenantGroups, "/properties")).toBe("browse");
  });

  it("returns null for unknown paths or empty groups", () => {
    expect(findGroupForPath(adminGroups, "/dashboard/admin/unknown")).toBeNull();
    expect(findGroupForPath([], "/dashboard/admin")).toBeNull();
  });
});
