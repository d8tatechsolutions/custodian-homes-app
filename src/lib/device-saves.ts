"use client";

/**
 * Homes and units saved on this device by a signed-out visitor (decision
 * 2026-11-30). Only ids are kept, in this browser. When a tenant signs in they
 * are added to the account and the list is cleared (`DeviceSavesSync`); other
 * roles leave it on the device. Nothing here is trusted by the server: every id
 * is checked again when it is looked up or merged.
 */
export interface DeviceSaves {
  properties: string[];
  units: string[];
}

export type DeviceSaveKind = keyof DeviceSaves;

const STORAGE_KEY = "ch-device-saves:v1";
const EVENT = "ch-device-saves:changed";
/** Most ids kept per kind; the oldest drop off first. The server caps lookups at the same number. */
export const DEVICE_SAVES_LIMIT = 50;
const OBJECT_ID = /^[a-f\d]{24}$/i;

const empty = (): DeviceSaves => ({ properties: [], units: [] });

function clean(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.filter((id): id is string => typeof id === "string" && OBJECT_ID.test(id));
  return [...new Set(ids)].slice(-DEVICE_SAVES_LIMIT);
}

export function readDeviceSaves(): DeviceSaves {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return empty();
    const parsed = JSON.parse(raw) as Partial<DeviceSaves> | null;
    return { properties: clean(parsed?.properties), units: clean(parsed?.units) };
  } catch {
    return empty();
  }
}

function write(next: DeviceSaves) {
  try {
    if (next.properties.length === 0 && next.units.length === 0) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Private mode or storage full: the heart simply does not stick.
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

/** A stable string of the whole list, for `useSyncExternalStore`. */
export function deviceSavesSnapshot(): string {
  return JSON.stringify(readDeviceSaves());
}

export function isDeviceSaved(kind: DeviceSaveKind, id: string): boolean {
  return readDeviceSaves()[kind].includes(id);
}

/** Saves or un-saves one id; returns the new state. */
export function setDeviceSaved(kind: DeviceSaveKind, id: string, saved: boolean): boolean {
  if (!OBJECT_ID.test(id)) return false;
  const current = readDeviceSaves();
  const others = current[kind].filter((existing) => existing !== id);
  write({ ...current, [kind]: saved ? clean([...others, id]) : others });
  return saved;
}

/** Removes ids (after a merge, or ones that are no longer listed). */
export function removeDeviceSaves(remove: Partial<DeviceSaves>) {
  const current = readDeviceSaves();
  const dropProperties = new Set(remove.properties ?? []);
  const dropUnits = new Set(remove.units ?? []);
  write({
    properties: current.properties.filter((id) => !dropProperties.has(id)),
    units: current.units.filter((id) => !dropUnits.has(id)),
  });
}

export function subscribeDeviceSaves(callback: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) callback();
  };
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}

// Bumped after device saves are merged into the account, so hearts and the
// Favourites page fetch the account's saves again.
const ACCOUNT_EVENT = "ch-account-saves:changed";
let accountVersion = 0;

export function accountSavesVersion(): number {
  return accountVersion;
}

export function notifyAccountSavesChanged() {
  accountVersion += 1;
  window.dispatchEvent(new CustomEvent(ACCOUNT_EVENT));
}

export function subscribeAccountSaves(callback: () => void): () => void {
  window.addEventListener(ACCOUNT_EVENT, callback);
  return () => window.removeEventListener(ACCOUNT_EVENT, callback);
}
