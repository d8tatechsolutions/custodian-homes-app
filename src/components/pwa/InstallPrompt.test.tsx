import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InstallPrompt, installSteps, nextSnooze } from "@/components/pwa/InstallPrompt";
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
    installStore.reset();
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

  it("shows menu steps on Android Chrome before Chrome offers the install", () => {
    setUserAgent(ANDROID);
    render(<InstallPrompt />);
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByLabelText(/Install the/)).toBeInTheDocument();
    expect(screen.getByText("Install app")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
  });

  it("switches to the Install button when Chrome sends its offer later", () => {
    setUserAgent(ANDROID);
    render(<InstallPrompt />);
    act(() => vi.advanceTimersByTime(10_000));
    act(() =>
      installStore.setOffer({
        prompt: vi.fn(),
        userChoice: Promise.resolve({ outcome: "dismissed" }),
      } as unknown as InstallPromptEvent),
    );
    expect(screen.getByRole("button", { name: "Install" })).toBeInTheDocument();
  });

  it("stays hidden when Chrome reports the app is already installed", async () => {
    setUserAgent(ANDROID);
    Object.defineProperty(navigator, "getInstalledRelatedApps", {
      configurable: true,
      value: () => Promise.resolve([{ platform: "webapp" }]),
    });
    render(<InstallPrompt />);
    await act(async () => {
      await Promise.resolve();
    });
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.queryByLabelText(/Install the/)).toBeNull();
    delete (navigator as { getInstalledRelatedApps?: unknown }).getInstalledRelatedApps;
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

describe("installSteps", () => {
  const base = { mobile: true, inApp: false, iosVersion: 0 } as const;
  const words = (device: Parameters<typeof installSteps>[0]) =>
    installSteps(device)
      .map((p) => ("text" in p ? p.text : "item" in p ? p.item : p.label))
      .join("");

  it("Chrome and Brave on Android: the menu items both browsers use", () => {
    for (const browser of ["chrome", "brave"] as const) {
      const text = words({ ...base, os: "android", browser });
      expect(text).toBe("Tap menu, then Install app or Add to home screen.");
    }
  });

  it("Firefox, Samsung and Edge on Android get their own menu names", () => {
    expect(words({ ...base, os: "android", browser: "firefox" })).toContain(
      "Add app to Home screen",
    );
    expect(words({ ...base, os: "android", browser: "samsung" })).toContain(
      "Add page to → Home screen",
    );
    expect(words({ ...base, os: "android", browser: "edge" })).toContain("Add to phone");
  });

  it("Safari on iOS 26 goes through the ••• menu; older iOS taps Share directly", () => {
    expect(words({ ...base, os: "ios", browser: "safari", iosVersion: 26 })).toBe(
      "Tap menu, then Share, then Add to Home Screen (under More if you don't see it).",
    );
    expect(words({ ...base, os: "ios", browser: "safari", iosVersion: 18 })).toBe(
      "Tap Share, then Add to Home Screen.",
    );
  });

  it("Chrome on iPhone uses Share in the address bar, never Safari or Firefox steps", () => {
    const text = words({ ...base, os: "ios", browser: "chrome", iosVersion: 26 });
    expect(text).toBe(
      "Tap Share at the top right, then Add to Home Screen (scroll down if needed).",
    );
  });

  it("browsers that may not offer it on iPhone are sent to Safari", () => {
    for (const browser of ["brave", "opera", "other"] as const) {
      expect(words({ ...base, os: "ios", browser })).toBe(
        "Open this page in Safari to add it to your Home Screen.",
      );
    }
  });
});
