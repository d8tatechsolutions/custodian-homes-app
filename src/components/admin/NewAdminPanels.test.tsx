import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/use-properties", () => ({
  useProperties: () => ({ properties: [{ _id: "p1", title: "Sunset Villa" }], loading: false }),
}));

import { PropertyAccessView } from "@/components/access/PropertyAccessView";
import { PropertyClaimsReview } from "@/components/admin/PropertyClaimsReview";
import { UserCodeLookup } from "@/components/admin/UserCodeLookup";

afterEach(() => vi.unstubAllGlobals());

describe("PropertyClaimsReview", () => {
  it("approves a claim with a note after confirming", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "PATCH"
        ? { ok: true, json: async () => ({ data: {} }) }
        : {
            ok: true,
            json: async () => ({
              data: [
                {
                  id: "c1",
                  propertyId: "p1",
                  propertyTitle: "Sunset Villa",
                  propertyLocation: "Nairobi",
                  claimantName: "Claire",
                  claimantEmail: "claire@example.com",
                  currentOwnerName: "Olive",
                  evidence: "Deed 42",
                  status: "pending",
                  decisionNote: "",
                  reviewedAt: null,
                  createdAt: "2026-11-30T00:00:00Z",
                },
              ],
            }),
          },
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<PropertyClaimsReview />);
    expect(await screen.findByText("Deed 42")).toBeInTheDocument();
    expect(screen.getByText("Olive")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/note/i), "Checked with the deed");
    await userEvent.click(within(dialog).getByRole("button", { name: "Approve claim" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/admin/property-claims/c1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ decision: "approved", decisionNote: "Checked with the deed" }),
        }),
      ),
    );
  });
});

describe("UserCodeLookup", () => {
  it("rejects a malformed code without asking the server, then finds a real one", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [
          { id: "u1", name: "Tenant One", role: "tenant", isActive: true, userCode: "C7K2M9Q" },
        ],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<UserCodeLookup />);
    const input = screen.getByLabelText(/find an account by user code/i);
    await userEvent.type(input, "hello");
    await userEvent.click(screen.getByRole("button", { name: /find/i }));
    expect(screen.getByText(/C followed by six letters or digits/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.clear(input);
    await userEvent.type(input, "c7k2m9q");
    await userEvent.click(screen.getByRole("button", { name: /find/i }));
    expect(await screen.findByText("Tenant One")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/users/lookup?code=C7K2M9Q");
  });
});

describe("PropertyAccessView", () => {
  it("splits who has access now from ended access", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          data: [
            {
              id: "x1",
              principalUserId: "u1",
              principalName: "Carla Caretaker",
              principalStaffTitle: "",
              accessRole: "caretaker",
              scopeType: "property",
              permissions: ["property:read"],
              status: "active",
              reason: "",
              grantedByName: "Olive",
              grantedAt: "2026-11-01T00:00:00Z",
              revokedByName: "",
              revokedAt: null,
            },
            {
              id: "x2",
              principalUserId: "u2",
              principalName: "Ken Former",
              principalStaffTitle: "",
              accessRole: "custodian",
              scopeType: "property",
              permissions: [],
              status: "revoked",
              reason: "Left the team",
              grantedByName: "Olive",
              grantedAt: "2026-10-01T00:00:00Z",
              revokedByName: "Ken Former",
              revokedAt: "2026-11-20T00:00:00Z",
            },
          ],
        }),
      })),
    );
    render(<PropertyAccessView />);
    const now = (await screen.findByText("Who has access now")).closest("section") as HTMLElement;
    expect(within(now).getByText("Carla Caretaker")).toBeInTheDocument();
    const history = screen.getByText("History").closest("section") as HTMLElement;
    expect(within(history).getByText("Ken Former")).toBeInTheDocument();
    expect(within(history).getByText(/Left the team/)).toBeInTheDocument();
  });
});
