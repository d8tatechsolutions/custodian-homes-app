"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { getRoleRoute } from "@/lib/role-routes";

export const AuthGuard = ({
  children,
  allowedRoles,
}: {
  children: ReactNode;
  allowedRoles?: string[];
}) => {
  const { user, loading, refreshFailed, retrySession } = useAuth();
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);

  const isAllowed = Boolean(user && allowedRoles?.includes(user.role));
  // The session could not be checked (server or connection trouble). That is
  // not "signed out": wait and offer a retry instead of sending them away.
  const unreachable = !user && refreshFailed;

  useEffect(() => {
    if (loading || unreachable) return;
    if (!user) {
      router.push("/auth");
      return;
    }
    if (!isAllowed) {
      router.push(getRoleRoute(user.role));
    }
  }, [user, loading, router, isAllowed, unreachable]);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (unreachable) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6 text-center">
        <div className="max-w-sm">
          <h1 className="font-display text-2xl">We couldn't reach the server</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            You're still signed in. Check your connection and try again.
          </p>
          <Button
            className="mt-6 rounded-full"
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              await retrySession();
              setRetrying(false);
            }}
          >
            {retrying ? "Trying…" : "Try again"}
          </Button>
        </div>
      </div>
    );
  }

  if (!user || !isAllowed) return null;

  return <>{children}</>;
};
