import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { ClaimPropertyCard } from "@/components/property/ClaimPropertyCard";

afterEach(() => vi.unstubAllGlobals());

function stub(claims: unknown[]) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? { ok: true, json: async () => ({ data: {} }) }
      : { ok: true, json: async () => ({ data: claims }) },
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("ClaimPropertyCard", () => {
  it("sends a claim with the evidence", async () => {
    const fetchMock = stub([]);
    render(<ClaimPropertyCard propertyId="p1" />);
    await userEvent.click(await screen.findByRole("button", { name: /claim it/i }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/why is this property yours/i), "Deed 42");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send claim" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/properties/p1/claim",
        expect.objectContaining({ method: "POST", body: JSON.stringify({ evidence: "Deed 42" }) }),
      ),
    );
    expect(toast.success).toHaveBeenCalledWith("Claim sent", expect.anything());
  });

  it("shows a pending claim instead of the button", async () => {
    stub([{ id: "c1", status: "pending", decisionNote: "" }]);
    render(<ClaimPropertyCard propertyId="p1" />);
    expect(await screen.findByText(/being reviewed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /claim it/i })).toBeNull();
  });

  it("shows why the last claim was rejected and allows a new one", async () => {
    stub([{ id: "c1", status: "rejected", decisionNote: "No proof" }]);
    render(<ClaimPropertyCard propertyId="p1" />);
    expect(await screen.findByText(/not approved: No proof/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /claim it/i })).toBeInTheDocument();
  });
});
