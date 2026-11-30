import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readDeviceSaves, setDeviceSaved } from "@/lib/device-saves";

const authState: { user: { id: string; role: string } | null } = { user: null };
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => authState }));
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({ toast: { success: (...a: unknown[]) => toastSuccess(...a) } }));

import { DeviceSavesSync } from "@/components/favourites/DeviceSavesSync";

const HOME = "a".repeat(24);
const UNIT = "b".repeat(24);

function mockFetch(status: number, body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("DeviceSavesSync", () => {
  beforeEach(() => {
    localStorage.clear();
    toastSuccess.mockReset();
    authState.user = null;
  });

  it("does nothing while signed out", () => {
    setDeviceSaved("properties", HOME, true);
    const fetchMock = mockFetch(200, {});
    render(<DeviceSavesSync />);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(readDeviceSaves().properties).toEqual([HOME]);
  });

  it("leaves device saves alone for roles other than tenant", () => {
    setDeviceSaved("properties", HOME, true);
    authState.user = { id: "u1", role: "admin" };
    const fetchMock = mockFetch(200, {});
    render(<DeviceSavesSync />);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(readDeviceSaves().properties).toEqual([HOME]);
  });

  it("merges a tenant's device saves, then clears the device", async () => {
    setDeviceSaved("properties", HOME, true);
    setDeviceSaved("units", UNIT, true);
    authState.user = { id: "u1", role: "tenant" };
    const fetchMock = mockFetch(200, { data: { addedProperties: 1, addedUnits: 1 } });

    render(<DeviceSavesSync />);

    await waitFor(() => expect(readDeviceSaves()).toEqual({ properties: [], units: [] }));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/favourites/merge",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ propertyIds: [HOME], unitIds: [UNIT] }),
      }),
    );
    expect(toastSuccess).toHaveBeenCalledWith(
      "Added 1 saved home and 1 saved unit to your account",
    );
  });

  it("says nothing when everything was already in the account", async () => {
    setDeviceSaved("properties", HOME, true);
    authState.user = { id: "u1", role: "tenant" };
    mockFetch(200, { data: { addedProperties: 0, addedUnits: 0 } });
    render(<DeviceSavesSync />);
    await waitFor(() => expect(readDeviceSaves().properties).toEqual([]));
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("keeps the saves on the device when the merge fails", async () => {
    setDeviceSaved("properties", HOME, true);
    authState.user = { id: "u1", role: "tenant" };
    const fetchMock = mockFetch(500, { error: "x" });
    render(<DeviceSavesSync />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 10));
    expect(readDeviceSaves().properties).toEqual([HOME]);
  });
});
