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
import { type Tenant, useTenantMutations } from "@/hooks/use-tenants";
import { useT } from "@/lib/i18n/client";
import { DEFAULT_COUNTRY, isValidMobile, parsePhone, toE164 } from "@/lib/phone";
import { isUserFacingError } from "@/lib/public-error";

interface Props {
  tenant: Tenant | null;
  onClose: () => void;
  /** Called after a successful invite; a phone account comes with its one-time password. */
  onInvited: (result: { phone?: string; temporaryPassword?: string }) => void;
}

/** Invite a tenant without an account to the platform, by email or phone. */
export function InviteTenantDialog({ tenant, onClose, onInvited }: Props) {
  const t = useT();
  const { inviteTenant, pending } = useTenantMutations();
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [dial, setDial] = useState(DEFAULT_COUNTRY.dial);
  const [error, setError] = useState("");
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  // Start from the details already on the record each time it opens.
  if (tenant && openedFor !== tenant._id) {
    const saved = parsePhone(tenant.phone ?? "");
    setOpenedFor(tenant._id);
    setEmail(tenant.email ?? "");
    setPhone(saved?.national ?? "");
    setDial(saved?.country.dial ?? DEFAULT_COUNTRY.dial);
    setError("");
  }
  if (!tenant && openedFor !== null) setOpenedFor(null);

  const submit = async () => {
    if (!tenant) return;
    const cleanEmail = email.trim().toLowerCase();
    const fullPhone = phone.trim() ? toE164(dial, phone) : "";
    if (!cleanEmail && !fullPhone) {
      setError("Enter an email or a phone number");
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Enter a valid email");
      return;
    }
    if (fullPhone && !isValidMobile(fullPhone)) {
      setError("Enter a valid phone number");
      return;
    }
    setError("");
    try {
      const result = await inviteTenant(tenant._id, {
        ...(cleanEmail ? { email: cleanEmail } : {}),
        ...(fullPhone ? { phone: fullPhone } : {}),
      });
      if (result.invitationSent) {
        toast.success(t("Invitation sent to {name}", { name: tenant.name }), {
          description: t("They have an account and become the tenant when they accept."),
        });
      } else if (result.temporaryPassword) {
        toast.success(t("Account created for {name}", { name: tenant.name }));
      } else if (result.linked) {
        toast.success(t("{name} is now linked to their account", { name: tenant.name }));
      } else if (result.emailSent === false) {
        toast.error(t("The invitation email could not be sent. Try again later."));
      } else {
        toast.success(t("Invitation sent to {email}", { email: cleanEmail }));
      }
      onInvited({ phone: fullPhone, temporaryPassword: result.temporaryPassword });
    } catch (err) {
      toast.error(t("Could not send the invitation"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    }
  };

  return (
    <Dialog
      open={tenant !== null}
      onOpenChange={(next) => {
        if (!next && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t("Invite {name} to the platform", { name: tenant?.name ?? "" })}
          </DialogTitle>
          <DialogDescription>
            <T>
              {
                "With an email they get a link to set up their account. With only a phone, an account is made now and you get a temporary password to share."
              }
            </T>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="invite-email">
              <T>{"Email"}</T>
            </Label>
            <Input
              id="invite-email"
              type="email"
              placeholder={t("you@example.com")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="invite-phone">
              <T>{"Phone"}</T>
            </Label>
            <div className="flex gap-2">
              <CountryCodeSelect value={dial} onChange={setDial} />
              <Input
                id="invite-phone"
                inputMode="tel"
                placeholder="712 345 678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>
          {error && (
            <p className="text-xs text-destructive">
              <T>{error}</T>
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" className="rounded-full" disabled={pending} onClick={onClose}>
            <T>{"Cancel"}</T>
          </Button>
          <Button className="rounded-full" disabled={pending} onClick={submit}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            <T>{"Send invitation"}</T>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
