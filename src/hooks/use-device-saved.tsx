"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  accountSavesVersion,
  type DeviceSaveKind,
  isDeviceSaved,
  setDeviceSaved,
  subscribeAccountSaves,
  subscribeDeviceSaves,
} from "@/lib/device-saves";

/** Whether one home or unit is saved on this device (signed-out saves), kept in sync across tabs. */
export function useDeviceSaved(kind: DeviceSaveKind, id: string) {
  const saved = useSyncExternalStore(
    subscribeDeviceSaves,
    () => isDeviceSaved(kind, id),
    () => false,
  );
  const setSaved = useCallback((next: boolean) => setDeviceSaved(kind, id, next), [kind, id]);
  return [saved, setSaved] as const;
}

/** Changes after device saves were added to the account; use it as an effect dependency to refetch. */
export function useAccountSavesVersion(): number {
  return useSyncExternalStore(subscribeAccountSaves, accountSavesVersion, () => 0);
}
