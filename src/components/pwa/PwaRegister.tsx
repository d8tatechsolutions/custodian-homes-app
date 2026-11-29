"use client";

import { useEffect } from "react";
import { type InstallPromptEvent, installStore } from "@/components/pwa/install-store";
import { currentDevice } from "@/lib/device";

/** How often an open app checks for a new release (it also checks on return). */
const UPDATE_CHECK_MS = 30 * 60 * 1000;

function isBusy(): boolean {
  const active = document.activeElement;
  const typing =
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement ||
    (active instanceof HTMLElement && active.isContentEditable);
  return typing || document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
}

/**
 * Makes the site installable on phones and tablets only, and keeps the
 * installed app on the latest release with no prompts:
 * - the manifest link is added only on mobile/tablet, so desktop browsers
 *   never offer an install;
 * - the service worker checks for a new release when the app is reopened and
 *   every 30 minutes; a new one takes over at once, and the page quietly
 *   reloads the next time the user comes back to it (never mid-typing).
 */
export const PwaRegister = () => {
  useEffect(() => {
    const device = currentDevice();
    if (!device.mobile) return;

    if (!document.querySelector('link[rel="manifest"]')) {
      const link = document.createElement("link");
      link.rel = "manifest";
      link.href = "/manifest.webmanifest";
      document.head.appendChild(link);
    }

    const onOffer = (event: Event) => {
      event.preventDefault(); // our own pop-up asks instead of the browser bar
      installStore.setOffer(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      installStore.markInstalled();
      try {
        localStorage.setItem("ch-app-installed", "1");
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("beforeinstallprompt", onOffer);
    window.addEventListener("appinstalled", onInstalled);

    let timer: ReturnType<typeof setInterval> | undefined;
    let reloadPending = false;
    let registration: ServiceWorkerRegistration | undefined;
    const hadController = Boolean(navigator.serviceWorker?.controller);

    const onControllerChange = () => {
      // First install: nothing to refresh. A real update: refresh quietly.
      if (!hadController) return;
      if (document.visibilityState === "hidden") window.location.reload();
      else reloadPending = true;
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (reloadPending && !isBusy()) {
        window.location.reload();
        return;
      }
      void registration?.update().catch(() => {});
    };

    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((reg) => {
          registration = reg;
          timer = setInterval(() => void reg.update().catch(() => {}), UPDATE_CHECK_MS);
        })
        .catch(() => {
          /* the site works the same without it */
        });
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
      document.addEventListener("visibilitychange", onVisibility);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onOffer);
      window.removeEventListener("appinstalled", onInstalled);
      navigator.serviceWorker?.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibility);
      if (timer) clearInterval(timer);
    };
  }, []);

  return null;
};
