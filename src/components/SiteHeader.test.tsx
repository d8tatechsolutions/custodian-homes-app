import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/components/ThemeToggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/hooks/use-fx", () => ({ useReleaseFlags: () => ({ flags: { brokerBids: true } }) }));

import { SiteHeader } from "@/components/SiteHeader";

describe("SiteHeader, signed out (decision 2026-12-06)", () => {
  it("shows the Find a Home button only where the bar's links are hidden (640–1023px)", () => {
    render(<SiteHeader />);
    const nav = screen.getByRole("navigation", { name: "Main menu" });
    expect(nav).toHaveClass("hidden", "lg:flex");
    expect(within(nav).getByRole("link", { name: "Find a Home" })).toHaveAttribute(
      "href",
      "/properties",
    );

    const buttons = screen
      .getAllByRole("link", { name: "Find a Home" })
      .filter((link) => !nav.contains(link));
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveClass("hidden", "sm:inline-flex", "lg:hidden");
  });
});
