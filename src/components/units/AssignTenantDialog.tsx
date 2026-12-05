"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CountryCodeSelect } from "@/components/account/CountryCodeSelect";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/use-auth";
import { usePropertyTenants, useTenantMutations } from "@/hooks/use-tenants";
import type { Unit } from "@/hooks/use-units";
import { useT } from "@/lib/i18n/client";
import { DEFAULT_COUNTRY, isValidMobile, toE164 } from "@/lib/phone";
import { isUserFacingError } from "@/lib/public-error";

interface Props {
  unit: Unit | null;
  onClose: () => void;
  onAssigned: () => void;
}

type Mode = "existing" | "new";

const COMMERCIAL_PURPOSES = new Set(["commercial", "office", "storage"]);

/**
 * Put a tenant in a vacant unit: one already on the property, or a new tenant
 * who doesn't use the platform (decision 2026-12-02), added and placed here in
 * one step. Either way it goes through the normal assignment, so the unit,
 * lease and counts stay in step.
 */
export function AssignTenantDialog({ unit, onClose, onAssigned }: Props) {
  const t = useT();
  const { user } = useAuth();
  // Caretakers add tenants only with the "Manage tenants" privilege.
  const canAddTenants =
    user?.role !== "caretaker" || (user.privileges ?? []).includes("manage_tenants");
  const { unassignedTenants, loading } = usePropertyTenants(unit?.propertyId, {
    enabled: unit !== null,
  });
  const { createTenant, assignUnit, pending } = useTenantMutations();
  const [mode, setMode] = useState<Mode>("existing");
  const [tenantId, setTenantId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [dial, setDial] = useState(DEFAULT_COUNTRY.dial);
  const [error, setError] = useState("");
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  if (unit && openedFor !== unit._id) {
    setOpenedFor(unit._id);
    setMode("existing");
    setTenantId("");
    setName("");
    setPhone("");
    setDial(DEFAULT_COUNTRY.dial);
    setError("");
  }
  if (!unit && openedFor !== null) setOpenedFor(null);

  // With nobody to choose from, start on the new-tenant form.
  const noneToChoose = !loading && unassignedTenants.length === 0;
  const activeMode: Mode = canAddTenants && (mode === "new" || noneToChoose) ? "new" : "existing";

  const submit = async () => {
    if (!unit) return;
    setError("");
    try {
      let id = tenantId;
      let who = unassignedTenants.find((candidate) => candidate._id === tenantId)?.name ?? "";
      if (activeMode === "new") {
        const fullPhone = phone.trim() ? toE164(dial, phone) : "";
        if (!name.trim()) {
          setError("Name is required");
          return;
        }
        if (fullPhone && !isValidMobile(fullPhone)) {
          setError("Enter a valid phone number");
          return;
        }
        const created = await createTenant({
          name: name.trim(),
          ...(fullPhone ? { phone: fullPhone } : {}),
          propertyId: unit.propertyId,
          type: COMMERCIAL_PURPOSES.has(unit.purpose ?? "") ? "commercial" : "residential",
          noAccount: true,
        });
        id = created.tenant._id;
        who = created.tenant.name;
      }
      if (!id) return;
      await assignUnit(id, unit._id);
      toast.success(t("Tenant assigned"), {
        description: t("{name} was moved into {unit}.", { name: who, unit: unit.name }),
      });
      onAssigned();
    } catch (err) {
      toast.error(t("Could not assign tenant"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    }
  };

  return (
    <Dialog
      open={unit !== null}
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Assign tenant to {unit}", { unit: unit?.name ?? "" })}</DialogTitle>
          <DialogDescription>
            <T>
              {
                "Move a tenant into this vacant unit. Someone who doesn't use the platform can be added here too."
              }
            </T>
          </DialogDescription>
        </DialogHeader>

        {canAddTenants && (
          <Tabs value={activeMode} onValueChange={(value) => setMode(value as Mode)}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="existing" disabled={noneToChoose}>
                <T>{"Existing tenant"}</T>
              </TabsTrigger>
              <TabsTrigger value="new">
                <T>{"New tenant"}</T>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}

        {activeMode === "existing" ? (
          <div className="space-y-2">
            <Label>
              <T>{"Tenant"}</T>
            </Label>
            {loading ? (
              <p className="text-sm text-muted-foreground">
                <T>{"Loading tenants…"}</T>
              </p>
            ) : unassignedTenants.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                <T>{"No unassigned active tenants at this property. Add a tenant first."}</T>
              </p>
            ) : (
              <Select value={tenantId} onValueChange={setTenantId}>
                <SelectTrigger>
                  <SelectValue placeholder={t("Select a tenant")} />
                </SelectTrigger>
                <SelectContent>
                  {unassignedTenants.map((candidate) => (
                    <SelectItem key={candidate._id} value={candidate._id}>
                      {[candidate.name, candidate.email || candidate.phone]
                        .filter(Boolean)
                        .join(" · ")}
                      {candidate.noAccount ? ` · ${t("No account")}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
              <T>
                {
                  "For a tenant who doesn't use the platform. No account is made and nothing is sent. You can invite them later from Tenants."
                }
              </T>
            </p>
            <div className="space-y-2">
              <Label htmlFor="assign-new-name">
                <T>{"Name"}</T>
              </Label>
              <Input
                id="assign-new-name"
                placeholder={t("e.g. Amina Otieno")}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="assign-new-phone">
                <T>{"Phone (optional)"}</T>
              </Label>
              <div className="flex gap-2">
                <CountryCodeSelect value={dial} onChange={setDial} />
                <Input
                  id="assign-new-phone"
                  inputMode="tel"
                  placeholder="712 345 678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}

        {error && (
          <p className="text-xs text-destructive">
            <T>{error}</T>
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            <T>{"Cancel"}</T>
          </Button>
          <Button
            onClick={submit}
            disabled={pending || (activeMode === "existing" ? !tenantId : !name.trim())}
          >
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            <T>{"Assign tenant"}</T>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
