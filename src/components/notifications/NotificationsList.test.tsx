import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  markRead: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/hooks/use-notifications", () => ({
  useNotificationMutations: () => ({
    markRead: mocks.markRead,
    markAllRead: vi.fn(),
    pending: false,
  }),
}));
vi.mock("@/hooks/use-unread-count", () => ({ useUnreadCount: () => ({ count: 1 }) }));

import { NotificationsList } from "@/components/notifications/NotificationsList";

const LONG_BODY =
  "TEST - layout check (caretaker) left your team. Their open tasks went back to you or the team.";

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [
          {
            _id: "n1",
            type: "team:membership-ended",
            title: "Someone left your team",
            body: LONG_BODY,
            link: "/dashboard/admin/team",
            readAt: null,
            createdAt: new Date().toISOString(),
          },
        ],
        pagination: { page: 1, total: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false },
      }),
    })),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("NotificationsList", () => {
  it("shows each notification as a row with its full text, label and time", async () => {
    render(<NotificationsList />);
    expect(await screen.findByText("Someone left your team")).toBeInTheDocument();
    // The whole body is shown (it wraps), not cut off.
    expect(screen.getByText(LONG_BODY)).toBeInTheDocument();
    expect(screen.getByText("Team change")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Unread \(1\)/ })).toBeInTheDocument();
    // No table any more, and no second "Notifications" heading under the page title.
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Notifications" })).toBeNull();
  });

  it("opens the in-app link and marks it read", async () => {
    render(<NotificationsList />);
    await userEvent.click(await screen.findByRole("button", { name: /Someone left your team/ }));
    expect(mocks.markRead).toHaveBeenCalledWith("n1");
    expect(mocks.push).toHaveBeenCalledWith("/dashboard/admin/team");
  });
});
