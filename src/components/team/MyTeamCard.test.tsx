import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MyTeamCard } from "@/components/team/MyTeamCard";

function stubFetch(team: { ownerName: string } | null) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url === "/api/v1/team/leave") return { ok: true, json: async () => ({ data: {} }) };
    return { ok: true, json: async () => ({ data: team }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("MyTeamCard", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("explains there is no team yet", async () => {
    stubFetch(null);
    render(<MyTeamCard />);
    expect(await screen.findByText(/not on a team yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /leave team/i })).toBeNull();
  });

  it("asks before leaving, then leaves", async () => {
    const fetchMock = stubFetch({ ownerName: "Owner One" });
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    render(<MyTeamCard />);

    await userEvent.click(await screen.findByRole("button", { name: /leave team/i }));
    expect(screen.getByText("Leave Owner One's team?")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/v1/team/leave", expect.anything());

    const confirm = screen.getAllByRole("button", { name: /leave team/i }).at(-1) as HTMLElement;
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/v1/team/leave", { method: "POST" }),
    );
  });
});
