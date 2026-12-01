import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { PropertyCard } from "@/components/PropertyCard";
import type { Property } from "@/data/properties";

const base: Property = {
  id: "a".repeat(24),
  title: "Test Property",
  type: "apartment",
  location: "Test Location",
  price: 1000,
  description: "Test desc",
  images: ["/test.jpg"],
  amenities: ["Wi-Fi"],
  status: "available",
  published: true,
  ownerId: "o1",
  caretakerIds: [],
  beds: 2,
  baths: 1,
  area: 50,
};

describe("PropertyCard", () => {
  it("renders the title and location", () => {
    render(<PropertyCard property={base} />);
    expect(screen.getByRole("heading", { name: "Test Property" })).toBeInTheDocument();
    expect(screen.getByText("Test Location")).toBeInTheDocument();
  });

  it("shows the exact number of vacant units", () => {
    const { container } = render(
      <PropertyCard property={{ ...base, unitsTotal: 12, unitsVacant: 4 }} />,
    );
    expect(container.textContent).toContain("4 of 12 units vacant");
    expect(container.textContent).not.toContain("occupied");
  });

  it("says 'unit' for a single unit", () => {
    const { container } = render(
      <PropertyCard property={{ ...base, unitsTotal: 1, unitsVacant: 1 }} />,
    );
    expect(container.textContent).toContain("1 of 1 unit vacant");
  });

  it("shows nothing for a property without units", () => {
    const { container } = render(
      <PropertyCard property={{ ...base, unitsTotal: 0, unitsVacant: 0 }} />,
    );
    expect(container.textContent).not.toContain("vacant");
  });

  it("staff cards add occupied and under-maintenance counts, hiding zeros", () => {
    const { container, rerender } = render(
      <PropertyCard
        property={{
          ...base,
          unitsTotal: 10,
          unitsVacant: 3,
          unitsOccupied: 6,
          unitsMaintenance: 1,
        }}
      />,
    );
    expect(container.textContent).toContain("3 of 10 units vacant");
    expect(container.textContent).toContain("6 occupied");
    expect(container.textContent).toContain("1 under maintenance");
    rerender(
      <PropertyCard
        property={{ ...base, unitsTotal: 6, unitsVacant: 6, unitsOccupied: 0, unitsMaintenance: 0 }}
      />,
    );
    expect(container.textContent).not.toContain("occupied");
    expect(container.textContent).not.toContain("maintenance");
  });
});

describe("PropertyCard counts by use", () => {
  it("a building with shops shows homes and shops separately", () => {
    const { container } = render(
      <PropertyCard
        property={{
          ...base,
          unitsTotal: 16,
          unitsVacant: 4,
          unitsByUse: {
            residential: { total: 12, vacant: 3 },
            commercial: { total: 4, vacant: 1 },
          },
        }}
      />,
    );
    expect(container.textContent).toContain("Homes: 3 of 12 vacant");
    expect(container.textContent).toContain("Shops: 1 of 4 vacant");
  });

  it("homes only keeps the simple line", () => {
    const { container } = render(
      <PropertyCard
        property={{
          ...base,
          unitsTotal: 12,
          unitsVacant: 4,
          unitsByUse: { residential: { total: 12, vacant: 4 } },
        }}
      />,
    );
    expect(container.textContent).toContain("4 of 12 units vacant");
    expect(container.textContent).not.toContain("Homes:");
  });
});
