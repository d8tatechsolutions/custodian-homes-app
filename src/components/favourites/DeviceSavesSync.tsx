"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { notifyAccountSavesChanged, readDeviceSaves, removeDeviceSaves } from "@/lib/device-saves";
import { isHomeSeeker } from "@/lib/roles";

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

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
          const parts = [
            homes > 0 ? plural(homes, "saved home", "saved homes") : "",
            units > 0 ? plural(units, "saved unit", "saved units") : "",
          ].filter(Boolean);
          toast.success(`Added ${parts.join(" and ")} to your account`);
        }
      } catch {
        // Offline: try again on the next page load.
      }
    })();
  }, [user]);

  return null;
}
