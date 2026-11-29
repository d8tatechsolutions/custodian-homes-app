import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/hooks/use-auth";

vi.unmock("@/hooks/use-auth");
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function Probe() {
  const { user, loading, refreshFailed } = useAuth();
  if (loading) return <p>loading</p>;
  return (
    <p>
      {user ? `signed in as ${user.name} (${user.role})` : "signed out"}
      {refreshFailed ? " · unreachable" : ""}
    </p>
  );
}

const json = (status: number, body: unknown) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

const OLIVE = { id: "u1", name: "Olive", role: "admin", email: "o@test.co" };

describe("AuthProvider session check", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("stays signed in when the server answers from the session (database down)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { user: OLIVE, degraded: true })));
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    expect(await screen.findByText("signed in as Olive (admin)")).toBeInTheDocument();
  });

  it("retries a dropped connection instead of signing the visitor out", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("network"))
      .mockResolvedValue(json(200, { user: OLIVE }));
    vi.stubGlobal("fetch", fetchMock);
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(
      () => expect(screen.getByText("signed in as Olive (admin)")).toBeInTheDocument(),
      {
        timeout: 3000,
      },
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("signs out only when the server says the session is over (401)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(401, { error: "Invalid token" })));
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    expect(await screen.findByText("signed out")).toBeInTheDocument();
  });

  it("sends the app header from the installed app", async () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never;
    const fetchMock = vi.fn().mockResolvedValue(json(200, { user: OLIVE }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      );
    });
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)["x-app-mode"]).toBe("standalone");
  });
});
