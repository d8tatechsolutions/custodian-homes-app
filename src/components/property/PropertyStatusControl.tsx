"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type Property, usePropertyMutations } from "@/hooks/use-properties";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { STATUS_LABELS } from "@/lib/status-labels";

const STATUSES = ["available", "occupied", "maintenance"] as const;

const DOT: Record<(typeof STATUSES)[number], string> = {
  available: "bg-success",
  occupied: "bg-muted-foreground",
  maintenance: "bg-warning",
};

/**
 * Marks the whole property Vacant, Occupied or Under maintenance. The server
 * decides who may (owner, custodian, or a caretaker / agent with the
 * "Edit property" privilege); single units keep their own status in the units
 * table, where "Occupied" comes from assigning a tenant.
 */
export function PropertyStatusControl({
  property,
  onChange,
}: {
  property: Property;
  onChange: (updated: Property) => void;
}) {
  const t = useT();
  const { updateProperty } = usePropertyMutations();
  const [saving, setSaving] = useState(false);

  const change = async (value: string) => {
    const next = value as Property["status"];
    if (next === property.status) return;
    setSaving(true);
    try {
      const updated = await updateProperty(property._id, { status: next });
      onChange({ ...property, status: updated?.status ?? next });
      toast.success(t("Status changed to {status}", { status: t(STATUS_LABELS[next]) }));
    } catch (error) {
      toast.error(t("Could not change the status"), {
        description: isUserFacingError(error) ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium">
          <T>{"Property status"}</T>
        </p>
        <p className="text-xs text-muted-foreground">
          <T>{"Shown on the listing and to your team. Units keep their own status below."}</T>
        </p>
      </div>
      <div className="flex items-center gap-2 sm:w-56">
        {saving && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
        <Select value={property.status} onValueChange={(v) => void change(v)} disabled={saving}>
          <SelectTrigger aria-label={t("Property status")} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                <span className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${DOT[status]}`} />
                  <T>{STATUS_LABELS[status] ?? ""}</T>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
