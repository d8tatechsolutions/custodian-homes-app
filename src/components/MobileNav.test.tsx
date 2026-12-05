import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MobileNav } from "@/components/MobileNav";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("@/components/ThemeToggle", () => ({ ThemeToggle: () => null }));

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

  it("signed in: no Sign in and no second dashboard button (the account menu has them)", async () => {
    render(<MobileNav links={LINKS.slice(0, 1)} signedIn />);
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Go to dashboard" })).toBeNull();
    expect(screen.getByRole("link", { name: "Properties" })).toHaveAttribute("href", "/properties");
  });

  it("shows links under their group headings, with hints, in the order given", async () => {
    render(
      <MobileNav
        links={[
          { href: "/", label: "Home" },
          { href: "/properties", label: "Find a Home", hint: "Homes to rent", group: "Homes" },
          { href: "/marketplace", label: "Marketplace", hint: "Homes to buy", group: "Homes" },
          { href: "/pricing", label: "Pricing", group: "Custodian Homes" },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(screen.getByText("Homes", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("Homes to rent")).toBeInTheDocument();
    const hrefs = within(screen.getByRole("navigation", { name: "Menu" }))
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/", "/properties", "/marketplace", "/pricing"]);
  });
});
