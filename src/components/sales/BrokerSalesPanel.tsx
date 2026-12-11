"use client";

import { Check, Copy, ExternalLink, Home, Loader2 } from "lucide-react";
import Link from "next/link";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import type { BrokerSaleListing } from "@/lib/sales";
import { SaleCommissionsPanel } from "./SaleCommissionsPanel";
import { SaleEnquiriesPanel } from "./SaleEnquiriesPanel";
import { type SaleRequestRow, SaleRequestsPanel } from "./SaleRequestsPanel";
import { bpsLabel, commissionFor, percentToBps, SALE_STATUS_LABEL, saleFetch } from "./sale-ui";

/**
 * Brokers helping owners sell (client decision 2026-12-02, "like rentals"):
 * ask to sell a home for a % of the final price, share your link, follow the
 * buyers you bring and confirm your commission. One broker per home.
 */
export function BrokerSalesPanel() {
  const t = useT();
  const [sub, setSub] = useState("find");
  const [rows, setRows] = useState<BrokerSaleListing[]>([]);
  const [requests, setRequests] = useState<SaleRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [asking, setAsking] = useState<BrokerSaleListing | null>(null);
  const [rate, setRate] = useState("3");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState("");
  const [requestsKey, setRequestsKey] = useState(0);

  const load = useCallback(async () => {
    try {
      const [homes, reqs] = await Promise.all([
        saleFetch<{ data: BrokerSaleListing[] }>("/api/v1/sale-listings/for-brokers"),
        saleFetch<{ data: SaleRequestRow[] }>("/api/v1/sale-broker-requests"),
      ]);
      setRows(homes.data ?? []);
      setRequests(reqs.data ?? []);
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not load homes for sale"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const openRequest = new Set(
    requests
      .filter((r) => r.status === "pending" || r.status === "countered")
      .map((r) => r.saleListingId),
  );
  const available = rows.filter((r) => !r.hasBroker);
  const mine = rows.filter((r) => r.mine);
  const bps = percentToBps(rate);

  const send = async () => {
    if (!asking || Number.isNaN(bps)) return;
    setSending(true);
    try {
      await saleFetch("/api/v1/sale-broker-requests", {
        method: "POST",
        body: { saleListingId: asking.id, rateBps: bps, message: message.trim() },
      });
      toast.success(t("Request sent to the owner"));
      setAsking(null);
      await load();
      setRequestsKey((k) => k + 1);
      setSub("requests");
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not send the request"));
    } finally {
      setSending(false);
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${url}`);
      setCopied(url);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      toast.error(t("Could not copy the link"));
    }
  };

  return (
    <Tabs value={sub} onValueChange={setSub} className="w-full">
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <TabsList className="w-max">
          <TabsTrigger value="find">
            <T>{"Homes to sell"}</T>
          </TabsTrigger>
          <TabsTrigger value="selling">
            <T>{"Selling"}</T>
          </TabsTrigger>
          <TabsTrigger value="requests">
            <T>{"Requests"}</T>
          </TabsTrigger>
          <TabsTrigger value="buyers">
            <T>{"Buyers"}</T>
          </TabsTrigger>
          <TabsTrigger value="commission">
            <T>{"Commission"}</T>
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="find" className="mt-4 space-y-3">
        <p className="text-sm text-muted-foreground">
          <T>
            {
              "Owners' homes for sale that have no broker yet. Ask to sell one and propose your commission as a percentage of the final sale price."
            }
          </T>
        </p>
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> <T>{"Loading…"}</T>
          </p>
        ) : available.length === 0 ? (
          <EmptyState
            icon={Home}
            title={t("No homes to sell right now")}
            description={t("New homes for sale are added often, so check back soon.")}
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {available.map((r) => (
              <article
                key={r.id}
                className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft"
              >
                <div className="aspect-[16/10] bg-muted">
                  {r.photos[0] ? (
                    // biome-ignore lint/performance/noImgElement: uploaded listing photos
                    <img
                      src={r.photos[0]}
                      alt=""
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : null}
                </div>
                <div className="space-y-1 p-4">
                  <p className="line-clamp-1 font-medium">{r.title}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {r.area}, {r.county}
                  </p>
                  <p className="font-semibold">{formatMoney(r.price, r.currency)}</p>
                  <div className="flex flex-wrap gap-2 pt-2">
                    {openRequest.has(r.id) ? (
                      <Badge variant="secondary">
                        <T>{"Request sent"}</T>
                      </Badge>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => {
                          setRate("3");
                          setMessage("");
                          setAsking(r);
                        }}
                      >
                        <T>{"Ask to sell"}</T>
                      </Button>
                    )}
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/marketplace/sale/${r.id}`} target="_blank" prefetch={false}>
                        <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                        <T>{"View"}</T>
                      </Link>
                    </Button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </TabsContent>

      <TabsContent value="selling" className="mt-4 space-y-3">
        {mine.length === 0 ? (
          <EmptyState
            icon={Home}
            title={t("You're not selling any homes yet")}
            description={t(
              "When an owner accepts your request, the home shows here with your share link.",
            )}
          />
        ) : (
          mine.map((r) => (
            <article
              key={r.id}
              className="rounded-2xl border border-border bg-card p-4 shadow-soft"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words font-medium">{r.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatMoney(r.price, r.currency)} ·{" "}
                    {t("{rate} of the sale price", { rate: bpsLabel(r.rateBps) })}
                  </p>
                </div>
                <Badge variant="outline" className="whitespace-nowrap">
                  {t(SALE_STATUS_LABEL[r.status] ?? r.status)}
                </Badge>
              </div>
              {r.shareUrl && r.status === "approved" ? (
                <div className="mt-3 space-y-2">
                  <p className="text-sm text-muted-foreground">
                    <T>{"Share this link. Buyers who ask through it are credited to you."}</T>
                  </p>
                  <div className="flex min-w-0 gap-2">
                    <Input
                      readOnly
                      value={r.shareUrl}
                      className="min-w-0 font-mono text-xs"
                      aria-label={t("Share link")}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => r.shareUrl && copy(r.shareUrl)}
                      aria-label={t("Copy link")}
                    >
                      {copied === r.shareUrl ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>
              ) : null}
            </article>
          ))
        )}
      </TabsContent>

      <TabsContent value="requests" className="mt-4">
        <SaleRequestsPanel side="broker" reloadKey={requestsKey} onChanged={() => void load()} />
      </TabsContent>
      <TabsContent value="buyers" className="mt-4">
        {sub === "buyers" ? <SaleEnquiriesPanel side="broker" /> : null}
      </TabsContent>
      <TabsContent value="commission" className="mt-4">
        {sub === "commission" ? <SaleCommissionsPanel side="broker" /> : null}
      </TabsContent>

      <Dialog open={Boolean(asking)} onOpenChange={(o) => !o && setAsking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Ask to sell this home"}</T>
            </DialogTitle>
            <DialogDescription>{asking?.title}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="sale-ask-rate">
                <T>{"Your commission (% of the final sale price)"}</T>
              </Label>
              <Input
                id="sale-ask-rate"
                inputMode="decimal"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
              {rate && Number.isNaN(bps) ? (
                <p className="text-xs text-destructive">
                  <T>{"Enter a rate above 0 and up to 100"}</T>
                </p>
              ) : asking ? (
                <p className="text-xs text-muted-foreground">
                  {t("At the asking price that is {amount}.", {
                    amount: formatMoney(
                      commissionFor(asking.price, bps, asking.currency),
                      asking.currency,
                    ),
                  })}
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="sale-ask-message">
                <T>{"Message to the owner (optional)"}</T>
              </Label>
              <Textarea
                id="sale-ask-message"
                rows={3}
                maxLength={1000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              <T>
                {
                  "The owner decides. If they accept, you become the only broker for this home and get a share link."
                }
              </T>
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setAsking(null)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button onClick={send} disabled={sending || Number.isNaN(bps)}>
              {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              <T>{"Send request"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}
