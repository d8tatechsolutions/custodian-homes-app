"use client";

import { CheckCircle2, ShieldQuestion, XCircle } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface ClaimRow {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyLocation: string;
  claimantName: string;
  claimantEmail: string;
  currentOwnerName: string;
  evidence: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  decisionNote: string;
  reviewedAt: string | null;
  createdAt: string | null;
}

const STATUS_LABEL: Record<ClaimRow["status"], string> = {
  pending: "Waiting for review",
  approved: "Approved",
  rejected: "Not approved",
  withdrawn: "Withdrawn",
};

/** System admin: review owners' claims on existing properties. */
export function PropertyClaimsReview() {
  const t = useT();
  const [tab, setTab] = useState<"pending" | "decided">("pending");
  const [rows, setRows] = useState<ClaimRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<{
    claim: ClaimRow;
    decision: "approved" | "rejected";
  } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/admin/property-claims");
      const json = (await res.json().catch(() => ({}))) as { data?: ClaimRow[]; error?: string };
      if (!res.ok) throw new Error(json.error || "Could not load claims");
      setRows(json.data ?? []);
      setError(null);
    } catch (err) {
      setError(isUserFacingError(err) ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async () => {
    if (!deciding) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/admin/property-claims/${deciding.claim.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: deciding.decision, decisionNote: note.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not save the decision");
      toast.success(
        deciding.decision === "approved" ? t("Claim approved") : t("Claim not approved"),
        {
          description: t("The owner who claimed it has been notified."),
        },
      );
      setDeciding(null);
      setNote("");
      void load();
    } catch (err) {
      toast.error(t("Could not save the decision"), {
        description: isUserFacingError(err) ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const pendingRows = rows.filter((r) => r.status === "pending");
  const visible = tab === "pending" ? pendingRows : rows.filter((r) => r.status !== "pending");

  if (error) return <LoadError message={error} />;

  return (
    <div className="space-y-4">
      <Tabs value={tab} onValueChange={(v) => setTab(v as "pending" | "decided")}>
        <TabsList>
          <TabsTrigger value="pending">
            <T>{"Waiting"}</T>
            <span className="ml-1.5 text-xs text-muted-foreground">{pendingRows.length}</span>
          </TabsTrigger>
          <TabsTrigger value="decided">
            <T>{"Decided"}</T>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? (
        <p className="text-muted-foreground">
          <T>{"Loading claims…"}</T>
        </p>
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
          <ShieldQuestion className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <p className="mt-3 font-display text-lg">
            <T>{tab === "pending" ? "No claims to review" : "No decided claims yet"}</T>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            <T>{"Owners claim a property from its public page when they say it is theirs."}</T>
          </p>
        </div>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {visible.map((c) => (
            <li
              key={c.id}
              className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-soft"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link
                    href={`/properties/${c.propertyId}`}
                    className="break-words font-medium hover:underline"
                  >
                    {c.propertyTitle}
                  </Link>
                  {c.propertyLocation && (
                    <p className="text-sm text-muted-foreground">{c.propertyLocation}</p>
                  )}
                </div>
                <Badge variant="outline" className="whitespace-nowrap">
                  {STATUS_LABEL[c.status]}
                </Badge>
              </div>
              <dl className="mt-3 grid gap-1 text-sm">
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">
                    <T>{"Claimed by"}</T>
                  </dt>
                  <dd className="min-w-0 break-words">
                    {c.claimantName}
                    {c.claimantEmail && (
                      <span className="block break-all text-muted-foreground">
                        {c.claimantEmail}
                      </span>
                    )}
                  </dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">
                    <T>{"Current owner"}</T>
                  </dt>
                  <dd className="min-w-0 break-words">
                    {c.currentOwnerName || "No owner on record"}
                  </dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">
                    <T>{"Sent"}</T>
                  </dt>
                  <dd>{c.createdAt ? formatDate(c.createdAt) : "—"}</dd>
                </div>
              </dl>
              <div className="mt-3 rounded-xl bg-muted/40 p-3 text-sm">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <T>{"Evidence"}</T>
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words">{c.evidence || "—"}</p>
              </div>
              {c.status !== "pending" && c.decisionNote && (
                <p className="mt-2 text-sm text-muted-foreground">
                  <T>{"Note:"}</T> {c.decisionNote}
                </p>
              )}
              {c.status === "pending" && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                  <Button
                    size="sm"
                    className="rounded-full"
                    onClick={() => setDeciding({ claim: c, decision: "approved" })}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <T>{"Approve"}</T>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => setDeciding({ claim: c, decision: "rejected" })}
                  >
                    <XCircle className="h-4 w-4" />
                    <T>{"Reject"}</T>
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={!!deciding}
        onOpenChange={(o) => {
          if (!o) {
            setDeciding(null);
            setNote("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>
                {deciding?.decision === "approved" ? "Approve this claim?" : "Reject this claim?"}
              </T>
            </DialogTitle>
            <DialogDescription>
              {deciding?.decision === "approved"
                ? t(
                    "{name} will manage {property} (tenants, invoices, leases and staff) alongside its current owner.",
                    { name: deciding.claim.claimantName, property: deciding.claim.propertyTitle },
                  )
                : deciding
                  ? t("{name} keeps no access to {property}. They can send a new claim.", {
                      name: deciding.claim.claimantName,
                      property: deciding.claim.propertyTitle,
                    })
                  : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="claim-note">
              <T>{"Note to the owner (optional)"}</T>
            </Label>
            <Textarea
              id="claim-note"
              rows={3}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setDeciding(null)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button
              className="rounded-full"
              variant={deciding?.decision === "rejected" ? "destructive" : "default"}
              disabled={busy}
              onClick={() => void decide()}
            >
              <T>{deciding?.decision === "approved" ? "Approve claim" : "Reject claim"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
