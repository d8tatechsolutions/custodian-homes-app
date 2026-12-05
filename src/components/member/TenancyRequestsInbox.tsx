"use client";

import { Check, KeyRound, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface TenancyInvitation {
  id: string;
  propertyId: string;
  propertyTitle: string;
}

/**
 * Tenancy invitations sent to a member, with Accept / Decline. Shown at the top
 * of the member dashboard; hidden when there are none.
 */
export function TenancyRequestsInbox() {
  const t = useT();
  const [requests, setRequests] = useState<TenancyInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/tenancy-requests", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      setRequests(res.ok && Array.isArray(json.data) ? json.data : []);
    } catch {
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading || requests.length === 0) return null;

  const respond = async (request: TenancyInvitation, action: "accept" | "decline") => {
    setPendingId(request.id);
    try {
      const res = await fetch(`/api/v1/tenancy-requests/${request.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not answer the invitation");
      if (action === "accept") {
        toast.success(t("You are now the tenant of {home}", { home: request.propertyTitle }));
        // Your account is now a tenant account: open the tenant dashboard.
        window.location.assign("/dashboard/tenant");
        return;
      }
      toast.success(t("Invitation declined"));
      await load();
    } catch (err) {
      toast.error(t("Could not answer the invitation"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setPendingId("");
    }
  };

  return (
    <section
      id="tenancy-requests"
      className="mb-6 scroll-mt-24 rounded-2xl border border-primary/30 bg-primary/5 p-5"
      aria-label={t("Tenancy invitations")}
    >
      <div className="mb-3 flex items-center gap-2">
        <KeyRound className="h-4 w-4 text-primary" />
        <h2 className="font-display text-lg">
          <T>{"Tenancy invitations"}</T>
        </h2>
      </div>
      <ul className="space-y-3">
        {requests.map((request) => (
          <li
            key={request.id}
            className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-sm">
              {t("You were added as the tenant of {home}.", {
                home: request.propertyTitle || t("a home"),
              })}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
              <Button
                variant="outline"
                className="rounded-full"
                disabled={pendingId === request.id}
                onClick={() => void respond(request, "decline")}
              >
                <X className="mr-1 h-4 w-4" />
                <T>{"Decline"}</T>
              </Button>
              <Button
                className="rounded-full"
                disabled={pendingId === request.id}
                onClick={() => void respond(request, "accept")}
              >
                <Check className="mr-1 h-4 w-4" />
                <T>{"Accept"}</T>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
