"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

/**
 * A unit held for a tenant after a successful visit: shows until when, and
 * lets the property's staff release it back to the market or extend the hold.
 */
export function UnitReservation({
  unitId,
  reservedUntil,
  onChange,
}: {
  unitId: string;
  reservedUntil?: string | Date | null;
  onChange?: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  if (!reservedUntil || new Date(reservedUntil).getTime() <= Date.now()) return null;

  const act = async (action: "release" | "extend") => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/units/${unitId}/reservation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not update the reservation");
      toast.success(
        t(action === "release" ? "Unit back on the market" : "Reservation extended by 7 days"),
      );
      onChange?.();
    } catch (e) {
      toast.error(isUserFacingError(e) ? t(e.message) : t("Could not update the reservation"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5">
      <Badge className="border-transparent bg-primary text-[10px] text-primary-foreground">
        {t("Reserved until {date}", { date: formatDate(reservedUntil) })}
      </Badge>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-xs"
        disabled={busy}
        onClick={() => void act("release")}
      >
        {t("Release")}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-xs"
        disabled={busy}
        onClick={() => void act("extend")}
      >
        {t("Extend")}
      </Button>
    </span>
  );
}
