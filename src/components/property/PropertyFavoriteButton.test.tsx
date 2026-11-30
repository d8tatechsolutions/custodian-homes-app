import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isDeviceSaved } from "@/lib/device-saves";

const authState: { user: { id: string; role: string } | null; loading: boolean } = {
  user: null,
  loading: false,
};
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => authState }));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({
  toast: { success: (...a: unknown[]) => toastSuccess(...a), error: vi.fn() },
}));

import { PropertyFavoriteButton } from "@/components/property/PropertyFavoriteButton";
import { UnitFavoriteButton } from "@/components/units/UnitFavoriteButton";

const HOME = "c".repeat(24);
const UNIT = "d".repeat(24);

describe("favourite hearts", () => {
  beforeEach(() => {
    localStorage.clear();
    push.mockReset();
    toastSuccess.mockReset();
    authState.user = null;
    authState.loading = false;
    vi.stubGlobal("fetch", vi.fn());
  });

  it("signed out: saves the home on this device instead of sending to sign-in", () => {
    render(<PropertyFavoriteButton propertyId={HOME} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to favourites" }));

    expect(isDeviceSaved("properties", HOME)).toBe(true);
    expect(push).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Remove from favourites" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(toastSuccess).toHaveBeenCalledWith("Home saved on this device", expect.anything());

    fireEvent.click(screen.getByRole("button", { name: "Remove from favourites" }));
    expect(isDeviceSaved("properties", HOME)).toBe(false);
  });

  it("signed out: cannot save a home that is not listed", () => {
    render(<PropertyFavoriteButton propertyId={HOME} canAdd={false} />);
    expect(screen.getByRole("button", { name: "Add to favourites" })).toBeDisabled();
  });

  it("signed out: saves a unit on this device", () => {
    render(<UnitFavoriteButton unitId={UNIT} />);
    fireEvent.click(screen.getByRole("button", { name: "Add unit to favourites" }));
    expect(isDeviceSaved("units", UNIT)).toBe(true);
    expect(push).not.toHaveBeenCalled();
  });

  it("waits for the session check before allowing a tap", () => {
    authState.loading = true;
    render(<PropertyFavoriteButton propertyId={HOME} />);
    expect(screen.getByRole("button", { name: "Add to favourites" })).toBeDisabled();
  });

  it("signed in: saves to the account, not the device", async () => {
    authState.user = { id: "u1", role: "tenant" };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { favourited: false } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { favourited: true } }) });
    vi.stubGlobal("fetch", fetchMock);

    render(<PropertyFavoriteButton propertyId={HOME} />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Add to favourites" })).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add to favourites" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][0]).toBe("/api/v1/favourites");
    expect(isDeviceSaved("properties", HOME)).toBe(false);
  });
});
