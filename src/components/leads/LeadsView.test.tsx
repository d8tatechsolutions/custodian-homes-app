import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/DashboardShell", async () => {
  const { createElement, Fragment } = await import("react");
  return {
    DashboardShell: (props: { title?: string; children?: React.ReactNode }) =>
      createElement(Fragment, null, props.title, props.children),
  };
});
vi.mock("@/hooks/use-properties", () => ({
  useProperties: () => ({ properties: [{ _id: "p1", title: "Sunset Villa" }], loading: false }),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { LeadsView } from "@/components/leads/LeadsView";

const LEADS = [
  {
    _id: "l1",
    name: "Neema New",
    phone: "+254700000001",
    email: "",
    propertyId: "p1",
    status: "new",
    source: "Walk-in",
    notes: "",
    createdAt: "2026-11-29T10:00:00Z",
  },
  {
    _id: "l2",
    name: "Amani Approved",
    phone: "+254700000002",
    email: "amani@example.com",
    propertyId: "",
    status: "approved",
    source: "",
    notes: "",
    createdAt: "2026-11-28T10:00:00Z",
  },
];

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST" || init?.method === "PATCH") {
      return { ok: true, json: async () => ({ data: LEADS[0] }) };
    }
    return { ok: true, json: async () => ({ data: LEADS }) };
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("LeadsView", () => {
  it("lists leads with the property name and only the next allowed step", async () => {
    render(<LeadsView nav={[]} roleName="Owner" />);
    const card = (await screen.findByText("Neema New")).closest("li") as HTMLElement;
    expect(within(card).getByText("Sunset Villa")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Mark contacted" })).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("explains why an approved lead without a property can't be converted", async () => {
    render(<LeadsView nav={[]} roleName="Owner" />);
    const card = (await screen.findByText("Amani Approved")).closest("li") as HTMLElement;
    expect(within(card).getByText(/A tenant needs a property/)).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Convert to tenant" })).toBeNull();
  });

  it("moves a lead to its next status", async () => {
    render(<LeadsView nav={[]} roleName="Owner" />);
    await userEvent.click(await screen.findByRole("button", { name: "Mark contacted" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/leads/l1",
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ status: "contacted" }) }),
      ),
    );
  });

  it("requires a name and phone to add a lead", async () => {
    render(<LeadsView nav={[]} roleName="Owner" />);
    await userEvent.click(await screen.findByRole("button", { name: /add lead/i }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add lead" }));
    expect(toast.error).toHaveBeenCalledWith("Name and phone are required");
    expect(fetchMock).not.toHaveBeenCalledWith("/api/v1/leads", expect.anything());

    await userEvent.type(within(dialog).getByLabelText("Name"), "Walk In");
    await userEvent.type(within(dialog).getByLabelText("Phone"), "+254711111111");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add lead" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/leads",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ name: "Walk In", phone: "+254711111111" }),
        }),
      ),
    );
  });

  it("hides Add lead for the system admin", async () => {
    render(<LeadsView nav={[]} roleName="System Administrator" canAdd={false} />);
    await screen.findByText("Neema New");
    expect(screen.queryByRole("button", { name: /add lead/i })).toBeNull();
  });
});
