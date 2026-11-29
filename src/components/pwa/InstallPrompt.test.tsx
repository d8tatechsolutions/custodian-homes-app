import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InstallPrompt, nextSnooze } from "@/components/pwa/InstallPrompt";
import { type InstallPromptEvent, installStore } from "@/components/pwa/install-store";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function setUserAgent(ua: string) {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(ua);
}

describe("nextSnooze", () => {
  it("waits 3 days, then 30 days after the third dismissal", () => {
    const day = 24 * 60 * 60 * 1000;
    const first = nextSnooze({ count: 0, until: 0 }, 0);
    expect(first).toEqual({ count: 1, until: 3 * day });
    const third = nextSnooze({ count: 2, until: 0 }, 0);
    expect(third).toEqual({ count: 3, until: 30 * day });
  });
});

describe("InstallPrompt", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    installStore.setOffer(null);
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as never;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows Add to Home Screen steps on an iPhone after 10 seconds", () => {
    setUserAgent(IPHONE);
    render(<InstallPrompt />);
    expect(screen.queryByLabelText(/Install the/)).toBeNull();
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByLabelText(/Install the/)).toBeInTheDocument();
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument();
  });

  it("never shows on a desktop", () => {
    setUserAgent(WINDOWS);
    render(<InstallPrompt />);
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.queryByLabelText(/Install the/)).toBeNull();
  });

  it("uses the browser's install offer on Android", async () => {
    setUserAgent(ANDROID);
    const prompt = vi.fn().mockResolvedValue(undefined);
    installStore.setOffer({
      prompt,
      userChoice: Promise.resolve({ outcome: "accepted" }),
    } as unknown as InstallPromptEvent);
    render(<InstallPrompt />);
    act(() => vi.advanceTimersByTime(10_000));
    await act(async () => {
      screen.getByRole("button", { name: "Install" }).click();
    });
    expect(prompt).toHaveBeenCalled();
    expect(screen.queryByLabelText(/Install the/)).toBeNull();
  });

  it("stays hidden on Android Chrome without an offer (already installed)", () => {
    setUserAgent(ANDROID);
    render(<InstallPrompt />);
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.queryByLabelText(/Install the/)).toBeNull();
  });

  it("stays away for 3 days after Not now", () => {
    setUserAgent(IPHONE);
    const { unmount } = render(<InstallPrompt />);
    act(() => vi.advanceTimersByTime(10_000));
    act(() => screen.getByRole("button", { name: "Not now" }).click());
    expect(screen.queryByLabelText(/Install the/)).toBeNull();
    unmount();
    render(<InstallPrompt />);
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.queryByLabelText(/Install the/)).toBeNull();
  });
});
