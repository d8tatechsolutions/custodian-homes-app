"use client";

import { ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface MyClaim {
  id: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  decisionNote: string;
}

/**
 * For a signed-in owner looking at a property they don't own: claim it with
 * written evidence. A system admin reviews the claim; approval gives the
 * claimant full management of the property alongside the current owner.
 */
export function ClaimPropertyCard({ propertyId }: { propertyId: string }) {
  const t = useT();
  const [claim, setClaim] = useState<MyClaim | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [evidence, setEvidence] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/admin/property-claims?propertyId=${propertyId}`);
      if (!res.ok) return;
      const json = (await res.json()) as { data?: MyClaim[] };
      // Newest first: the latest claim decides what to show.
      setClaim(json.data?.[0] ?? null);
    } catch {
      // Non-fatal: the button still works.
    } finally {
      setLoading(false);
    }
  }, [propertyId]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    if (!evidence.trim()) {
      toast.error(t("Tell us why this property is yours"));
      return;
    }
    setSending(true);
    try {
      const res = await fetch(`/api/v1/properties/${propertyId}/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ evidence: evidence.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not send the claim");
      toast.success(t("Claim sent"), {
        description: t("A platform administrator will review it."),
      });
      setOpen(false);
      setEvidence("");
      void load();
    } catch (err) {
      toast.error(t("Could not send the claim"), {
        description: isUserFacingError(err) ? err.message : undefined,
      });
    } finally {
      setSending(false);
    }
  };

  if (loading) return null;

  if (claim?.status === "pending") {
    return (
      <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
        <T>
          {
            "Your claim on this property is being reviewed. You'll get a notification with the decision."
          }
        </T>
      </p>
    );
  }
  if (claim?.status === "approved") {
    return (
      <p className="rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-sm text-success">
        <T>{"Your claim was approved. You can manage this property from your portfolio."}</T>
      </p>
    );
  }

  return (
    <>
      {claim?.status === "rejected" && (
        <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          <T>{"Your last claim was not approved"}</T>
          {claim.decisionNote ? `: ${claim.decisionNote}` : "."}{" "}
          <T>{"You can send a new one with more evidence."}</T>
        </p>
      )}
      <Button
        variant="outline"
        className="w-full rounded-full"
        size="lg"
        onClick={() => setOpen(true)}
      >
        <ShieldCheck className="mr-2 h-4 w-4" />
        <T>{"Is this your property? Claim it"}</T>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Claim this property"}</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                {
                  "A platform administrator checks your claim. If approved, you manage this property (tenants, invoices, leases and staff) alongside its current owner."
                }
              </T>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="claim-evidence">
              <T>{"Why is this property yours?"}</T>
            </Label>
            <Textarea
              id="claim-evidence"
              rows={5}
              maxLength={2000}
              placeholder={t(
                "For example: title deed number, the agency that manages it for you, or who can confirm it.",
              )}
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{evidence.length}/2000</p>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setOpen(false)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button className="rounded-full" disabled={sending} onClick={() => void submit()}>
              <T>{"Send claim"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
