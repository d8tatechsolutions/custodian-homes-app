"use client";

import { Loader2, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { bpsLabel, percentToBps, REQUEST_STATUS_LABEL, saleFetch } from "./sale-ui";

export interface SaleRequestRow {
  _id: string;
  saleListingId: string;
  status: string;
  offers: { by: "broker" | "owner"; rateBps: number; message: string; at: string | null }[];
  rateBps: number;
  lastBy: "broker" | "owner";
  decisionNote: string;
  expiresAt: string;
  createdAt: string | null;
  listing: {
    title: string;
    area: string;
    county: string;
    price: number;
    currency?: string;
    status: string;
  };
  broker: { name: string; agency: string };
}

type Answer = { kind: "counter" | "reject"; row: SaleRequestRow } | null;

/**
 * Broker requests to help sell a home. Owners accept, counter or reject;
 * brokers answer a counter or withdraw. One broker per home: once one is
 * accepted the others are closed automatically.
 */
export function SaleRequestsPanel({
  side,
  reloadKey = 0,
  onChanged,
}: {
  side: "owner" | "broker";
  reloadKey?: number;
  onChanged?: () => void;
}) {
  const t = useT();
  const [rows, setRows] = useState<SaleRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [answer, setAnswer] = useState<Answer>(null);
  const [rate, setRate] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    try {
      const j = await saleFetch<{ data: SaleRequestRow[] }>("/api/v1/sale-broker-requests");
      setRows(j.data ?? []);
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not load requests"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void reloadKey;
    void load();
  }, [load, reloadKey]);

  const act = async (row: SaleRequestRow, body: Record<string, unknown>, done: string) => {
    setBusy(row._id);
    try {
      await saleFetch(`/api/v1/sale-broker-requests/${row._id}`, { method: "POST", body });
      toast.success(t(done));
      setAnswer(null);
      await load();
      onChanged?.();
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not update the request"));
    } finally {
      setBusy("");
    }
  };

  if (loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> <T>{"Loading…"}</T>
      </p>
    );
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title={t("No broker requests yet")}
        description={t(
          side === "owner"
            ? "When a broker asks to help sell one of your homes, you'll decide here."
            : "Ask to sell a home from the list above. Your requests show here.",
        )}
      />
    );
  }

  const counterBps = percentToBps(rate);
  return (
    <div className="space-y-3">
      {rows.map((r) => {
        const open = r.status === "pending" || r.status === "countered";
        const waitingOnMe =
          (side === "owner" && r.status === "pending") ||
          (side === "broker" && r.status === "countered");
        return (
          <article key={r._id} className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words font-medium">{r.listing.title}</p>
                <p className="text-sm text-muted-foreground">
                  {r.listing.area}
                  {r.listing.county ? `, ${r.listing.county}` : ""} ·{" "}
                  {formatMoney(r.listing.price, r.listing.currency)}
                </p>
                {side === "owner" ? (
                  <p className="mt-1 text-sm">
                    {[r.broker.name, r.broker.agency].filter(Boolean).join(" · ") || t("A broker")}
                  </p>
                ) : null}
              </div>
              <Badge variant={waitingOnMe ? "default" : "outline"} className="whitespace-nowrap">
                {t(REQUEST_STATUS_LABEL[r.status] ?? r.status)}
              </Badge>
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {r.offers.map((o, i) => (
                <li key={`${o.by}-${i}`} className="text-muted-foreground">
                  {t(
                    o.by === "broker"
                      ? "Broker proposed {rate} of the sale price"
                      : "Owner proposed {rate} of the sale price",
                    {
                      rate: bpsLabel(o.rateBps),
                    },
                  )}
                  {o.message ? (
                    <span className="block break-words text-foreground/80">“{o.message}”</span>
                  ) : null}
                </li>
              ))}
            </ul>
            {r.decisionNote && !open ? (
              <p className="mt-2 break-words text-sm text-muted-foreground">
                <T>{r.decisionNote}</T>
              </p>
            ) : null}
            {open ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {t("Open until {date}", { date: formatDate(r.expiresAt) })}
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              {side === "owner" && r.status === "pending" ? (
                <>
                  <Button
                    size="sm"
                    disabled={busy === r._id}
                    onClick={() => act(r, { action: "accept" }, "Broker accepted")}
                  >
                    <T>{"Accept"}</T>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === r._id}
                    onClick={() => {
                      setRate(String(r.rateBps / 100));
                      setNote("");
                      setAnswer({ kind: "counter", row: r });
                    }}
                  >
                    <T>{"Propose other terms"}</T>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === r._id}
                    onClick={() => {
                      setNote("");
                      setAnswer({ kind: "reject", row: r });
                    }}
                  >
                    <T>{"Reject"}</T>
                  </Button>
                </>
              ) : null}
              {side === "broker" && r.status === "countered" ? (
                <>
                  <Button
                    size="sm"
                    disabled={busy === r._id}
                    onClick={() => act(r, { action: "accept" }, "Terms accepted")}
                  >
                    <T>{"Accept terms"}</T>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === r._id}
                    onClick={() => act(r, { action: "decline" }, "Terms declined")}
                  >
                    <T>{"Decline"}</T>
                  </Button>
                </>
              ) : null}
              {side === "broker" && open ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === r._id}
                  onClick={() => act(r, { action: "withdraw" }, "Request withdrawn")}
                >
                  <T>{"Withdraw"}</T>
                </Button>
              ) : null}
            </div>
          </article>
        );
      })}

      <Dialog open={Boolean(answer)} onOpenChange={(o) => !o && setAnswer(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{answer?.kind === "counter" ? "Propose other terms" : "Reject the request"}</T>
            </DialogTitle>
            <DialogDescription>{answer?.row.listing.title}</DialogDescription>
          </DialogHeader>
          {answer?.kind === "counter" ? (
            <div className="space-y-2">
              <Label htmlFor="sale-counter-rate">
                <T>{"Commission (% of the final sale price)"}</T>
              </Label>
              <Input
                id="sale-counter-rate"
                inputMode="decimal"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
              {rate && Number.isNaN(counterBps) ? (
                <p className="text-xs text-destructive">
                  <T>{"Enter a rate above 0 and up to 100"}</T>
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="sale-answer-note">
              <T>
                {answer?.kind === "reject" ? "Reason (the broker sees it)" : "Message (optional)"}
              </T>
            </Label>
            <Textarea
              id="sale-answer-note"
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setAnswer(null)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button
              disabled={
                !answer ||
                busy === answer.row._id ||
                (answer.kind === "counter" && Number.isNaN(counterBps))
              }
              onClick={() =>
                answer &&
                act(
                  answer.row,
                  answer.kind === "counter"
                    ? { action: "counter", rateBps: counterBps, note: note.trim() || undefined }
                    : { action: "reject", note: note.trim() || undefined },
                  answer.kind === "counter" ? "Terms sent to the broker" : "Request rejected",
                )
              }
            >
              <T>{answer?.kind === "counter" ? "Send" : "Reject"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
