"use client";

import { AlertTriangle, Handshake } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { type CommissionBasis, describeTerms } from "@/components/brokers/CommissionTermsFields";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

export interface AgreementRow {
  _id: string;
  brokerId: string;
  propertyId: string;
  scopeType: string;
  basis: CommissionBasis;
  rateBps: number;
  fixedAmountMinor: number;
  currency: string;
  status: "draft" | "active" | "terminated";
  createdAt: string;
  terminatedAt?: string | null;
  terminationReason?: string;
}

const STATUS_LABEL: Record<AgreementRow["status"], string> = {
  draft: "Waiting for the broker",
  active: "Active",
  terminated: "Ended",
};

interface Props {
  /** Broker user id → a name to show (agency, email or name). */
  brokerName: (brokerUserId: string) => string;
  /** Property id → its title. */
  propertyTitle: (propertyId: string) => string;
  /** Bumped by the page after it creates an agreement, so the list reloads. */
  refreshKey?: number;
}

/**
 * Commission agreements on the owner's properties. An active or draft agreement
 * can be ended with a reason; the server checks the owner may end it.
 */
export function BrokerAgreementsPanel({ brokerName, propertyTitle, refreshKey = 0 }: Props) {
  const t = useT();
  const [rows, setRows] = useState<AgreementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState<AgreementRow | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/brokers/agreements");
      const json = (await res.json().catch(() => ({}))) as {
        agreements?: AgreementRow[];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Could not load agreements");
      setRows(json.agreements ?? []);
      setError(null);
    } catch (err) {
      setError(isUserFacingError(err) ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshKey;
    void load();
  }, [load, refreshKey]);

  const end = async () => {
    if (!ending) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/brokers/agreements/${ending._id}/terminate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() || undefined }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not end the agreement");
      toast.success(t("Agreement ended"), {
        description: t("The broker earns no further commission under it."),
      });
      setEnding(null);
      setReason("");
      void load();
    } catch (err) {
      toast.error(t("Could not end the agreement"), {
        description: isUserFacingError(err) ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  if (error) return <LoadError message={error} />;
  if (loading)
    return (
      <p className="text-muted-foreground">
        <T>{"Loading agreements…"}</T>
      </p>
    );
  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
        <Handshake className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <p className="mt-3 font-display text-lg">
          <T>{"No commission agreements yet"}</T>
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          <T>{"Authorizing a broker on a property creates one."}</T>
        </p>
      </div>
    );
  }

  return (
    <>
      <ul className="grid gap-4 lg:grid-cols-2">
        {rows.map((a) => {
          // Commission is rate × rent, so a 0% rate earns the broker nothing.
          const earnsNothing = a.status !== "terminated" && a.basis !== "fixed" && !(a.rateBps > 0);
          return (
            <li
              key={a._id}
              className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-soft"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words font-medium">{brokerName(a.brokerId)}</p>
                  <p className="break-words text-sm text-muted-foreground">
                    {propertyTitle(a.propertyId)}
                    <T>{a.scopeType === "unit" ? " · one unit" : ""}</T>
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={
                    a.status === "active"
                      ? "whitespace-nowrap border-success/40 bg-success/10 text-success"
                      : "whitespace-nowrap text-muted-foreground"
                  }
                >
                  {STATUS_LABEL[a.status]}
                </Badge>
              </div>
              <p className="mt-3 text-sm">
                <span className="text-muted-foreground">
                  <T>{"Commission:"}</T>{" "}
                </span>
                {describeTerms(a)}
              </p>
              {earnsNothing && (
                <p className="mt-2 flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <T>
                    {
                      "0% rate: this broker earns nothing. End it and authorize the broker again with a rate."
                    }
                  </T>
                </p>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                <T>{"Created"}</T> {formatDate(a.createdAt)}
                {a.status === "terminated" && a.terminatedAt
                  ? ` · ended ${formatDate(a.terminatedAt)}${a.terminationReason ? ` (${a.terminationReason})` : ""}`
                  : ""}
              </p>
              {a.status !== "terminated" && (
                <div className="mt-4 border-t border-border pt-4">
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => setEnding(a)}
                  >
                    <T>{"End agreement"}</T>
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <AlertDialog
        open={!!ending}
        onOpenChange={(o) => {
          if (!o) {
            setEnding(null);
            setReason("");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>{"End this commission agreement?"}</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "{broker} earns no further commission on {property}. Commission already earned stays. This can't be undone; you can authorize them again later.",
                {
                  broker: ending ? brokerName(ending.brokerId) : t("The broker"),
                  property: ending ? propertyTitle(ending.propertyId) : t("this property"),
                },
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="end-reason">
              <T>{"Reason (optional)"}</T>
            </Label>
            <Textarea
              id="end-reason"
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>
              <T>{"Keep it"}</T>
            </AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => void end()}>
              <T>{"End agreement"}</T>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
