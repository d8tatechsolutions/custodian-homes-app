"use client";

import { Building } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { useTeamOwners } from "@/hooks/use-team";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/**
 * Owner labels and the owner filter for an agent on several owners' teams
 * (decision 2026-12-10): every list shows all owners' work together, each item
 * labelled with its owner, with a filter by owner. Both render nothing for
 * people on one team.
 */

type TeamOwners = ReturnType<typeof useTeamOwners>;

/** "All owners" in the filter. */
export const ALL_OWNERS = "all";

/** True when the item's property belongs to the chosen owner (or all are shown). */
export function matchesOwner(owners: TeamOwners, ownerId: string, propertyId?: string | null) {
  if (!owners.several || ownerId === ALL_OWNERS) return true;
  return owners.ownerOf(propertyId)?.id === ownerId;
}

export function OwnerTag({
  owners,
  propertyId,
  className,
}: {
  owners: TeamOwners;
  propertyId?: string | null;
  className?: string;
}) {
  const t = useT();
  if (!owners.several) return null;
  const owner = owners.ownerOf(propertyId);
  if (!owner) return null;
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground",
        className,
      )}
      title={t("Owner: {name}", { name: owner.name })}
    >
      <Building className="h-3 w-3 shrink-0" aria-hidden />
      <span className="truncate">{owner.name}</span>
    </span>
  );
}

export function OwnerFilter({
  owners,
  value,
  onChange,
  className,
}: {
  owners: TeamOwners;
  value: string;
  onChange: (ownerId: string) => void;
  className?: string;
}) {
  const t = useT();
  if (!owners.several) return null;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={cn("w-full sm:w-56", className)} aria-label={t("Owner")}>
        <SelectValue placeholder={t("All owners")} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_OWNERS}>{t("All owners")}</SelectItem>
        {owners.teams.map((team) => (
          <SelectItem key={team.id} value={team.id}>
            {team.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
