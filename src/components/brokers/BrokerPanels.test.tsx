import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { AttributionsPanel } from "@/components/brokers/AttributionsPanel";
import { BrokerAgreementsPanel } from "@/components/brokers/BrokerAgreementsPanel";

afterEach(() => vi.unstubAllGlobals());

describe("BrokerAgreementsPanel", () => {
  const agreements = [
    {
      _id: "a1",
      brokerId: "b1",
      propertyId: "p1",
      scopeType: "property",
      basis: "first_month_rent",
      rateBps: 0,
      fixedAmountMinor: 0,
      currency: "KES",
      status: "active",
      createdAt: "2026-11-20T00:00:00Z",
    },
    {
      _id: "a2",
      brokerId: "b1",
      propertyId: "p1",
      scopeType: "property",
      basis: "percentage_of_rent",
      rateBps: 1000,
      fixedAmountMinor: 0,
      currency: "KES",
      status: "terminated",
      createdAt: "2026-11-10T00:00:00Z",
      terminatedAt: "2026-11-15T00:00:00Z",
      terminationReason: "Moved agency",
    },
  ];

  it("flags a 0% agreement, shows terms, and ends an agreement after confirming", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? { ok: true, json: async () => ({}) }
        : { ok: true, json: async () => ({ agreements }) },
    );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <BrokerAgreementsPanel
        brokerName={() => "Kilimani Agents"}
        propertyTitle={() => "Sunset Villa"}
      />,
    );
    expect(await screen.findByText(/0% rate: this broker earns nothing/)).toBeInTheDocument();
    expect(screen.getByText("10% of rent collected")).toBeInTheDocument();
    // Ended agreements have no End button; only the active one does.
    const buttons = screen.getAllByRole("button", { name: "End agreement" });
    expect(buttons).toHaveLength(1);

    await userEvent.click(buttons[0]);
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.type(within(dialog).getByLabelText(/reason/i), "No longer working together");
    await userEvent.click(within(dialog).getByRole("button", { name: "End agreement" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/brokers/agreements/a1/terminate",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ reason: "No longer working together" }),
        }),
      ),
    );
  });
});

describe("AttributionsPanel", () => {
  const rows = [
    {
      _id: "at1",
      propertyId: "p1",
      propertyTitle: "Sunset Villa",
      unitName: "A1",
      brokerUserId: "b1",
      brokerName: "Old Broker",
      source: "broker",
      status: "confirmed",
      createdAt: "2026-11-20T00:00:00Z",
    },
    {
      _id: "at2",
      propertyId: "p1",
      propertyTitle: "Sunset Villa",
      unitName: "A2",
      brokerUserId: "",
      brokerName: "",
      source: "direct",
      status: "disputed",
      createdAt: "2026-11-10T00:00:00Z",
    },
  ];

  function stub() {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return { ok: true, json: async () => ({ data: {} }) };
      if (url.startsWith("/api/v1/brokers"))
        return {
          ok: true,
          json: async () => ({ brokers: [{ userId: "b2", agencyName: "New Broker Ltd" }] }),
        };
      return { ok: true, json: async () => ({ data: rows }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("is read-only for owners", async () => {
    stub();
    render(<AttributionsPanel />);
    expect(await screen.findByText("Old Broker")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /resolve a dispute/i })).toBeNull();
  });

  it("lets the system admin move the credit to a verified broker, with a reason", async () => {
    const fetchMock = stub();
    render(<AttributionsPanel canDispute />);
    // Only the open record can be disputed; the replaced one cannot.
    const buttons = await screen.findAllByRole("button", { name: /resolve a dispute/i });
    expect(buttons).toHaveLength(1);
    await userEvent.click(buttons[0]);
    const dialog = await screen.findByRole("dialog");

    await userEvent.click(within(dialog).getByRole("button", { name: "Save correction" }));
    expect(toast.error).toHaveBeenCalledWith("Give the reason for the change");

    await userEvent.type(within(dialog).getByLabelText("Reason"), "Tenant came via New Broker");
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Broker" }));
    await userEvent.click(await screen.findByRole("option", { name: "New Broker Ltd" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save correction" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/admin/attributions/at1/dispute",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            reason: "Tenant came via New Broker",
            newSource: "broker",
            newBrokerUserId: "b2",
          }),
        }),
      ),
    );
  });
});
