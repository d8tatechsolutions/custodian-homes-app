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

describe("repeat taps", () => {
  afterEach(() => vi.unstubAllGlobals());

  function SignOutButton() {
    const { signOut, loading } = useAuth();
    if (loading) return <p>loading</p>;
    return (
      <button
        type="button"
        onClick={() => {
          void signOut();
          void signOut();
          void signOut();
        }}
      >
        out
      </button>
    );
  }

  it("a triple tap on sign out sends one request and shows one message", async () => {
    const { toast } = await import("sonner");
    vi.mocked(toast.success).mockClear();
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("logout") ? json(200, { ok: true }) : json(200, { user: OLIVE }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <AuthProvider>
        <SignOutButton />
      </AuthProvider>,
    );
    const button = await screen.findByText("out");
    await act(async () => {
      button.click();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Signed out successfully"));
    const logouts = fetchMock.mock.calls.filter(([url]) => String(url).includes("logout"));
    expect(logouts).toHaveLength(1);
    expect(
      vi.mocked(toast.success).mock.calls.filter(([m]) => m === "Signed out successfully"),
    ).toHaveLength(1);
  });
});
