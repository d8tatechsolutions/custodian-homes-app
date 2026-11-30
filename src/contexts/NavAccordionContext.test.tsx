import { render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { NavAccordionProvider, useNavAccordion } from "@/contexts/NavAccordionContext";

/** Stands in for DashboardShell: opens the group of the current page on mount. */
function Page({ group }: { group: string | null }) {
  const { openGroup, setOpenGroup } = useNavAccordion();
  useEffect(() => {
    if (group) setOpenGroup(group);
  }, [group, setOpenGroup]);
  return <p>open: {openGroup ?? "none"}</p>;
}

// Passed as a spread: the prop is the dashboard role, not an ARIA role.
const OWNER = { role: "admin" };

afterEach(() => window.localStorage.clear());

describe("NavAccordionProvider", () => {
  it("keeps the current page's group after a reload instead of the saved one", () => {
    window.localStorage.setItem("keja-nav-open-group", "overview");
    render(
      <NavAccordionProvider {...OWNER}>
        <Page group="operations" />
      </NavAccordionProvider>,
    );
    expect(screen.getByText("open: operations")).toBeInTheDocument();
  });

  it("restores the saved group when the page has none", () => {
    window.localStorage.setItem("keja-nav-open-group", "people");
    render(
      <NavAccordionProvider {...OWNER}>
        <Page group={null} />
      </NavAccordionProvider>,
    );
    expect(screen.getByText("open: people")).toBeInTheDocument();
  });
});
