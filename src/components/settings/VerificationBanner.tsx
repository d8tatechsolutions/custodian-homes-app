"use client";

import { BadgeCheck, Clock } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";

/**
 * Reminds an owner account that is not verified yet that nothing it lists
 * goes public until Custodian Homes has checked it (decision 2026-12-03).
 * Hidden once verified, and when the status can't be loaded.
 */
export function VerificationBanner() {
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/users/me/verification", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled) setStatus(json?.data?.status ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!status || status === "verified") return null;
  const pending = status === "pending";
  return (
    <section className="mb-6 flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex gap-3">
        {pending ? (
          <Clock className="h-5 w-5 shrink-0 text-primary" />
        ) : (
          <BadgeCheck className="h-5 w-5 shrink-0 text-primary" />
        )}
        <div className="text-sm">
          <p className="font-medium">
            <T>{pending ? "Your documents are being checked" : "Verify your account"}</T>
          </p>
          <p className="text-muted-foreground">
            <T>
              {pending
                ? "You can keep working. Your listings go public once Custodian Homes has checked your account."
                : status === "rejected"
                  ? "Your documents were not approved. See why and send them again."
                  : "Everything works privately now. Send your documents so your listings can go public."}
            </T>
          </p>
        </div>
      </div>
      {!pending && (
        <Button asChild className="shrink-0 rounded-full">
          <Link href="/dashboard/admin/settings/kyc/documents">
            <T>{"Send documents"}</T>
          </Link>
        </Button>
      )}
    </section>
  );
}
