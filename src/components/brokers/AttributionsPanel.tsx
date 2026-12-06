"use client";

import { Link2 } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useOpenedOnce } from "@/hooks/use-opened-once";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

type Source = "broker" | "direct" | "platform" | "admin";
type Status = "provisional" | "locked" | "confirmed" | "reversed" | "disputed";

interface AttributionRow {
  _id: string;
  propertyId: string;
  propertyTitle: string;
  unitName: string;
  brokerUserId: string;
  brokerName: string;
  source: Source;
  status: Status;
  disputeReason?: string;
  createdAt: string;
}

interface BrokerOption {
  userId: string;
  label: string;
}

const SOURCE_LABEL: Record<Source, string> = {
  broker: "A broker",
  direct: "Came directly",
  platform: "Through the platform",
  admin: "Added by an administrator",
};

const STATUS_LABEL: Record<Status, string> = {
  provisional: "Provisional",
  locked: "Locked in",
  confirmed: "Confirmed",
  reversed: "Reversed",
  disputed: "Replaced after a dispute",
};

/**
 * Who gets credit (and so commission) for each tenancy. Owners see their
 * properties' records; the system admin sees all and can resolve a dispute,
 * which replaces the record with a corrected one (the old one stays as history).
 */
export function AttributionsPanel({ canDispute = false }: { canDispute?: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<AttributionRow[]>([]);
  const [brokers, setBrokers] = useState<BrokerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [disputing, setDisputing] = useState<AttributionRow | null>(null);
  const [reason, setReason] = useState("");
  const [source, setSource] = useState<Source>("broker");
  const [brokerUserId, setBrokerUserId] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/admin/attributions?limit=100");
      const json = (await res.json().catch(() => ({}))) as {
        data?: AttributionRow[];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Could not load attributions");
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

  // Only the system admin picks a replacement broker; offer verified brokers only.
  // Loaded the first time the dispute dialog opens, not with the page.
  const dialogOpened = useOpenedOnce(!!disputing);
  useEffect(() => {
    if (!canDispute || !dialogOpened) return;
    fetch("/api/v1/brokers?status=verified&limit=100")
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as {
          brokers?: { userId: string; agencyName?: string; email?: string }[];
        };
        setBrokers(
          (json.brokers ?? []).map((b) => ({
            userId: b.userId,
            label: b.agencyName?.trim() || b.email || "Broker",
          })),
        );
      })
      .catch(() => undefined);
  }, [canDispute, dialogOpened]);

  const resolve = async () => {
    if (!disputing) return;
    if (!reason.trim()) {
      toast.error(t("Give the reason for the change"));
      return;
    }
    if (source === "broker" && !brokerUserId) {
      toast.error(t("Pick the broker who should get the credit"));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/admin/attributions/${disputing._id}/dispute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: reason.trim(),
          newSource: source,
          ...(source === "broker" ? { newBrokerUserId: brokerUserId } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not resolve the dispute");
      toast.success(t("Credit corrected"), { description: t("The old record stays as history.") });
      setDisputing(null);
      setReason("");
      setBrokerUserId("");
      void load();
    } catch (err) {
      toast.error(t("Could not resolve the dispute"), {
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
        <T>{"Loading attributions…"}</T>
      </p>
    );
  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
        <Link2 className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <p className="mt-3 font-display text-lg">
          <T>{"No attributions yet"}</T>
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          <T>{"When a tenant arrives through a broker's link, the credit is recorded here."}</T>
        </p>
      </div>
    );
  }

  return (
    <>
      <ul className="grid gap-4 lg:grid-cols-2">
        {rows.map((r) => {
          const settled = r.status === "reversed" || r.status === "disputed";
          return (
            <li
              key={r._id}
              className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-soft"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words font-medium">
                    {r.propertyTitle || t("A property")}
                    {r.unitName ? ` · ${r.unitName}` : ""}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {r.source === "broker"
                      ? r.brokerName || t("A broker")
                      : t(SOURCE_LABEL[r.source])}
                  </p>
                </div>
                <Badge variant="outline" className="whitespace-nowrap">
                  {t(STATUS_LABEL[r.status])}
                </Badge>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                <T>{"Recorded"}</T> {formatDate(r.createdAt)}
              </p>
              {r.disputeReason && (
                <p className="mt-1 break-words text-sm text-muted-foreground">
                  <T>{"Dispute:"}</T> {r.disputeReason}
                </p>
              )}
              {canDispute && !settled && (
                <div className="mt-4 border-t border-border pt-4">
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => {
                      setDisputing(r);
                      setSource(r.source === "broker" ? "broker" : r.source);
                    }}
                  >
                    <T>{"Resolve a dispute"}</T>
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <Dialog
        open={!!disputing}
        onOpenChange={(o) => {
          if (!o) {
            setDisputing(null);
            setReason("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Correct who gets the credit"}</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                {
                  "This replaces the record with a confirmed one. Commission follows the new record; the old one stays as history with your reason."
                }
              </T>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>
                <T>{"Credit goes to"}</T>
              </Label>
              <Select value={source} onValueChange={(v) => setSource(v as Source)}>
                <SelectTrigger aria-label={t("Credit goes to")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(SOURCE_LABEL) as Source[]).map((s) => (
                    <SelectItem key={s} value={s}>
                      {t(SOURCE_LABEL[s])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {source === "broker" && (
              <div className="space-y-1.5">
                <Label>
                  <T>{"Broker"}</T>
                </Label>
                <Select value={brokerUserId} onValueChange={setBrokerUserId}>
                  <SelectTrigger aria-label={t("Broker")}>
                    <SelectValue
                      placeholder={
                        brokers.length ? t("Pick a verified broker") : t("No verified brokers")
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {brokers.map((b) => (
                      <SelectItem key={b.userId} value={b.userId}>
                        <T>{b.label ?? ""}</T>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="dispute-reason">
                <T>{"Reason"}</T>
              </Label>
              <Textarea
                id="dispute-reason"
                rows={3}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setDisputing(null)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button className="rounded-full" disabled={busy} onClick={() => void resolve()}>
              <T>{"Save correction"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
