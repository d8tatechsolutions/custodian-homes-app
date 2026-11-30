import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const emptyList: never[] = [];
  return {
    currentUser: {
      id: "me",
      name: "Carl",
      email: "carl@keja.co",
      privileges: ["manage_tenants"],
    } as Record<string, unknown>,
    useAuth: () => ({ user: mocks.currentUser }),
    useCaretakerNav: () => emptyList,
    properties: [] as unknown[],
    propertiesError: null as string | null,
    applications: [] as unknown[],
    tenantsError: null as string | null,
  };
});

vi.mock("@/components/DashboardShell", async () => {
  const { createElement, Fragment } = await import("react");
  return {
    DashboardShell: (props: { title?: string; children?: React.ReactNode }) =>
      createElement(Fragment, null, props.title, props.children),
  };
});
vi.mock("@/hooks/use-auth", () => ({ useAuth: mocks.useAuth }));
vi.mock("@/hooks/use-caretaker-nav", () => ({ useCaretakerNav: mocks.useCaretakerNav }));
vi.mock("@/hooks/use-properties", () => ({
  useProperties: () => ({
    properties: mocks.properties,
    loading: false,
    error: mocks.propertiesError,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/hooks/use-tenants", () => ({
  useTenants: () => ({ tenants: [], loading: false, error: mocks.tenantsError, refetch: vi.fn() }),
}));
vi.mock("@/hooks/use-applications", () => ({
  useApplications: () => ({ applications: mocks.applications, loading: false, error: null }),
}));

import CaretakerDashboard from "@/app/dashboard/caretaker/page";
import { NOT_ASSIGNED_MESSAGE } from "@/lib/not-assigned";

describe("caretaker dashboard", () => {
  it("renders the greeting shell", () => {
    render(<CaretakerDashboard />);
    expect(screen.getByText("Hello, Carl")).toBeInTheDocument();
  });

  it("lists real pending applications with a link to review them (no sample people)", () => {
    mocks.propertiesError = null;
    mocks.applications = [
      {
        id: "a1",
        propertyId: "p1",
        propertyTitle: "Sunset Villa",
        applicantUserId: "t1",
        applicantName: "Wanjiru Test",
        applicantEmail: "w@test.co",
        message: "",
        status: "pending",
        submittedAt: "2026-11-20T10:00:00.000Z",
      },
    ];
    render(<CaretakerDashboard />);
    expect(screen.getAllByText("Wanjiru Test").length).toBeGreaterThan(0);
    expect(screen.queryByText("Brian Kamau")).toBeNull();
    expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Review applications/ })).toHaveAttribute(
      "href",
      "/dashboard/caretaker/applications",
    );
  });

  it("hides tenants and applications from a caretaker without Manage tenants", () => {
    const saved = mocks.currentUser;
    mocks.currentUser = { ...saved, privileges: [] };
    mocks.propertiesError = null;
    mocks.tenantsError = null;
    render(<CaretakerDashboard />);
    expect(screen.queryByText("Pending requests")).toBeNull();
    expect(screen.queryByText("Tenants")).toBeNull();
    expect(screen.getByText("Assigned properties")).toBeInTheDocument();
    mocks.currentUser = saved;
  });

  it("explains when the caretaker has no property yet", () => {
    mocks.tenantsError = NOT_ASSIGNED_MESSAGE;
    render(<CaretakerDashboard />);
    expect(screen.getByText(NOT_ASSIGNED_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText("Pending requests")).toBeNull();
  });
});
