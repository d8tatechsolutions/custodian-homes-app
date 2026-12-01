"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";

export type HomeRelation = "owned" | "managed" | "livedIn";

interface MyHomes {
  owned: string[];
  managed: string[];
  livedIn: string[];
}

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** Anything unexpected reads as "no ties", never an error. */
function toMyHomes(data: unknown): MyHomes | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  return { owned: ids(d.owned), managed: ids(d.managed), livedIn: ids(d.livedIn) };
}

/** One request per signed-in person per page load, shared by every card. */
const cache = new Map<string, Promise<MyHomes | null>>();

function loadMyHomes(userId: string): Promise<MyHomes | null> {
  const cached = cache.get(userId);
  if (cached) return cached;
  const request = fetch("/api/v1/users/me/homes")
    .then(async (response) => (response.ok ? toMyHomes((await response.json())?.data) : null))
    .catch(() => null)
    .then((result) => {
      // A failed answer isn't kept, so the next page can try again.
      if (!result) cache.delete(userId);
      return result;
    });
  cache.set(userId, request);
  return request;
}

/**
 * The signed-in person's tie to a home: they own it, manage it, or live in it
 * (decision 2026-12-01). Null when signed out or not related.
 */
export function useHomeRelation(propertyId: string | undefined): HomeRelation | null {
  const { user } = useAuth();
  const userId = user?.id;
  const [homes, setHomes] = useState<MyHomes | null>(null);

  useEffect(() => {
    if (!userId) {
      setHomes(null);
      return;
    }
    let cancelled = false;
    void loadMyHomes(userId).then((result) => {
      if (!cancelled) setHomes(result);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!propertyId || !homes) return null;
  if (homes.owned.includes(propertyId)) return "owned";
  if (homes.managed.includes(propertyId)) return "managed";
  if (homes.livedIn.includes(propertyId)) return "livedIn";
  return null;
}

export const HOME_RELATION_LABELS: Record<HomeRelation, string> = {
  owned: "Yours",
  managed: "You manage",
  livedIn: "Your home",
};
