"use client";

import { Ellipsis, EllipsisVertical, Menu, Share, X } from "lucide-react";
import { useEffect, useState } from "react";
import { installStore } from "@/components/pwa/install-store";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";
import { currentDevice, type DeviceInfo, isInstalledApp } from "@/lib/device";
import { useT } from "@/lib/i18n/client";

const SHOW_AFTER_MS = 10_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SNOOZE_MS = 3 * DAY_MS;
const LONG_SNOOZE_MS = 30 * DAY_MS;
const LONG_SNOOZE_AFTER = 3;
const SNOOZE_KEY = "ch-install-prompt";
const INSTALLED_KEY = "ch-app-installed";

interface Snooze {
  count: number;
  until: number;
}

function readSnooze(): Snooze {
  try {
    const raw = JSON.parse(localStorage.getItem(SNOOZE_KEY) ?? "null") as Partial<Snooze> | null;
    return {
      count: typeof raw?.count === "number" ? raw.count : 0,
      until: typeof raw?.until === "number" ? raw.until : 0,
    };
  } catch {
    return { count: 0, until: 0 };
  }
}

function knownInstalled(): boolean {
  try {
    return localStorage.getItem(INSTALLED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Snoozed: 3 days after "Not now", 30 days once dismissed 3 times. */
export function nextSnooze(previous: Snooze, now: number): Snooze {
  const count = previous.count + 1;
  return { count, until: now + (count >= LONG_SNOOZE_AFTER ? LONG_SNOOZE_MS : SNOOZE_MS) };
}

type Mode = "native" | "ios" | "android-menu";

export function modeFor(device: DeviceInfo, hasOffer: boolean): Mode | null {
  if (hasOffer) return "native";
  if (device.os === "ios") return "ios";
  // Chrome only sends its install offer after the visitor has used the site
  // for a while, so on a first visit Android shows the menu steps; the
  // Install button replaces them as soon as the offer arrives.
  if (device.os === "android") return "android-menu";
  return null;
}

/**
 * Asks Chrome on Android whether this app is already installed (the manifest
 * lists the site itself as a related app). Unknown elsewhere: false.
 */
async function installedAccordingToBrowser(): Promise<boolean> {
  const nav = navigator as Navigator & {
    getInstalledRelatedApps?: () => Promise<Array<{ platform: string }>>;
  };
  if (typeof nav.getInstalledRelatedApps !== "function") return false;
  try {
    const apps = await nav.getInstalledRelatedApps();
    return apps.some((app) => app.platform === "webapp");
  } catch {
    return false;
  }
}

/**
 * One piece of an install instruction: plain words, a menu or button the person
 * taps (shown as its icon + name), or the menu item they pick (bold).
 */
export type StepPart =
  | { text: string }
  | { icon: "dots-vertical" | "dots" | "menu" | "share"; label: string }
  | { item: string };

/**
 * The steps for this phone and browser, worded for the menus as they are in
 * late 2026 (checked 2026-12-01):
 * - Chrome on Android names the item "Install app", "Add to home screen" or,
 *   from version 150, "Install and create shortcut"; Brave uses the first two.
 * - Safari on iOS 26 keeps Share inside the ••• menu (compact tab bar), and
 *   "Add to Home Screen" can sit under "More".
 * - Chrome on iPhone has Share at the right of the address bar.
 * - Browsers we cannot word reliably send people to the one that works
 *   (Safari on iPhone) or to the menu item names every browser shares.
 */
export function installSteps(device: DeviceInfo): StepPart[] {
  const add = (name: string): StepPart => ({ item: name });
  if (device.os === "android") {
    switch (device.browser) {
      case "samsung":
        return [
          { text: "Tap " },
          { icon: "menu", label: "menu" },
          { text: ", then " },
          add("Add page to → Home screen"),
          { text: "." },
        ];
      case "firefox":
        return [
          { text: "Tap " },
          { icon: "dots-vertical", label: "menu" },
          { text: ", then " },
          add("Add app to Home screen"),
          { text: " (or Install)." },
        ];
      case "edge":
        return [
          { text: "Tap " },
          { icon: "dots", label: "menu" },
          { text: ", then " },
          add("Add to phone"),
          { text: " (or Install app)." },
        ];
      case "chrome":
      case "brave":
      case "opera":
        return [
          { text: "Tap " },
          { icon: "dots-vertical", label: "menu" },
          { text: ", then " },
          add("Install app"),
          { text: " or " },
          add("Add to home screen"),
          { text: "." },
        ];
      default:
        return [
          { text: "Open your browser menu and pick " },
          add("Install"),
          { text: " or " },
          add("Add to home screen"),
          { text: "." },
        ];
    }
  }
  // iPhone and iPad.
  switch (device.browser) {
    case "safari":
      return device.iosVersion >= 26
        ? [
            { text: "Tap " },
            { icon: "dots", label: "menu" },
            { text: " → " },
            { icon: "share", label: "Share" },
            { text: " → " },
            add("Add to Home Screen"),
            { text: " (may be under More)." },
          ]
        : [
            { text: "Tap " },
            { icon: "share", label: "Share" },
            { text: ", then " },
            add("Add to Home Screen"),
            { text: "." },
          ];
    case "chrome":
      return [
        { text: "Tap " },
        { icon: "share", label: "Share" },
        { text: " at the top right, then " },
        add("Add to Home Screen"),
        { text: " (scroll down if needed)." },
      ];
    case "firefox":
      return [
        { text: "Tap " },
        { icon: "menu", label: "menu" },
        { text: ", then " },
        { icon: "share", label: "Share" },
        { text: ", then " },
        add("Add to Home Screen"),
        { text: "." },
      ];
    case "edge":
      return [
        { text: "Tap " },
        { icon: "dots", label: "menu" },
        { text: ", then " },
        { icon: "share", label: "Share" },
        { text: ", then " },
        add("Add to Home Screen"),
        { text: "." },
      ];
    default:
      // Brave, Opera and others on iPhone: not every one offers it; Safari always does.
      return [
        { text: "Open this page in " },
        add("Safari"),
        { text: " to add it to your Home Screen." },
      ];
  }
}

const ICONS = { "dots-vertical": EllipsisVertical, dots: Ellipsis, menu: Menu, share: Share };

/** The install steps for this phone and browser (also used in Settings → Install the app). */
export function Steps({ device }: { device: DeviceInfo }) {
  const t = useT();
  return (
    <p className="text-xs text-muted-foreground">
      {installSteps(device).map((part, index) => {
        const key = `${index}`;
        if ("text" in part) return <span key={key}>{t(part.text)}</span>;
        if ("item" in part) {
          return (
            <span key={key} className="font-medium text-foreground">
              {t(part.item)}
            </span>
          );
        }
        const Icon = ICONS[part.icon];
        return (
          <span key={key} className="whitespace-nowrap text-foreground">
            <Icon className="inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />{" "}
            <span className="font-medium">{t(part.label)}</span>
          </span>
        );
      })}
    </p>
  );
}

/**
 * Landing-page invitation to install the app, for phones and tablets only.
 * Slides up from the bottom edge after 10 seconds, never on desktops, in
 * in-app browsers (Facebook, Instagram…), or once the app is installed.
 */
export const InstallPrompt = () => {
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [ready, setReady] = useState(false);
  const [hasOffer, setHasOffer] = useState(false);
  const [hidden, setHidden] = useState(false);
  const t = useT();

  useEffect(() => {
    const info = currentDevice();
    if (!info.mobile || info.inApp || isInstalledApp() || knownInstalled()) return;
    if (readSnooze().until > Date.now()) return;
    let cancelled = false;
    void installedAccordingToBrowser().then((installed) => {
      if (!installed || cancelled) return;
      setHidden(true);
      try {
        localStorage.setItem(INSTALLED_KEY, "1");
      } catch {
        /* ignore */
      }
    });
    setDevice(info);
    setHasOffer(Boolean(installStore.offer));
    const unsubscribe = installStore.subscribe(() => {
      setHasOffer(Boolean(installStore.offer));
      if (installStore.installed) setHidden(true);
    });
    const timer = setTimeout(() => setReady(true), SHOW_AFTER_MS);
    return () => {
      cancelled = true;
      unsubscribe();
      clearTimeout(timer);
    };
  }, []);

  if (!device || !ready || hidden) return null;
  const mode = modeFor(device, hasOffer);
  if (!mode) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(SNOOZE_KEY, JSON.stringify(nextSnooze(readSnooze(), Date.now())));
    } catch {
      /* ignore */
    }
  };

  const install = async () => {
    const offer = installStore.offer;
    if (!offer) return;
    try {
      await offer.prompt();
      const choice = await offer.userChoice;
      installStore.setOffer(null); // an offer can be used only once
      if (choice.outcome === "accepted") {
        installStore.markInstalled();
        setHidden(true);
        return;
      }
    } catch {
      /* the browser refused to show it; fall through to snooze */
    }
    dismiss();
  };

  return (
    <section
      aria-label={`Install the ${BRAND.name} app`}
      className="fixed inset-x-3 z-50 mx-auto max-w-md rounded-2xl border border-border bg-card/95 px-3 py-2.5 shadow-elevated backdrop-blur-xl animate-in fade-in slide-in-from-bottom-6 duration-500 motion-reduce:animate-none"
      style={{ bottom: "calc(env(safe-area-inset-bottom) + 10px)" }}
    >
      {/* One compact row, so it covers as little of the page as possible. */}
      <div className="flex items-center gap-3">
        {/* biome-ignore lint/performance/noImgElement: tiny static icon, no optimisation needed */}
        <img
          src="/icons/icon-192.png"
          alt=""
          width={36}
          height={36}
          className="h-9 w-9 shrink-0 rounded-lg"
        />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-sm font-semibold">
            {t("Get the {app} app", { app: BRAND.shortName })}
          </p>
          {mode === "native" && (
            <p className="text-xs text-muted-foreground">{t("Opens from your home screen.")}</p>
          )}
          {(mode === "ios" || mode === "android-menu") && <Steps device={device} />}
        </div>
        {mode === "native" && (
          <Button
            size="sm"
            className="h-8 shrink-0 rounded-full px-3"
            onClick={() => void install()}
          >
            {t("Install")}
          </Button>
        )}
        <button
          type="button"
          onClick={dismiss}
          aria-label={t("Not now")}
          className="shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
};
