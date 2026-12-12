import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard/caretaker",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ signOut: vi.fn() }) }));

import { AccountMenu } from "@/components/AccountMenu";
import { publicMenuLinks } from "@/components/SiteHeader";
import type { AuthUser } from "@/hooks/use-auth";

const user = {
  id: "u1",
  name: "TEST - Caretaker",
  email: "caretaker@example.com",
  role: "caretaker",
} as unknown as AuthUser;

async function openMenu(siteLinks?: ReturnType<typeof publicMenuLinks>, inDashboard = false) {
  const actor = userEvent.setup();
  render(<AccountMenu user={user} siteLinks={siteLinks} inDashboard={inDashboard} />);
  await actor.click(screen.getByRole("button", { name: "Account menu" }));
  return screen.findByRole("menu");
}

describe("AccountMenu (decision 2026-12-06)", () => {
  it("holds Dashboard, Settings and Sign out", async () => {
    const menu = await openMenu();
    expect(menu).toHaveTextContent("Dashboard");
    expect(screen.getByRole("menuitem", { name: "Settings" })).toHaveAttribute(
      "href",
      "/dashboard/caretaker/settings",
    );
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();
  });

  it("inside a dashboard lists the site's links once, for screens below 1024px", async () => {
    const links = publicMenuLinks({ marketplace: true, role: "caretaker" });
    await openMenu(links);
    for (const name of ["Home", "Find a Home", "Marketplace", "Saved", "Pricing"]) {
      expect(screen.getAllByRole("menuitem", { name })).toHaveLength(1);
    }
    expect(screen.getByRole("menuitem", { name: "Saved" })).toHaveAttribute("href", "/saved");
    expect(screen.getByText("Custodian Homes").closest("div.lg\\:hidden")).not.toBeNull();
  });

  it("inside a dashboard leaves out Dashboard: Overview opens it (decision 2026-12-12)", async () => {
    await openMenu(publicMenuLinks({ marketplace: true, role: "caretaker" }), true);
    expect(screen.queryByRole("menuitem", { name: "Dashboard" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: "Settings" })).toBeInTheDocument();
  });

  it("on public pages leaves the site's links to the page's own menu", async () => {
    await openMenu();
    expect(screen.queryByRole("menuitem", { name: "Find a Home" })).toBeNull();
  });
});
