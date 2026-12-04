"use client";

import { CheckCircle2, Monitor, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { Steps } from "@/components/pwa/InstallPrompt";
import { installStore } from "@/components/pwa/install-store";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";
import { currentDevice, type DeviceInfo, isInstalledApp } from "@/lib/device";
import { useT } from "@/lib/i18n/client";

const INSTALLED_KEY = "ch-app-installed";

function knownInstalled(): boolean {
  try {
    return localStorage.getItem(INSTALLED_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Settings → Install the app, for signed-in people (the landing-page pop-up
 * stays for visitors). Always here, never snoozed: the browser's Install
 * button where it offers one, otherwise the steps for this phone and browser.
 * The app is for phones and tablets only, so a computer is told to use a phone.
 */
export function InstallAppSettings() {
  const t = useT();
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [installed, setInstalled] = useState(false);
  const [running, setRunning] = useState(false);
  const [hasOffer, setHasOffer] = useState(false);

  useEffect(() => {
    setDevice(currentDevice());
    setRunning(isInstalledApp());
    setInstalled(knownInstalled() || installStore.installed);
    setHasOffer(Boolean(installStore.offer));
    return installStore.subscribe(() => {
      setHasOffer(Boolean(installStore.offer));
      if (installStore.installed) setInstalled(true);
    });
  }, []);

  const install = async () => {
    const offer = installStore.offer;
    if (!offer) return;
    try {
      await offer.prompt();
      const choice = await offer.userChoice;
      installStore.setOffer(null); // an offer can be used only once
      if (choice.outcome === "accepted") installStore.markInstalled();
    } catch {
      /* the browser refused to show it: the steps stay on screen */
    }
  };

  if (!device) return null;

  const card = "flex items-start gap-3 rounded-2xl border border-border bg-card p-4";

  if (running) {
    return (
      <div className={card}>
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
        <p className="text-sm">{t("You are using the app. It updates itself.")}</p>
      </div>
    );
  }

  if (!device.mobile) {
    return (
      <div className={card}>
        <Monitor className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="space-y-1 text-sm">
          <p className="font-medium">{t("The app is for phones and tablets")}</p>
          <p className="text-muted-foreground">
            {t("Open this page on your phone, signed in, to add {app} to its home screen.", {
              app: BRAND.shortName,
            })}
          </p>
        </div>
      </div>
    );
  }

  if (device.inApp) {
    return (
      <div className={card}>
        <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">
          {t(
            "This page is open inside another app. Open it in Chrome or Safari to install {app}.",
            { app: BRAND.shortName },
          )}
        </p>
      </div>
    );
  }

  return (
    <div className={card}>
      {/* biome-ignore lint/performance/noImgElement: tiny static icon, no optimisation needed */}
      <img
        src="/icons/icon-192.png"
        alt=""
        width={40}
        height={40}
        className="h-10 w-10 shrink-0 rounded-xl"
      />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-semibold">{t("Get the {app} app", { app: BRAND.shortName })}</p>
        {installed ? (
          <p className="text-xs text-muted-foreground">
            {t("Already on this phone? Open it from your home screen.")}
          </p>
        ) : null}
        {hasOffer ? (
          <Button className="rounded-full" onClick={() => void install()}>
            {t("Install")}
          </Button>
        ) : (
          <Steps device={device} />
        )}
      </div>
    </div>
  );
}
