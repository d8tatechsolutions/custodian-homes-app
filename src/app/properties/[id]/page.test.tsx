import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const create = vi.fn().mockResolvedValue({});
  const push = vi.fn();
  const toast = vi.fn();
  return {
    create,
    push,
    toast,
    unitDetails: [] as unknown[],
    user: { id: "u1", role: "tenant", name: "Amina", email: "amina@home.co" } as {
      id: string;
      role: string;
      name: string;
      email: string;
    },
    useProperty: vi.fn(),
    useApplications: vi.fn(),
  };
});

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "prop-1" }),
  useRouter: () => ({ push: mocks.push, replace: vi.fn() }),
  usePathname: () => "/properties/prop-1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/image", () => ({
  default: () => <div aria-hidden="true" />,
}));
vi.mock("@/components/SiteHeader", () => ({ SiteHeader: () => <header /> }));
vi.mock("@/components/PropertyMap", () => ({ PropertyMap: () => <div /> }));
vi.mock("@/components/property/PropertyLightbox", () => ({ PropertyLightbox: () => null }));
vi.mock("@/hooks/use-properties", () => ({ useProperty: mocks.useProperty }));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: mocks.user, loading: false }),
}));
vi.mock("@/hooks/use-applications", () => ({
  useApplications: mocks.useApplications,
  useApplicationMutations: () => ({ create: mocks.create, pending: false }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));

import PropertyDetails from "@/app/properties/[id]/page";

const PROPERTY = {
  _id: "prop-1",
  title: "Sunset Villa",
  type: "apartment",
  location: "Kilimani",
  price: 45000,
  description: "A sunny apartment",
  images: [],
  amenities: [],
  status: "available",
  ownerId: "o1",
  caretakerIds: [],
  beds: 2,
  baths: 1,
  area: 60,
  published: true,
  blocks: [],
};

const UNITS = [
  {
    _id: "unit-1",
    name: "3A",
    letter: "A",
    floorLevel: 3,
    floorLabel: "3",
    blockName: "D",
    rent: 45000,
    beds: 2,
    baths: 1,
    area: 60,
    status: "available",
  },
];

describe("Property details page", () => {
  beforeEach(() => {
    mocks.create.mockClear();
    mocks.push.mockClear();
    mocks.unitDetails = UNITS;
    mocks.user = { id: "u1", role: "tenant", name: "Amina", email: "amina@home.co" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("unit-summary")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                totalUnits: 1,
                byStatus: { available: 1, occupied: 0, maintenance: 0 },
                floors: [],
              },
            }),
          };
        }
        if (url.includes("includeUnits=all")) {
          return { ok: true, json: async () => ({ data: { units: mocks.unitDetails } }) };
        }
        return { ok: true, json: async () => ({ data: { viewed: true } }) };
      }),
    );
    mocks.useApplications.mockReturnValue({ applications: [], loading: false, refetch: vi.fn() });
    mocks.useProperty.mockReturnValue({
      property: { ...PROPERTY, units: UNITS },
      units: UNITS,
      loading: false,
      error: null,
    });
  });

  it("loads available unit details only when expanded", async () => {
    render(<PropertyDetails />);
    expect(screen.getByText("Units")).toBeInTheDocument();
    expect(screen.queryByText("Unit 3A")).not.toBeInTheDocument();
    await userEvent.click(screen.getByText(/View and request a specific unit/i));
    expect(await screen.findByText("Unit 3A")).toBeInTheDocument();
    expect(screen.getAllByText(/45,000/).length).toBeGreaterThan(0);
  });

  it("opens a unit-scoped dialog and submits the unitId", async () => {
    render(<PropertyDetails />);

    await userEvent.click(screen.getByText(/View and request a specific unit/i));
    await userEvent.click(screen.getByRole("button", { name: /request 3a/i }));

    expect(await screen.findByText("Request 3A · Sunset Villa")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /submit request/i }));

    await waitFor(() => {
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({ propertyId: "prop-1", unitId: "unit-1" }),
      );
    });
  });

  it("falls back to a general request when no units are listed", async () => {
    mocks.unitDetails = [];
    mocks.useProperty.mockReturnValue({
      property: { ...PROPERTY, units: [] },
      units: [],
      loading: false,
      error: null,
    });
    render(<PropertyDetails />);
    await userEvent.click(screen.getByText(/View and request a specific unit/i));
    expect(await screen.findByText(/No units are listed right now/i)).toBeInTheDocument();
  });

  it("shows the owner a Manage link instead of Apply on their own property", async () => {
    mocks.user = { id: "o1", role: "admin", name: "Olive Owner", email: "olive@home.co" };
    render(<PropertyDetails />);
    expect(screen.queryByRole("button", { name: /Apply for this home/ })).toBeNull();
    expect(screen.getByText("This is your property.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Manage this property" })).toHaveAttribute(
      "href",
      "/dashboard/admin/portfolio/prop-1/structure",
    );
    await userEvent.click(screen.getByText("View units"));
    expect(await screen.findByText("Unit 3A")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Request 3A/ })).toBeNull();
  });

  it("lets other non-tenants browse without apply buttons", () => {
    mocks.user = { id: "o2", role: "admin", name: "Other Owner", email: "other@home.co" };
    render(<PropertyDetails />);
    expect(screen.queryByRole("button", { name: /Apply for this home/ })).toBeNull();
    expect(
      screen.getByText("Only member and tenant accounts can apply for a home."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Manage this property" })).toBeNull();
  });
  it("the tenant who lives here sees Your home and Go to my home instead of Apply", async () => {
    mocks.user = { id: "u-lives-here", role: "tenant", name: "Baraka", email: "baraka@home.co" };
    const base = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes("/users/me/homes")
          ? {
              ok: true,
              json: async () => ({ data: { owned: [], managed: [], livedIn: ["prop-1"] } }),
            }
          : base(input),
      ),
    );
    render(<PropertyDetails />);
    expect(await screen.findByText("Your home")).toBeInTheDocument();
    expect(screen.getByText("You live here.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to my home" })).toHaveAttribute(
      "href",
      "/dashboard/tenant/home",
    );
    expect(screen.queryByRole("button", { name: /Apply for this home/ })).toBeNull();
  });
});
