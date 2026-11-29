import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MobileNav } from "@/components/MobileNav";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

const LINKS = [
  { href: "/properties", label: "Properties" },
  { href: "/dashboard/caretaker", label: "Dashboard" },
];

describe("MobileNav", () => {
  it("offers Sign in to signed-out visitors", async () => {
    render(<MobileNav links={LINKS.slice(0, 1)} />);
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/auth");
  });

  it("offers the dashboard, not Sign in, to signed-in users", async () => {
    render(<MobileNav links={LINKS} dashboardHref="/dashboard/caretaker" />);
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    expect(screen.getByRole("link", { name: "Go to dashboard" })).toHaveAttribute(
      "href",
      "/dashboard/caretaker",
    );
    // Not listed twice.
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();
  });
});
