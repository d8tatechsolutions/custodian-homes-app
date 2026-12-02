"use client";

import { useReleaseFlags } from "@/hooks/use-fx";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/**
 * Who a home is listed by, once the broker release is on: the approved broker
 * by name (one per unit, decision 2026-12-02), "Shared by a broker" for a
 * share link, otherwise the owner.
 */
export function ListingSourceLabel({
  broker,
  brokerName,
  className,
}: {
  broker?: boolean;
  brokerName?: string | null;
  className?: string;
}) {
  const t = useT();
  const { flags } = useReleaseFlags();
  if (!flags.brokerBids) return null;
  return (
    <span className={cn("text-[11px] text-muted-foreground", className)}>
      {brokerName
        ? t("Listed by {name}", { name: brokerName })
        : t(broker ? "Shared by a broker" : "Listed by owner")}
    </span>
  );
}
