"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { notifyAccountSavesChanged, readDeviceSaves, removeDeviceSaves } from "@/lib/device-saves";
import { useT } from "@/lib/i18n/client";
import { isHomeSeeker } from "@/lib/roles";

/**
 * When a tenant signs in on a device holding signed-out saves, adds them to the
 * account (nothing in the account is removed; duplicates are skipped) and then
 * clears them from the device, so the next person on a shared phone does not
 * get them. Other roles leave the device list as it is (decision 2026-11-30).
 * If the request fails, the saves stay on the device and are tried again on
 * the next page load.
 */
export function DeviceSavesSync() {
  const { user } = useAuth();
  const attempted = useRef<string | null>(null);
  // Read through a ref so a language change never re-runs the sync below.
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (!isHomeSeeker(user?.role)) {
      attempted.current = null;
      return;
    }
    if (!user || attempted.current === user.id) return;
    attempted.current = user.id;

    const saves = readDeviceSaves();
    if (saves.properties.length === 0 && saves.units.length === 0) return;

    void (async () => {
      try {
        const response = await fetch("/api/v1/favourites/merge", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ propertyIds: saves.properties, unitIds: saves.units }),
        });
        // 401/403/429/5xx: keep them on the device for a later try.
        if (!response.ok && response.status !== 400) return;
        // Only the ids that were sent, so a heart tapped meanwhile is not lost.
        removeDeviceSaves(saves);
        if (!response.ok) return;
        const body = (await response.json()) as {
          data?: { addedProperties?: number; addedUnits?: number };
        };
        const homes = body.data?.addedProperties ?? 0;
        const units = body.data?.addedUnits ?? 0;
        if (homes + units > 0) {
          notifyAccountSavesChanged();
          const tr = tRef.current;
          const homesText =
            homes === 1 ? tr("1 saved home") : tr("{count} saved homes", { count: homes });
          const unitsText =
            units === 1 ? tr("1 saved unit") : tr("{count} saved units", { count: units });
          toast.success(
            homes > 0 && units > 0
              ? tr("Added {homes} and {units} to your account", {
                  homes: homesText,
                  units: unitsText,
                })
              : tr("Added {items} to your account", { items: homes > 0 ? homesText : unitsText }),
          );
        }
      } catch {
        // Offline: try again on the next page load.
      }
    })();
  }, [user]);

  return null;
}
