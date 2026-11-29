"use client";

import { EllipsisVertical, Share, SquarePlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { installStore } from "@/components/pwa/install-store";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";
import { currentDevice, type DeviceInfo, isInstalledApp } from "@/lib/device";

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

function modeFor(device: DeviceInfo, hasOffer: boolean): Mode | null {
  if (hasOffer) return "native";
  if (device.os === "ios") return "ios";
  // Firefox on Android installs from its menu and never sends an offer.
  if (device.os === "android" && device.browser === "firefox") return "android-menu";
  // Chrome-family browsers send an offer only when the app is not installed
  // yet; without one, stay quiet (it is installed or cannot be).
  return null;
}

function IosSteps({ browser }: { browser: DeviceInfo["browser"] }) {
  const shareFromMenu = browser === "firefox" || browser === "edge" || browser === "opera";
  return (
    <p className="text-xs text-muted-foreground">
      {shareFromMenu ? "Open the menu, tap " : "Tap "}
      <Share className="inline h-3.5 w-3.5 align-[-2px] text-foreground" aria-label="Share" />
      {" Share, then "}
      <span className="whitespace-nowrap font-medium text-foreground">
        <SquarePlus className="inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" /> Add to Home
        Screen
      </span>
      .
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

  useEffect(() => {
    const info = currentDevice();
    if (!info.mobile || info.inApp || isInstalledApp() || knownInstalled()) return;
    if (readSnooze().until > Date.now()) return;
    setDevice(info);
    setHasOffer(Boolean(installStore.offer));
    const unsubscribe = installStore.subscribe(() => {
      setHasOffer(Boolean(installStore.offer));
      if (installStore.installed) setHidden(true);
    });
    const timer = setTimeout(() => setReady(true), SHOW_AFTER_MS);
    return () => {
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
          <p className="text-sm font-semibold">Get the {BRAND.shortName} app</p>
          {mode === "native" && (
            <p className="text-xs text-muted-foreground">Opens from your home screen.</p>
          )}
          {mode === "ios" && <IosSteps browser={device.browser} />}
          {mode === "android-menu" && (
            <p className="text-xs text-muted-foreground">
              {"Tap "}
              <EllipsisVertical
                className="inline h-3.5 w-3.5 align-[-2px] text-foreground"
                aria-label="menu"
              />
              {" then "}
              <span className="font-medium text-foreground">Install</span>.
            </p>
          )}
        </div>
        {mode === "native" && (
          <Button
            size="sm"
            className="h-8 shrink-0 rounded-full px-3"
            onClick={() => void install()}
          >
            Install
          </Button>
        )}
        <button
          type="button"
          onClick={dismiss}
          aria-label="Not now"
          className="shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
};
