"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const POLL_INTERVAL_MS = 30_000;
/** A count fetched this recently is reused when the next page opens. */
const FRESH_MS = 15_000;

// Shared across pages: every dashboard page mounts its own bell, so without
// this each click in the menu asked the server for the same number again.
let lastKnown: { count: number; at: number } | null = null;

// One request at a time: the bell and the notifications page ask together.
let inFlight: Promise<number | null> | null = null;

/** Test helper: forget the shared count. */
export function resetUnreadCountCache() {
  lastKnown = null;
  inFlight = null;
}

function requestCount(): Promise<number | null> {
  inFlight ??= (async () => {
    try {
      const res = await fetch("/api/v1/notifications/unread-count");
      const json = await res.json();
      if (!res.ok) return null;
      const next = (json.data?.count ?? 0) as number;
      lastKnown = { count: next, at: Date.now() };
      return next;
    } catch {
      // Best-effort polling — keep the last known count on network hiccups.
      return null;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/**
 * Polls the unread notification count every 30s while the tab is visible.
 * The interval early-returns for hidden tabs and a `visibilitychange` listener
 * refetches immediately when the tab becomes visible again.
 */
export function useUnreadCount() {
  const [count, setCount] = useState(() => lastKnown?.count ?? 0);
  const [loading, setLoading] = useState(() => lastKnown === null);
  const visibleRef = useRef(typeof document === "undefined" ? true : !document.hidden);

  const fetchCount = useCallback(async () => {
    try {
      const next = await requestCount();
      if (next !== null) setCount(next);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onVisibilityChange = () => {
      visibleRef.current = !document.hidden;
      if (visibleRef.current) void fetchCount();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    const interval = window.setInterval(() => {
      if (visibleRef.current) void fetchCount();
    }, POLL_INTERVAL_MS);
    if (!lastKnown || Date.now() - lastKnown.at > FRESH_MS) void fetchCount();
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.clearInterval(interval);
    };
  }, [fetchCount]);

  return { count, loading };
}
